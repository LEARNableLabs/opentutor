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
