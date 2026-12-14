import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { setupOpenClawLike } from '../scripts/setup.js';

// #317 — a config setup.js could not parse (a comment, a trailing comma) got a
// "skipping config merge" warning and was then overwritten anyway, taking the
// user's gateway and Telegram token settings with it.

const student = { name: 'Ada', timezone: 'Europe/Rome', level: '' };

let home, output;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-setup-'));
  vi.spyOn(os, 'homedir').mockReturnValue(home);
  // Copying all the shipped domains takes seconds and is not under test.
  vi.spyOn(fs, 'cpSync').mockImplementation(() => {});
  output = [];
  vi.spyOn(console, 'log').mockImplementation((line) => output.push(line));
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(home, { recursive: true, force: true });
});

const configFor = (platform) => path.join(home, `.${platform}`, `${platform}.json`);
const seed = (platform, body) => {
  const file = configFor(platform);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  return file;
};

describe.each(['openclaw', 'nemoclaw'])('registering the tutor with %s', (platform) => {
  it.each([
    ['JSON5 comments and trailing commas', '// mine\n{ "channels": { "telegram": { "botToken": "secret-token" } }, }\n'],
    ['null', 'null\n'],
    ['an array', '[1, 2]\n'],
    ['a string', '"hello"\n'],
  ])('leaves a config holding %s untouched and says what to add', (_label, body) => {
    const file = seed(platform, body);

    setupOpenClawLike(platform, student);

    expect(fs.readFileSync(file, 'utf-8')).toBe(body);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
    const printed = output.join('\n');
    expect(printed).not.toContain('agent registered');
    expect(printed).not.toContain('secret-token');
    // The hand-merge snippet must be real JSON the user can copy.
    const snippet = JSON.parse(printed.slice(printed.indexOf('\n{') + 1, printed.lastIndexOf('}') + 1));
    expect(snippet.agents.list[0]).toMatchObject({ id: 'tutor', skills: ['tutor', 'tutor-onboarding'] });
    expect(snippet.tools.web.search).toEqual({ enabled: true });
  });

  it('does not write over a config it is denied reading', () => {
    // Faked rather than chmod'ed: root reads any file, and CI may be root.
    const body = '{ "gateway": { "port": 18789 } }\n';
    const file = seed(platform, body);
    const read = fs.readFileSync;
    const spy = vi.spyOn(fs, 'readFileSync').mockImplementation((p, ...rest) => {
      if (p === file) throw Object.assign(new Error('denied'), { code: 'EACCES' });
      return read(p, ...rest);
    });

    setupOpenClawLike(platform, student);
    spy.mockRestore();

    expect(fs.readFileSync(file, 'utf-8')).toBe(body);
    expect(output.join('\n')).toContain('EACCES');
    expect(output.join('\n')).not.toContain('agent registered');
  });

  it('does not write over a config it cannot read', () => {
    // A directory fails the read with EISDIR, even when the tests run as root.
    fs.mkdirSync(configFor(platform), { recursive: true });

    expect(() => setupOpenClawLike(platform, student)).not.toThrow();

    expect(fs.statSync(configFor(platform)).isDirectory()).toBe(true);
    expect(output.join('\n')).toContain('EISDIR');
    expect(output.join('\n')).not.toContain('agent registered');
  });

  it('backs up the existing config before merging into it', () => {
    const body = '{ "gateway": { "port": 18789 } }\n';
    const file = seed(platform, body);

    setupOpenClawLike(platform, student);

    expect(fs.readFileSync(`${file}.bak`, 'utf-8')).toBe(body);
    const config = JSON.parse(fs.readFileSync(file, 'utf-8'));
    expect(config.gateway).toEqual({ port: 18789 });
    expect(config.agents.list.map((a) => a.id)).toEqual(['tutor']);
  });

  it('backs up before adding the onboarding skill to an existing agent', () => {
    const body = '{ "agents": { "list": [{ "id": "tutor", "skills": ["tutor"] }] } }\n';
    const file = seed(platform, body);

    setupOpenClawLike(platform, student);

    expect(fs.readFileSync(`${file}.bak`, 'utf-8')).toBe(body);
    const config = JSON.parse(fs.readFileSync(file, 'utf-8'));
    expect(config.agents.list[0].skills).toEqual(['tutor', 'tutor-onboarding']);
  });

  it('creates a config where there was none, with nothing to back up', () => {
    setupOpenClawLike(platform, student);

    const file = configFor(platform);
    expect(JSON.parse(fs.readFileSync(file, 'utf-8')).agents.list[0].id).toBe('tutor');
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
  });
});
