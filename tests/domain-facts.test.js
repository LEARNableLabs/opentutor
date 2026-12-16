import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (domain, file) => readFileSync(
  new URL(`../skills/tutor/domains/${domain}/${file}`, import.meta.url), 'utf8',
);

describe('shipped course facts reviewed in #477', () => {
  it('teaches exposed fluid boiling below the Armstrong limit', () => {
    const domain = 'mars-terraforming';
    const lesson = JSON.parse(read(domain, 'curriculum.json')).lessons.find(({ lesson }) => lesson === 8);
    expect(lesson.title).toMatch(/saliva.*boil/i);
    expect(read(domain, 'resources.md')).toContain(`### Lesson 8: ${lesson.title}`);
    expect(read(domain, 'teaching-notes.md')).toMatch(/exposed body fluids can boil.*circulating blood/i);
  });

  it('distinguishes the Metonic pointer, month count and lunar train', () => {
    const resources = read('antikythera-mechanism', 'resources.md');
    const lesson = resources.split('### Lesson 12:')[1].split('### Lesson 13:')[0];
    expect(lesson).toMatch(/5\/19 turns per year/);
    expect(lesson).toMatch(/235\/19 synodic months per year/);
    expect(lesson).toMatch(/127-tooth gear.*mean lunar sidereal train.*254\/19 turns per year/);
  });

  it('attributes the TV appearance anecdote to Goldman and the later rule to Mandelbrot', () => {
    const resources = read('lindy-effect', 'resources.md');
    const goldman = resources.split('\n').find((line) => line.startsWith('- **Albert Goldman'));
    expect(goldman).toMatch(/frequent TV appearances.*occasional appearances/);
    expect(goldman).toMatch(/Goldman questions.*Mandelbrot later/);
  });

  it('explains how Lindy behavior can coexist with rising individual risk', () => {
    const domain = 'lindy-effect';
    const notes = read(domain, 'teaching-notes.md');
    expect(notes).toMatch(/90-year-old.*less.*20-year-old/);
    expect(notes).toMatch(/individual risk rises with age.*uncertain/i);
    for (const file of ['curriculum.json', 'concept-map.md', 'resources.md', 'teacher.md', 'teaching-notes.md']) {
      expect(read(domain, file)).not.toMatch(/Lindy (?:applies only|only covers|needs)|effect is limited to non-perishable/);
    }
  });

  it('labels the own-behavior and observer contrast as the actor–observer effect', () => {
    const resources = read('extreme-ownership', 'resources.md');
    expect(resources).toMatch(/\*\*Actor–observer effect\*\*.*dictionary\.apa\.org\/actor-observer-effect.*own behavior.*same behavior/);
  });
});

describe('Fermi Paradox course facts reviewed in #485', () => {
  const domain = 'fermi-paradox';
  const lessons = JSON.parse(read(domain, 'curriculum.json')).lessons;
  const notes = read(domain, 'teaching-notes.md');
  const resources = read(domain, 'resources.md');

  it('teaches rare abiogenesis as a possible early Great Filter', () => {
    expect(notes).toMatch(/L15 and L17:.*Sandberg.*rare abiogenesis.*early filter.*future filter/i);
    for (const lesson of [15, 17]) {
      expect(lessons.find((entry) => entry.lesson === lesson).resources)
        .toContain('https://arxiv.org/abs/1806.02404');
    }
  });

  it('uses the linked K2-18b reanalyses to assess the DMS and DMDS claim', () => {
    expect(notes).toMatch(/L21.*Luque et al\..*NIRISS, NIRSpec and MIRI.*insufficient evidence for DMS\/DMDS/i);
    const teacher = read(domain, 'teacher.md');
    expect(teacher).toMatch(/K2-18b.*linked.*reanalys/i);
    for (const file of [notes, teacher, resources]) {
      expect(file).not.toMatch(/V13|counter-view is prose-only/);
    }
    const lesson = lessons.find((entry) => entry.lesson === 21);
    const lessonResources = resources.split('### Lesson 21:')[1].split('### Lesson 22:')[0];
    for (const paper of ['2505.13407', '2508.05961']) {
      const url = `https://arxiv.org/pdf/${paper}`;
      expect(lesson.resources).toContain(url);
      expect(lessonResources).toContain(url);
    }
  });

  it('uses the linked Mills counter-view to compare hard steps with environmental windows', () => {
    const pennState = 'https://iee.psu.edu/news/does-planetary-evolution-favor-human-life-study-ups-odds-were-not-alone';
    const mills = 'https://arxiv.org/abs/2408.10293v1';
    const lesson16 = resources.split('### Lesson 16:')[1].split('### Lesson 17:')[0];
    const lesson19 = resources.split('### Lesson 19:')[1].split('### Lesson 20:')[0];
    expect(notes).toMatch(/L16 counter-view.*linked Penn State.*environmental windows/i);
    expect(notes).toMatch(/V7.*verified.*Penn State.*Mills/i);
    expect(resources).not.toMatch(/BLOCK V7/);
    expect(lessons.find((entry) => entry.lesson === 16).resources).toContain(pennState);
    expect(lessons.find((entry) => entry.lesson === 19).resources).toContain(mills);
    expect(lesson16).toMatch(/successive environmental windows/);
    expect(lesson16).toContain(pennState);
    expect(lesson19).toContain(mills);
  });

  it('attributes one in six to Ord’s estimate of existential risk over the coming century', () => {
    const transcript = 'https://www.nti.org/wp-content/uploads/2021/09/Toby_Ord_Seminar_Transcript.pdf';
    const lesson29 = resources.split('### Lesson 29:')[1].split('### Lesson 30:')[0];
    expect(lesson29).toMatch(/Ord estimates existential risk over the coming century at roughly one in six/);
    expect(lesson29).toMatch(/permanent loss of humanity’s long-term potential/);
    expect(lesson29).not.toMatch(/civilization-ending catastrophe|concrete and measurable/);
    expect(lesson29).toContain(transcript);
    expect(lessons.find((entry) => entry.lesson === 29).resources).toContain(transcript);
    expect(notes).toMatch(/recoverable collapse may delay interstellar expansion/);
    expect(notes).toMatch(/estimate alone cannot establish the probability of a future Great Filter/);
  });

  it('defines Bryson’s η-Earth as planets per star and specifies the sample', () => {
    const conceptMap = read(domain, 'concept-map.md');
    expect(conceptMap).toMatch(/η-Earth.*mean number.*habitable zone.*per star/);
    expect(conceptMap).toMatch(/0\.5–1\.5 Earth radii.*4,800–6,300 K.*main-sequence dwarfs/);
    expect(conceptMap).toMatch(/host fraction.*at least one/);
    for (const [lesson, next] of [[8, 9], [13, 14]]) {
      const lessonResources = resources.split(`### Lesson ${lesson}:`)[1].split(`### Lesson ${next}:`)[0];
      expect(lessonResources).toMatch(/0\.37–0\.60 planets per star.*conservative habitable zone/);
    }
  });

  it('credits Bennett, Hanson and Riedel for the aestivation rebuttal', () => {
    expect(notes).toMatch(/L27: Bennett, Hanson & Riedel 2019/);
    expect(notes).toMatch(/Bennett, Hanson & Riedel 2019, arXiv:1902\.06730/);
    expect(resources).toMatch(/Bennett, Hanson, Riedel.*1902\.06730/);
  });
});
