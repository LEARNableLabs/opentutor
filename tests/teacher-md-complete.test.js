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
      const before = filled(lines.slice(0, i));
      const k = notes.findIndex((note, n) => note.trimEnd().startsWith(line.trimEnd()) && filled(notes.slice(0, n)) === before);
      if (k === -1) return;
      const continues = notes[k + 1]?.trim() && !notes[k + 1].startsWith('#');
      if (notes[k].trimEnd() !== line.trimEnd() || continues) cut.push(`${slug}: …${line.slice(-40)}`);
    });
  }
  expect(cut).toEqual([]);
});
