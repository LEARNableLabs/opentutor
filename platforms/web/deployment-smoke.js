import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const shipped = JSON.parse(readFileSync(new URL('../../lib/core/shipped-domains.json', import.meta.url)));
const text = (value) => typeof value === 'string' && value.trim().length > 0;

export async function smokeDeployment(url, bypass, log = console.log) {
  assert.ok(URL.canParse(url), 'A deployment URL is required');
  const base = new URL(url);
  const local = base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  assert.ok((base.protocol === 'https:' || local) && !base.username && !base.password
    && base.pathname === '/' && !base.search && !base.hash, 'Expected a bare HTTPS deployment origin');
  assert.ok(!bypass || (base.protocol === 'https:' && base.hostname.endsWith('.vercel.app') && !base.port),
    'The Vercel automation header requires a Vercel deployment URL');

  async function request(path, status, type, validate, options) {
    const method = options?.method || 'GET';
    const label = `${method} ${path}`;
    try {
      const response = await fetch(new URL(path, base), {
        ...options,
        headers: { ...(bypass && { 'x-vercel-protection-bypass': bypass }), ...options?.headers },
        redirect: 'manual',
        signal: AbortSignal.timeout(15_000),
      });
      assert.equal(response.status, status, `expected HTTP ${status}, got ${response.status}`);
      assert.ok(response.headers.get('content-type')?.startsWith(type), `expected ${type}`);
      await validate(response);
      log(`${label} ${status}${path === '/api/catalog' ? ` (${shipped.length} courses)` : ''}`);
    } catch (error) {
      throw new Error(`${label}: ${error instanceof assert.AssertionError ? error.message : 'request or response parsing failed'}`);
    }
  }

  // Use the public landing page as the liveness probe (#296). It has no DB or model dependency.
  await request('/', 200, 'text/html', async (res) => {
    assert.ok((await res.text()).includes('<title>OpenTutor'), 'expected the OpenTutor homepage');
  });
  await request('/api/catalog', 200, 'application/json', async (res) => {
    const catalog = await res.json();
    assert.ok(Array.isArray(catalog), 'expected a catalog array');
    assert.equal(catalog.length, shipped.length, `expected ${shipped.length} shipped courses, got ${catalog.length}`);
    const slugs = new Set();
    for (const course of catalog) {
      assert.ok(course && text(course.slug) && text(course.topic)
        && Number.isSafeInteger(course.total) && course.total > 0
        && Array.isArray(course.preview) && course.preview.length > 0 && course.preview.every(text),
      'invalid catalog entry');
      slugs.add(course.slug);
    }
    assert.ok(shipped.every((slug) => slugs.has(slug)), 'catalog is missing a shipped course');
  });
  await request('/learn.html', 200, 'text/html', async (res) => {
    assert.ok(text(res.headers.get('content-security-policy')), 'Content-Security-Policy is missing');
    assert.ok((await res.text()).includes('id="app"'), 'expected the learner app');
  });

  const refusal = async (res) => {
    assert.ok(text((await res.json())?.error), 'expected a JSON auth refusal from OpenTutor');
  };
  await request('/api/user', 401, 'application/json', refusal);
  await request('/api/progress', 401, 'application/json', refusal);
  // The chat route only gates POST. An empty body also fails validation before any model call or write (#296).
  await request('/api/chat', 401, 'application/json', refusal, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await smokeDeployment(process.argv[2], process.env.VERCEL_AUTOMATION_BYPASS_SECRET);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
