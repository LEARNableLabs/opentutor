import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { smokeDeployment } from '../platforms/web/deployment-smoke.js';

const slugs = JSON.parse(readFileSync(new URL('../lib/core/shipped-domains.json', import.meta.url)));
const catalog = slugs.map((slug) => ({ slug, topic: slug, total: 1, preview: ['First lesson'] }));
const json = (data, status = 200) => () => Response.json(data, { status });
const html = (body, headers) => () => new Response(body, { headers: { 'Content-Type': 'text/html', ...headers } });
const refused = json({ error: 'Sign in first' }, 401);
const base = 'https://opentutor-example.vercel.app';

function deploy(overrides = {}) {
  const routes = {
    '/': html('<title>OpenTutor</title>'),
    '/api/catalog': json(catalog),
    '/learn.html': html('<div id="app"></div>', { 'Content-Security-Policy': "default-src 'self'" }),
    '/api/user': refused,
    '/api/progress': refused,
    '/api/chat': refused,
    ...overrides,
  };
  const fetch = vi.fn((url) => routes[url.pathname]());
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

it('checks the deployed app without learner credentials or a valid chat message (#296)', async () => {
  const fetch = deploy();
  await smokeDeployment(base, 'fixture-bypass', () => {});
  expect(fetch.mock.calls.map(([url, options]) => [url.origin, url.pathname, options.method || 'GET', options.body]))
    .toEqual([
      [base, '/', 'GET'], [base, '/api/catalog', 'GET'], [base, '/learn.html', 'GET'],
      [base, '/api/user', 'GET'], [base, '/api/progress', 'GET'], [base, '/api/chat', 'POST', '{}'],
    ].map(([origin, path, method, body]) => [origin, path, method, body]));
  for (const [, options] of fetch.mock.calls) {
    expect(options.redirect).toBe('manual');
    expect(options.headers).toEqual(options.method === 'POST'
      ? { 'x-vercel-protection-bypass': 'fixture-bypass', 'Content-Type': 'application/json' }
      : { 'x-vercel-protection-bypass': 'fixture-bypass' });
  }
});

it.each([
  ['catalog count', '/api/catalog', json(catalog.slice(1)), /GET \/api\/catalog: expected \d+ shipped courses/],
  ['catalog shape', '/api/catalog', json([{ ...catalog[0], preview: [] }, ...catalog.slice(1)]), /invalid catalog entry/],
  ['CSP', '/learn.html', html('<div id="app"></div>'), /GET \/learn.html: Content-Security-Policy is missing/],
  ['auth regression', '/api/chat', json({}, 400), /POST \/api\/chat: expected HTTP 401, got 400/],
  ['hosting challenge', '/', () => new Response(null, { status: 302 }), /GET \/: expected HTTP 200, got 302/],
])('fails with a route diagnostic for %s (#296)', async (_label, path, response, diagnostic) => {
  deploy({ [path]: response });
  await expect(smokeDeployment(base, undefined, () => {})).rejects.toThrow(diagnostic);
});

it('keeps the deployment secret on Vercel HTTPS origins (#296)', async () => {
  const fetch = deploy();
  await expect(smokeDeployment('https://example.test', 'fixture-bypass')).rejects.toThrow('requires a Vercel deployment URL');
  expect(fetch).not.toHaveBeenCalled();
});
