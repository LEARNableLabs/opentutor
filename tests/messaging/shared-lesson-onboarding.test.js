import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it, vi } from 'vitest';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-shared-onboarding-'));
const profileFile = path.join(data, 'workspace/USER.md');
const template = fs.readFileSync('workspace/templates/USER.md', 'utf8');
fs.mkdirSync(path.dirname(profileFile), { recursive: true });
fs.writeFileSync(profileFile, template);
const domain = path.join(data, 'domains/alpha');
fs.mkdirSync(domain, { recursive: true });
fs.writeFileSync(path.join(domain, 'curriculum.json'), JSON.stringify({
  topic: 'Alpha', slug: 'alpha',
  lessons: [{ lesson: 1, title: 'Alpha', concepts: ['alpha'], type: 'mini-lesson', status: 'pending' }],
}));

vi.stubEnv('BOT_SHARED_LESSONS', '1');
vi.stubEnv('TELEGRAM_CHAT_ID', '11');
vi.stubEnv('OPENTUTOR_DATA_DIR', data);
vi.stubEnv('OPENTUTOR_LLM', 'openai');
vi.stubEnv('OPENAI_BASE_URL', 'http://test.invalid');
const model = vi.fn(async (_url, { body }) => {
  const { messages } = JSON.parse(body);
  const content = messages[0].content.includes('## Current Onboarding Phase')
    ? '<b>Topic:</b> Alpha\n<b>Level:</b> beginner'
    : JSON.stringify({
      goal: 'Explain alpha', diagnostic: 'What is alpha?', followUp: 'What is an example?',
      application: 'Apply alpha',
    });
  return Response.json({ choices: [{ message: { content } }] });
});
vi.stubGlobal('fetch', model);

afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fs.rmSync(data, { recursive: true, force: true });
});

it('uses the configured owner’s onboarding answers after importing a blank template', async () => {
  const { route } = await import('../../platforms/messaging/router.js');
  const { TutorStore } = await import('../../lib/core/store.js');
  const root = new TutorStore(process.cwd());
  const channel = { sendTyping: vi.fn(), sendMessage: vi.fn() };
  const skills = new Map();
  const send = (text) => route({ message: { chat: { id: 11 }, from: { id: 11 }, text } }, channel, skills);
  try {
    await send('/start');
    await send('I’m Ada and I want to learn Alpha for work.');
    const profile = fs.readFileSync(profileFile, 'utf8');
    expect(profile).toContain('I’m Ada');
    expect(root.readKV('user_profile')).toBe(profile);

    // An installation that onboarded before the fix still has the template in KV.
    root.writeUser(template);
    await send('/next alpha');
    const { messages } = JSON.parse(model.mock.lastCall[1].body);
    expect(messages.at(-1).content).toContain('Plan a Socratic lesson');
    expect(messages[0].content).toContain('I’m Ada');
    expect(root.readKV('user_profile')).toBe(profile);

    root.writeUser('Owner profile edited on the web');
    await send('/next alpha');
    expect(root.readKV('user_profile')).toBe('Owner profile edited on the web');
  } finally {
    root.close();
  }
});
