/**
 * Supabase Postgres store — production backend.
 *
 * Same interface as TutorStore (SQLite) but all methods are async.
 * Callers must await every call. Domain files (curriculum.json,
 * concept-map.md, etc.) are still read from disk.
 *
 * Env vars:
 *   SUPABASE_URL            — project URL
 *   SUPABASE_SERVICE_ROLE_KEY — service role key (full access, bypasses RLS)
 */

import fs from 'fs';
import { GENERATED_PREFIX, generatedTopicKey, decodeTopic } from '../generated-topics.js';
import path from 'path';
import { createClient } from '@supabase/supabase-js';
import { readCurriculumContent, overlayProgress, completionKey, curriculumRevision, revisionOf, FIRST_REVISION, withoutRuntimeFields, workspaceDir, assertUserId, assertKvPrefix, topicProgress } from '../progress.js';
import { courseDiscovery, readCourseConceptMap } from '../course-discovery.js';

// The two files the tutor writes while teaching. Everything else in a domain
// ships with the package and is read from disk.
const RUNTIME_DOMAIN_FILES = new Set(['learning.md', 'practice-feedback.md']);

// PostgREST stops every response at the project's max rows (1000 by default on
// Supabase, and a project can set it lower) and reports no error. So a short page
// is not proof of the end: advance by what came back and stop on an empty page.
const PAGE = 1000;
const PROGRESS_UPDATE_ATTEMPTS = 8;
const emptyProgress = () => ({ active_topics: [], schedule: {}, history: [], onboarding: null });

/** Every row a query matches, a page at a time. The query must order by a unique key. */
async function allRows(query) {
  const rows = [];
  for (let from = 0; ; ) {
    const { data, error } = await query().range(from, from + PAGE - 1);
    if (error) throw error;
    if (!data.length) return rows;
    rows.push(...data);
    from += data.length;
  }
}

export class SupabaseStore {
  /**
   * @param {object} [options]
   * @param {string} [options.userId] - Scope every read and write to one student
   *   (#80). Postgres rows carry the id; the workspace directory holding
   *   completions and domain files hangs off a per-student path.
   */
  constructor(rootDir, options = {}) {
    this.root = rootDir;
    // Validated here, not lazily on the first disk path: this backend never
    // touches the filesystem for kv, so an invalid id used to reach Postgres.
    this.userId = options.userId == null ? null : assertUserId(options.userId);
    // '' rather than null: it is part of the primary key, and NULL never
    // equals NULL. `??`, not `||` — the id '0' must not collapse to ''.
    this._uid = this.userId ?? '';
    this.generation = options.generation;
    this.paths = { domains: options.domains ?? path.join(rootDir, 'skills', 'tutor', 'domains') };
    this.sharedDomains = options.sharedDomains === true;

    // Supabase replaced the service_role JWT with `sb_secret_…` keys; both work
    // with createClient and both bypass RLS, so accept either name.
    const url = options.supabaseUrl || process.env.SUPABASE_URL;
    const key = options.supabaseKey
      || process.env.SUPABASE_SERVICE_ROLE_KEY
      || process.env.SUPABASE_SECRET_KEY;
    if (!options.client && (!url || !key)) {
      throw new Error('SupabaseStore requires SUPABASE_URL and one of SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY');
    }

    this.supabase = options.client || createClient(url, key);
  }

  /** A store scoped to one student, for admin routes acting on their behalf (#80). */
  forStudent(userId, generation) {
    return new this.constructor(this.root, { userId, generation, client: this.supabase, domains: this.paths.domains, sharedDomains: this.sharedDomains });
  }

  _accountWrite(query) {
    return this.generation === undefined ? query
      : query.setHeader('x-opentutor-workspace-generation', this.generation ?? 'unprovisioned');
  }

  async importBotLessonState(marker, { progress, profile, completions, files }) {
    if (await this.readKV(marker) != null) return;
    // #295: Any number of retries can replay this import without changing a live row.
    if (profile != null) await this.insertKV('user_profile', profile);
    if (progress != null) await this.insertKV('progress', progress);
    for (const [slug, lessons] of Object.entries(completions)) {
      const rows = Object.entries(lessons).map(([day, { date, engagement }]) => ({
        user_id: this._uid, slug, day: Number(day), date, engagement: engagement || 'delivered',
      }));
      if (!rows.length) continue;
      const { error } = await this.supabase.from('lessons_completed')
        .upsert(rows, { onConflict: 'user_id,slug,day', ignoreDuplicates: true });
      if (error) throw error;
    }
    if (files.length) {
      const rows = files.map(file => ({ ...file, user_id: this._uid }));
      const { error } = await this.supabase.from('domain_files')
        .upsert(rows, { onConflict: 'user_id,slug,filename', ignoreDuplicates: true });
      if (error) throw error;
    }
    await this.insertKV(marker, '1');
  }

  async finishAccountWipe(id, pending, complete) {
    const { data, error } = await this.supabase.rpc('finish_account_wipe', {
      student_id: id, pending, complete,
    });
    if (error) throw error;
    return data === true;
  }

  async deleteAllStudentState() {
    if (this.userId == null) throw new Error('Refusing to delete unnamed instance');
    const { error: eventError } = await this.supabase.rpc('erase_learning_events', { student_id: this._uid });
    if (eventError) throw eventError;
    for (const table of ['kv', 'memory', 'lessons_completed', 'curricula', 'domain_files']) {
      const { error } = await this.supabase.from(table).delete().eq('user_id', this._uid);
      if (error) throw error;
    }
  }

  _workspace() {
    return workspaceDir(this.root, this.userId);
  }

  async recordModelCall(row) {
    // #298: Telemetry should not hold a streamed answer open during a database outage.
    const { error } = await this.supabase.from('model_calls').insert({ ...row, user_id: this._uid })
      .abortSignal(AbortSignal.timeout(2000));
    if (error) throw error;
  }

  async pruneModelCalls(before) {
    const { error } = await this.supabase.from('model_calls').delete().lt('called_at', before);
    if (error) throw error;
  }

  readModelCalls(since) {
    return allRows(() => this.supabase.from('model_calls')
      .select('called_at,purpose,model,input_tokens,output_tokens,payer,trial,error')
      .gte('called_at', since).order('called_at').order('id'));
  }

  async recordLearningEvents(rows) {
    const { data, error } = await this._accountWrite(this.supabase.from('learning_events')
      .upsert(rows.map((row) => ({ ...row, user_id: this._uid })), { onConflict: 'user_id,id', ignoreDuplicates: true })
      .select('id').abortSignal(AbortSignal.timeout(2000)));
    if (error) throw error;
    return data.length > 0;
  }

  readLearningEvents(since, { includeId = false } = {}) {
    const fields = includeId ? 'id,occurred_at,event,data' : 'occurred_at,event,data';
    return allRows(() => {
      const query = this.supabase.from('learning_events').select(fields)
        .eq('user_id', this._uid).order('occurred_at').order('id');
      return since ? query.gte('occurred_at', since) : query;
    });
  }

  readLearningEventsForReport() {
    if (this.userId != null) throw new Error('Learning report requires the root store');
    return allRows(() => this.supabase.from('learning_events').select('user_id,occurred_at,event,data')
      .order('occurred_at').order('user_id').order('id'));
  }

  async insertParentObserver(observer) {
    const { error } = await this.supabase.from('parent_observers')
      .upsert(observer, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw error;
  }

  async readParentObserver(id) {
    const { data, error } = await this.supabase.from('parent_observers').select('id,name,email').eq('id', id).maybeSingle();
    if (error) throw error;
    return data;
  }

  async createParentInvite({ id, studentId, generation, digest, expiresAt }) {
    const { error } = await this.supabase.from('parent_links').insert({
      id, student_id: studentId, student_generation: generation, code_hash: digest, expires_at: expiresAt,
    });
    if (error) throw error;
  }

  async claimParentInvite(digest, observerId) {
    const { data, error } = await this.supabase.rpc('claim_parent_invite', { invite_hash: digest, claimant: observerId });
    if (error?.code === '23505') return false;
    if (error) throw error;
    return !!data;
  }

  readParentLinks({ studentId, generation, observerId }) {
    return allRows(() => {
      const table = this.supabase.from('parent_links');
      return (observerId
        ? table.select('id,student_id,student_generation').eq('observer_id', observerId)
        : table.select('id,observer_id,expires_at').eq('student_id', studentId).eq('student_generation', generation)
      ).order('id');
    });
  }

  async removeParentLink(id, { studentId, generation, observerId }) {
    const query = this.supabase.from('parent_links').delete().eq('id', id);
    const { data, error } = await (observerId
      ? query.eq('observer_id', observerId)
      : query.eq('student_id', studentId).eq('student_generation', generation)
    ).select('id');
    if (error) throw error;
    return data.length === 1;
  }

  async countCompletedLessons(since) {
    const { count, error } = await this.supabase.from('lessons_completed')
      .select('day', { count: 'exact', head: true }).gte('date', since);
    if (error) throw error;
    return count;
  }

  // ── Key/value (lesson state for the web + webhook routes) ─

  async insertKV(key, value) {
    const { error } = await this._accountWrite(this.supabase.from('kv').upsert({user_id:this._uid,key,value},{onConflict:'user_id,key',ignoreDuplicates:true}));
    if(error)throw error;
  }
  async listKV(prefix) {
    return allRows(() => this.supabase.from('kv').select('key,value')
      .eq('user_id',this._uid).like('key',prefix+'%').order('key'));
  }
  // Keys under `prefix` that sort before `prefix + bound`: a bounded delete that needs no
  // listing first. assertKvPrefix refuses a prefix that could reach every row.
  async deleteKVBefore(prefix, bound) {
    const pattern = assertKvPrefix(prefix) + '%'; // before any query is built
    const { error } = await this._accountWrite(this.supabase.from('kv').delete().eq('user_id', this._uid)
      .like('key', pattern).lt('key', prefix + String(bound)));
    if (error) throw error;
  }

  async readKV(key) {
    const { data, error } = await this.supabase.from('kv').select('value').eq('user_id', this._uid).eq('key', key).maybeSingle();
    if (error) throw error;
    return data?.value ?? null;
  }

  async writeKV(key, value) {
    const { error } = await this._accountWrite(this.supabase.from('kv').upsert({ user_id: this._uid, key, value }));
    if (error) throw error;
  }

  async writeActiveAccountKey(sealed) {
    const { data, error } = await this._accountWrite(this.supabase.rpc('save_active_account_key', { student_id: this._uid, sealed_key: sealed }));
    if (error) throw error;
    return data === true;
  }

  async deleteKV(key) {
    const { error } = await this._accountWrite(this.supabase.from('kv').delete().eq('user_id', this._uid).eq('key', key));
    if (error) throw error;
  }

  async compareAndSetKV(key, expected, value) {
    const { data, error } = await this._accountWrite(this.supabase.rpc('compare_and_set_kv', {
      p_user_id: this._uid, p_key: key, p_expected: expected, p_value: value,
    }));
    if (error) throw error;
    return data === true;
  }

  async compareAndSetLesson(key, version, next) {
    if (version === undefined) {
      const { data, error } = await this._accountWrite(this.supabase.from('kv').upsert({ user_id: this._uid, key, value: next },
        { onConflict: 'user_id,key', ignoreDuplicates: true }).select('key'));
      if (error) throw error;
      return data?.length === 1;
    }
    const query = this.supabase.from('kv').update({ value: next }).eq('user_id', this._uid).eq('key', key);
    // Pre-#322 lessons were JSON strings in JSONB, so their version extracts as SQL NULL.
    const matched = version === null
      ? query.is('value->>turnVersion', null)
      : query.eq('value->>turnVersion', version);
    const { data, error } = await this._accountWrite(matched.select('key'));
    if (error) throw error;
    return data?.length === 1;
  }

  async compareAndSetTopic(slug, expected, next) {
    const key = generatedTopicKey(slug);
    const query = expected
      ? this.supabase.from('kv').update({ value: next }).eq('user_id', this._uid).eq('key', key)
        .eq('value->>id', expected.id).eq('value->>revision', String(expected.revision))
      : this.supabase.from('kv').upsert({ user_id: this._uid, key, value: next }, { onConflict: 'user_id,key', ignoreDuplicates: true });
    const { data, error } = await this._accountWrite(query.select('key'));
    if (error) throw error;
    return data?.length === 1;
  }

  async listGeneratedTopics() {
    const { data, error } = await this.supabase.from('kv').select('key').eq('user_id', this._uid).like('key', GENERATED_PREFIX + '%');
    if (error) throw error;
    return (data || []).map(({ key }) => key.slice(GENERATED_PREFIX.length));
  }

  // ── Progress ──────────────────────────────────────────────
  // Profile and progress go through readKV/writeKV, which throw on a database
  // error (#157). `.single()` with the error ignored made a failed read look like
  // "no progress yet", and updateProgress then wrote the default over the real one.

  async readProgress() {
    return (await this.readKV('progress')) ?? emptyProgress();
  }

  async writeProgress(progressData) {
    await this.writeKV('progress', progressData);
  }

  async updateProgress(fn) {
    // The synchronous mutation may run again against the winner's newer snapshot.
    for (let attempt = 0; attempt < PROGRESS_UPDATE_ATTEMPTS; attempt++) {
      const previous = await this.readKV('progress');
      const data = previous === null ? emptyProgress() : structuredClone(previous);
      fn(data);
      if (await this.compareAndSetKV('progress', previous, data)) return data;
    }
    throw new Error('Progress changed too often to save.');
  }

  // ── User profile ──────────────────────────────────────────

  async readUser() {
    return (await this.readKV('user_profile')) ?? '';
  }

  async writeUser(content, { ifCurrent } = {}) {
    if (ifCurrent !== undefined) {
      const { error } = await this._accountWrite(this.supabase.from('kv').update({ value: content })
        .eq('user_id', this._uid).eq('key', 'user_profile').eq('value', JSON.stringify(ifCurrent)));
      if (error) throw error;
      return;
    }
    await this.writeKV('user_profile', content);
  }

  // ── Curriculum and runtime state (#117) ──────────────────
  //
  // Everything the tutor *writes* lives in Postgres. The filesystem is
  // read-only on Vercel outside /tmp, and the three writes that used to land
  // there — completion, learning.md, generated curricula — threw EROFS,
  // were swallowed by the lesson route, and lost a student's whole session.
  //
  // Reads of shipped content stay on disk. Read-only is no obstacle for the
  // 293 curricula and their concept maps, and they are far too large to want
  // in a database.

  /**
   * Which lessons this student has finished, by course key (#336): the slug, and
   * `<slug>@<revision>` for a revised course. `slug` is that key.
   */
  async _completions(keys) {
    // Two revisions' rows can pass the response cap together, so every page is read.
    // A failure throws, never "nothing finished": that hands back lesson 1 and rewrites the learning log (#170).
    const rows = await allRows(() => this.supabase
      .from('lessons_completed')
      .select('slug, day, date, engagement')
      .eq('user_id', this._uid)
      .in('slug', keys)
      .order('slug').order('day'));

    const out = Object.create(null);
    for (const row of rows) (out[row.slug] ??= {})[String(row.day)] = { date: row.date, engagement: row.engagement };
    return out;
  }

  /** The course keys a curriculum's overlay can read: its revision's and the one it carries over from. */
  _overlay(curriculum, topicSlug) {
    const keys = new Set([completionKey(topicSlug, curriculumRevision(curriculum))]);
    if (curriculum?.carryover?.lessons) keys.add(completionKey(topicSlug, revisionOf(curriculum.carryover.from)));
    return this._completions([...keys]).then((completions) => overlayProgress(curriculum, topicSlug, completions));
  }

  async readCompletions() {
    const rows = await allRows(() => this.supabase.from('lessons_completed')
      .select('slug,day,date,engagement').eq('user_id', this._uid).order('slug').order('day'));
    const topics = Object.create(null);
    for (const { slug, day, date, engagement } of rows) {
      (topics[slug] ??= {})[day] = { date, engagement };
    }
    return topics;
  }

  async readCurriculum(topicSlug) {
    const generated = decodeTopic(await this.readKV(generatedTopicKey(topicSlug)));
    if (generated?.curriculum) return this._overlay(structuredClone(generated.curriculum), topicSlug);
    // Shipped first: the 293 are content and never change. A curriculum
    // generated at runtime has no file, so it comes from the table instead.
    let curriculum = readCurriculumContent(this.paths.domains, topicSlug);
    if (curriculum && this.sharedDomains && this.userId != null) curriculum = withoutRuntimeFields(curriculum);

    if (!curriculum) {
      const { data, error } = await this.supabase
        .from('curricula').select('data')
        .eq('user_id', this._uid).eq('slug', topicSlug)
        .maybeSingle();
      if (error) throw error;
      curriculum = data?.data ?? null;
    }
    if (!curriculum) return null;

    return this._overlay(structuredClone(curriculum), topicSlug);
  }

  async writeCurriculum(topicSlug, data) {
    // Never back to skills/tutor/domains/ — that is tracked content on a
    // read-only disk, and #97 established that runtime state does not go there.
    const { error } = await this.supabase.from('curricula').upsert({
      user_id: this._uid,
      slug: topicSlug,
      topic: data?.topic ?? topicSlug,
      data: withoutRuntimeFields(data),
      preliminary: data?.preliminary ?? false,
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
  }

  async getNextLesson(topicSlug) {
    const curriculum = await this.readCurriculum(topicSlug);
    if (!curriculum) return null;
    return curriculum.lessons.find((l) => l.status === 'pending') || null;
  }

  // #336: the revision the lesson was taught from; without one, the course's current revision.
  async markLessonComplete(topicSlug, day, engagement = 'delivered', { revision } = {}) {
    revision = revision == null ? curriculumRevision(await this.readCurriculum(topicSlug)) : revisionOf(revision);
    const { error } = await this._accountWrite(this.supabase.from('lessons_completed').upsert({
      user_id: this._uid,
      slug: completionKey(topicSlug, revision),
      day,
      date: new Date().toISOString().split('T')[0],
      engagement: typeof engagement === 'string' ? engagement : 'delivered',
    }));
    // Before the history: a lesson that was not recorded must not look finished (#170).
    if (error) throw error;

    await this.updateProgress((p) => {
      if (!p.history) p.history = [];
      const at = new Date().toISOString();
      p.history.push({
        date: at.split('T')[0],
        at, // when, so the day can be counted in the student's time zone (#310)
        topic: topicSlug,
        lesson: day,
        ...(revision !== FIRST_REVISION && { revision }), // #336: which course the number belongs to
        engagement: typeof engagement === 'string' ? engagement : 'delivered',
      });
    });
  }

  // ── Domain files ─────────────────────────────────────────
  // learning.md and practice-feedback.md describe one student and are written
  // while teaching, so they go to Postgres. The rest ship with the package.

  async readDomainFile(topicSlug, filename) {
    if (RUNTIME_DOMAIN_FILES.has(filename)) {
      const { data, error } = await this.supabase
        .from('domain_files').select('content')
        .eq('user_id', this._uid).eq('slug', topicSlug).eq('filename', filename)
        .maybeSingle();
      if (error) throw error;
      return data?.content ?? null;
    }

    const generated = decodeTopic(await this.readKV(generatedTopicKey(topicSlug)));
    if (generated?.files?.[filename]) return generated.files[filename];
    try { return fs.readFileSync(path.join(this.paths.domains, topicSlug, filename), 'utf-8'); }
    catch { return null; }
  }

  async writeDomainFile(topicSlug, filename, content) {
    if (!RUNTIME_DOMAIN_FILES.has(filename)) {
      // Build-time artifacts from the pipeline. On a writable disk they belong
      // beside the curriculum; on a read-only one there is nowhere to put them
      // and nothing reads them at runtime, so losing them costs nothing.
      try {
        const dir = path.join(this.paths.domains, topicSlug);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, filename), content);
      } catch { /* read-only deployment */ }
      return;
    }

    const { error } = await this._accountWrite(this.supabase.from('domain_files').upsert({
      user_id: this._uid,
      slug: topicSlug,
      filename,
      content,
      updated_at: new Date().toISOString(),
    }));
    if (error) throw error;
  }

  // ── Sessions ──────────────────────────────────────────────

  async appendMessage(chatId, role, content) {
    await this.supabase.from('sessions').insert({
      chat_id: String(chatId), role, content,
    });
  }

  async getRecentHistory(chatId, limit = 20) {
    const { data } = await this.supabase
      .from('sessions')
      .select('role, content')
      .eq('chat_id', String(chatId))
      .order('id', { ascending: false })
      .limit(limit);
    return (data || []).reverse();
  }

  async clearSession(chatId) {
    await this.supabase.from('sessions').delete().eq('chat_id', String(chatId));
  }

  // ── Memory ────────────────────────────────────────────────

  async appendMemory(entry) {
    const date = new Date().toISOString().split('T')[0];
    const time = new Date().toLocaleTimeString('en-US', { hour12: false });
    await this._accountWrite(this.supabase.from('memory').insert({ user_id: this._uid, date, time, entry }));
  }

  async readRecentMemory(days = 2) {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    const cutoffDate = cutoff.toISOString().split('T')[0];
    const { data } = await this.supabase
      .from('memory')
      .select('date, time, entry')
      .eq('user_id', this._uid)
      .gte('date', cutoffDate)
      .order('id');
    if (!data?.length) return '';
    return data.map((r) => `### ${r.time}\n${r.entry}`).join('\n\n');
  }

  // ── Topics ────────────────────────────────────────────────

  async listTopics() {
    let shipped = [];
    try { shipped = fs.readdirSync(this.paths.domains).filter((d) => fs.existsSync(path.join(this.paths.domains, d, 'curriculum.json'))); }
    catch { /* no shipped domains */ }
    const generated = [];
    for (const slug of await this.listGeneratedTopics()) {
      if ((await this.readCurriculum(slug))?.lessons?.length) generated.push(slug);
    }
    // Include curricula generated by installations predating durable builds.
    const { data, error } = await this.supabase.from('curricula').select('slug').eq('user_id', this._uid);
    if (error) throw error;
    return [...new Set([...shipped, ...generated, ...(data || []).map((row) => row.slug)])];
  }

  async getTopicProgress(topicSlug) {
    const curriculum = await this.readCurriculum(topicSlug);
    return curriculum ? topicProgress(curriculum) : null;
  }

  /**
   * readCurriculum() for any topic, from the student's rows read once: a query per
   * table and a page per 1000 rows, however many topics (#137). Also the slugs of
   * their generated and legacy topics, which listTopicProgress() lists.
   */
  async _curricula() {
    const [completions, generated, legacy] = await Promise.all([
      allRows(() => this.supabase.from('lessons_completed').select('slug, day, date, engagement')
        .eq('user_id', this._uid).order('slug').order('day')),
      allRows(() => this.supabase.from('kv').select('key, value')
        .eq('user_id', this._uid).like('key', GENERATED_PREFIX + '%').order('key')),
      allRows(() => this.supabase.from('curricula').select('slug, data')
        .eq('user_id', this._uid).order('slug')),
    ]);

    // A Map, not an object: 'constructor' is a valid slug.
    const done = new Map();
    for (const row of completions) {
      if (!done.has(row.slug)) done.set(row.slug, {});
      done.get(row.slug)[String(row.day)] = { date: row.date, engagement: row.engagement };
    }
    const kv = new Map(generated.map((row) => [row.key, row.value]));
    const saved = new Map(legacy.map((row) => [row.slug, row.data]));

    // readCurriculum() without the round trips: generated, then shipped, then legacy.
    const generatedOf = (slug) => decodeTopic(kv.get(generatedTopicKey(slug)));
    const curriculumOf = (slug) => {
      const curriculum = generatedOf(slug)?.curriculum
        || readCurriculumContent(this.paths.domains, slug)
        || saved.get(slug);
      return curriculum ? overlayProgress(curriculum, slug, (key) => done.get(key)) : null;
    };
    return { curriculumOf, generatedOf, generated: generated.map(({ key }) => key.slice(GENERATED_PREFIX.length)), legacy: legacy.map((row) => row.slug) };
  }

  /**
   * listTopics() and each topic's getTopicProgress(), as GET /api/topics shows
   * them (#137). Those cost two round trips per topic, one after another: 586
   * for the shipped topics alone, 58 s on production.
   */
  async listTopicProgress({ discovery = false } = {}) {
    const { curriculumOf, generatedOf, generated, legacy } = await this._curricula();

    // listTopics(), in its order: shipped, generated with lessons, legacy.
    let shipped = [];
    try { shipped = fs.readdirSync(this.paths.domains).filter((d) => fs.existsSync(path.join(this.paths.domains, d, 'curriculum.json'))); }
    catch { /* no shipped domains */ }
    const fresh = generated.filter((slug) => curriculumOf(slug)?.lessons?.length);

    const topics = [];
    for (const slug of new Set([...shipped, ...fresh, ...legacy])) {
      const curriculum = curriculumOf(slug);
      const progress = curriculum && topicProgress(curriculum);
      if (!progress?.topic) continue;
      if (discovery) {
        // The generated course and its concept map come from the same scoped record (#471).
        const entry = generatedOf(slug);
        const map = entry?.curriculum ? entry.files?.['concept-map.md'] : readCourseConceptMap(this.paths.domains, slug);
        Object.assign(progress, courseDiscovery(slug, curriculum, map));
      }
      topics.push({ slug, ...progress });
    }
    return topics;
  }

  /**
   * Each topic's readCurriculum() and its two runtime files, learning.md and
   * practice-feedback.md, as GET /api/progress reads them (#292). Read one topic at
   * a time, that is four round trips a topic; here it is a query per table.
   */
  async readTopicStates(slugs) {
    const [{ curriculumOf }, files] = await Promise.all([
      this._curricula(),
      allRows(() => this.supabase.from('domain_files').select('slug, filename, content')
        .eq('user_id', this._uid).order('slug').order('filename')),
    ]);
    const file = new Map(files.map((row) => [`${row.slug}/${row.filename}`, row.content]));
    return slugs.map((slug) => ({
      slug,
      curriculum: curriculumOf(slug),
      learning: file.get(`${slug}/learning.md`) ?? null,
      feedback: file.get(`${slug}/practice-feedback.md`) ?? null,
    }));
  }

  // ── Job queue ─────────────────────────────────────────────

  async enqueueJob(type, payload) {
    const { data } = await this.supabase
      .from('jobs')
      .insert({ type, payload, status: 'pending' })
      .select('id')
      .single();
    return data?.id;
  }

  async getPendingJobs() {
    const { data } = await this.supabase
      .from('jobs')
      .select('*')
      .in('status', ['pending', 'running'])
      .order('id');
    return (data || []).map((r) => ({
      ...r,
      payload: typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload,
    }));
  }

  async startJob(id) {
    await this.supabase.from('jobs')
      .update({ status: 'running', started_at: new Date().toISOString() })
      .eq('id', id);
  }

  async completeJob(id) {
    await this.supabase.from('jobs')
      .update({ status: 'completed', completed_at: new Date().toISOString() })
      .eq('id', id);
  }

  async failJob(id, error) {
    const msg = typeof error === 'string' ? error : error?.message || 'unknown';
    await this.supabase.from('jobs')
      .update({ status: 'failed', completed_at: new Date().toISOString(), error: msg })
      .eq('id', id);
  }

  // ── Groups ────────────────────────────────────────────────

  async addGroupMember(chatId, userId, name) {
    await this.supabase.from('group_members').upsert({
      chat_id: String(chatId),
      user_id: String(userId),
      name,
    });
  }

  async getGroupMembers(chatId) {
    const { data } = await this.supabase
      .from('group_members')
      .select('*')
      .eq('chat_id', String(chatId));
    return data || [];
  }

  // ── Cleanup ───────────────────────────────────────────────

  close() {
    // Supabase client doesn't require explicit close
  }
}
