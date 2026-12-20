import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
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

  it('matches a name containing "and" or commas before splitting the list', () => {
    const graph = parseConceptGraph([
      '1. **Expected utility and risk aversion** — gambles.',
      '2. **Supply, demand, and equilibrium** — markets.',
      '3. **Framing** — descriptions. Depends on: expected utility and risk aversion, Supply, demand, and equilibrium',
    ].join('\n'));
    expect(graph.dependencies.get('framing')).toEqual(['expected utility and risk aversion', 'supply, demand, and equilibrium']);
    expect(graph.external.get('framing')).toBeUndefined();
  });

  it('splits on a whole-word "and" only when the parts are concepts', () => {
    const graph = parseConceptGraph([
      '1. **Varroa monitoring** — counts.',
      '2. **Treatment timing** — when.',
      '3. **IPM planning** — strategy. Depends on: varroa monitoring and treatment timing, high-school idea of force',
    ].join('\n'));
    expect(graph.dependencies.get('ipm planning')).toEqual(['varroa monitoring', 'treatment timing']);
    expect(graph.external.get('ipm planning')).toEqual(['high-school idea of force']);
  });

  it('expands ranges, reads numbers with notes, and drops side notes', () => {
    const graph = parseConceptGraph([
      '1. **A one** — x.',
      '2. **B two** — x.',
      '3. **C three** — x.',
      '4. **D four** — x. Depends on: 1–3',
      '5. **E five** — x. Depends on: 2 (L2), 4; previews 6',
      '6. **F six** — x. Depends on: 1 (L10, L11)',
    ].join('\n'));
    expect(graph.dependencies.get('d four')).toEqual(['a one', 'b two', 'c three']);
    expect(graph.dependencies.get('e five')).toEqual(['b two', 'd four']);
    expect(graph.dependencies.get('f six')).toEqual(['a one']);
    expect(graph.external.size).toBe(0);
  });

  it('reads "all of the above" as every concept listed before', () => {
    const graph = parseConceptGraph([
      '1. **Alpha** — x.',
      '2. **Beta** — x. Depends on: 1',
      '3. **Gamma** — x. Depends on: all of the above',
      '4. **Delta** — x. Depends on: All previous concepts',
    ].join('\n'));
    expect(graph.dependencies.get('gamma')).toEqual(['alpha', 'beta']);
    expect(graph.dependencies.get('delta')).toEqual(['alpha', 'beta', 'gamma']);
  });

  it('matches loosely: case, plurals, articles and a parenthesized abbreviation', () => {
    const graph = parseConceptGraph([
      '1. **Causal tree** — x.',
      '2. **Structure-activity relationship (SAR)** — x.',
      '3. **Causal forests** — x. Depends on: causal trees, SAR',
    ].join('\n'));
    expect(graph.dependencies.get('causal forests')).toEqual(['causal tree', 'structure-activity relationship (sar)']);
  });

  it('reads prose dependency lines without taking the explanation as prerequisites', () => {
    const graph = parseConceptGraph([
      '1. **Narrative levels** — x.',
      '2. **Metalepsis** — x.',
      '3. **Frame narratives** — x.',
      '- **Frame narratives** depend on **Narrative levels** and **Metalepsis** because stories nest, and so on',
    ].join('\n'));
    expect(graph.dependencies.get('frame narratives')).toEqual(['narrative levels', 'metalepsis']);
    expect(graph.external.get('frame narratives')).toBeUndefined();
  });

  const shipped = (domain) => parseConceptGraph(fs.readFileSync(path.join('skills/tutor/domains', domain, 'concept-map.md'), 'utf8'));

  it('keeps a prerequisite whose name starts with a digit', () => {
    expect(shipped('cnc-machining').dependencies.get('parallel finishing')).toEqual(['3d toolpaths']);
    expect(shipped('speedcubing').dependencies.get('full oll')).toEqual(['2-look oll']);
  });

  it('does not read a prerequisite list as the subject it belongs to', () => {
    const graph = shipped('game-theory');
    expect(graph.dependencies.get('mixed strategy nash equilibrium')).toEqual(['mixed strategy', 'nash equilibrium']);
    expect(checkPrerequisites(graph, new Map(), 'mixed strategy nash equilibrium').ready).toBe(false);
  });

  it('reads a bold "a + b" as two prerequisites, not a concept of its own', () => {
    const graph = shipped('bioethics');
    expect(graph.concepts).not.toContain('informed consent + data ownership');
    expect(graph.dependencies.get('digital consent')).toEqual(['informed consent', 'data ownership']);
    // A + inside a name is part of it.
    expect(shipped('database-internals').concepts).toContain('B+ trees');
  });

  it('keeps a bold name whole when it contains a period or "as"', () => {
    expect(shipped('philosophy-of-language').dependencies.get('compositionality')).toContain('sense vs. reference');
  });

  it('resolves a concept named only in symbols', () => {
    expect(shipped('algebraic-topology').dependencies.get('homology groups')).toEqual(expect.arrayContaining(['∂∂ = 0']));
  });

  it('never reads an arrow diagram as a concept', () => {
    expect(shipped('microeconomics').dependencies.get('repeated games')).toEqual(['game theory', 'nash equilibrium']);
    expect(shipped('urban-planning').concepts.filter((c) => c.includes('→'))).toEqual([]);
  });

  it('reads "depends on" without a colon after a description, keeping only concepts', () => {
    expect(shipped('soil-ecology').dependencies.get('water holding capacity (whc)')).toContain('organic matter');
    // "accumulation depends on climate but also affects structure and CEC" is discussion, not a list.
    expect(shipped('soil-science').dependencies.get('organic matter')).toBeUndefined();
    const graph = parseConceptGraph('1. **Length** — x.\n2. **Pitch** — depends on whether you change the length or the mood');
    expect(graph.external.get('pitch')).toBeUndefined();
  });

  it('prefers separate prerequisites to a loose match on the whole list', () => {
    expect(shipped('epigenetics').dependencies.get('crispr epigenome editing')).toEqual(['chromatin remodeling', 'histone modifications']);
  });

  it('resolves numbers joined by "and"', () => {
    const graph = parseConceptGraph('1. **Alpha** — x.\n2. **Beta** — x.\n3. **Delta** — x.\n4. **Gamma** — x. Depends on: 1 and 2\n5. **Zeta** — x. Depends on: 1-2 and delta');
    expect(graph.dependencies.get('gamma')).toEqual(['alpha', 'beta']);
    expect(graph.dependencies.get('zeta')).toEqual(['alpha', 'beta', 'delta']);
    expect(graph.external.size).toBe(0);
  });

  it('takes the subjects of a prose dependency from its own sentence', () => {
    const graph = shipped('financial-derivatives');
    expect(graph.dependencies.get('black-scholes formula') ?? []).not.toContain('delta');
    expect(graph.dependencies.get('gamma')).toContain('delta');
    // "builds on forward contracts but adds **clearinghouse** and **marking to market** features"
    expect(graph.dependencies.get('futures mechanics')).toEqual(['forward contracts']);
    // "require **interrupts** (obviously) but also **registers**" goes on with the list.
    expect(shipped('embedded-systems').dependencies.get('isrs')).toEqual(expect.arrayContaining(['interrupts', 'registers']));
  });

  it('resolves every prerequisite edge in the shipped concept maps to a concept of that map', () => {
    const dir = 'skills/tutor/domains';
    let edges = 0;
    let external = 0;
    const unresolved = [];
    for (const domain of fs.readdirSync(dir)) {
      const file = path.join(dir, domain, 'concept-map.md');
      if (!fs.existsSync(file)) continue;
      const graph = parseConceptGraph(fs.readFileSync(file, 'utf8'));
      const known = new Set(graph.concepts.map((c) => c.toLowerCase()));
      for (const [concept, deps] of graph.dependencies) {
        for (const dep of deps) {
          edges++;
          if (!known.has(dep)) unresolved.push(`${domain}: ${concept} -> ${dep}`);
        }
      }
      for (const [, texts] of graph.external) external += texts.length;
    }
    // Before #615 the parser left 2,992 of 12,017 entries pointing at no concept.
    expect(unresolved).toEqual([]);
    expect(edges).toBeGreaterThan(11_000);
    // What is left is genuine free text ("high-school idea of force"), kept apart; it shouldn't grow unnoticed.
    expect(external).toBeLessThan(1_700);
  });
});
