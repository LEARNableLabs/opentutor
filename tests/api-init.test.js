import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let dataDir;
beforeEach(() => {
  vi.resetModules();
  dataDir = mkdtempSync(join(tmpdir(), 'opentutor-api-init-'));
  vi.stubEnv('OPENTUTOR_DATA_DIR', dataDir);
  vi.stubEnv('VERCEL', '1');
  for (const key of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY']) {
    vi.stubEnv(key, undefined);
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dataDir, { recursive: true, force: true });
});

it('requires Supabase on Vercel because SQLite is left out of the function (#217)', async () => {
  const { getState } = await import('../api/_lib/init.js');
  await expect(getState()).rejects.toThrow('Supabase configuration is required on Vercel');
});

it('still opens SQLite for a local API without Supabase (#217)', async () => {
  vi.stubEnv('VERCEL', undefined);
  const { getState } = await import('../api/_lib/init.js');
  const state = await getState();
  try {
    expect(state.constructor.name).toBe('TutorStore');
  } finally {
    state.close();
  }
});
