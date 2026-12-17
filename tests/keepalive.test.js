// The daily cron that keeps the free-tier Supabase project from pausing (#346).
import { it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import { keepaliveHandler } from '../api/_lib/keepalive.js';

afterEach(() => vi.unstubAllEnvs());

// Like Node's, this response takes one set of headers.
function response() {
  return {
    headersSent: false, headers: {},
    setHeader(k, v) { if (this.headersSent) throw new Error('ERR_HTTP_HEADERS_SENT'); this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(body) { if (this.headersSent) throw new Error('ERR_HTTP_HEADERS_SENT'); this.headersSent = true; this.body = body; return this; },
  };
}
async function call({ method = 'GET', authorization, store } = {}) {
  const reads = [];
  const fake = store || { readKV: async (key) => { reads.push(key); return null; } };
  const res = response();
  await keepaliveHandler({ getStore: async () => fake })({ method, headers: { authorization } }, res);
  return { res, reads };
}

it('stays closed, and reads nothing, until CRON_SECRET is configured', async () => {
  vi.stubEnv('CRON_SECRET', '');
  const { res, reads } = await call({ authorization: 'Bearer ' });
  expect(res.statusCode).toBe(503);
  expect(reads).toEqual([]);
});

it('refuses a missing, wrong or differently shaped secret before touching the store', async () => {
  vi.stubEnv('CRON_SECRET', 's3cret-value');
  for (const authorization of [undefined, '', 's3cret-value', 'Bearer wrong', 'Bearer s3cret-valu', 'Bearer s3cret-value ', 'bearer s3cret-value']) {
    const { res, reads } = await call({ authorization });
    expect(res.statusCode).toBe(401);
    expect(reads).toEqual([]);
  }
  expect((await call({ method: 'POST', authorization: 'Bearer s3cret-value' })).res.statusCode).toBe(405);
});

it('makes one store read with the right secret, and is never cached', async () => {
  vi.stubEnv('CRON_SECRET', 's3cret-value');
  const { res, reads } = await call({ authorization: 'Bearer s3cret-value' });
  expect(res.statusCode).toBe(200);
  expect(res.body).toEqual({ ok: true });
  expect(reads).toEqual(['keepalive']);
  expect(res.headers['Cache-Control']).toBe('private, no-store');
});

it('answers 503 when the store cannot be reached, so a failing cron shows in Vercel', async () => {
  vi.stubEnv('CRON_SECRET', 's3cret-value');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const store = { readKV: async () => { throw new Error('getaddrinfo ENOTFOUND'); } };
  const { res } = await call({ authorization: 'Bearer s3cret-value', store });
  expect(res.statusCode).toBe(503);
  expect(res.body.error).not.toMatch(/ENOTFOUND/);
});

it('is served by the catalog function, and an unknown via falls back to the catalog', async () => {
  const { default: catalog } = await import('../api/catalog.js');
  vi.stubEnv('CRON_SECRET', '');
  const keepalive = response();
  await catalog({ method: 'GET', query: { via: 'keepalive' }, headers: {} }, keepalive);
  expect(keepalive.statusCode).toBe(503);
  for (const via of ['constructor', '__proto__', 'toString', 'nope']) {
    const res = response();
    await catalog({ method: 'GET', query: { via }, headers: {} }, res);
    expect(res.statusCode).toBe(200);
  }
});

it('is scheduled daily in vercel.json, with its rewrite ahead of the generic one', () => {
  const { rewrites, crons } = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
  const at = rewrites.findIndex((r) => r.source === '/api/keepalive');
  expect(rewrites[at]?.destination).toBe('/api/catalog?via=keepalive');
  expect(at).toBeLessThan(rewrites.findIndex((r) => r.source === '/api/:path*'));
  // Hobby allows at most one run a day per cron; a free project pauses after 7 idle days.
  // #593: review reminders run from their own daily cron, rewritten to the same function.
  const daily = expect.stringMatching(/^\d+ \d+ \* \* \*$/);
  expect(crons).toEqual([{ path: '/api/keepalive', schedule: daily }, { path: '/api/reminders', schedule: daily }]);
  const reminders = rewrites.findIndex((r) => r.source === '/api/reminders');
  expect(rewrites[reminders]?.destination).toBe('/api/catalog?via=reminders');
  expect(reminders).toBeLessThan(rewrites.findIndex((r) => r.source === '/api/:path*'));
});

it('declares, as its minimum, the major CI tests', () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const ci = fs.readFileSync('.github/workflows/ci.yml', 'utf8');
  const major = pkg.engines.node.match(/^(?:>=\s*)?(\d+)(?:\.\d+)?(?:\.x)?$/)?.[1]; // #470: '>=22.9', so Node 24 installs without warnings
  expect(major).toBeTruthy();
  // #296: every Node setup must pin the supported major, including the browser job.
  const versions = [...ci.matchAll(/node-version: '(\d+)'/g)].map((m) => m[1]);
  expect(versions).toHaveLength([...ci.matchAll(/uses: actions\/setup-node@/g)].length);
  expect(new Set(versions)).toEqual(new Set([major]));
});
