/**
 * Concept graph — parse concept-map.md into a dependency graph.
 * Supports credit propagation, prerequisite gating, and mastery tracking.
 */

// Words that can sit in front of a prerequisite without being part of its name.
const LEAD_WORDS = /^(?:and|or|both|also|plus|understanding(?:\s+of)?|knowledge\s+of|the|a|an)\s+/i;
// "all of the above", "all previous concepts", "everything before", bare "all".
const ALL_PRIOR = /^(?:all|everything)(?:\s+of)?(?:\s+the)?(?:\s+(?:above|previous|prior|preceding|earlier|foregoing|before))?(?:\s+(?:concepts?|topics?|lessons?|ideas?|items?|material))?(?:\s+(?:above|before|so\s+far|first))?$/i;
const NO_PREREQ = /^(?:none|nothing|n\/a|—|-|foundational|no prerequisites?)$/i;
// A note beside the list rather than a prerequisite: "11; previews 16".
const NOTE = /^(?:previews?|foreshadows?|see|cf\.?|compare)\b/i;
const RANGE = /^(?:concepts?\s+|#)?(\d+)\s*(?:–|—|-|to|through)\s*#?(\d+)(?:\s*[(:;].*)?$/i;
const NUMBER_WITH_NOTE = /^(?:concept\s+|#)?(\d+)(?![\d]|\s*[–—-]\s*\d)(?:\s*[(:;.,\-—–].*|\s+\(.*)?$/i;

/** A loose form of a name for matching: case, punctuation, parentheticals, articles and plurals don't count. */
function normalizeName(name) {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(?:the|a|an)\s+/, '')
    .split(' ')
    .map((w) => (w.length > 3 && /s$/.test(w) && !/(?:ss|us|is)$/.test(w) ? w.slice(0, -1) : w))
    .join(' ');
}

/** Split on a separator only where it is outside parentheses. */
function splitTopLevel(text, separator) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const ch of text) {
    if (ch === '(' || ch === '[') depth++;
    else if ((ch === ')' || ch === ']') && depth > 0) depth--;
    if (depth === 0 && separator.test(ch)) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}

function cleanEntry(entry) {
  let e = entry.replace(/\*\*/g, '').replace(/`/g, '').trim();
  // "(external: machine learning basics)" — an explicit outside prerequisite.
  e = e.replace(/^\((.*)\)$/, '$1').replace(/^external:\s*/i, '');
  e = e.replace(/[.;:]+$/, '').trim();
  // An unbalanced closing parenthesis left from "(depends on: x)".
  if ((e.match(/\)/g) || []).length > (e.match(/\(/g) || []).length) e = e.replace(/\)+$/, '').trim();
  let previous;
  do {
    previous = e;
    e = e.replace(LEAD_WORDS, '');
  } while (e !== previous);
  return e;
}

/** The prerequisites in a prose line: the text up to its explanation, which starts at the first such
 *  word or mark outside a bold name ("**sense vs. reference**"). */
function clauseOf(text) {
  const masked = text.replace(/\*\*[^*]+\*\*/g, (name) => '*'.repeat(name.length));
  return text.slice(0, masked.split(/\s+(?:because|since|so|as|but(?!\s+also)|which|while|whereas|although|—|–|-)\s+|[;:]\s|\.\s|\.$/)[0].length);
}

/**
 * Parse concept-map.md into a dependency graph.
 *
 * `dependencies` holds only edges between concepts of this map (lowercase names).
 * Prerequisites that name nothing in the map ("high-school idea of force") are kept
 * apart in `external`, so they never pose as concepts a student could master here.
 * @returns {{ concepts: string[], dependencies: Map<string, string[]>, external: Map<string, string[]> }}
 */
export function parseConceptGraph(conceptMapMd) {
  if (!conceptMapMd) return { concepts: [], dependencies: new Map(), external: new Map() };

  const concepts = [];
  const lines = conceptMapMd.split('\n');
  // A numbered list can name a prerequisite by its number ("Depends on: 1, 3").
  const numbered = new Map();
  // [subject, raw prerequisite text, bold names after the verb, whether to drop what names no concept] in file order.
  const raw = [];

  for (const line of lines) {
    const bold = [...line.matchAll(/\*\*([^*]+)\*\*/g)];
    if (!bold.length) continue;
    const first = bold[0][1].trim();
    const number = line.match(/^\s*(\d+)\.\s+\*\*/)?.[1];
    for (const m of bold) {
      const concept = m[1].trim();
      // "**Game theory → Nash equilibrium**" is a diagram of concepts, never one itself.
      if (/→|->|⇒|↔/.test(concept)) continue;
      // "**informed consent + data ownership**" in prose refers to two concepts; only the numbered list declares one.
      if (/\s\+\s/.test(concept.replace(/\([^)]*\)/g, '')) && !(number && m === bold[0])) continue;
      if (concept && !concepts.includes(concept)) concepts.push(concept);
    }
    if (number && !numbered.has(number)) numbered.set(number, first.toLowerCase());

    // List form: "... Depends on: 1, 3" or "(depends on: trickster archetype)".
    const list = line.match(/\bdepends?\s+on:\s*(.+)/i);
    if (list) {
      raw.push([first.toLowerCase(), list[1], []]);
      continue;
    }
    // Prose form: "**X** (and **Y**) depend(s) on / requires / builds on [understanding] **Z** because ...".
    const verb = line.match(/\*\*\s*(?:\([^)]*\)\s*)?(?:(?:all|both)\s+)?(?:depends?\s+on|requires?|builds?\s+on)\s+/i);
    if (!verb) {
      // "- **Water holding capacity** — depends on organic matter and structure", or further into the
      // line when the prerequisites are bold. It is loose prose, so only what names a concept counts.
      const loose = line.match(/^\s*(?:\d+\.|[-*])\s+\*\*[^*]+\*\*(.*?)\bdepends\s+on\s+(.+)/i);
      if (loose) {
        const clause = clauseOf(loose[2]);
        const named = [...clause.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]);
        if (named.length || /^\s*[—–-]\s*$/.test(loose[1])) raw.push([first.toLowerCase(), clause, named, true]);
      }
      continue;
    }
    const verbEnd = verb.index + verb[0].length;
    // Earlier sentences on the line have their own subjects. The verb match starts at the closing ** of its own.
    const before = line.slice(0, verb.index).replace(/\*\*[^*]+\*\*/g, (name) => '*'.repeat(name.length));
    const sentence = Math.max(...['. ', '; '].map((end) => before.lastIndexOf(end)));
    const subjects = bold.filter((m) => m.index > sentence && m.index < verb.index).map((m) => m[1].trim().toLowerCase());
    const after = line.slice(verbEnd);
    const clause = clauseOf(after);
    const named = [...clause.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]);
    for (const subject of subjects) raw.push([subject, clause, named]);
  }

  // Every way a prerequisite may name a concept: exact, loose, or its abbreviation in parentheses.
  const byName = new Map();
  // "1–4" or "(2)" must go through the numbered list, not match a name. An exact name may be all
  // symbols ("∂∂ = 0"); a loose one, its symbols gone, needs a letter.
  const remember = (key, concept, pattern = /\p{L}/u) => {
    if (pattern.test(key) && !byName.has(key)) byName.set(key, concept);
  };
  for (const concept of concepts) remember(concept.toLowerCase(), concept.toLowerCase(), /[^\d\s#()[\].,:;–—-]/u);
  for (const concept of concepts) remember(normalizeName(concept), concept.toLowerCase());
  for (const concept of concepts) {
    for (const [, inner] of concept.matchAll(/\(([^)]+)\)/g)) {
      remember(normalizeName(inner), concept.toLowerCase());
    }
  }
  // A concept is never its own prerequisite, so a match on `subject` is no match: "mixed strategy, Nash
  // equilibrium" under "Mixed strategy Nash equilibrium" is a list of two.
  const lookup = (name, subject, { loose = true } = {}) => {
    const plain = name.replace(/\*\*/g, '').trim();
    const e = cleanEntry(name);
    const find = (key) => (byName.get(key) === subject ? undefined : byName.get(key));
    // An exact name may start with a digit ("3D toolpaths"); anything else that does is a number reference.
    const exact = find(plain.toLowerCase()) ?? find(e.toLowerCase());
    if (exact || !loose || /^(?:concepts?\s+|#)?\d/i.test(e)) return exact;
    return find(normalizeName(plain)) ?? find(normalizeName(e));
  };

  const dependencies = new Map();
  const external = new Map();
  const addTo = (map, key, value) => {
    if (!map.has(key)) map.set(key, []);
    if (!map.get(key).includes(value)) map.get(key).push(value);
  };

  /** Resolve one entry that wasn't itself a concept's name; returns concept names, or null if it names none. */
  const resolveSpecial = (entry, subject) => {
    const e = cleanEntry(entry);
    if (NO_PREREQ.test(e) || NOTE.test(e)) return [];
    const range = e.match(RANGE);
    if (range && Number(range[2]) - Number(range[1]) <= 200) {
      const out = [];
      for (let n = Number(range[1]); n <= Number(range[2]); n++) {
        if (numbered.has(String(n))) out.push(numbered.get(String(n)));
      }
      return out.length ? out : null;
    }
    const num = e.match(NUMBER_WITH_NOTE);
    if (num) return numbered.has(num[1]) ? [numbered.get(num[1])] : null;
    if (ALL_PRIOR.test(e)) {
      const at = concepts.findIndex((c) => c.toLowerCase() === subject);
      const listed = new Set(numbered.values());
      return concepts
        .slice(0, at < 0 ? concepts.length : at)
        .map((c) => c.toLowerCase())
        .filter((c) => !listed.size || listed.has(c));
    }
    return null;
  };

  /** Greedily join consecutive parts into the longest run that names a concept. Parts that each name
   *  one stay separate unless their run is a concept's exact name: "chromatin remodeling, histone
   *  modifications" is two, whatever "Chromatin remodeling = histone modification" looks like. */
  const matchRuns = (parts, joiner, subject, onPart) => {
    for (let i = 0; i < parts.length; ) {
      let matched = null;
      let j = parts.length;
      for (; j > i; j--) {
        const run = parts.slice(i, j);
        const loose = run.length === 1 || !run.every((part) => lookup(part, subject));
        matched = lookup(run.join(joiner), subject, { loose });
        if (matched) break;
      }
      if (matched) {
        onPart({ concept: matched });
        i = j;
      } else {
        onPart({ text: parts[i] });
        i++;
      }
    }
  };

  const resolveEntry = (entry, subject, found, unknown) => {
    const special = resolveSpecial(entry, subject);
    if (special) {
      found.push(...special);
      return;
    }
    // "Expected utility and risk aversion" is one name; "monitoring and treatment timing" may be two.
    const pieces = cleanEntry(entry).split(/\s+(?:and|&|or|\+)\s+|\s*\/\s*/i);
    if (pieces.length > 1) {
      const hits = [];
      const misses = [];
      matchRuns(pieces, ' and ', subject, (p) => {
        const named = p.concept ? [p.concept] : resolveSpecial(p.text, subject);
        if (named) hits.push(...named);
        else misses.push(p.text);
      });
      if (hits.length) {
        found.push(...hits);
        unknown.push(...misses.map(cleanEntry).filter(Boolean));
        return;
      }
    }
    // Free text that cites concepts by number: "iron-carbon system (#2) and how tamahagane is produced (#4)".
    const cited = [...entry.matchAll(/\((?:#|concepts?\s+)(\d+)\)/gi)].map((m) => numbered.get(m[1])).filter(Boolean);
    if (cited.length) {
      found.push(...cited);
      return;
    }
    const e = cleanEntry(entry);
    if (e && byName.get(normalizeName(e)) !== subject) unknown.push(e);
  };

  for (const [subject, text, named, conceptsOnly] of raw) {
    if (/→|->|⇒|↔/.test(subject)) continue;
    const found = [];
    const unknown = [];
    // A clause after "depends on **x**" may be prose: keep its bold names, drop the rest.
    const entries = named.length ? named : splitTopLevel(text, /[;,]/);
    matchRuns(entries, ', ', subject, (p) => (p.concept ? found.push(p.concept) : resolveEntry(p.text, subject, found, unknown)));
    if (!dependencies.has(subject)) dependencies.set(subject, []);
    for (const concept of found) if (concept !== subject) addTo(dependencies, subject, concept);
    if (conceptsOnly) {
      if (!dependencies.get(subject).length) dependencies.delete(subject);
      continue;
    }
    for (const text of unknown) addTo(external, subject, text.toLowerCase());
  }

  return { concepts, dependencies, external };
}

/**
 * Get concepts that depend on the given concept (downstream).
 */
export function getDependents(graph, concept) {
  const lower = concept.toLowerCase();
  const dependents = [];
  for (const [c, deps] of graph.dependencies) {
    if (deps.includes(lower)) dependents.push(c);
  }
  return dependents;
}

/**
 * Get prerequisites for a concept (upstream).
 */
export function getPrerequisites(graph, concept) {
  return graph.dependencies.get(concept.toLowerCase()) || [];
}

/**
 * Compute mastery level for each concept.
 * Levels: unseen → learning → shaky → solid → mastered
 */
export function computeConceptMastery(conceptMapMd, curriculum, spacedRepetition) {
  const graph = parseConceptGraph(conceptMapMd);
  const mastery = new Map();
  const sr = spacedRepetition || {};

  for (const concept of graph.concepts) {
    const lower = concept.toLowerCase();

    let srRecord = null;
    for (const [, record] of Object.entries(sr)) {
      if (record.concept?.toLowerCase() === lower) {
        srRecord = record;
        break;
      }
    }

    let level;
    if (!srRecord) {
      const covered = curriculum?.lessons?.some(
        (l) =>
          l.status === 'completed' &&
          (l.concepts || []).some((c) => c.toLowerCase() === lower),
      );
      level = covered ? 'learning' : 'unseen';
    } else if (srRecord.interval >= 14 && srRecord.streak >= 3) {
      level = 'mastered';
    } else if (srRecord.ease >= 2.0 && srRecord.streak >= 1) {
      level = 'solid';
    } else if (srRecord.ease < 2.0 || srRecord.streak === 0) {
      level = 'shaky';
    } else {
      level = 'learning';
    }

    mastery.set(concept, {
      level,
      interval: srRecord?.interval || 0,
      ease: srRecord?.ease || 2.5,
      streak: srRecord?.streak || 0,
    });
  }

  return mastery;
}

/**
 * Check if all prerequisites for a concept are solid or above.
 * @returns {{ ready: boolean, blocking: string[] }}
 */
export function checkPrerequisites(graph, mastery, concept) {
  const prereqs = getPrerequisites(graph, concept);
  const blocking = [];
  const solidLevels = ['solid', 'mastered'];

  for (const prereq of prereqs) {
    const m =
      mastery.get(prereq) ||
      mastery.get(prereq.charAt(0).toUpperCase() + prereq.slice(1));
    if (!m || !solidLevels.includes(m.level)) {
      blocking.push(prereq);
    }
  }

  return { ready: blocking.length === 0, blocking };
}
