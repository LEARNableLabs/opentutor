import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TutorState } from '../../lib/core/state.js';

// The directory overrides the bot passes for OPENTUTOR_DATA_DIR (#315).

const made = [];
const tmp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-override-'));
  made.push(dir);
  return dir;
};
afterEach(() => made.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

describe('TutorState directory overrides', () => {
  it('creates nothing under the root when the workspace is overridden', () => {
    const root = tmp();
    const data = tmp();
    new TutorState(root, { domains: path.join(data, 'domains'), workspace: path.join(data, 'workspace') });

    expect(fs.readdirSync(root)).toEqual([]);
    expect(fs.existsSync(path.join(data, 'workspace', 'memory'))).toBe(true);
  });

  it('keeps the default layout without them', () => {
    const root = tmp();
    expect(new TutorState(root).paths).toMatchObject({
      domains: path.join(root, 'skills', 'tutor', 'domains'),
      workspace: path.join(root, 'workspace'),
    });
  });

  it('never lets a workspace override replace a student directory', () => {
    const root = tmp();
    const workspace = path.join(tmp(), 'workspace');
    expect(() => new TutorState(root, { userId: 'ada', workspace })).toThrow(/student/);
    expect(() => new TutorState(root, { workspace }).forStudent('ada')).toThrow(/student/);
  });

  it('keeps them on the unnamed view', () => {
    const root = tmp();
    const data = tmp();
    const state = new TutorState(root, { domains: path.join(data, 'domains'), workspace: path.join(data, 'workspace') });
    expect(state.forStudent(null).paths).toEqual(state.paths);
  });
});
