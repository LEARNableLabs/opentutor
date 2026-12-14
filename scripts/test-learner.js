#!/usr/bin/env node
/**
 * Provision a throwaway learner on a local OpenTutor server (#196). See docs/test-accounts.md.
 *
 *   npm run test-learner -- create test-ada   # a new learner; refuses one that exists
 *   npm run test-learner -- reset test-ada    # removes it with its learning state, then creates it
 *   npm run test-learner -- remove test-ada   # removes it with its learning state
 *
 * Needs the server's OPENTUTOR_ADMIN_PASSWORD in this shell. --url picks the server
 * (default http://localhost:$OPENTUTOR_PORT, else port 3000). It must be on this computer.
 */

import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';

const USAGE = 'Usage: npm run test-learner -- <create|reset|remove> test-<name> [--url http://localhost:3000]';

// Only ids marked as tests can be touched, one exact id per run, so no typo reaches a
// real student and nothing is ever matched by pattern or email domain (#196).
const TEST_ID = /^test-[a-z0-9_-]{1,59}$/;

/**
 * The origin to call, or an error for anything that is not this computer (#196). The admin
 * password goes with every request and `remove` deletes data, so the host must be loopback
 * by name: nothing is resolved, and a look-alike such as localhost.example.com is refused.
 */
export function localOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    // The value is not echoed: it may carry a password.
    throw new Error('--url must be a full URL such as http://localhost:3000');
  }
  // URL() canonicalises the host first: 127.1 and 2130706433 both read as 127.0.0.1.
  const loopback =
    url.hostname === 'localhost' || url.hostname === '[::1]' || /^127(\.\d{1,3}){3}$/.test(url.hostname);
  if (!['http:', 'https:'].includes(url.protocol) || !loopback || url.username || url.password)
    throw new Error('Refusing: test learners are only managed on a local server (localhost, 127.x.x.x or [::1]).');
  return url.origin;
}

function parse(argv, env) {
  const args = [...argv];
  let url = `http://localhost:${env.OPENTUTOR_PORT || 3000}`;
  const at = args.indexOf('--url');
  if (at >= 0) url = args.splice(at, 2)[1];
  const [command, id, ...rest] = args;
  if (!['create', 'reset', 'remove'].includes(command) || rest.length) throw new Error(USAGE);
  if (!TEST_ID.test(id || ''))
    throw new Error('The id must start with "test-" and use only a-z, 0-9, "-" or "_" (at most 64 characters).');
  return { command, id, origin: localOrigin(url) };
}

/**
 * One request straight to the target. With NODE_USE_ENV_PROXY, fetch and Node's shared
 * agents send even loopback requests to HTTP_PROXY, admin password included, so this
 * uses an agent of its own (agent: false). A redirect is an error, never followed: it
 * could lead off this computer, past the check above.
 */
function directRequest(url, { method, headers, body, signal }) {
  const transport = url.startsWith('https:') ? https : http;
  return new Promise((resolve, reject) => {
    const req = transport.request(url, { method, headers, signal, agent: false }, (res) => {
      const { statusCode: status } = res;
      if (status >= 300 && status < 400) {
        res.destroy();
        return reject(new Error('redirect refused'));
      }
      text(res).then(
        (raw) => resolve({ status, ok: status >= 200 && status < 300, json: async () => JSON.parse(raw) }),
        reject,
      );
    });
    req.on('error', reject);
    req.end(body);
  });
}

export async function run(argv, { env = process.env, fetchImpl = directRequest, log = console.log } = {}) {
  const { command, id, origin } = parse(argv, env);
  const password = env.OPENTUTOR_ADMIN_PASSWORD;
  if (!password) throw new Error('Set OPENTUTOR_ADMIN_PASSWORD to the same value the local server runs with.');

  async function call(method, query = '', body) {
    let res;
    try {
      res = await fetchImpl(`${origin}/api/admin/students${query}`, {
        method,
        headers: { authorization: `Bearer ${password}`, 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new Error(`No usable answer from ${origin}. Is the local server running there?`);
    }
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, data };
  }
  const refused = ({ status, data }) => new Error(`The server answered ${status}: ${data.error || 'no error text'}`);

  if (command !== 'create') {
    const removed = await call('DELETE', `?id=${id}`);
    // `reset` also works the first time, when there is nothing to remove.
    if (!removed.ok && !(command === 'reset' && removed.status === 404)) throw refused(removed);
    if (command === 'remove') return log(`Removed ${id} and its learning state.`);
  }

  const created = await call('POST', '', { userId: id, name: id });
  if (created.status === 409) throw new Error(`${id} already exists. Use "reset" for a fresh one.`);
  if (!created.ok || !created.data.token) throw refused(created);
  log(`Created ${id} with no learning state.`);
  log(`Access token (shown once; keep it out of files, logs and issues):\n${created.data.token}`);
  log(`Sign in: ${origin}/login.html?mode=legacy`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
