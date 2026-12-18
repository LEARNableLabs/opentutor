import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-intro-greeting-'));
vi.stubEnv('OPENTUTOR_DATA_DIR', data);
vi.stubEnv('SUPABASE_URL', '');

it('keeps its marker out of an unreadable progress file (#623)', async () => {
  const progress = path.join(data, 'workspace', 'tutor', 'progress.json');
  fs.mkdirSync(path.dirname(progress), { recursive: true });
  fs.writeFileSync(progress, '{ "active_topics": ["volcanology"], broken');
  const { greetOwnerOnStart } = await import('../../platforms/messaging/intro.js');
  const channel = { sendMessage: vi.fn() };

  // The card can't be built from a broken file (the importer refuses it), so nothing is sent,
  // but the file must survive for repair.
  expect(await greetOwnerOnStart(channel, 42, { version: 'v1', now: 1 })).toBe(false);
  expect(channel.sendMessage).not.toHaveBeenCalled();
  expect(fs.readFileSync(progress, 'utf8')).toBe('{ "active_topics": ["volcanology"], broken');
  expect(JSON.parse(fs.readFileSync(path.join(data, 'workspace', 'tutor', 'intro-greeting.json'), 'utf8')))
    .toEqual({ version: 'v1', at: 1 });
  fs.rmSync(data, { recursive: true, force: true });
});
