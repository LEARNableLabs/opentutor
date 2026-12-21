import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

// 169 domains' teacher.md ended a section mid-sentence, cut at a fixed length by
// scripts/generate-teacher-md.js, so a misconception could reach the tutor without its correction
// ("commercial *baker's* y"). A section's last line, found in the teaching notes by its own start and the
// line before it, must be the whole of that note, with nothing of its item left behind.
it('ends no teacher.md section partway through a teaching note', () => {
  const root = 'skills/tutor/domains';
  const filled = (lines) => lines.filter((line) => line.trim()).at(-1)?.trimEnd();
  const cut = [];
  for (const slug of fs.readdirSync(root)) {
    const read = (file) => (fs.existsSync(path.join(root, slug, file)) ? fs.readFileSync(path.join(root, slug, file), 'utf8') : '');
    const notes = read('teaching-notes.md').split('\n');
    const lines = read('teacher.md').split('\n');
    lines.forEach((line, i) => {
      if (!line.trim() || line.startsWith('#') || lines[i + 1] !== '' || !lines[i + 2]?.startsWith('## ')) return;
      // The line before places the note; a section's first item follows a heading, whose words differ.
      const before = filled(lines.slice(0, i));
      const placed = (n) => (before.startsWith('#') ? filled(notes.slice(0, n))?.startsWith('#') : filled(notes.slice(0, n)) === before);
      const k = notes.findIndex((note, n) => note.trimEnd().startsWith(line.trimEnd()) && placed(n));
      if (k === -1) return;
      // An indented line goes on with the same note; a marked or unindented one starts the next.
      const next = notes[k + 1] ?? '';
      const continues = next.trim() && !next.startsWith('#') && !/^(?:[-*+]|\d+[.)])\s/.test(next) && /^\s/.test(next);
      if (notes[k].trimEnd() !== line.trimEnd() || continues) cut.push(`${slug}: …${line.slice(-40)}`);
    });
  }
  expect(cut).toEqual([]);
});
