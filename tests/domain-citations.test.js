/**
 * The wrong books the content audit confirmed in four shipped domains (#301, docs/content-audit.md).
 * Offline: each claim was checked by hand against the indexes, and this keeps it from coming back.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';

const DOMAINS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'tutor', 'domains');
const read = (domain, file) => fs.readFileSync(path.join(DOMAINS, domain, file), 'utf8');
const everyFile = (domain) => fs.readdirSync(path.join(DOMAINS, domain)).map((f) => read(domain, f)).join('\n');

// Matched per line, so a title and an author that are each fine elsewhere don't trip the check.
const WRONG = {
  glaciology: [/The Physics of Glaciers\b.*\bHooke/i],
  'eastern-philosophy': [/Sharf\b.*["“*]Buddhist Modernism["”*]/i],
  'stained-glass': [
    /The Complete Book of Stained Glass/i,
    /Advanced Stained Glass Techniques/i,
    /The Ultimate Guide to Lead Came/i,
    /\bThe Art of Stained Glass\b/i,
    /Tiffany's Glass Mosaics.*Duncan/i,
  ],
  // "How to Carve Leather" is the real title; "Carving Leather" is not one.
  leathercraft: [/(\*\*|["“*])Carving Leather\b/i, /How to Dye Leather|Gronski/i],
};

const CORRECTED = [
  ['glaciology', ['research.md', 'resources.md'], /Principles of Glacier Mechanics.*Hooke.*\(3rd (ed\.|edition)\)/],
  ['eastern-philosophy', ['resources.md'], /Sharf.*"Buddhist Modernism and the Rhetoric of Meditative Experience"/],
  ['stained-glass', ['resources.md'], /The History of Stained Glass: The Art of Light.*Raguin/],
  ['stained-glass', ['resources.md'], /Tiffany's Glass Mosaics.*Conway.*Parrott/],
  ['leathercraft', ['research.md', 'resources.md'], /How to Carve Leather.*Stohlman/],
];

describe('shipped citations confirmed wrong by the audit (#301)', () => {
  it.each(Object.entries(WRONG))('%s no longer makes the wrong claims', (domain, patterns) => {
    const text = everyFile(domain);
    for (const pattern of patterns) expect(text).not.toMatch(pattern);
  });

  it.each(CORRECTED)('%s cites the verified work', (domain, files, pattern) => {
    for (const file of files) expect(read(domain, file)).toMatch(pattern);
  });
});

// Keep the independently verified metadata and the removals from batch 1 (#481) offline.
const BATCH_ONE_CORRECTED = [
  ['acoustics-and-the-physics-of-music', ['resources.md'], /Rossing.*Moore.*Wheeler.*The Science of Sound/],
  ['algebraic-topology', ['research.md', 'resources.md'], /Ghrist.*Homological Algebra and Data/],
  ['ancient-roman-engineering', ['resources.md'], /The Roman Engineers.*Hamey/],
  ['ancient-roman-engineering', ['resources.md'], /Roman Aqueducts and Water Supply.*A\. Trevor Hodge/],
  ['ancient-roman-engineering', ['resources.md'], /Opus Caementicium: Bautechnik der Römer.*Lamprecht/],
  ['animation', ['research.md'], /Disney Animation: The Illusion of Life.*1981/],
  ['archaeoastronomy', ['research.md', 'resources.md'], /Skywatchers.*University of Texas Press/],
  ['archaeoastronomy', ['resources.md'], /utpress\.utexas\.edu\/9780292705029\//],
  ['astrobiology', ['research.md'], /An Introduction to Astrobiology.*Rothery.*Gilmour.*Sephton/],
  ['bonsai', ['research.md', 'resources.md'], /Modern Bonsai Practice.*Larry W\. Morton/],
  ['braille', ['resources.md'], /Tactile Graphics Guidebook.*John L\. Barth/],
  ['cardiology', ['resources.md'], /Guyton and Hall Textbook of Medical Physiology.*John E\. Hall.*Michael E\. Hall/],
  ['cardiology', ['resources.md'], /Berne & Levy Physiology.*Koeppen.*Stanton/],
  ['causal-inference', ['research.md'], /Double\/Debiased Machine Learning for Treatment and Structural Parameters/],
  ['causal-inference', ['research.md'], /Metalearners for Estimating Heterogeneous Treatment Effects Using Machine Learning/],
  ['cellular-automata', ['research.md', 'resources.md'], /Winning Ways for Your Mathematical Plays/],
  ['ceramics-glazing', ['research.md'], /Glazes: Materials, Recipes and Techniques.*Anderson Turner/],
  ['cheese-science', ['resources.md'], /Food Microbiology: Fundamentals and Frontiers.*Doyle.*Diez-Gonzalez.*Hill/],
  ['circus-arts', ['research.md'], /Backstage Handbook.*Paul Carter/],
  ['citizen-science', ['research.md', 'resources.md'], /Participatory Action Research Approaches and Methods: Connecting People, Participation and Place/],
];

// The title is a real book by Satwinder Sehmi (ATypI); only the Massoudy pairing was unsupported.
const MASSOUDY_RHYTHM = /(Rhythm of Writing[^\n]*Massoudy|Massoudy[^\n]*Rhythm of Writing)/i;

const BATCH_ONE_REMOVED = {
  'ancient-roman-engineering': [/Building in the Roman World/],
  aquaculture: [/Ecology of Fishes.*Murphy/],
  braille: [/Exceptional Teaching: A Comprehensive Guide/, /What Do Blind People See\?/],
  calligraphy: [MASSOUDY_RHYTHM, /Structure of Regular Script Characters/],
  'ceramics-glazing': [/Cone 6 Glaze Tests/],
  'circus-arts': [/Flying Apparatus Manual/],
  'cnc-machining': [/CAM Express.*Krar/, /0831134011/],
};

describe('batch 1 shipped citations (#481)', () => {
  it.each(BATCH_ONE_CORRECTED)('%s cites the verified work in %j', (domain, files, pattern) => {
    for (const file of files) expect(read(domain, file)).toMatch(pattern);
  });

  it.each(Object.entries(BATCH_ONE_REMOVED))('%s omits references that could not be identified', (domain, patterns) => {
    const text = everyFile(domain);
    for (const pattern of patterns) expect(text).not.toMatch(pattern);
  });
});

describe('calligraphy Rhythm of Writing guard (#481)', () => {
  it('rejects the Massoudy attribution', () => {
    expect('- Hassan Massoudy, Calligraphy: The Rhythm of Writing (Flammarion, 2010)').toMatch(MASSOUDY_RHYTHM);
  });
  it('allows the correctly attributed Sehmi book', () => {
    expect('- Satwinder Sehmi, Calligraphy: The Rhythm of Writing').not.toMatch(MASSOUDY_RHYTHM);
  });
});
