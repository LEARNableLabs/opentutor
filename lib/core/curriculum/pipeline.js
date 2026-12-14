/**
 * Platform-agnostic curriculum pipeline.
 * Orchestrates: Researcher → Planner → Builder → Critic loop
 *
 * Takes an LLM adapter and a TutorState instance as dependencies.
 * No Telegram, no CLI, no platform assumptions.
 */

import { DOMAIN_FILES_FORMAT, buildPlanPrompt, buildCurriculumBuilderPrompt, buildDomainFilesPrompt, buildCriticPrompt, buildOrchestratorPrompt } from '../prompts.js';
import { researchTopic, formatResearchContext, verifyUrls as verifyResourceUrls } from '../research.js';
import { parseFirstJson } from '../json.js';
import { extractUrls } from '../link-check.js';
import { inventedLink } from '../links.js';
import { withTopicMeta } from '../quick-start.js';
import { verifyBibliography } from '../citations.js';

const MAX_ITERATIONS = 3;
// Room for a full course (#226). The strong model writes the curriculum. The cheap model's domain
// files and critique ran to about 4,600 tokens, and 8,192 is a limit every current cheap model
// accepts. The time follows the room: 240 s a call, inside the build step's 270 s.
const PIPELINE_MAX_TOKENS = { strong: 16384, cheap: 8192 };
const PIPELINE_TIMEOUT_MS = 240_000;

// Agentic bounds. Enforced here rather than in the prompt: a model asked to be
// frugal is a suggestion, a loop counter is not.
const MAX_AGENTIC_STEPS = 8;
const ACTIONS = new Set(['research', 'plan', 'build', 'build_module', 'critique', 'finish']);

// A model's value is content only if it is a non-empty string other than the output format's own
// description of the field, which an echo repeats. Null when it is not.
const PLACEHOLDERS = new Set(Object.values(DOMAIN_FILES_FORMAT));
const filled = (value) => (typeof value === 'string' && value.trim() && !PLACEHOLDERS.has(value.trim()) ? value : null);

const defaultResearch = async (topic, level) =>
  formatResearchContext(await researchTopic(topic, { level }));

export class CurriculumPipeline {
  /**
   * @param {Function} [research] - async (topic, level) => markdown. Injectable
   *   so tests don't hit eight live APIs; defaults to the real thing.
   */
  constructor({ adapter, state, skills, onProgress, research, mode, timeoutMs }) {
    this.adapter = adapter;
    this.state = state;
    this.skills = skills;
    this.onProgress = onProgress || (() => {});
    // The hosted build's 240 s fits its 270 s stage. A maintainer's build on a slower, stronger model can ask for more.
    this.timeoutMs = timeoutMs || PIPELINE_TIMEOUT_MS;
    this.research = research || defaultResearch;
    // Deterministic unless asked otherwise: it is what CI exercises and what
    // runs when nobody opted in. Agentic costs are not characterised yet.
    this.mode = mode === 'agentic' ? 'agentic' : 'deterministic';
  }

  async generate(system, messages, options = {}) {
    const safetyBoundary = options.outputMode === 'json'
      ? '\n\nReturn exactly one valid JSON value. No markdown fences, no prose.'
      : '\n\nReturn only polished text. No commentary about what you are doing.';

    // A full course's JSON runs past 4,096 tokens, the adapters' strong-tier default, and was cut
    // off mid-object (#226). The limit is a ceiling, billed only for what the model writes.
    const room = { maxTokens: PIPELINE_MAX_TOKENS[options.model === 'strong' ? 'strong' : 'cheap'], timeout: this.timeoutMs };
    return this.adapter.generate(system + safetyBoundary, messages, { ...room, ...options });
  }

  /**
   * Run the full Builder/Critic pipeline for a topic.
   * @param {string} topic - Human-readable topic name
   * @param {string} slug - URL-safe slug
   * @param {string} studentLevel - beginner/intermediate/advanced
   * @param {string} [researchContext] - Contents of research.md. Omit it and the
   *   pipeline researches the topic itself; the bot passes its own because it
   *   already fetched sources for the quick-start phase.
   * @returns {Promise<{curriculum: object, iterations: number, approved: boolean}>}
   */
  /**
   * @param {object} [options]
   * @param {string} [options.syllabi] - Formatted syllabus references for Critic comparison
   * @param {string[]} [options.deadUrls] - URLs that failed verification
   * @param {string} [options.wikiConcepts] - Wikipedia concept links for coverage check
   * @param {Function} [options.verifyUrls] - async (urls) => [{url, ok}] for URL verification
   * @param {boolean} [options.verifyCitations] - check the bibliography before review
   * @param {object[]} [options.sceneFrames] - optional pre-rendered scene step descriptions and PNGs (#287)
   */
  async run(topic, slug, studentLevel, researchContext, options = {}) {
    const ctx = { topic, slug, studentLevel, critique: null, deadUrls: options.deadUrls || [] };
    let approved = false;
    let iterations = 0;

    // No sources handed in means nobody fetched any — do it here rather than
    // build the curriculum out of thin air. research.md is written too: the
    // Teacher reads that file for every later lesson, not just this build.
    if (!researchContext) {
      this.onProgress({ phase: 'research', iteration: 0, topic });
      researchContext = await this.research(topic, studentLevel).catch(() => '');
      if (researchContext) this.state.writeDomainFile(slug, 'research.md', researchContext);
    }

    // #251: every write below replaces the quick build, which may already carry a valid level
    // and prerequisites; _parsePipelineOutput keeps them when the builder's are missing or invalid.
    try { this._quickCurriculum = await this.state.readCurriculum?.(slug); } catch { this._quickCurriculum = null; }

    if (this.mode === 'agentic') {
      return this._runAgentic(topic, slug, studentLevel, researchContext, options);
    }
    ctx.researchContext = researchContext;

    for (let iteration = 1; iteration <= MAX_ITERATIONS; iteration++) {
      ctx.iteration = iterations = iteration;
      this._reviseResearch(ctx);
      this.onProgress({ phase: 'plan', iteration, topic });
      ctx.plan = await this._plan(ctx);
      this.onProgress({ phase: 'build', iteration, topic });
      ctx.parsed = await this._build(ctx);
      this.onProgress({ phase: 'verify', iteration, topic });
      await this._verify(ctx, options.verifyUrls, options.verifyCitations);
      this.onProgress({ phase: 'critique', iteration, topic });
      const critique = await this._critique(ctx, options);
      this.onProgress({ phase: 'verdict', iteration, topic, status: critique.status });

      if (critique.status === 'APPROVED') {
        approved = true;
        break;
      }

      ctx.critique = critique.critique;
    }

    if (!ctx.parsed) {
      throw new Error(`Pipeline produced no output for ${topic}`);
    }

    ctx.parsed.curriculum.preliminary = false;
    this.state.writeCurriculum(slug, ctx.parsed.curriculum);

    return { curriculum: ctx.parsed.curriculum, iterations, approved, missingCitations: ctx.missingCitations };
  }

  // ── Steps, shared by both modes ──────────────────────────
  //
  // Extracted so agentic mode composes exactly the same work the deterministic
  // loop does, rather than a second implementation that can drift from it.

  async _plan(ctx) {
    const prompt = buildPlanPrompt(this.skills, ctx.topic, ctx.studentLevel, ctx.researchContext, ctx.critique, { steering: ctx.steering });
    const response = await this.generate(prompt.system, [
      { role: 'user', content: ctx.critique
        ? `Revise the curriculum plan for "${ctx.topic}" based on the Critic feedback.`
        : `Create a curriculum plan for "${ctx.topic}" at the ${ctx.studentLevel} level.` },
    ], { model: prompt.model, outputMode: prompt.outputMode });

    let planText;
    try {
      planText = parseFirstJson(response.text)?.plan || response.text;
    } catch {
      planText = response.text;
    }
    this.state.writeDomainFile(ctx.slug, 'plan.md', planText);
    return planText;
  }

  async _verify(ctx, verifyUrls = verifyResourceUrls, verifyCitations = false) {
    const checked = ctx.checkedUrls ??= new Set();
    // #312: keep confirmed verdicts across revisions so the Critic can spot reintroduced links.
    const dead = new Set(ctx.deadUrls);
    const urls = [...new Set(extractUrls([ctx.parsed.resources, ctx.parsed.curriculum.lessons.map((lesson) => lesson.resources)]))];
    const fresh = urls.filter((url) => !dead.has(url) && !checked.has(url));
    if (fresh.length) {
      for (const result of await verifyUrls(fresh)) {
        checked.add(result.url);
        if (result.ok === false) dead.add(result.url);
      }
    }
    ctx.deadUrls = [...dead];
    if (verifyCitations) {
      ctx.citationChecks ??= new Map();
      ctx.missingCitations = await verifyBibliography(ctx.researchContext, ctx.parsed.resources, ctx.citationChecks);
    }
  }

  _reviseResearch(ctx) {
    // #301: the Builder can revise resources.md, but research.md is sourced upstream.
    // Drop the missed research entries and their indented notes before planning again.
    const missing = new Set(ctx.missingCitations?.filter((c) => c.file === 'research.md').map((c) => c.line));
    if (!missing.size) return false;
    let remove = false;
    ctx.researchContext = ctx.researchContext.split('\n').filter((line, i) => {
      remove = missing.has(i + 1) || (remove && /^[ \t]+\S/.test(line));
      return !remove;
    }).join('\n');
    this.state.writeDomainFile(ctx.slug, 'research.md', ctx.researchContext);
    // These line numbers belong to the previous research file.
    ctx.missingCitations = ctx.missingCitations.filter((c) => c.file !== 'research.md');
    return true;
  }

  async _build(ctx) {
    const builderPrompt = buildCurriculumBuilderPrompt(this.skills, ctx.topic, ctx.slug, ctx.studentLevel, ctx.researchContext, ctx.plan);
    const domainPrompt = buildDomainFilesPrompt(this.skills, ctx.topic, ctx.studentLevel, ctx.researchContext, ctx.plan);

    const readDomain = (text) => {
      let data = null;
      try { data = parseFirstJson(text); } catch { /* none */ }
      return { resources: filled(data?.resources), teacher: filled(data?.teacher) };
    };
    const askDomain = (feedback = '', timeout = this.timeoutMs) => this.generate(domainPrompt.system, [
      { role: 'user', content: `Generate resources and teacher config for "${ctx.topic}" following the plan.${feedback}` },
    ], { model: domainPrompt.model, outputMode: domainPrompt.outputMode, timeout });
    const buildDomain = async () => {
      const deadline = performance.now() + this.timeoutMs;
      const domain = readDomain((await askDomain()).text);
      if (domain.resources && domain.teacher) return domain;

      // Recover alongside the curriculum call, using the time left in the domain branch's budget.
      const remaining = Math.floor(deadline - performance.now());
      if (remaining <= 0) return domain;
      const missing = [!domain.resources && 'resources', !domain.teacher && 'teacher'].filter(Boolean).join(' and ');
      const again = await askDomain(`\n\nYour last reply left ${missing} empty or repeated the format's description. Write the actual markdown for ${missing}.`, remaining)
        .then((r) => readDomain(r.text), () => ({ resources: null, teacher: null })); // a failed retry is judged below, with the builder's own fields
      return { resources: domain.resources || again.resources, teacher: domain.teacher || again.teacher };
    };
    const [builderResponse, domain] = await Promise.all([
      this.generate(builderPrompt.system, [
        { role: 'user', content: `Build the curriculum for "${ctx.topic}" following the plan.` },
      ], { model: builderPrompt.model, outputMode: builderPrompt.outputMode }),
      buildDomain(),
    ]);

    const parsed = this._parsePipelineOutput(builderResponse.text, ctx.topic, ctx.slug);
    parsed.resources = domain.resources || filled(parsed.resources);
    parsed.teacher = domain.teacher || filled(parsed.teacher);
    if (!parsed.resources || !parsed.teacher) {
      // A course without its resources or teacher config is not a finished build: the hosted stage retries,
      // and a maintainer's build stops instead of installing fewer than the six files.
      const missing = [!parsed.resources && 'resources', !parsed.teacher && 'teacher config'].filter(Boolean).join(' or ');
      throw new Error(`no valid ${missing} in build output`);
    }

    parsed.plan = ctx.plan;
    this.state.writeCurriculum(ctx.slug, parsed.curriculum);
    if (parsed.conceptMap) this.state.writeDomainFile(ctx.slug, 'concept-map.md', parsed.conceptMap);
    if (parsed.teachingNotes) this.state.writeDomainFile(ctx.slug, 'teaching-notes.md', parsed.teachingNotes);
    if (parsed.resources) this.state.writeDomainFile(ctx.slug, 'resources.md', parsed.resources);
    if (parsed.teacher) this.state.writeDomainFile(ctx.slug, 'teacher.md', parsed.teacher);
    return parsed;
  }

  async _critique(ctx, options = {}) {
    const missingCitations = ctx.missingCitations?.map(({ file, line, title, authors, year }) =>
      `- ${file}:${line} — ${[title, authors.join(', '), year].filter(Boolean).join(', ')}`).join('\n');
    const prompt = buildCriticPrompt(
      ctx.plan || '',
      JSON.stringify(ctx.parsed.curriculum),
      ctx.parsed.conceptMap || '',
      ctx.parsed.teachingNotes || '',
      ctx.parsed.resources || '',
      {
        syllabi: options.syllabi || null,
        deadUrls: ctx.deadUrls,
        missingCitations,
        wikiConcepts: options.wikiConcepts || null,
        teacher: ctx.parsed.teacher || null,
        sceneFrames: options.sceneFrames,
      },
    );
    // A durable build's starter lessons are already the student's (#226): a critique asking to edit
    // them can't be met and only costs another round. An error in them still needs catching, and a
    // later lesson is the only place it can be put right.
    const fixed = ctx.fixedLessons > 0
      ? ` The first ${ctx.fixedLessons} lessons are already published to the student and can't be edited. Still name any error in them, but ask for a later lesson to correct it, never an edit to them; once a later lesson corrects it, count it as handled. Judge the rest, and how well it continues from them.`
      : '';
    const request = `Review this curriculum for "${ctx.topic}"${ctx.iteration ? ` (iteration ${ctx.iteration}/${MAX_ITERATIONS})` : ''}.${fixed}`;
    // The Critic uses the cheap tier, so encode frames only if that backend accepts them (#287, #543).
    const images = options.sceneFrames?.filter(({ png }) => png);
    const content = images?.length ? this.adapter.withImages?.(request, images, prompt.model) ?? request : request;
    const response = await this.generate(prompt.system, [{ role: 'user', content }], {
      model: prompt.model, outputMode: prompt.outputMode,
    });

    const result = this._parseCriticOutput(response.text);
    if (missingCitations) {
      // #301: feed confirmed misses into the next plan even if the model approved the draft.
      result.status = 'REVISE';
      result.critique = `## Citation verification findings\n\nRemove or replace these citations. The indexes returned no matching work.\n\n${missingCitations}\n\n${result.critique}`;
    }
    if (result.critique) this.state.writeDomainFile(ctx.slug, 'critique.md', result.critique);
    return result;
  }

  // ── Agentic mode (#122) ──────────────────────────────────
  //
  // The deterministic loop can only respond to a critique one way: start over.
  // Here an orchestrator call picks the next action from a closed set, so a
  // local complaint can get a local fix and a narrow topic can finish early.
  //
  // Everything below the decision is a bound. An orchestrator that can loop is
  // one that can loop forever on someone's API key, so the caps are enforced in
  // code — never by asking the model to be careful.

  async _runAgentic(topic, slug, studentLevel, researchContext, options = {}) {
    const ctx = {
      topic, slug, studentLevel, researchContext,
      plan: null, parsed: null, critique: null, status: null,
      deadUrls: options.deadUrls || [],
      // Bumped by anything that changes what a later step would read.
      version: 0,
    };
    const tried = [];
    let steps = 0;
    let garbage = 0;

    for (; steps < MAX_AGENTIC_STEPS; steps++) {
      const decision = await this._decide(ctx, tried);

      if (!decision) {
        // Two unparseable decisions in a row means the orchestrator is not
        // working. Finish the job the way we know works rather than burning
        // the remaining budget finding out again.
        if (++garbage >= 2) {
          const fallback = await this._runDeterministicTail(ctx, options);
          return { ...fallback, mode: 'agentic', steps, stoppedBy: 'fell-back' };
        }
        continue;
      }
      garbage = 0;

      // Repeating an action when nothing has changed since last time cannot
      // produce a different result, and each attempt costs a model call.
      //
      // The key is what the action *consumes*, not what it produces: keying on
      // the critique let a second critique through, because the first one had
      // changed the critique — while the curriculum it reviews was identical.
      const signature = `${decision.action}:${ctx.version}`;
      if (tried.includes(signature) && decision.action !== 'finish') {
        tried.push(signature);
        continue;
      }
      tried.push(signature);

      this.onProgress({ phase: decision.action, iteration: steps + 1, topic, why: decision.why });

      if (decision.action === 'finish') break;
      await this._act(decision.action, ctx, options);
    }

    // Always ship something. Spending the budget and returning nothing is worse
    // than returning a curriculum the Critic had notes about.
    if (!ctx.parsed) {
      // Report what ended the loop, not what the loop failed to produce — an
      // orchestrator that burned every step is a different problem from one
      // that said finish too early, and the caller needs to tell them apart.
      const fallback = await this._runDeterministicTail(ctx, options);
      const stoppedBy = steps >= MAX_AGENTIC_STEPS ? 'step-cap' : 'no-output';
      return { ...fallback, mode: 'agentic', steps, stoppedBy };
    }

    ctx.parsed.curriculum.preliminary = false;
    this.state.writeCurriculum(slug, ctx.parsed.curriculum);

    return {
      curriculum: ctx.parsed.curriculum,
      iterations: steps,
      approved: ctx.status === 'APPROVED',
      missingCitations: ctx.missingCitations,
      mode: 'agentic',
      steps,
      stoppedBy: steps >= MAX_AGENTIC_STEPS ? 'step-cap' : 'finished',
    };
  }

  /** One orchestrator turn. Returns null when the answer is unusable. */
  async _decide(ctx, tried) {
    const prompt = buildOrchestratorPrompt(ctx, tried, MAX_AGENTIC_STEPS);
    const response = await this.generate(prompt.system, [
      { role: 'user', content: `What should happen next for "${ctx.topic}"?` },
    ], { model: prompt.model, outputMode: 'json' });

    const decision = parseFirstJson(response.text);
    if (!decision) return null;

    // A closed set, checked here. The orchestrator proposes; it does not get to
    // name an action nobody implemented.
    return ACTIONS.has(decision?.action) ? decision : null;
  }

  async _act(action, ctx, options) {
    if (action === 'research') {
      const research = await this.research(ctx.topic, ctx.studentLevel).catch(() => ctx.researchContext);
      if (research !== ctx.researchContext) {
        ctx.missingCitations = ctx.missingCitations?.filter((c) => c.file !== 'research.md');
      }
      ctx.researchContext = research;
      ctx.version++;
      if (ctx.researchContext) this.state.writeDomainFile(ctx.slug, 'research.md', ctx.researchContext);
      return;
    }

    if (action === 'plan') {
      this._reviseResearch(ctx);
      ctx.plan = await this._plan(ctx);
      ctx.version++;
      return;
    }

    if (action === 'build' || action === 'build_module') {
      if (!ctx.plan) ctx.plan = await this._plan(ctx);
      ctx.parsed = await this._build(ctx);
      await this._verify(ctx, options.verifyUrls, options.verifyCitations);
      ctx.version++;
      return;
    }

    if (action === 'critique') {
      if (!ctx.parsed) return;
      const result = await this._critique(ctx, options);
      ctx.critique = result.critique;
      ctx.status = result.status;
    }
  }

  /** Finish with the deterministic loop — the escape hatch, not a step. */
  async _runDeterministicTail(ctx, options) {
    const saved = this.mode;
    this.mode = 'deterministic';
    try {
      return await this.run(ctx.topic, ctx.slug, ctx.studentLevel, ctx.researchContext || ' ', { ...options, deadUrls: ctx.deadUrls });
    } finally {
      this.mode = saved;
    }
  }

  _parsePipelineOutput(text, topic, slug) {
    const data = parseFirstJson(text);
    if (!data) throw new Error('CurriculumBuilder returned no JSON');

    const curriculum = withTopicMeta(data.curriculum || {}, this._quickCurriculum);
    this._quickCurriculum = curriculum; // a later revision falls back to the latest valid pair, not the stale quick one
    curriculum.requestedTopic = topic;
    if (!curriculum.topic) curriculum.topic = topic;
    if (!curriculum.slug) curriculum.slug = slug;
    if (!curriculum.created) curriculum.created = new Date().toISOString().split('T')[0];

    if (curriculum.lessons) {
      for (const lesson of curriculum.lessons) {
        if (!lesson.status) lesson.status = 'pending';
        // A lesson's resources become trusted links (#271): none whose shape can't be real (#293).
        if (Array.isArray(lesson.resources)) lesson.resources = lesson.resources.filter((r) => !inventedLink(r));
      }
    }

    if (!Array.isArray(curriculum.lessons) || curriculum.lessons.length === 0) {
      throw new Error('CurriculumBuilder produced no lessons');
    }

    return {
      plan: null,
      curriculum,
      conceptMap: data.conceptMap || data.concept_map || null,
      teachingNotes: data.teachingNotes || data.teaching_notes || null,
      resources: data.resources || null,
      teacher: data.teacher || null,
    };
  }

  _parseCriticOutput(text) {
    try {
      const data = parseFirstJson(text);
      if (data) {
        return {
          critique: data.critique || text,
          status: data.status === 'APPROVED' ? 'APPROVED' : 'REVISE',
          severity: data.severity || 'minor',
        };
      }
    } catch { /* fall through */ }
    return { critique: text, status: 'REVISE', severity: 'minor' };
  }
}
