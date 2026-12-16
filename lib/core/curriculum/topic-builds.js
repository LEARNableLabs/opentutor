import { randomUUID } from 'node:crypto';
import { generatedTopicKey, decodeTopic } from '../generated-topics.js';
import { generateQuickStart, withTopicMeta } from '../quick-start.js';
import { CurriculumPipeline } from '../pipeline.js';
import { researchTopic, formatResearchContext, criticResearchReferences } from '../research.js';
import { withoutRuntimeFields } from '../progress.js';
import { KeyRequired } from '../llm-access.js';
import { RequestError } from '../errors.js';
import { topicSlug, topicSlugCandidates, matchesTopicName, matchesStoredTopicName, sameTopicName } from '../topic-slug.js';
import { learningEvent, recordLearningEvents } from '../learning-events.js';

const LEASE_MS = 300000; // outlasts a step: 270 s of model calls (#226), inside Vercel's 300 s
// #311: the plan step's research shares those 270 s with a model call of up to 240 s.
const researchAgain = async (topic, level) =>
  formatResearchContext(await researchTopic(topic, { level, deadline: 20000 }));
export const readTopicBuild = async (state, slug) => decodeTopic(await state.readKV(generatedTopicKey(slug)));
const nextVersion = (doc, updates) => ({ ...doc, ...updates, revision: doc.revision + 1, updatedAt: new Date().toISOString() });
export const buildSummary = (doc) => doc && ({ slug: doc.slug, status: doc.status, phase: doc.phase, lessonCount: doc.curriculum?.lessons?.length || 0, intro: doc.intro || '', approved: doc.approved ?? null, error: doc.error || null });

export async function activateTopic(state, slug) {
  let added = false;
  await state.updateProgress((p) => {
    if (!p.active_topics) p.active_topics = [];
    if (!p.active_topics.includes(slug)) {
      p.active_topics.push(slug);
      added = true;
    }
  });
  // #299: Concurrent adds share one event even if both read the old progress.
  if (added) await recordLearningEvents(state, learningEvent('topic_added', `topic_added:${slug}`, { topic: slug }));
}

export function normalizeTopicRequest(payload) {
  const { topic, level = 'intermediate', bySlug, goal, skip, length } = payload || {};
  if (typeof topic !== 'string' || !topic.trim() || topic.length > 300) throw new RequestError('A topic name of 1–300 characters is required.');
  // #319: the browser already has the storage key when selecting or retrying a saved course.
  const slug = bySlug === true ? topic : topicSlug(topic);
  if (bySlug === true) generatedTopicKey(slug);
  else if (!slug) throw new RequestError('Use letters or digits in the topic name.');
  if (!['beginner', 'intermediate', 'advanced'].includes(level)) throw new RequestError('Invalid level');
  // #596: optional curricular steering fields.
  const cleanOptional = (value, label) => {
    if (value == null || value === '') return undefined;
    if (typeof value !== 'string') throw new RequestError(`${label} must be text.`);
    const trimmed = value.trim();
    if (trimmed.length > 300) throw new RequestError(`${label} must be 300 characters or fewer.`);
    return trimmed || undefined;
  };
  const cleanGoal = cleanOptional(goal, 'Learning goal');
  const cleanSkip = cleanOptional(skip, 'Topics to skip');
  const cleanLength = length == null || length === '' ? undefined : String(length).trim();
  if (cleanLength && !['short', 'standard', 'comprehensive'].includes(cleanLength)) {
    throw new RequestError('Invalid course length');
  }
  const steering = {
    ...(cleanGoal && { goal: cleanGoal }),
    ...(cleanSkip && { skip: cleanSkip }),
    ...(cleanLength && cleanLength !== 'standard' && { length: cleanLength }),
  };
  return {
    topic: topic.trim(),
    level,
    slug,
    ...(Object.keys(steering).length && { steering }),
  };
}

export async function prepareTopicBuild(state, payload, { beforeBuild } = {}) {
  const { topic, level, slug, steering } = normalizeTopicRequest(payload);
  const bySlug = payload.bySlug === true;
  for (const candidate of bySlug ? [slug] : topicSlugCandidates(topic, slug)) {
    let doc = await readTopicBuild(state, candidate);
    if (!doc) {
      const existing = await state.readCurriculum(candidate);
      if (existing?.lessons?.length) {
        if (!bySlug && !matchesStoredTopicName(existing, topic, candidate)) {
          // Shipped titles may differ from their slugs. Legacy bot builds share this directory.
          if (!sameTopicName(topic, candidate) || Object.hasOwn(existing, 'preliminary')
            || await state.readDomainFile(candidate, 'plan.md') != null) continue;
        }
        await activateTopic(state, candidate);
        return { existing: { slug: candidate, status: 'existing', lessonCount: existing.lessons.length } };
      }
      if (bySlug) throw new RequestError('No course found for that slug.', 404);
      // A refusal here (#132) must leave nothing behind: no record, no queue entry.
      await beforeBuild?.();
      const fresh = { id: randomUUID(), revision: 0, seq: 0, slug: candidate, topic, level, ...(steering && { steering }), status: 'queued', phase: 'quick', iteration: 1, attempts: 0, lease: null, curriculum: null, files: {}, draft: {}, updatedAt: new Date().toISOString() };
      if (await state.compareAndSetTopic(candidate, null, fresh)) doc = fresh;
      else doc = await readTopicBuild(state, candidate);
    }
    // #319: a concurrent insert can win with a different topic under the same slug.
    if (!doc || (!bySlug && !matchesTopicName(doc.topic, topic, candidate))) continue;
    if (doc.status === 'failed') {
      await beforeBuild?.();
      const retry = nextVersion(doc, { status: 'queued', attempts: 0, error: null, lease: null, seq: doc.seq + 1 });
      if (await state.compareAndSetTopic(candidate, doc, retry)) doc = retry;
      else doc = await readTopicBuild(state, candidate);
      if (!doc || (!bySlug && !matchesTopicName(doc.topic, topic, candidate))) continue;
    }
    if (doc.curriculum) await activateTopic(state, candidate);
    return { doc };
  }
  throw new RequestError('That topic name conflicts with existing courses. Try a more specific name.', 409);
}

export class BuildBusyError extends Error {}

async function withDeadline(work, timeout) {
  let timer;
  try {
    return await Promise.race([work(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Build step timed out')), timeout); })]);
  } finally { clearTimeout(timer); }
}

// #596: Freeze only completed or in-flight starter lessons when `lockedDays` is supplied,
// allowing the full Critic-reviewed build to improve unstarted starter lessons.
export function preserveStarterLessons(starter, full, { lockedDays } = {}) {
  const starterLessons = Array.isArray(starter?.lessons) ? starter.lessons : [];
  const dayOf = (l, i) => l.day || l.lesson || i + 1;
  const isFrozen = (l, i) => !(lockedDays instanceof Set) || lockedDays.has(dayOf(l, i)) || l.status === 'completed';
  // #613: a frozen lesson keeps its number, since completions and an in-flight lesson are
  // saved by number. The full build's new lessons fill the numbers around them, in order.
  const frozen = new Map(starterLessons.flatMap((l, i) => isFrozen(l, i) ? [[dayOf(l, i), l]] : []));
  const key = (l) => String(l?.title || '').toLowerCase().trim();
  // Only a full-build lesson replacing a frozen one is dropped; two of its own may share a title.
  const frozenTitles = new Set([...frozen.values()].map(key));
  const fill = (full.lessons || []).filter((l) => !frozenTitles.has(key(l)));
  // A full build too short to reach a frozen lesson's number borrows the starter's unstarted
  // lessons, those the full build doesn't repeat first. Every one is kept for that, so a
  // starter numbered 1..n always fills the gaps and no frozen lesson is renumbered.
  const fillTitles = new Set(fill.map(key));
  const unstarted = starterLessons.filter((l, i) => !isFrozen(l, i));
  const spare = [...unstarted.filter((l) => !fillTitles.has(key(l))), ...unstarted.filter((l) => fillTitles.has(key(l)))];
  const lessons = [];
  const last = Math.max(0, ...frozen.keys());
  for (let day = 1; day <= last || fill.length; day++) {
    const lesson = frozen.get(day) ?? fill.shift() ?? (day < last ? spare.shift() : undefined);
    // Nothing for a number below a frozen lesson only when the starter's own numbering had a gap there: keep it.
    if (lesson) lessons.push({ ...lesson, day, lesson: day });
  }
  // #251: the full build's valid level and prerequisites win, else the quick build's stay; invalid ones never publish.
  return withoutRuntimeFields({ ...withTopicMeta(full, starter), lessons });
}

async function readLockedStarterDays(state, slug) {
  const locked = new Set();
  try {
    const progress = await state.readProgress?.();
    for (const entry of progress?.history || []) {
      const day = entry?.day ?? entry?.lesson;
      if (entry?.topic === slug && Number.isInteger(day)) locked.add(day);
    }
  } catch { /* ignore */ }
  try {
    const current = await state.readCurriculum?.(slug);
    for (const [i, lesson] of (current?.lessons || []).entries()) {
      if (lesson?.status === 'completed') locked.add(lesson.day || lesson.lesson || i + 1);
    }
  } catch { /* ignore */ }
  try {
    const raw = await state.readKV?.(`web_lesson:${slug}`);
    const active = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (active?.plan && Number.isInteger(active.lessonDay)) locked.add(active.lessonDay);
  } catch { /* ignore */ }
  return locked;
}

/** One bounded, checkpointed step. All model writes are staged in memory, then
 * content and checkpoint are published together by a fenced compare-and-set. */
export async function runTopicBuildStep({ state, adapter, getAdapter, skills, slug, id, seq, quickStart = generateQuickStart, research = researchAgain, verifyUrls, now = Date.now }) {
  let doc = await readTopicBuild(state, slug);
  if (!doc || doc.id !== id) return null;
  if (doc.seq !== seq || ['ready', 'failed'].includes(doc.status)) return doc;
  if (doc.lease?.until > now()) throw new BuildBusyError('Build step already running');
  if (doc.attempts >= 3) {
    const failed = nextVersion(doc, { status: 'failed', lease: null, error: 'The curriculum build could not finish. Retry to continue from the last saved step.' });
    await state.compareAndSetTopic(slug, doc, failed);
    return readTopicBuild(state, slug);
  }
  const claimed = nextVersion(doc, { status: 'building', attempts: doc.attempts + 1, lease: { token: randomUUID(), until: now() + LEASE_MS } });
  if (!await state.compareAndSetTopic(slug, doc, claimed)) throw new BuildBusyError('Build step already claimed');
  doc = claimed;
  try {
    // #312 and #301: older checkpoints may be waiting for review without both checks.
    const needsVerification = doc.phase === 'verify' || (doc.phase === 'critique' && (!doc.draft.deadUrls || !doc.draft.missingCitations));
    if (!needsVerification) adapter ||= await getAdapter?.(doc.phase);
    const result = await withDeadline(async () => {
      const next = structuredClone(doc);
      const stagedFiles = { ...doc.files, ...doc.draft.files };
      // Existing pipeline steps can write freely into a private staging area.
      const staged = { writeCurriculum() {}, writeDomainFile(_slug, filename, content) { stagedFiles[filename] = content; } };
      const pipeline = new CurriculumPipeline({ adapter, skills, state: staged });
      const lockedDays = await readLockedStarterDays(state, slug);
      const lockedLessons = (doc.curriculum?.lessons || []).filter((l, i) => lockedDays.has(l.day || l.lesson || i + 1) || l.status === 'completed');
      const ctx = { topic: doc.topic, slug, studentLevel: doc.level, steering: doc.steering || null, researchContext: doc.researchContext || '', plan: doc.draft.plan, critique: doc.draft.critique, parsed: doc.draft.parsed, deadUrls: doc.draft.deadUrls, fixedLessons: lockedLessons.length };
      ctx.missingCitations = doc.draft.missingCitations;
      if (doc.phase === 'quick') {
        const quick = await quickStart({ adapter, skills, topic: doc.topic, slug, level: doc.level, steering: doc.steering });
        next.curriculum = quick.curriculum; next.intro = quick.intro;
        next.researchContext = quick.researchContext;
        next.files = { 'research.md': quick.researchContext };
        next.phase = 'plan';
      } else if (doc.phase === 'plan') {
        if (pipeline._reviseResearch(ctx)) {
          next.researchContext = next.files['research.md'] = ctx.researchContext;
        } else if (!ctx.researchContext) {
          // #311: quick start can come back with no sources, and this path never runs
          // pipeline.run(), so without this the whole build is made from nothing.
          ctx.researchContext = await research(doc.topic, doc.level).catch(() => '');
          if (ctx.researchContext) {
            next.researchContext = ctx.researchContext;
            // In files too: starter lessons read research.md before the build publishes.
            next.files['research.md'] = stagedFiles['research.md'] = ctx.researchContext;
          }
        }
        next.draft.plan = await pipeline._plan(ctx);
        if (lockedLessons.length) {
          next.draft.plan += `\n\nKeep these completed or in-flight starter lessons unchanged as the curriculum prefix:\n${JSON.stringify(lockedLessons)}`;
        }
        next.phase = 'build';
      } else if (doc.phase === 'build') {
        next.draft.parsed = await pipeline._build(ctx);
        next.draft.parsed.curriculum = preserveStarterLessons(doc.curriculum, next.draft.parsed.curriculum, { lockedDays });
        next.phase = 'verify';
      } else if (needsVerification) {
        // #312: checkpoint the bounded network work before starting the Critic's model call.
        ctx.checkedUrls = new Set(doc.draft.checkedUrls);
        ctx.citationChecks = new Map(doc.draft.citationChecks);
        await pipeline._verify(ctx, verifyUrls, true);
        next.draft.deadUrls = ctx.deadUrls;
        next.draft.checkedUrls = [...ctx.checkedUrls];
        next.draft.citationChecks = [...ctx.citationChecks];
        next.draft.missingCitations = ctx.missingCitations;
        next.phase = 'critique';
      } else if (doc.phase === 'critique') {
        const verdict = await pipeline._critique(ctx, criticResearchReferences(ctx.researchContext));
        if (verdict.status === 'APPROVED' || doc.iteration >= 3) {
          next.curriculum = { ...doc.draft.parsed.curriculum, preliminary: false };
          next.files = stagedFiles; next.approved = verdict.status === 'APPROVED';
          next.status = 'ready'; next.phase = 'ready'; next.draft = {};
        } else {
          next.draft.critique = verdict.critique; next.iteration++; next.phase = 'plan';
        }
      } else throw new Error('Unknown build phase');
      if (next.status !== 'ready') { next.status = 'queued'; next.draft.files = stagedFiles; }
      next.lease = null; next.error = null; next.attempts = 0; next.seq++;
      return nextVersion(doc, next);
    }, doc.phase === 'quick' ? 45000 : 270000);
    if (!await state.compareAndSetTopic(slug, doc, result)) return readTopicBuild(state, slug);
    return result;
  } catch (err) {
    console.error(`[topic-build] ${doc.id} ${doc.phase}: ${err.message}`);
    // No key, or the student's key was refused: retrying cannot fix that (#132).
    const refused = err instanceof KeyRequired;
    const status = refused || doc.attempts >= 3 ? 'failed' : 'queued';
    // A failed build doesn't retry on its own (#226): it waits for the student's Retry.
    const error = refused ? err.message
      : status === 'failed' ? 'The curriculum build failed three times. Retry to try again.'
        : 'The curriculum build hit a problem and will retry.';
    const failed = nextVersion(doc, { lease: null, status, error });
    await state.compareAndSetTopic(slug, doc, failed);
    if (refused) return readTopicBuild(state, slug);
    throw err;
  }
}

export async function listTopicBuilds(state) {
  const docs = await Promise.all((await state.listGeneratedTopics()).map((slug) => readTopicBuild(state, slug)));
  return docs.filter(Boolean).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(buildSummary);
}
