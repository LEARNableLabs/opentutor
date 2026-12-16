/**
 * SQLite-backed state store — same interface as TutorState (file-based).
 * Durable, transactional, supports concurrent reads.
 *
 * Domain files (curriculum.json, concept-map.md, etc.) are still read from
 * disk — they're large markdown/JSON assets that belong in the repo.
 * SQLite stores runtime state: progress, sessions, jobs, student data.
 */

import fs from 'fs';
import { GENERATED_PREFIX, generatedTopicKey, decodeTopic } from '../generated-topics.js';
import path from 'path';
import { openDatabaseFromEnv } from '../db.js';
import { modelCallCutoff } from '../model-calls.js';
import { accountGeneration, accountKey, decodeAccount } from '../accounts.js';
import { completionsFile, readCompletions, mergeCompletions, overlayProgress, curriculumRevision, revisionOf, FIRST_REVISION, recordCompletion, readCurriculumWithProgress, withoutRuntimeFields, domainFilePath, seedFromTemplate, workspaceDir, assertUserId, assertKvPrefix, topicProgress } from '../progress.js';
import { courseDiscovery, readCourseConceptMap } from '../course-discovery.js';

export class TutorStore {
  /**
   * @param {string} rootDir
   * @param {object} [options]
   * @param {string} [options.userId] - Scope every read and write to one student
   *   (#80). State lives in two places, so both are scoped: the `kv` rows carry
   *   the id, and the workspace directory (completions, domain files) hangs off
   *   a per-student path. Omitted, the layout is the original single-user one.
   */
  constructor(rootDir, { userId = null, generation, db = null, domains = path.join(rootDir, 'skills', 'tutor', 'domains'), sharedDomains = false } = {}) {
    this.root = rootDir;
    // Canonicalise once, here. Every store then derives its key and its paths
    // from the same string — the review found blank, falsy, numeric and
    // differently-cased ids each landing somewhere different otherwise.
    this.userId = userId == null ? null : assertUserId(userId);
    this.paths = { domains };
    this.sharedDomains = sharedDomains;

    const dataDir = process.env.OPENTUTOR_DATA_DIR || rootDir;
    this.dataDir = dataDir;

    // '' rather than null: it is a PRIMARY KEY column, and NULL never equals
    // NULL. `??`, not `||` — the id '0' is real and must not collapse to ''.
    this._uid = this.userId ?? '';
    this.generation = generation;

    // Domain files still use workspace for portability
    fs.mkdirSync(path.join(this._workspace(), 'tutor'), { recursive: true });

    this.db = db || openDatabaseFromEnv(rootDir);
    this._ownsDB = !db;
    if (this._ownsDB) this.pruneModelCalls(modelCallCutoff());

    // Prepared statements
    this._stmts = {
      getKV: this.db.prepare('SELECT value FROM kv WHERE user_id = ? AND key = ?'),
      setKV: this.db.prepare('INSERT OR REPLACE INTO kv (user_id, key, value) VALUES (?, ?, ?)'),
      delKV: this.db.prepare('DELETE FROM kv WHERE user_id = ? AND key = ?'),
      getSession: this.db.prepare('SELECT role, content FROM sessions WHERE chat_id = ? ORDER BY id DESC LIMIT ?'),
      appendSession: this.db.prepare('INSERT INTO sessions (chat_id, role, content) VALUES (?, ?, ?)'),
      clearSession: this.db.prepare('DELETE FROM sessions WHERE chat_id = ?'),
      appendMemory: this.db.prepare('INSERT INTO memory (user_id, date, time, entry) VALUES (?, ?, ?, ?)'),
      getMemory: this.db.prepare('SELECT date, time, entry FROM memory WHERE user_id = ? AND date >= ? ORDER BY id'),
      enqueueJob: this.db.prepare('INSERT INTO jobs (type, payload) VALUES (?, ?)'),
      getPendingJobs: this.db.prepare("SELECT * FROM jobs WHERE status IN ('pending', 'running') ORDER BY id"),
      startJob: this.db.prepare("UPDATE jobs SET status = 'running', started_at = datetime('now') WHERE id = ?"),
      completeJob: this.db.prepare("UPDATE jobs SET status = 'completed', completed_at = datetime('now') WHERE id = ?"),
      failJob: this.db.prepare("UPDATE jobs SET status = 'failed', completed_at = datetime('now'), error = ? WHERE id = ?"),
      addGroupMember: this.db.prepare('INSERT OR REPLACE INTO group_members (chat_id, user_id, name) VALUES (?, ?, ?)'),
      getGroupMembers: this.db.prepare('SELECT * FROM group_members WHERE chat_id = ?'),
    };
  }

  recordModelCall(row) {
    this.db.prepare(`INSERT INTO model_calls (called_at, user_id, purpose, backend, model,
      input_tokens, output_tokens, payer, trial, error) VALUES (@called_at, @user_id, @purpose,
      @backend, @model, @input_tokens, @output_tokens, @payer, @trial, @error)`)
      .run({ ...row, user_id: this._uid, trial: Number(row.trial) });
  }

  pruneModelCalls(before) {
    this.db.prepare('DELETE FROM model_calls WHERE called_at < ?').run(before);
  }

  readModelCalls(since) {
    this.pruneModelCalls(since);
    return this.db.prepare(`SELECT called_at, purpose, model, input_tokens, output_tokens, payer, trial, error
      FROM model_calls WHERE called_at >= ? ORDER BY called_at, id`).all(since);
  }

  _withAccountWrite(write, onStale) {
    if (this.generation === undefined) return write();
    // Keep the check and the mutation under the same write lock, including
    // file writes. Decommissioning claims the tombstone through this database.
    return this.db.transaction(() => {
      const account = decodeAccount(this._stmts.getKV.get('', accountKey(this._uid))?.value);
      if (account?.id !== this._uid || account.status !== 'active' || accountGeneration(account) !== this.generation) {
        if (onStale !== undefined) return onStale;
        throw new Error('Account workspace changed.');
      }
      return write();
    }).immediate();
  }

  recordLearningEvents(rows) {
    return this._withAccountWrite(() => {
      const insert = this.db.prepare(`INSERT INTO learning_events (user_id, id, occurred_at, event, data)
        SELECT @user_id, @id, @occurred_at, @event, @data
        WHERE @scoped OR NOT EXISTS (SELECT 1 FROM kv WHERE user_id = '' AND key = @disabled)
        ON CONFLICT (user_id, id) DO NOTHING`);
      return this.db.transaction(() => rows.map((row) => insert.run({
        ...row, user_id: this._uid, data: JSON.stringify(row.data), scoped: Number(this.generation !== undefined),
        disabled: `learning_events_disabled:${this._uid}`,
      }).changes === 1))().some(Boolean);
    }, false);
  }

  readLearningEvents(since = '', { includeId = false } = {}) {
    const fields = includeId ? 'id, occurred_at, event, data' : 'occurred_at, event, data';
    return this.db.prepare(`SELECT ${fields} FROM learning_events WHERE user_id = ? AND occurred_at >= ? ORDER BY occurred_at, id`)
      .all(this._uid, since).map((row) => ({ ...row, data: JSON.parse(row.data) }));
  }

  readLearningEventsForReport() {
    if (this.userId != null) throw new Error('Learning report requires the root store');
    return this.db.prepare('SELECT user_id, occurred_at, event, data FROM learning_events ORDER BY occurred_at, user_id, id')
      .all().map((row) => ({ ...row, data: JSON.parse(row.data) }));
  }

  insertParentObserver({ id, name, email }) {
    this.db.prepare('INSERT INTO parent_observers (id, name, email) VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING')
      .run(id, name, email);
  }

  readParentObserver(id) {
    return this.db.prepare('SELECT id, name, email FROM parent_observers WHERE id = ?').get(id) ?? null;
  }

  createParentInvite({ id, studentId, generation, digest, expiresAt }) {
    this.db.prepare('INSERT INTO parent_links (id, student_id, student_generation, code_hash, expires_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, studentId, generation, digest, expiresAt);
  }

  claimParentInvite(digest, observerId) {
    try {
      return this.db.prepare(`UPDATE parent_links SET observer_id = ?
        WHERE code_hash = ? AND observer_id IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`)
        .run(observerId, digest).changes === 1;
    } catch (error) {
      if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return false;
      throw error;
    }
  }

  readParentLinks({ studentId = null, generation = null, observerId = null }) {
    if (observerId) {
      return this.db.prepare(`SELECT id, student_id, student_generation FROM parent_links
        WHERE observer_id = ? ORDER BY id`).all(observerId);
    }
    return this.db.prepare(`SELECT id, observer_id, expires_at FROM parent_links
      WHERE student_id = ? AND student_generation = ? ORDER BY id`).all(studentId, generation);
  }

  removeParentLink(id, { studentId, generation, observerId }) {
    if (observerId) return this.db.prepare('DELETE FROM parent_links WHERE id = ? AND observer_id = ?').run(id, observerId).changes === 1;
    return this.db.prepare('DELETE FROM parent_links WHERE id = ? AND student_id = ? AND student_generation = ?')
      .run(id, studentId, generation).changes === 1;
  }

  countCompletedLessons(since) {
    const studentsDir = path.join(workspaceDir(this.dataDir), 'students');
    const ids = fs.existsSync(studentsDir)
      ? fs.readdirSync(studentsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(entry.name))
        .map((entry) => entry.name)
      : [];
    let count = 0;
    for (const id of [null, ...ids]) {
      const topics = readCompletions(completionsFile(workspaceDir(this.dataDir, id)));
      for (const topic of Object.values(topics)) {
        count += Object.values(topic || {}).filter((lesson) => lesson?.date >= since).length;
      }
    }
    return count;
  }

  // ── Key/value (lesson state for the web + webhook routes) ─

  // An object is stored as writeKV stores it (#211).
  insertKV(key, value) {
    return this._withAccountWrite(() => {
      this.db.prepare('INSERT OR IGNORE INTO kv (user_id,key,value) VALUES (?,?,?)')
        .run(this._uid, key, typeof value === 'object' && value !== null ? JSON.stringify(value) : value);
    });
  }
  listKV(prefix) { return this.db.prepare('SELECT key,value FROM kv WHERE user_id=? AND key LIKE ?').all(this._uid,prefix+'%'); }
  // Keys under `prefix` that sort before `prefix + bound`: a bounded delete that needs no
  // listing first. assertKvPrefix refuses a prefix that could reach every row.
  deleteKVBefore(prefix, bound) {
    return this._withAccountWrite(() => {
      this.db.prepare('DELETE FROM kv WHERE user_id=? AND key LIKE ? AND key < ?')
        .run(this._uid, assertKvPrefix(prefix)+'%', prefix+String(bound));
    });
  }

  readKV(key) {
    return this._stmts.getKV.get(this._uid, key)?.value ?? null;
  }

  writeKV(key, value) {
    return this._withAccountWrite(() => {
      this._stmts.setKV.run(this._uid, key, typeof value === 'object' && value !== null ? JSON.stringify(value) : value);
    });
  }

  writeActiveAccountKey(sealed) {
    return this._withAccountWrite(() => {
      // #240: the tombstone and this conditional write serialize in the database.
      return this.db.prepare(`INSERT INTO kv (user_id, key, value)
        SELECT ?, 'openrouter_key', ?
        WHERE EXISTS (SELECT 1 FROM kv WHERE user_id = '' AND key = ? AND json_extract(value, '$.status') = 'active')
        ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value`)
        .run(this._uid, sealed, accountKey(this._uid)).changes === 1;
    });
  }

  deleteKV(key) {
    return this._withAccountWrite(() => {
      this._stmts.delKV.run(this._uid, key);
    });
  }

  compareAndSetKV(key, expected, value) {
    return this._withAccountWrite(() => {
      if (expected == null) {
        return this.db.prepare('INSERT OR IGNORE INTO kv (user_id, key, value) VALUES (?, ?, ?)')
          .run(this._uid, key, value).changes === 1;
      }
      return this.db.prepare('UPDATE kv SET value = ? WHERE user_id = ? AND key = ? AND value = ?')
        .run(value, this._uid, key, expected).changes === 1;
    });
  }

  compareAndSetLesson(key, version, next) {
    return this._withAccountWrite(() => {
      // Undefined expects no row. Null expects a legacy row without a version.
      if (version === undefined) {
        return this.db.prepare('INSERT OR IGNORE INTO kv (user_id, key, value) VALUES (?, ?, ?)')
          .run(this._uid, key, JSON.stringify(next)).changes === 1;
      }
      // #296: a damaged row has no version. Guard json_extract so Start can still replace it atomically.
      return this.db.prepare(`UPDATE kv SET value = ? WHERE user_id = ? AND key = ?
        AND (CASE WHEN json_valid(value) THEN json_extract(value, '$.turnVersion') END) IS ?`)
        .run(JSON.stringify(next), this._uid, key, version).changes === 1;
    });
  }

  compareAndSetTopic(slug, expected, next) {
    return this._withAccountWrite(() => {
      const key = generatedTopicKey(slug);
      if (!expected) {
        return this.db.prepare('INSERT OR IGNORE INTO kv (user_id, key, value) VALUES (?, ?, ?)')
          .run(this._uid, key, JSON.stringify(next)).changes === 1;
      }
      return this.db.prepare("UPDATE kv SET value = ? WHERE user_id = ? AND key = ? AND json_extract(value, '$.id') = ? AND json_extract(value, '$.revision') = ?")
        .run(JSON.stringify(next), this._uid, key, expected.id, expected.revision).changes === 1;
    });
  }

  listGeneratedTopics() {
    return this.db.prepare('SELECT key FROM kv WHERE user_id = ? AND key LIKE ?').all(this._uid, GENERATED_PREFIX + '%')
      .map(({ key }) => key.slice(GENERATED_PREFIX.length));
  }

  // ── Progress ──────────────────────────────────────────────

  readProgress() {
    const row = this._stmts.getKV.get(this._uid, 'progress');
    if (row) return JSON.parse(row.value);
    const seeded = seedFromTemplate(this._workspace(), path.join('tutor', 'progress.json'), 'progress.json');
    try { return JSON.parse(fs.readFileSync(seeded, 'utf-8')); }
    catch { return { active_topics: [], schedule: {}, history: [], onboarding: null }; }
  }

  writeProgress(data) {
    return this._withAccountWrite(() => {
      this._stmts.setKV.run(this._uid, 'progress', JSON.stringify(data));
    });
  }

  updateProgress(fn) {
    // A bot and a web server can share this database from separate processes.
    return this.db.transaction(() => {
      const data = this.readProgress();
      fn(data);
      this.writeProgress(data);
      return data;
    }).immediate();
  }

  // ── User profile ──────────────────────────────────────────

  readUser() {
    const row = this._stmts.getKV.get(this._uid, 'user_profile');
    if (row) return row.value;
    const seeded = seedFromTemplate(this._workspace(), 'USER.md', 'USER.md');
    try { return fs.readFileSync(seeded, 'utf-8'); }
    catch { return ''; }
  }

  writeUser(content, { ifCurrent } = {}) {
    return this._withAccountWrite(() => {
      if (ifCurrent !== undefined) {
        this.db.prepare("UPDATE kv SET value = ? WHERE user_id = ? AND key = 'user_profile' AND value = ?")
          .run(content, this._uid, ifCurrent);
        return;
      }
      this._stmts.setKV.run(this._uid, 'user_profile', content);
    });
  }

  // ── Curriculum (read from disk, runtime state in SQLite) ──

  readCurriculum(topicSlug, options) {
    const generated = decodeTopic(this.readKV(generatedTopicKey(topicSlug)));
    if (generated?.curriculum) {
      return overlayProgress(structuredClone(generated.curriculum), topicSlug, readCompletions(completionsFile(this._workspace())));
    }
    return readCurriculumWithProgress(this.paths.domains, this._workspace(), topicSlug, {
      ...options, ignoreContentProgress: this.sharedDomains && this.userId != null,
    });
  }

  writeCurriculum(topicSlug, data) {
    const dir = path.join(this.paths.domains, topicSlug);
    fs.mkdirSync(dir, { recursive: true });
    const p = path.join(dir, 'curriculum.json');
    const tmp = p + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(withoutRuntimeFields(data), null, 2) + '\n');
    fs.renameSync(tmp, p);
  }

  getNextLesson(topicSlug) {
    const curriculum = this.readCurriculum(topicSlug);
    if (!curriculum) return null;
    return curriculum.lessons.find((l) => l.status === 'pending') || null;
  }

  /** A store scoped to one student, for admin routes acting on their behalf (#80). */
  forStudent(userId, generation) {
    return new this.constructor(this.root, { userId, generation, db: this.db, domains: this.paths.domains, sharedDomains: this.sharedDomains });
  }

  importBotLessonState(marker, { progress, profile, completions, files }) {
    // #295: Serialize migration across processes. Files are replayable if SQLite rolls back.
    this.db.transaction(() => {
      if (this.readKV(marker) != null) return;
      if (profile != null) this.insertKV('user_profile', profile);
      if (progress != null) this.insertKV('progress', progress);
      mergeCompletions(completionsFile(this._workspace()), completions);
      for (const { slug, filename, content } of files) {
        if (this.readDomainFile(slug, filename) == null) this.writeDomainFile(slug, filename, content);
      }
      this.insertKV(marker, '1');
    }).immediate();
  }

  finishAccountWipe(id, pending, complete) {
    const key = accountKey(id);
    return this.db.transaction(() => {
      if (this.readKV(key) !== pending) return false;
      this.deleteKV(`student_credential:${id}`);
      this.deleteKV(`push_sub:${id}`); // the review-reminder row (#593)
      const student = this.forStudent(id);
      student.deleteAllStudentState();
      // File removal can be replayed if a crash rolls back the database.
      fs.rmSync(student._workspace(), { recursive: true, force: true });
      this.writeKV(key, complete);
      return true;
    }).immediate();
  }

  deleteAllStudentState() {
    if (this.userId == null) throw new Error('Refusing to delete unnamed instance');
    this.db.transaction(() => {
      // #299: Requests already authenticated when deletion began must not bring events back.
      this.db.prepare("INSERT OR IGNORE INTO kv (user_id, key, value) VALUES ('', ?, '1')")
        .run(`learning_events_disabled:${this._uid}`);
      this.db.prepare('DELETE FROM learning_events WHERE user_id = ?').run(this._uid);
      this.db.prepare('DELETE FROM kv WHERE user_id = ?').run(this._uid);
      this.db.prepare('DELETE FROM memory WHERE user_id = ?').run(this._uid);
    })();
  }

  _workspace() {
    return workspaceDir(this.dataDir, this.userId);
  }

  readCompletions() {
    return readCompletions(completionsFile(this._workspace()));
  }

  // #336: the revision the lesson was taught from; without one, the course's current revision.
  markLessonComplete(topicSlug, day, engagement = 'delivered', { revision } = {}) {
    revision = revision == null ? curriculumRevision(this.readCurriculum(topicSlug)) : revisionOf(revision);
    return this._withAccountWrite(() => {
      recordCompletion(completionsFile(this._workspace()), topicSlug, day, engagement, revision);

      this.updateProgress((p) => {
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
    });
  }

  // ── Domain files (always disk) ────────────────────────────

  readDomainFile(topicSlug, filename) {
    if (!['learning.md', 'practice-feedback.md'].includes(filename)) {
      const generated = decodeTopic(this.readKV(generatedTopicKey(topicSlug)));
      if (generated?.files?.[filename]) return generated.files[filename];
    }
    try { return fs.readFileSync(domainFilePath(this.paths.domains, this._workspace(), topicSlug, filename), 'utf-8'); }
    catch (err) { if (err.code === 'ENOENT') return null; throw err; } // unreadable is not missing
  }

  writeDomainFile(topicSlug, filename, content) {
    return this._withAccountWrite(() => {
      const p = domainFilePath(this.paths.domains, this._workspace(), topicSlug, filename);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      const tmp = p + '.tmp';
      fs.writeFileSync(tmp, content);
      fs.renameSync(tmp, p);
    });
  }

  // ── Sessions (SQLite) ─────────────────────────────────────

  appendMessage(chatId, role, content) {
    this._stmts.appendSession.run(chatId, role, content);
  }

  getRecentHistory(chatId, limit = 20) {
    const rows = this._stmts.getSession.all(chatId, limit);
    return rows.reverse().map(({ role, content }) => ({ role, content }));
  }

  clearSession(chatId) {
    this._stmts.clearSession.run(chatId);
  }

  // ── Memory (SQLite) ───────────────────────────────────────

  appendMemory(entry) {
    return this._withAccountWrite(() => {
      const date = new Date().toISOString().split('T')[0];
      const time = new Date().toLocaleTimeString('en-US', { hour12: false });
      this._stmts.appendMemory.run(this._uid, date, time, entry);
    });
  }

  readRecentMemory(days = 2) {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    const cutoffDate = cutoff.toISOString().split('T')[0];
    const rows = this._stmts.getMemory.all(this._uid, cutoffDate);
    if (!rows.length) return '';
    return rows.map((r) => `### ${r.time}\n${r.entry}`).join('\n\n');
  }

  // ── Topics ────────────────────────────────────────────────

  listTopics() {
    let shipped = [];
    try {
      shipped = fs.readdirSync(this.paths.domains).filter((d) => fs.existsSync(path.join(this.paths.domains, d, 'curriculum.json')));
    } catch { /* no shipped domains */ }
    return [...new Set([...shipped, ...this.listGeneratedTopics().filter((slug) => this.readCurriculum(slug)?.lessons?.length)])];
  }

  getTopicProgress(topicSlug, { discovery = false } = {}) {
    const curriculum = this.readCurriculum(topicSlug);
    if (!curriculum) return null;
    const progress = topicProgress(curriculum);
    if (discovery) {
      const entry = decodeTopic(this.readKV(generatedTopicKey(topicSlug)));
      const map = entry?.curriculum ? entry.files?.['concept-map.md'] : readCourseConceptMap(this.paths.domains, topicSlug);
      Object.assign(progress, courseDiscovery(topicSlug, curriculum, map));
    }
    return progress;
  }

  // ── Job queue ─────────────────────────────────────────────

  enqueueJob(type, payload) {
    const info = this._stmts.enqueueJob.run(type, JSON.stringify(payload));
    return info.lastInsertRowid;
  }

  getPendingJobs() {
    return this._stmts.getPendingJobs.all().map((r) => ({
      ...r,
      payload: JSON.parse(r.payload),
    }));
  }

  startJob(id) {
    this._stmts.startJob.run(id);
  }

  completeJob(id) {
    this._stmts.completeJob.run(id);
  }

  failJob(id, error) {
    this._stmts.failJob.run(typeof error === 'string' ? error : error?.message || 'unknown', id);
  }

  // ── Groups ────────────────────────────────────────────────

  addGroupMember(chatId, userId, name) {
    this._stmts.addGroupMember.run(chatId, userId, name);
  }

  getGroupMembers(chatId) {
    return this._stmts.getGroupMembers.all(chatId);
  }

  // ── Cleanup ───────────────────────────────────────────────

  close() {
    if (this._ownsDB) this.db.close();
  }
}
