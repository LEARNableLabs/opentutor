import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TutorStore } from '../../lib/core/store.js';

export const ROOT = fs.realpathSync(fileURLToPath(new URL('../..', import.meta.url)));

export async function withStudentStore({ slug, profile }, run) {
  const tempDir = fs.realpathSync(os.tmpdir());
  if (tempDir === ROOT || tempDir.startsWith(ROOT + path.sep)) {
    throw new Error('The temporary directory must be outside the checkout');
  }

  const root = fs.mkdtempSync(path.join(tempDir, 'opentutor-sim-'));
  const previousDataDir = process.env.OPENTUTOR_DATA_DIR;
  let state;
  function reopen() {
    state?.close();
    state = null;
    return (state = new TutorStore(root));
  }
  try {
    // Both SQLite and file-backed progress honor this override (#296).
    process.env.OPENTUTOR_DATA_DIR = root;
    const domain = path.join('skills/tutor/domains', slug);
    fs.mkdirSync(path.join(root, domain), { recursive: true });
    // Copy only shipped inputs so an existing learner's runtime files stay out of the fixture.
    for (const file of ['curriculum.json', 'teacher.md', 'teaching-notes.md', 'concept-map.md', 'resources.md']) {
      const source = path.join(ROOT, domain, file);
      if (!fs.existsSync(source)) {
        if (file === 'curriculum.json') throw new Error(`No curriculum for ${slug}`);
        continue;
      }
      fs.copyFileSync(source, path.join(root, domain, file));
    }
    reopen().writeUser(profile);
    return await run(state, reopen);
  } finally {
    if (previousDataDir === undefined) delete process.env.OPENTUTOR_DATA_DIR;
    else process.env.OPENTUTOR_DATA_DIR = previousDataDir;
    try {
      state?.close();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
}
