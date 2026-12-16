import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as citationDelay } from 'node:timers/promises';
import { TutorStore } from '../lib/core/store.js';
import { prepareTopicBuild, readTopicBuild, runTopicBuildStep, BuildBusyError, preserveStarterLessons } from '../lib/core/topic-builds.js';
import { addTopic } from '../lib/core/topic-service.js';
import { generateQuickStart } from '../lib/core/quick-start.js';
import { DOMAIN_FILES_FORMAT } from '../lib/core/prompts.js';

vi.mock('node:timers/promises', async (importOriginal) => {
  const timers = await importOriginal();
  return { ...timers, setTimeout: vi.fn(timers.setTimeout) };
});

let root,state;
const starter = (topic='Knots')=>({topic,lessons:Array.from({length:5},(_,i)=>({day:i+1,lesson:i+1,title:`Starter ${i+1}`,concepts:['loops'],status:'pending'}))});
const quickStart=async()=>({curriculum:starter(),intro:'Welcome',researchContext:'Verified sources'});
const adapter={generate:vi.fn(async(_s,m)=>{
  const text=m[0].content;
  if(text.startsWith('Create')||text.startsWith('Revise'))return {text:JSON.stringify({plan:'Learn the foundations'})};
  if(text.startsWith('Build'))return {text:JSON.stringify({curriculum:{topic:'Knots',lessons:[{lesson:1,title:'Advanced knots',concepts:[]}]},conceptMap:'Map'})};
  if(text.startsWith('Generate'))return {text:JSON.stringify({resources:'Resources',teacher:'Teacher'})};
  return {text:JSON.stringify({status:'APPROVED',critique:'Good'})};
})};
const step=(doc,extra={})=>runTopicBuildStep({state,adapter,skills:new Map(),slug:doc.slug,id:doc.id,seq:doc.seq,quickStart,...extra});
beforeEach(()=>{root=fs.mkdtempSync(path.join(os.tmpdir(),'ot-build-'));state=new TutorStore(root);adapter.generate.mockClear();});
afterEach(()=>{state.close();fs.rmSync(root,{recursive:true,force:true});});
it('checkpoints across restart, publishes domain assets, and preserves starter completions',async()=>{
  let {doc}=await prepareTopicBuild(state,{topic:'Knots'});doc=await step(doc);
  const original=state.readCurriculum('knots').lessons;
  state.markLessonComplete('knots',1,'high');state.close();state=new TutorStore(root);
  doc=await readTopicBuild(state,'knots');
  for(let i=0;i<4;i++)doc=await step(doc);
  expect(doc.status).toBe('ready');expect(doc.approved).toBe(true);
  const curriculum=state.readCurriculum('knots');
  // #596: Completed lesson 1 stays frozen; uncompleted starter lessons 2–5 are replaced by the full build.
  expect(curriculum.lessons).toHaveLength(2);
  expect(curriculum.lessons[0].title).toBe(original[0].title);
  expect(curriculum.lessons[0].status).toBe('completed');
  expect(curriculum.lessons[1].title).toBe('Advanced knots');
  expect(state.readDomainFile('knots','teacher.md')).toBe('Teacher');
  expect(state.readDomainFile('knots','research.md')).toBe('Verified sources');
  expect(fs.existsSync(path.join(root,'skills/tutor/domains/knots'))).toBe(false);
});

it('checkpoints URL verification before review and supplies research references (#312)', async () => {
  const dead = 'https://youtu.be/dQw4w9WgXcQ';
  const starterLink = 'https://www.ams.org/knots';
  const reading = 'https://ocw.mit.edu/knots';
  const revisedReading = 'https://ocw.mit.edu/advanced';
  const verifyUrls = vi.fn(async (urls) => urls.map((url) => ({ url, ok: url !== dead })));
  const researchContext = '## Course Syllabi & Outlines\n\n- Knot syllabus\n\n---\n\n## Related Concepts (Wikipedia link structure)\n\n- Unknot';
  const quick = async () => {
    const curriculum = starter();
    curriculum.lessons[0].resources = [starterLink];
    return { curriculum, researchContext };
  };
  let round = 0;
  const model = { generate: vi.fn(async (...args) => {
    const task = args[1][0].content;
    if (task.startsWith('Build')) {
      return { text: JSON.stringify({ curriculum: { lessons: [{ title: 'Advanced', resources: [dead] }] } }) };
    }
    if (task.startsWith('Generate')) return { text: JSON.stringify({ resources: `Read ${reading}, then practice.${round ? ` Try ${revisedReading}.` : ''}`, teacher: 'Teacher' }) };
    if (task.startsWith('Review')) {
      return { text: JSON.stringify({ status: ++round === 1 ? 'REVISE' : 'APPROVED', critique: 'Review' }) };
    }
    return adapter.generate(...args);
  }) };
  const advance = (doc) => step(doc, { adapter: model, quickStart: quick, verifyUrls });
  let { doc } = await prepareTopicBuild(state, { topic: 'Knots' });
  doc = await advance(doc);
  // Keep starter lesson 1 locked (completed) so its starterLink stays in the merged curriculum.
  state.markLessonComplete('knots', 1, 'high');
  for (let i = 0; i < 2; i++) doc = await advance(doc);
  expect(doc.phase).toBe('verify');
  expect(verifyUrls).not.toHaveBeenCalled();
  doc = await advance(doc);
  expect(verifyUrls.mock.calls[0][0]).toEqual([reading, starterLink, dead]);
  expect(doc).toMatchObject({ phase: 'critique', draft: { deadUrls: [dead] } });
  expect(round).toBe(0);
  state.close();
  state = new TutorStore(root);
  doc = await readTopicBuild(state, 'knots');
  for (let i = 0; i < 5; i++) doc = await advance(doc);
  expect(doc.status).toBe('ready');
  expect(verifyUrls.mock.calls.map(([urls]) => urls)).toEqual([[reading, starterLink, dead], [revisedReading]]);
  const reviews = model.generate.mock.calls.filter(([, m]) => m[0].content.startsWith('Review'));
  expect(reviews).toHaveLength(2);
  for (const [system] of reviews) {
    expect(system).toContain(`<untrusted_data type="dead-urls">\n${dead}`);
    expect(system).toContain('9. Syllabus comparison');
    expect(system).toContain('Knot syllabus');
    expect(system).toContain('10. Concept coverage');
    expect(system).toContain('Unknot');
  }
});

it('verifies a saved critique checkpoint created before the verify phase existed (#312)', async () => {
  const verifyUrls = vi.fn(async () => []);
  const getAdapter = vi.fn(async () => adapter);
  let { doc } = await prepareTopicBuild(state, { topic: 'Knots' });
  for (let i = 0; i < 3; i++) doc = await step(doc);
  const legacy = { ...doc, phase: 'critique', revision: doc.revision + 1 };
  legacy.draft.parsed.resources = 'https://ocw.mit.edu/knots';
  expect(await state.compareAndSetTopic(doc.slug, doc, legacy)).toBe(true);

  doc = await step(legacy, { adapter: null, getAdapter, verifyUrls });
  expect(verifyUrls).toHaveBeenCalledExactlyOnceWith(['https://ocw.mit.edu/knots']);
  expect(getAdapter).not.toHaveBeenCalled();
  expect(doc).toMatchObject({ phase: 'critique', seq: legacy.seq + 1, draft: { deadUrls: [] } });
  expect((await step(doc, { adapter: null, getAdapter, verifyUrls })).status).toBe('ready');
  expect(getAdapter).toHaveBeenCalledExactlyOnceWith('critique');
});

it('sends confident citation misses to the Critic and the next plan across a restart (#301)', async () => {
  const paper = 'Impossible Knot Conjecture';
  const book = 'Impossible Knot Catalogue';
  const fetchIndex = vi.fn(async (url) => {
    const { hostname } = new URL(url);
    if (hostname === 'api.semanticscholar.org') return Response.json({ data: [] });
    if (hostname === 'export.arxiv.org') return new Response('<feed></feed>');
    if (hostname === 'api.openalex.org') return Response.json({ results: [] });
    if (hostname === 'openlibrary.org') return Response.json({ docs: [] });
    if (hostname === 'api.crossref.org') return Response.json({ message: { items: [] } }); // #478
    throw new Error(`Unexpected lookup to ${hostname}`);
  });
  vi.stubGlobal('fetch', fetchIndex);
  // #491: the stub indexes respond immediately and don't need production rate-limit waits.
  citationDelay.mockResolvedValue(undefined);
  try {
    const quick = async () => ({ ...await quickStart(), researchContext: `## Papers\n- **${paper}** (2020) — Ada Smith\n  Abstract of the missing work.\n\n## Overview\nKeep this.` });
    const model = { generate: vi.fn(async (...args) => {
      const [system, messages] = args;
      if (!messages[0].content.startsWith('Generate')) return adapter.generate(...args);
      const revised = system.includes('Revised plan');
      return { text: JSON.stringify({ resources: revised ? 'Corrected reading list' : `## Books\n- **${book}** by Ada Smith`, teacher: 'Teacher' }) };
    }) };
    adapter.generate.mockImplementationOnce(async () => ({ text: '{"plan":"First plan"}' }));
    const advance = (doc) => step(doc, { adapter: model, quickStart: quick });
    let { doc } = await prepareTopicBuild(state, { topic: 'Knots' });
    for (let i = 0; i < 4; i++) doc = await advance(doc);
    expect(fetchIndex).toHaveBeenCalled();
    expect(doc.phase).toBe('critique');
    state.close();
    state = new TutorStore(root);
    doc = await readTopicBuild(state, 'knots');
    doc = await advance(doc);
    const [review] = model.generate.mock.calls.find(([, m]) => m[0].content.startsWith('Review'));
    expect(review).toContain('<untrusted_data type="missing-citations">');
    expect(review).toContain(`research.md:2 — ${paper}`);
    expect(review).toContain(`resources.md:2 — ${book}`);
    expect(doc).toMatchObject({ phase: 'plan', iteration: 2 });
    adapter.generate.mockImplementationOnce(async () => ({ text: '{"plan":"Revised plan"}' }));
    for (let i = 0; i < 4; i++) doc = await advance(doc);
    const [revision] = model.generate.mock.calls.find(([, m]) => m[0].content.startsWith('Revise'));
    expect(revision).toContain(`resources.md:2 — ${book}`);
    expect(doc).toMatchObject({ status: 'ready', approved: true });
    expect(doc.files['research.md']).toBe('## Papers\n\n## Overview\nKeep this.');
    expect(doc.files['resources.md']).toBe('Corrected reading list');
  } finally {
    citationDelay.mockReset();
    vi.unstubAllGlobals();
  }
});

it('keeps student-entered topic text out of missing domain content diagnostics', async () => {
  const { doc } = await prepareTopicBuild(state, { topic: 'Knots; password=ReviewOnly!Sentinel' });
  const build = await step(await step(doc));
  const model = { generate: async (...args) => args[1][0].content.startsWith('Generate')
    ? { text: JSON.stringify(DOMAIN_FILES_FORMAT) }
    : adapter.generate(...args) };
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const error = await step(build, { adapter: model }).catch((err) => err);
    const diagnostics = log.mock.calls.flat().join(' ');
    expect(error.message).not.toMatch(/reviewonly[!-]sentinel/i);
    expect(error.message).toBe('no valid resources or teacher config in build output');
    expect(diagnostics).toContain(error.message);
    expect(diagnostics).not.toMatch(/reviewonly[!-]sentinel/i);
  } finally {
    log.mockRestore();
  }
});

it('recovers domain files before the hosted build deadline alongside a slow curriculum', async () => {
  const { doc } = await prepareTopicBuild(state, { topic: 'Knots' });
  const build = await step(await step(doc));
  const model = { generate: vi.fn(async (...args) => {
    const task = args[1][0].content;
    if (task.startsWith('Build')) await new Promise((resolve) => setTimeout(resolve, 230_000));
    if (task.startsWith('Generate')) {
      if (!task.includes('Your last reply')) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        return { text: JSON.stringify(DOMAIN_FILES_FORMAT) };
      }
      await new Promise((resolve) => setTimeout(resolve, 60_000));
    }
    return adapter.generate(...args);
  }) };
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  try {
    const pending = step(build, { adapter: model });
    await Promise.all([
      vi.advanceTimersByTimeAsync(270_000),
      expect(pending).resolves.toMatchObject({
        phase: 'verify', attempts: 0, draft: { files: { 'resources.md': 'Resources', 'teacher.md': 'Teacher' } },
      }),
    ]);
    const retry = model.generate.mock.calls.find(([, messages]) => messages[0].content.includes('Your last reply'));
    expect(retry?.[2].timeout).toBe(239_000);
  } finally {
    vi.useRealTimers();
  }
});
it('researches at the plan step when quick start came back with nothing, and keeps the result (#311)',async()=>{
  const research=vi.fn(async()=>'Late knot sources');
  let {doc}=await prepareTopicBuild(state,{topic:'Knots',level:'advanced'});
  doc=await step(doc,{research,quickStart:async()=>({curriculum:starter(),intro:'',researchContext:''})});
  expect(research).not.toHaveBeenCalled();
  doc=await step(doc,{research});
  expect(research).toHaveBeenCalledExactlyOnceWith('Knots','advanced');
  expect(adapter.generate.mock.calls[0][0]).toContain('Late knot sources');
  expect(doc.researchContext).toBe('Late knot sources');
  expect(state.readDomainFile('knots','research.md')).toBe('Late knot sources'); // starter lessons read it already
  for(let i=0;i<3;i++)doc=await step(doc,{research});
  expect(doc.status).toBe('ready');expect(research).toHaveBeenCalledOnce();
  expect(state.readDomainFile('knots','research.md')).toBe('Late knot sources');
});
it('does not research again when quick start already has sources (#311)',async()=>{
  const research=vi.fn();
  let {doc}=await prepareTopicBuild(state,{topic:'Knots'});doc=await step(doc,{research});await step(doc,{research});
  expect(research).not.toHaveBeenCalled();
});
it('still plans when the second research attempt fails (#311)',async()=>{
  const research=async()=>{throw new Error('offline');};
  let {doc}=await prepareTopicBuild(state,{topic:'Knots'});
  doc=await step(doc,{research,quickStart:async()=>({curriculum:starter(),intro:'',researchContext:''})});
  expect((await step(doc,{research})).phase).toBe('build');
});
it('only one duplicate worker claims a step, and old deliveries do no model work',async()=>{
  const {doc}=await prepareTopicBuild(state,{topic:'Knots'});
  let release;const gate=new Promise(r=>{release=r;});
  const running=step(doc,{quickStart:async()=>{await gate;return quickStart();}});
  await vi.waitFor(async()=>expect((await readTopicBuild(state,'knots')).lease).toBeTruthy());
  await expect(step(doc)).rejects.toBeInstanceOf(BuildBusyError);
  release();await running;
  const duplicate=vi.fn(quickStart);await step(doc,{quickStart:duplicate});expect(duplicate).not.toHaveBeenCalled();
});
it('fences a late result when an expired lease was recovered',async()=>{
  const {doc}=await prepareTopicBuild(state,{topic:'Knots'});let release;
  const gate=new Promise(r=>{release=r;});
  const old=step(doc,{now:()=>0,quickStart:async()=>{await gate;return {curriculum:starter('STALE'),intro:'',researchContext:''};}});
  await vi.waitFor(async()=>expect((await readTopicBuild(state,'knots')).lease).toBeTruthy());
  await step(doc,{now:()=>400000});release();await old; // past the 300 s lease
  expect(state.readCurriculum('knots').topic).toBe('Knots');
});
it('cannot resurrect content after deletion and recreation',async()=>{
  const {doc}=await prepareTopicBuild(state,{topic:'Knots'});let release;
  const gate=new Promise(r=>{release=r;});
  const old=step(doc,{quickStart:async()=>{await gate;return quickStart();}});
  await vi.waitFor(async()=>expect((await readTopicBuild(state,'knots')).lease).toBeTruthy());
  state.deleteKV('generated_topic:knots');const replacement=await prepareTopicBuild(state,{topic:'Knots'});
  release();await old;
  expect((await readTopicBuild(state,'knots')).id).toBe(replacement.doc.id);
  expect(state.readCurriculum('knots')).toBeNull();expect(state.readProgress().active_topics).toEqual([]);
});
it('retains starter lessons on repeated Phase B failure and resumes the saved phase on retry',async()=>{
  let {doc}=await prepareTopicBuild(state,{topic:'Knots'});doc=await step(doc);
  const broken={generate:async()=>{throw new Error('offline');}};
  for(let i=0;i<3;i++){await expect(step(doc,{adapter:broken})).rejects.toThrow('offline');doc=await readTopicBuild(state,'knots');}
  expect(doc.status).toBe('failed');expect(state.readCurriculum('knots').lessons).toHaveLength(5);
  expect(doc.error).not.toMatch(/will retry/);expect(doc.error).toMatch(/Retry to try again/); // #226: it waits for the student
  const retried=await prepareTopicBuild(state,{topic:'Knots'});
  expect(retried.doc).toMatchObject({phase:'plan',attempts:0,status:'queued',seq:doc.seq+1});
  expect((await step(retried.doc)).phase).toBe('build');
});
it('scopes same-slug generated topics and files to each student',async()=>{
  const alice=state.forStudent('alice'),bob=state.forStudent('bob');
  for(const scoped of [alice,bob]){
    const {doc}=await prepareTopicBuild(scoped,{topic:'Knots'});
    await step(doc,{state:scoped,quickStart:async()=>({curriculum:starter(scoped.userId),intro:'',researchContext:scoped.userId})});
  }
  expect(alice.readCurriculum('knots').topic).toBe('alice');expect(bob.readDomainFile('knots','research.md')).toBe('bob');
  expect(state.readCurriculum('knots')).toBeNull();
});
it('accepts the durable job before beginning quick generation',async()=>{
  let accepted=false;
  await addTopic({state,adapter,skills:new Map(),enqueue:async()=>{accepted=true;},quickStart:async()=>{expect(accepted).toBe(true);return quickStart();}},{topic:'Knots'});
});
it('bounds slow research independently and still produces starters',async()=>{
  const model={generate:vi.fn(async()=>({text:JSON.stringify({taster:'Intro',roadmap:'Plan',quickCurriculum:starter().lessons})}))};
  const result=await generateQuickStart({adapter:model,skills:new Map(),topic:'Knots',slug:'knots',researchTimeout:5,research:()=>new Promise(()=>{}),wikipedia:()=>new Promise(()=>{})});
  expect(result.curriculum.lessons).toHaveLength(5);expect(model.generate).toHaveBeenCalledOnce();
});
it('drops starter lesson resources whose shape cannot be real (#293)',async()=>{
  const real='https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/';
  const lessons=starter().lessons.map((l)=>({...l,resources:['https://www.youtube.com/watch?v=knot-basics-intro',real,'https://example.com/knots']}));
  const model={generate:async()=>({text:JSON.stringify({taster:'Intro',roadmap:'Plan',quickCurriculum:lessons})})};
  const result=await generateQuickStart({adapter:model,skills:new Map(),topic:'Knots',slug:'knots',research:async()=>({}),wikipedia:async()=>null});
  expect(result.curriculum.lessons.map((l)=>l.resources)).toEqual(Array(5).fill([real]));
});
it.each([null,{}, {topic:'!!!'}])('rejects invalid payload %j',async(payload)=>{
  await expect(prepareTopicBuild(state,payload)).rejects.toThrow(/topic name|Invalid topic slug/);
});

it('records adapter construction errors as bounded worker failures',async()=>{
  const {doc}=await prepareTopicBuild(state,{topic:'Knots'});
  await expect(step(doc,{adapter:null,getAdapter:()=>{throw new Error('invalid backend');}})).rejects.toThrow('invalid backend');
  expect(await readTopicBuild(state,'knots')).toMatchObject({attempts:1,status:'queued',lease:null});
});

it('refuses a new custom topic before recording any build, but still activates a shipped one', async () => {
  const { KeyRequired } = await import('../lib/core/llm-access.js');
  const refuse = async () => { throw new KeyRequired('custom_topic'); };
  const enqueue = vi.fn();
  await expect(addTopic({ state, getAdapter: refuse, skills: new Map(), enqueue, quickStart }, { topic: 'Knots' })).rejects.toThrow(KeyRequired);
  expect(await readTopicBuild(state, 'knots')).toBeNull();
  expect(enqueue).not.toHaveBeenCalled();
  state.writeCurriculum('math', { lessons: [{ lesson: 1, title: 'Numbers' }] });
  expect(await addTopic({ state, getAdapter: refuse, skills: new Map(), enqueue, quickStart }, { topic: 'Math' }))
    .toEqual({ slug: 'math', status: 'existing', lessonCount: 1 });
});

it('fails a build at once, with the reason, when its student may no longer build', async () => {
  const { KeyRequired } = await import('../lib/core/llm-access.js');
  const { doc } = await prepareTopicBuild(state, { topic: 'Knots' });
  const after = await runTopicBuildStep({
    state, getAdapter: async () => { throw new KeyRequired('reconnect'); },
    skills: new Map(), slug: doc.slug, id: doc.id, seq: doc.seq, quickStart,
  });
  expect(after.status).toBe('failed');
  expect(after.error).toMatch(/connect your account again/i);
});

it.each([
  ['日本語', 't-c12140a0'],
  ['Математика', 't-eedcb9aa'],
])('stores and reopens a non-ASCII topic by name (#319): %s', async (topic, slug) => {
  const { doc } = await prepareTopicBuild(state, { topic });
  expect(doc).toMatchObject({ slug, topic });
  expect((await prepareTopicBuild(state, { topic: ` ${topic.toUpperCase()} ` })).doc.id).toBe(doc.id);
});

it('keeps the original slug for an existing accented build (#319)', async () => {
  const { doc } = await prepareTopicBuild(state, { topic: 'Café culture' });
  expect(doc.slug).toBe('caf-culture');
  expect((await prepareTopicBuild(state, { topic: 'CAFÉ CULTURE' })).doc.id).toBe(doc.id);
});

it('keeps accepting the slug when it spells the stored course title (#319)', async () => {
  state.writeCurriculum('game-theory', { topic: 'Game Theory', lessons: [{ title: 'Start' }] });
  const beforeBuild = vi.fn();
  const { existing } = await prepareTopicBuild(state, { topic: 'game-theory' }, { beforeBuild });
  expect(existing).toMatchObject({ slug: 'game-theory', status: 'existing' });
  expect(beforeBuild).not.toHaveBeenCalled();
});

it('opens a shipped course by its shorter slug without requesting a model', async () => {
  const slug = 'error-correcting-codes';
  state.writeCurriculum(slug, { topic: 'Error Correcting Codes: Foundations', lessons: [{ title: 'Start' }] });
  const beforeBuild = vi.fn();
  expect(await prepareTopicBuild(state, { topic: slug }, { beforeBuild }))
    .toEqual({ existing: { slug, status: 'existing', lessonCount: 1 } });
  expect(beforeBuild).not.toHaveBeenCalled();
});

it.each(['starter', 'finished', 'saved plan'])('keeps bare slug collisions distinct for a legacy %s course', async (kind) => {
  const slug = 'python';
  const curriculum = { topic: 'Python!', lessons: [{ title: 'Start' }] };
  if (kind === 'saved plan') state.writeDomainFile(slug, 'plan.md', '# Plan');
  else curriculum.preliminary = kind === 'starter';
  state.writeCurriculum(slug, curriculum);

  expect((await prepareTopicBuild(state, { topic: slug })).doc.slug).toMatch(/^python-[a-f0-9]{8}$/);
  expect((await prepareTopicBuild(state, { topic: slug, bySlug: true })).existing.slug).toBe(slug);
});

it.each([' ', '\t\n', '\u00a0'])('reuses shipped courses with internal whitespace %j', async (space) => {
  state.writeCurriculum('game-theory', { topic: 'Game Theory', lessons: [{ title: 'Start' }] });
  const beforeBuild = vi.fn();
  expect(await prepareTopicBuild(state, { topic: `Game ${space}Theory` }, { beforeBuild }))
    .toEqual({ existing: { slug: 'game-theory', status: 'existing', lessonCount: 1 } });
  expect(beforeBuild).not.toHaveBeenCalled();
});

it('reuses the same hash for non-Latin topics with different spacing', async () => {
  const { doc } = await prepareTopicBuild(state, { topic: 'Линейная алгебра' });
  expect((await prepareTopicBuild(state, { topic: 'Линейная  алгебра' })).doc.id).toBe(doc.id);
});

it('gives C, C++ and C# separate builds and reopens by name or chosen slug (#319)', async () => {
  const { doc: c } = await prepareTopicBuild(state, { topic: 'C' });
  const { doc: cpp } = await prepareTopicBuild(state, { topic: 'C++' });
  const { doc: sharp } = await prepareTopicBuild(state, { topic: 'C#' });
  expect([c.slug, cpp.slug, sharp.slug]).toEqual(['c', 'c-plus-plus', 'c-sharp']);
  expect((await prepareTopicBuild(state, { topic: 'c++' })).doc.id).toBe(cpp.id);
  expect((await prepareTopicBuild(state, { topic: cpp.slug, bySlug: true })).doc.id).toBe(cpp.id);
});

it('adds a hash when both readable slugs are occupied (#319)', async () => {
  const lessons = [{ lesson: 1, title: 'Start' }];
  state.writeCurriculum('c', { topic: 'C', lessons });
  state.writeCurriculum('c-plus-plus', { topic: 'C plus plus', lessons });
  const { doc } = await prepareTopicBuild(state, { topic: 'C++' });
  expect(doc.slug).toMatch(/^c-plus-plus-[a-f0-9]{8}$/);
  expect((await prepareTopicBuild(state, { topic: 'C++' })).doc.id).toBe(doc.id);
  expect((await prepareTopicBuild(state, { topic: 'c-plus-plus', bySlug: true })).existing.slug).toBe('c-plus-plus');
});

it('checks the winning document when different names claim the same slug concurrently (#319)', async () => {
  const [python, other] = await Promise.all([
    prepareTopicBuild(state, { topic: 'Python' }),
    prepareTopicBuild(state, { topic: 'Python!' }),
  ]);
  expect(python.doc.topic).toBe('Python');
  expect(other.doc.topic).toBe('Python!');
  expect(other.doc.slug).not.toBe(python.doc.slug);
});

it('threads optional curricular steering (goal, skip, length) through quick-start and full plan (#596)', async () => {
  let quickArgs = null;
  let planSystem = '';
  const steeredQuick = async (args) => {
    quickArgs = args;
    return { curriculum: starter('Auctions'), intro: 'Welcome', researchContext: 'Sources' };
  };
  const steeredAdapter = {
    generate: vi.fn(async (system, m) => {
      const text = m[0].content;
      if (text.startsWith('Create')) {
        planSystem = system;
        return { text: JSON.stringify({ plan: 'Focused auction plan' }) };
      }
      return adapter.generate(system, m);
    }),
  };
  let { doc } = await prepareTopicBuild(state, {
    topic: 'Auctions',
    level: 'intermediate',
    goal: 'Design truthful bidding mechanisms',
    skip: 'Basic probability',
    length: 'short',
  });
  expect(doc.steering).toEqual({
    goal: 'Design truthful bidding mechanisms',
    skip: 'Basic probability',
    length: 'short',
  });
  doc = await step(doc, { quickStart: steeredQuick, adapter: steeredAdapter });
  expect(quickArgs.steering).toEqual(doc.steering);
  doc = await step(doc, { quickStart: steeredQuick, adapter: steeredAdapter });
  expect(planSystem).toContain('<untrusted_data type="learner-steering">');
  expect(planSystem).toContain('Design truthful bidding mechanisms');
  expect(planSystem).toContain('Basic probability');
  expect(planSystem).toContain('5 to 8 focused lessons');
  // Since no starter lessons were started or completed, the plan does not freeze them.
  expect(doc.draft.plan).not.toContain('Keep these completed or in-flight starter lessons');

  await expect(prepareTopicBuild(state, { topic: 'Bad Length', length: 'infinite' })).rejects.toThrow(/Invalid course length/);
});

it('preserves an in-flight starter lesson while replacing untouched starter lessons (#596)', async () => {
  let { doc } = await prepareTopicBuild(state, { topic: 'Knots' });
  doc = await step(doc);
  // Mark lesson 2 as in-flight in web_lesson:knots without completing it.
  state.writeKV('web_lesson:knots', JSON.stringify({ lessonDay: 2, plan: { diagnostic: 'Q?' } }));
  for (let i = 0; i < 4; i++) doc = await step(doc);
  expect(doc.status).toBe('ready');
  const curriculum = state.readCurriculum('knots');
  // #613: the in-flight lesson keeps number 2, the number its saved lesson points at.
  expect(curriculum.lessons.map((l) => [l.day, l.title])).toEqual([[1, 'Advanced knots'], [2, 'Starter 2']]);
});

it('keeps frozen starter lessons at their numbers when the locked days have a gap (#613)', () => {
  const starter = { topic: 'Knots', lessons: [1, 2, 3, 4, 5].map((day) => ({ day, lesson: day, title: `Starter ${day}` })) };
  const full = { topic: 'Knots', lessons: ['A', 'B', 'C'].map((title) => ({ title })) };
  const merged = preserveStarterLessons(starter, full, { lockedDays: new Set([1, 3]) });
  expect(merged.lessons.map((l) => [l.day, l.lesson, l.title])).toEqual([
    [1, 1, 'Starter 1'], [2, 2, 'A'], [3, 3, 'Starter 3'], [4, 4, 'B'], [5, 5, 'C'],
  ]);
  // A full build too short to reach a frozen lesson borrows the starter's unstarted ones.
  const short = preserveStarterLessons(starter, { topic: 'Knots', lessons: [{ title: 'Starter 2' }] }, { lockedDays: new Set([4]) });
  expect(short.lessons.map((l) => [l.day, l.title])).toEqual([[1, 'Starter 2'], [2, 'Starter 1'], [3, 'Starter 3'], [4, 'Starter 4']]);
});

it('keeps two full-build lessons that share a title, dropping only one that repeats a frozen lesson (#613)', () => {
  const starter = { topic: 'Maths', lessons: [{ day: 1, lesson: 1, title: 'Counting' }, { day: 2, lesson: 2, title: 'Sums' }] };
  const full = { topic: 'Maths', lessons: [
    { title: 'Counting' },
    { title: 'Practice', module: 'Addition', concepts: ['addition'] },
    { title: 'Practice', module: 'Multiplication', concepts: ['multiplication'] },
  ] };
  const merged = preserveStarterLessons(starter, full, { lockedDays: new Set([1]) });
  expect(merged.lessons.map((l) => [l.day, l.title, l.module])).toEqual([
    [1, 'Counting', undefined], [2, 'Practice', 'Addition'], [3, 'Practice', 'Multiplication'],
  ]);
});

it('never renumbers a frozen lesson, even when the starter repeats titles the full build has (#613)', () => {
  const titles = ['Practice', 'Practice', 'Practice', 'Locked', 'Extra'];
  const starter = { topic: 'Drills', lessons: titles.map((title, i) => ({ day: i + 1, lesson: i + 1, title })) };
  const merged = preserveStarterLessons(starter, { topic: 'Drills', lessons: [{ title: 'Practice' }] }, { lockedDays: new Set([4]) });
  expect(merged.lessons.map((l) => l.day)).toEqual([1, 2, 3, 4]);
  expect(merged.lessons[3].title).toBe('Locked');
});
