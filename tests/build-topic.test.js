import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

function mockFetch(failBuild, bookStatus) {
  globalThis.fetch = async (url, options) => {
    // A book is also looked up in the article indexes before it fails (#478); with a healthy
    // book lookup they answer too, with no match, so the miss stays confident (#301).
    if (bookStatus === 200 && String(url).startsWith('https://api.crossref.org/')) return Response.json({ message: { items: [] } });
    if (bookStatus === 200 && String(url).startsWith('https://api.openalex.org/')) return Response.json({ results: [] });
    if (String(url).startsWith('https://openlibrary.org/search.json') && bookStatus) {
      return bookStatus === 200 ? Response.json({ docs: [] }) : new Response(null, { status: bookStatus });
    }
    if (url !== 'https://model.test/v1/chat/completions' || failBuild) return new Response(null, { status: 503 });
    const { messages } = JSON.parse(options.body);
    const request = messages.at(-1).content;
    let reply;
    if (request.startsWith('Create a curriculum plan') || request.startsWith('Revise the curriculum plan')) reply = { plan: 'Teach with examples' };
    if (request.startsWith('Build the curriculum')) {
      reply = { curriculum: { lessons: [{ lesson: 1, title: 'One' }] }, conceptMap: '# Concepts', teachingNotes: '# Teaching' };
    }
    if (request.startsWith('Generate resources and teacher config')) {
      const resources = bookStatus ? '## Books\n- **Impossible Knot Catalogue** by Ada Smith' : '# Reading list';
      reply = { resources, teacher: '# Teach with examples' };
    }
    if (request.startsWith('Review this curriculum')) reply = { status: 'APPROVED', critique: 'Approved' };
    if (request.startsWith('Find the resources')) reply = { lessons: [] };
    if (!reply) throw new Error('Unexpected model call: ' + request);
    return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
  };
}

it.each([
  [false, null, 0], [true, null, 1], [false, 200, 1], [false, 429, 0],
])('builds with model failure %s and book lookup status %s (exit %s) (#301)', (failBuild, bookStatus, exit) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-build-test-'));
  try {
    const script = path.join(root, 'scripts/build-topic.js');
    fs.mkdirSync(path.dirname(script));
    fs.copyFileSync(new URL('../scripts/build-topic.js', import.meta.url), script);
    fs.writeFileSync(path.join(root, 'package.json'), '{"type":"module"}');
    for (const dir of ['lib', 'skills']) fs.symlinkSync(fileURLToPath(new URL('../' + dir, import.meta.url)), path.join(root, dir), 'junction');

    const preload = '(' + mockFetch.toString() + ')(' + failBuild + ',' + bookStatus + ');';
    const result = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(preload), script, 'Scratch test'], {
      env: {
        ...process.env,
        TMPDIR: root,
        TMP: root,
        TEMP: root,
        OPENTUTOR_DATA_DIR: '',
        OPENTUTOR_PIPELINE_LLM: 'openai',
        OPENAI_BASE_URL: 'https://model.test/v1',
        OPENAI_API_KEY: 'test-key',
      },
      encoding: 'utf8',
      timeout: 20000,
    });
    expect(result.status, result.stdout + result.stderr).toBe(exit);
    if (failBuild) expect(result.stderr).toContain('HTTP 503');
    const logs = path.join(root, '.build-logs');
    const entries = fs.readdirSync(logs);
    expect(entries).toHaveLength(1);
    expect(fs.existsSync(path.join(logs, entries[0], 'calls/01.json'))).toBe(true);
    expect(fs.existsSync(path.join(logs, entries[0], 'domain/curriculum.json'))).toBe(exit === 0);
    if (bookStatus) {
      const log = path.join(logs, entries[0]);
      const reviews = fs.readdirSync(path.join(log, 'calls')).map((file) => JSON.parse(fs.readFileSync(path.join(log, 'calls', file), 'utf8')))
        .filter(({ messages }) => messages[0].content.startsWith('Review'));
      expect(reviews).toHaveLength(bookStatus === 200 ? 3 : 1);
      if (bookStatus === 200) {
        expect(result.stderr).toContain('1 citation not found');
        expect(reviews.every(({ system }) => system.includes('<untrusted_data type="missing-citations">'))).toBe(true);
      }
    }
    expect(fs.readdirSync(root).filter((entry) => entry.startsWith('ot-build-'))).toEqual([]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
