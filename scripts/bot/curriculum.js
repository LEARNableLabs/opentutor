/**
 * Curriculum generation — quick-start + background enrichment:
 *   Phase A (~10-30s): Wikipedia + parallel research → taster lesson + roadmap + 5-lesson quick curriculum
 *   Phase B (background): full research → Claude synthesizes 20-30 lesson curriculum, preserving completed lessons
 *
 * See docs/curriculum-generation.md for the full workflow.
 */

import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { generate } from './claude.js';
import { generateQuickStart } from '../../lib/core/quick-start.js';
import { PATHS } from './config.js';
import { updateProgress, writeCurriculum, writeDomainFile, readDomainFile, appendMemory, readUser, coreState } from './state.js';
import { researchTopic, formatResearchContext, verifyUrls } from '../../lib/core/research.js';
import { CurriculumPipeline } from '../../lib/core/pipeline.js';
import { parseFirstJson } from '../../lib/core/json.js';
import { createPipelineAdapterFromEnv } from '../../lib/adapters/index.js';
import { TutorStore } from '../../lib/core/store.js';
import { topicSlugCandidates, matchesTopicName, mainTopicTitle, sameTopicName } from '../../lib/core/topic-slug.js';
import { RequestError } from '../../lib/core/errors.js';
import { log } from './logger.js';

let _store;
const pendingBuilds = new Map();
function getStore() {
  if (!_store) {
    try { _store = new TutorStore(PATHS.root); } catch { return null; }
  }
  return _store;
}

/**
 * Phase A — quick start: research + taster + preliminary curriculum (~10-30s).
 * Returns taster message and roadmap immediately. Writes a 5-lesson quick
 * curriculum so /next works right away. Kicks off full enrichment in background.
 */
export async function generateAndRegisterTopic(topic, skills, chatId, channel, level) {
  const candidates = topicSlugCandidates(topic);
  if (!candidates.length) throw new RequestError('Use letters or digits in the topic name.');
  // #319: older Telegram courses with no ASCII letters or digits used a different hash.
  if (!/[a-z0-9]/.test(topic.toLowerCase())) {
    const oldSlug = `topic-${createHash('sha256').update(topic).digest('hex').slice(0, 12)}`;
    if (readExistingCurriculum(oldSlug)?.lessons?.length) candidates.unshift(oldSlug);
  }
  for (const slug of candidates) {
    const existing = readExistingCurriculum(slug);
    if (existing?.lessons?.length) {
      if (typeof existing.topic === 'string' && !matchesTopicName(existing.topic, topic, slug)
        && !matchesTopicName(mainTopicTitle(existing.topic), topic, slug)) {
        // Shipped slugs can be shorter than their titles. Bot builds carry a
        // preliminary flag, and older pipeline output can have a saved plan.
        if (!sameTopicName(topic, slug) || Object.hasOwn(existing, 'preliminary')
          || readDomainFile(slug, 'plan.md') != null) continue;
      }
      // Asking for a course makes it the one /next teaches (#316).
      registerTopic(slug, { front: true });
      refreshResearchIfStale(slug, topic).catch((err) => {
        log.error({ err, slug }, 'research refresh failed');
      });
      return { slug, intro: null };
    }
    // #319: another request can claim the slug while the quick curriculum is being generated.
    const pending = pendingBuilds.get(slug);
    if (pending) {
      if (matchesTopicName(pending.topic, topic, slug)) return pending.build;
      continue;
    }
    const build = buildStarterTopic(topic, slug, skills, chatId, channel, level);
    pendingBuilds.set(slug, { topic, build });
    try { return await build; }
    finally { pendingBuilds.delete(slug); }
  }
  throw new RequestError('That topic name conflicts with existing courses. Try a more specific name.', 409);
}

async function buildStarterTopic(topic, slug, skills, chatId, channel, level) {
  const studentLevel = level || detectLevel() || 'intermediate';
  fs.mkdirSync(path.join(PATHS.domains, slug), { recursive: true });

  const quick = await generateQuickStart({
    adapter: { generate }, skills, topic, slug, level: studentLevel, format: 'telegram',
  });
  writeCurriculum(slug, quick.curriculum);
  if (quick.researchContext) writeDomainFile(slug, 'research.md', quick.researchContext);
  registerTopic(slug);
  appendMemory(`Topic registered: ${topic} (${slug}) — starter lessons available`);
  const intro = quick.intro;

  // Kick off Phase B in the background (non-blocking)
  buildCurriculumPipeline(topic, slug, studentLevel, skills, chatId, channel).catch((err) => {
    log.error({ err, topic, slug }, 'pipeline: background build failed');
  });

  return { slug, intro };
}

/**
 * Phase B — delegates to lib/core CurriculumPipeline.
 * Runs in the background after Phase A returns.
 * Handles Telegram-specific concerns (notifications) around the core pipeline.
 */
async function buildCurriculumPipeline(topic, slug, studentLevel, skills, chatId, channel, { store = getStore(), id: jobId = null } = {}) {
  log.info({ topic, slug }, 'pipeline: starting');

  // Reuse the existing row on restart so a crash never creates another copy of the job (#324).
  if (store) {
    try {
      jobId ??= store.enqueueJob('pipeline', { topic, slug, level: studentLevel });
      store.startJob(jobId);
    } catch (err) {
      log.warn({ err }, 'pipeline: job tracking failed, continuing without');
    }
  }

  try {

  // Run research (or re-read existing)
  let research = null;
  let researchContext = readDomainFile(slug, 'research.md') || '';
  if (!researchContext.trim()) {
    research = await researchTopic(topic, { level: studentLevel });
    researchContext = formatResearchContext(research);
    if (researchContext.trim()) {
      writeDomainFile(slug, 'research.md', [
        `# Research: ${topic}`,
        `Generated: ${new Date().toISOString().split('T')[0]}`,
        '',
        researchContext,
      ].join('\n'));
    }
  }

  // If we didn't just run research, re-run for syllabi/wiki data
  if (!research) {
    research = await researchTopic(topic, { level: studentLevel }).catch(() => null);
  }

  // Build extra context for the Critic
  const syllabiContext = research?.syllabi?.length
    ? research.syllabi.map((s) => `- ${s.title} (${s.provider}): ${s.url}`).join('\n')
    : null;
  const wikiConcepts = research?.wikiLinks?.length
    ? research.wikiLinks.join(', ')
    : null;

  // Only used to tell the student whether this is an upgrade from starter lessons;
  // completion state lives outside the curriculum file and survives a rebuild.
  const existing = readExistingCurriculum(slug);

  // Delegate to core pipeline
  const adapter = createPipelineAdapterFromEnv();
  const pipeline = new CurriculumPipeline({
    adapter,
    state: coreState,
    skills,
    onProgress: (p) => log.info({ ...p }, 'pipeline: progress'),
  });

  const result = await pipeline.run(topic, slug, studentLevel, researchContext, {
    syllabi: syllabiContext,
    wikiConcepts,
    verifyUrls,
  });

  const lessonCount = result.curriculum.lessons?.length || 0;
  const moduleCount = new Set(result.curriculum.lessons?.map((l) => l.module)).size;
  log.info({ topic, lesson_count: lessonCount, module_count: moduleCount, iterations: result.iterations, approved: result.approved }, 'pipeline: complete');
  appendMemory(`Full curriculum ready: ${topic} — ${lessonCount} lessons, ${moduleCount} modules (${result.iterations} iterations, ${result.approved ? 'approved' : 'max iterations'})`);

  // Telegram-specific: notify student
  if (chatId && channel) {
    try {
      await channel.sendMessage(chatId, [
        `📚 <b>Your full curriculum is ready!</b>`,
        '',
        `<b>${topic}</b> — ${lessonCount} lessons across ${moduleCount} modules.`,
        existing?.preliminary ? 'Upgraded from your starter lessons — your progress is preserved.' : '',
        '',
        `Type /next to continue learning.`,
      ].filter(Boolean).join('\n'));
    } catch (err) {
      log.error({ err, topic }, 'pipeline: notification failed');
    }
  }

  // Mark job complete
  if (jobId && store) {
    try { store.completeJob(jobId); } catch {}
  }

  } catch (err) {
    if (jobId && store) {
      try { store.failJob(jobId, err); } catch {}
    }
    throw err;
  }
}

/**
 * Background research refresh for existing topics.
 * Compares saved research.md date against a freshness threshold.
 * If stale, re-runs research APIs and flags curriculum for review.
 */
async function refreshResearchIfStale(slug, topic) {
  // Only a topic the pipeline built here has a plan.md; none ship with one. A shipped
  // research.md is tracked content and must not be rewritten (#316).
  if (!readDomainFile(slug, 'plan.md')) return;

  const existing = readDomainFile(slug, 'research.md');
  if (!existing) return;

  const dateMatch = existing.match(/Generated:\s*(\d{4}-\d{2}-\d{2})/);
  if (dateMatch) {
    const generatedDate = new Date(dateMatch[1]);
    const daysSince = (Date.now() - generatedDate.getTime()) / (1000 * 60 * 60 * 24);
    if (daysSince < 30) {
      log.debug({ slug, daysSince: Math.round(daysSince) }, 'research still fresh, skipping refresh');
      return;
    }
  }

  log.info({ slug, topic }, 'research stale, refreshing');
  const research = await researchTopic(topic);
  const newContext = formatResearchContext(research);

  if (!newContext.trim()) {
    log.info({ slug }, 'refresh returned no results, keeping existing');
    return;
  }

  // Simple staleness check: compare lengths as a proxy for new material
  const oldLen = existing.length;
  const newLen = newContext.length;
  const delta = Math.abs(newLen - oldLen) / Math.max(oldLen, 1);

  if (delta < 0.1) {
    log.info({ slug, delta: delta.toFixed(2) }, 'research refresh: no meaningful change');
    return;
  }

  writeDomainFile(slug, 'research.md', [
    `# Research: ${topic}`,
    `Generated: ${new Date().toISOString().split('T')[0]}`,
    `Refreshed from: ${dateMatch?.[1] || 'unknown'}`,
    '',
    newContext,
  ].join('\n'));

  log.info({ slug, delta: delta.toFixed(2) }, 'research refreshed, curriculum may need review');
  appendMemory(`Research refreshed for ${topic} — ${Math.round(delta * 100)}% content change`);
}

export async function enrichExistingTopic(slug, skills, job) {
  const curriculum = readExistingCurriculum(slug);
  if (!curriculum) {
    const err = new Error(`No curriculum found for ${slug}`);
    job?.store.failJob(job.id, err);
    throw err;
  }
  const level = job?.level || curriculum.student_level || detectLevel() || 'intermediate';
  await buildCurriculumPipeline(curriculum.topic || slug, slug, level, skills, null, null, job);
}

// ── Helpers ────────────────────────────────────────────────

function registerTopic(slug, { front = false } = {}) {
  updateProgress((p) => {
    if (!p.active_topics) p.active_topics = [];
    const idx = p.active_topics.indexOf(slug);
    if (front) {
      if (idx >= 0) p.active_topics.splice(idx, 1);
      p.active_topics.unshift(slug);
    } else if (idx < 0) {
      p.active_topics.push(slug);
    }
  });
}

function detectLevel() {
  // Match an explicit field so words like "level of detail" in the student's answers are data (#324).
  const match = readUser().match(/^(?:Level:|- \*\*Level:\*\*)[ \t]*(beginner|intermediate|advanced)[ \t]*$/im);
  return match?.[1].toLowerCase() || null;
}

function readExistingCurriculum(slug) {
  const p = path.join(PATHS.domains, slug, 'curriculum.json');
  try {
    return JSON.parse(fs.readFileSync(p, 'utf-8'));
  } catch {
    return null;
  }
}

export function parseGeneratedDomain(text, topic, slug) {
  try {
    const data = parseFirstJson(text);
    if (data) {

      const curriculum = data.curriculum || data;
      if (!curriculum.topic) curriculum.topic = topic;
      if (!curriculum.slug) curriculum.slug = slug;
      if (!curriculum.created) curriculum.created = new Date().toISOString().split('T')[0];

      if (curriculum.lessons) {
        for (const lesson of curriculum.lessons) {
          if (!lesson.status) lesson.status = 'pending';
        }
      }

      if (!Array.isArray(curriculum.lessons) || curriculum.lessons.length === 0) {
        throw new Error('Generated curriculum contained no lessons');
      }

      return {
        curriculum,
        teachingNotes: data.teachingNotes || data.teaching_notes || null,
        conceptMap: data.conceptMap || data.concept_map || null,
      };
    }
  } catch {
    // JSON parse failed
  }

  try {
    const arrayMatch = text.match(/\[[\s\S]*\]/);
    if (arrayMatch) {
      const lessons = JSON.parse(arrayMatch[0]);
      if (!Array.isArray(lessons) || lessons.length === 0) {
        throw new Error('Generated curriculum contained no lessons');
      }
      return {
        curriculum: {
          topic,
          slug,
          created: new Date().toISOString().split('T')[0],
          lessons: lessons.map((l) => ({ ...l, status: l.status || 'pending' })),
        },
        teachingNotes: null,
        conceptMap: null,
      };
    }
  } catch {
    // Array parse also failed
  }

  throw new Error('Could not parse curriculum from Claude response');
}
