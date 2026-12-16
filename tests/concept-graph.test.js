import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { parseConceptGraph, checkPrerequisites, getDependents } from '../lib/core/concept-graph.js';

describe('parseConceptGraph', () => {
  it('reads a numbered prerequisite as the concept with that number', () => {
    const graph = parseConceptGraph([
      '1. **Homo economicus** — the benchmark agent.',
      '2. **Expected utility and risk aversion** — gambles. Depends on: 1',
      '3. **Exponential discounting** — a constant factor. Depends on: 1, 2',
    ].join('\n'));
    expect(graph.dependencies.get('exponential discounting')).toEqual(['homo economicus', 'expected utility and risk aversion']);
    expect(getDependents(graph, 'Homo economicus')).toEqual(['expected utility and risk aversion', 'exponential discounting']);
  });

  it('keeps named prerequisites as they are', () => {
    const graph = parseConceptGraph('1. **Heuristics** — shortcuts.\n2. **Biases** — errors. Depends on: heuristics');
    expect(graph.dependencies.get('biases')).toEqual(['heuristics']);
  });

  it('finds no unknown prerequisite in the rebuilt behavioral-economics map', () => {
    const graph = parseConceptGraph(fs.readFileSync('skills/tutor/domains/behavioral-economics/concept-map.md', 'utf8'));
    const mastered = new Map(graph.concepts.map((c) => [c.toLowerCase(), { level: 'mastered' }]));
    expect(checkPrerequisites(graph, mastered, 'Exponential discounting')).toMatchObject({ ready: true, blocking: [] });
    expect(getDependents(graph, 'Homo economicus')).toContain('exponential discounting');
  });
});
