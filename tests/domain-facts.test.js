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
