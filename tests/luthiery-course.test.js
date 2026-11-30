import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// #371: the course is content, so what can regress is its agreement with itself — keyed numbers
// that no longer follow from their inputs, an operation taught after the step that needs it, and
// the per-lesson resource list drifting from curriculum.json.
const read = (name) => readFileSync(new URL(`../skills/tutor/domains/luthiery/${name}`, import.meta.url), 'utf8');
const curriculum = JSON.parse(read('curriculum.json'));
const teacher = read('teacher.md');
const notes = read('teaching-notes.md');
const resources = read('resources.md');

const lesson = (n) => curriculum.lessons[n - 1];
const text = (n) => [lesson(n).title, ...lesson(n).concepts].join('\n');
const urls = (s) => s.match(/https?:\/\/[^\s)\]]+/g) ?? [];
const has = (n, ...patterns) => patterns.forEach((p) => expect(text(n), `L${n}`).toMatch(p));
const fixed = (x, d = 3) => x.toFixed(d).replace(/^0(?=\.)/, '');

const L = 25.4;
const fret = (n, scale = L) => scale * (1 - 2 ** (-n / 12));

it('keeps 73 sequentially numbered lessons', () => {
  expect(curriculum.lessons.map((l) => l.lesson)).toEqual(Array.from({ length: 73 }, (_, i) => i + 1));
});

it('lists each lesson in resources.md under its title, with every curriculum link', () => {
  const sections = resources.split(/^### /m).slice(1);
  for (const l of curriculum.lessons) {
    const section = sections[l.lesson - 1];
    expect(section.split('\n')[0].replace(/\\/g, ''), `L${l.lesson}`).toBe(`Lesson ${l.lesson}: ${l.title}`);
    const listed = urls(section.replace(/\\/g, ''));
    for (const url of l.resources.flatMap(urls)) expect(listed, `L${l.lesson}`).toContain(url);
  }
});

it('names one reference build before layout and uses its radii on plates and rim', () => {
  expect(teacher).toMatch(/## Reference Build/);
  has(7, /reference build/i);
  has(21, /reference build/i, /bridge plate/i, /pin row/i, /string/i, /neck block/i);
  for (const n of [25, 34]) has(n, /28 ft/);
  for (const n of [28, 35]) has(n, /20 ft/);
  has(23, /back/i, /supports/i, /accept/i, /checkpoint/i);
  has(33, /plan/i);
});

it('keys the layout stations from the scale length', () => {
  const treble = L + 0.062 + 3 / 64;
  const bass = L + 0.156 + 3 / 64;
  const join = fret(14);
  const pins = (treble + bass) / 2 + 0.45;
  for (const v of [join, treble - join, bass - join, pins, pins - join]) expect(text(21)).toContain(v.toFixed(v === join ? 3 : 2));
  expect(text(21)).toContain((Math.atan((bass - treble) / 2.2) * 180 / Math.PI).toFixed(2));
});

it('lays out pin holes before the box closes and registers the bridge before glue', () => {
  has(26, /pin row/i);
  has(48, /pin holes/i, /provisional/i, /radius/i, /crown/i);
  has(50, /underside/i, /dome/i);
  has(57, /two outer pin holes/i, /locating pins/i, /dry/i);
  has(59, /remaining four/i, /ball end/i, /pins/i, /provisional/i);
  expect(text(57)).not.toMatch(/two.minute/i);
});

it('derives the saddle target from clearance measured at fret 1', () => {
  const k = fret(1) / L;
  const side = (action, clearance) => {
    const nut = (clearance - 2 * k * action) / (1 - 2 * k);
    const height = 0.35 + 2 * action - nut;
    return { nut, height, protrusion: height - 0.35 };
  };
  const bass = side(0.085, 0.016);
  const treble = side(0.06, 0.012);
  for (const s of [bass, treble]) for (const v of Object.values(s)) expect(text(19)).toContain(fixed(v));
  expect(text(19)).toContain(fixed((bass.protrusion + treble.protrusion) / 2));
  expect(text(19)).toMatch(/nominal scale line/);
  has(62, /\.016 in bass/, /\.012 in treble/, /fret 1/);
  expect(teacher).not.toMatch(/\.020 in bass, \.016 in treble/);
});

it('gives a fitting procedure for the mortise-and-tenon heel', () => {
  const x = (0.04 * 3.156) / (L - fret(14));
  has(46, /cheeks/i, /A x B/, new RegExp(fixed(x)));
  expect(lesson(46).resources.join()).not.toMatch(/musicradar/);
});

it('states the torque model', () => {
  has(3, /estimate/i, /horizontal/i, /moments about/i);
});

it('checks listings where they are taught, with dated cases and an FWS source', () => {
  expect(text(11)).not.toMatch(/check listings first/i);
  has(12, /case/i, /scientific name/i, /formal/i, /baggage/i, /pre-Convention/);
  expect(lesson(12).resources.join()).toMatch(/fws\.gov\/service\/3-200-88/);
  expect(lesson(12).resources.join()).not.toMatch(/Official CITES Appendices and annotation text, current version/);
  expect(teacher).toMatch(/## Compliance Cases \(dated 2026-11-30\)/);
});

it('chooses a finish, then covers safety, then applies it', () => {
  has(49, /choose/i, /nitrocellulose/i, /grain/i);
  has(51, /spray booth or (a )?separate/i, /answer key/i, /controls/i);
  has(52, /coat/i, /filler/i, /day 22/i);
  expect(teacher).not.toMatch(/spray booth or extraction/);
  // twelve coats on days 1, 2, 6 and 7, then two weeks from day 8
  expect(4 * 3).toBe(12);
  has(52, /12 coats/);
});

it('splits the heavy sessions and schedules the timed readings', () => {
  has(58, /before strings/i);
  has(59, /day 0/i);
  has(60, /24.hour/i);
  has(61, /one.week/i);
});

it('gates setup and diagnosis on reproducible measurements', () => {
  has(61, /player position|playing position/i, /fret 12/i, /fret 5/i, /7th|fret 7/i);
  has(62, /\.190/, /\.140/, /\.170/);
  has(63, /gate/i, /relief/i, /nut/i, /action/i, /cents/i);
  has(64, /case/i, /answer key/i, /signed projection/i, /same string load/i);
  has(67, /case A/i, /case B/i, /case C/i, /answer key/i);
  expect(resources).not.toMatch(/below the zero point, a reset is justified/);
  has(65, /neighbo/i, /seat/i);
  has(66, /finish check/i, /suspected/i);
  expect(lesson(66).resources.join()).toMatch(/crackid1/);
});

it('scopes the mandolin claims and the capstone', () => {
  has(69, /archtop mandolin/i, /flat.top/i, /tone bars/i, /X.bracing/i);
  has(73, /implication/i, /intonation check/i, /dowel/i, /rubric/i);
  expect(text(73)).toContain((16 + 31 / 32 - 16.875).toFixed(3));
  expect(teacher).toMatch(/## Capstone Rubric/);
});

it('recomputes the dome sag from the reference top radius', () => {
  const r = 28 * 12;
  has(58, new RegExp(fixed(15 ** 2 / (8 * r))), /28 ft/);
  expect(notes).not.toMatch(/25 ft/);
});

it('gets the evidence right', () => {
  expect(resources).not.toMatch(/Fazekas/);
  expect(resources).toMatch(/Woodhouse, Fritz and Plack/);
  has(27, /blind/i, /varied/i);
  has(71, /2010/, /Paris/, /2012/, /take.home/i);
  has(72, /ABX/, /which .*X/i);
});

it('gives every review a prompt and a key', () => {
  for (const l of curriculum.lessons.filter((l) => l.type === 'review')) has(l.lesson, /prompt/i, /answer key/i);
  const total = 23.4 + 23.3 + 30.1 + 29.9 + 28.9 + 24.9;
  has(8, new RegExp((total * 0.48).toFixed(1)));
});

it('sets the neck angle on a height gauge until the bridge exists, then rechecks the fitted bridge', () => {
  // The bridge is made at L48 and fitted at L50, so L46 cannot be checked against it.
  has(46, /gauge block/i, /planned bridge-top height/i, /provisional until L50/i);
  expect(text(46)).not.toMatch(/graze the top of the bridge/i);
  const step = (p) => lesson(50).concepts.findIndex((c) => p.test(c));
  const recheck = step(/recheck the neck angle against the fitted bridge.*\.020 in/i);
  expect(recheck).toBeGreaterThan(step(/place the made bridge/i));
  expect(recheck).toBeLessThan(step(/^mask /i));
  expect(notes).toMatch(/\| L46 \|.*gauge.*provisional/);
  expect(notes).toMatch(/\| L50 \|.*projection.*fitted bridge/);
});

it('settles the saddle source before routing, without waiting for the L63 intonation check', () => {
  // L63 needs a glued, strung bridge, so it cannot be a condition for cutting the slot at L48.
  const warning = teacher.match(/\*\*Saddle warning\.\*\*.*/)[0];
  expect(warning).not.toMatch(/before routing[^.]*(intonation|L63)/i);
  expect(warning).toMatch(/L21.*L48.*do not cut/);
  expect(warning).toMatch(/L63 is the first intonation check, after the bridge is glued/);
  has(21, /real bridge.*one source.*saddle warning/i);
  for (const n of [48, 50]) has(n, /real bridge.*recorded at L21/i);
});
