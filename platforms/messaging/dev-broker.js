import http from 'node:http';
import path from 'node:path';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';

const MODELS = {
  claude: { origin: 'https://api.anthropic.com', paths: ['/v1/messages', '/v1/messages/count_tokens'] },
  codex: { origin: 'https://api.openai.com', paths: ['/v1/responses'] },
};
const CHATGPT = 'https://chatgpt.com';
const CHATGPT_RESPONSES = '/backend-api/codex/responses';
const CHATGPT_MODELS = '/backend-api/codex/models';
const CHATGPT_ACCOUNT = '/backend-api/wham/accounts/check';
const GITHUB_REMOTE = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i;
const BUNDLE_LIMIT = 64 * 1024 * 1024;

class PublicationCredential extends Error {}

function reject(res, status, error) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error }));
}

async function* bounded(req, limit) {
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('Request too large');
    yield chunk;
  }
}

async function jsonBody(req, limit, check) {
  const chunks = [];
  for await (const chunk of bounded(req, limit)) chunks.push(chunk);
  const raw = Buffer.concat(chunks);
  check?.(raw);
  const body = JSON.parse(raw.toString());
  if (check) {
    // JSON escapes can hide a credential from the raw-byte check.
    const pending = [body];
    while (pending.length) {
      const value = pending.pop();
      if (typeof value === 'string') check(Buffer.from(value));
      else if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) {
          check(Buffer.from(key));
          pending.push(child);
        }
      }
    }
  }
  return body;
}

function streamMatcher(needles) {
  const overlap = Math.max(1, ...needles.map((needle) => needle.length)) - 1;
  let tail = Buffer.alloc(0);
  return (chunk) => {
    const bytes = tail.length ? Buffer.concat([tail, chunk]) : chunk;
    tail = Buffer.from(bytes.subarray(Math.max(0, bytes.length - overlap)));
    return needles.some((needle) => bytes.includes(needle));
  };
}

function localModelInput(body, engine) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  // #479: Provider-side tools and URL fetches would bypass the network namespace.
  const tools = body.tools ?? [];
  if (!Array.isArray(tools) || !tools.every((tool) => tool && (
    engine === 'claude' ? tool.type === undefined || tool.type === 'custom'
      : tool.type === 'function' || tool.type === 'custom'
  ))) return false;
  const pending = [body];
  while (pending.length) {
    for (const [key, value] of Object.entries(pending.pop())) {
      if ((value != null && ['mcp_servers', 'server_url', 'file_url', 'file_id', 'conversation', 'previous_response_id'].includes(key)) ||
          (key === 'type' && value === 'url') ||
          (key === 'image_url' && typeof value === 'string' && !value.startsWith('data:'))) return false;
      if (value && typeof value === 'object') pending.push(value);
    }
  }
  return true;
}

function ghBody(body) {
  if (typeof body?.title !== 'string' || !body.title.trim() || body.title.length > 256 ||
      typeof body.body !== 'string' || body.body.length > 32_000) throw new Error('Invalid GitHub request');
  return { title: body.title, body: body.body };
}

export async function openDevBroker({
  engine, modelKey, login, githubToken, githubFork, githubPushToken, repo, branch, baseline,
  scratch, socketPath, signal: runSignal, trustedGit, git, secrets = [], request = fetch,
}) {
  const lifetime = new AbortController();
  const signal = AbortSignal.any([runSignal, lifetime.signal]);
  const model = login?.chatgpt ? { origin: CHATGPT, paths: [CHATGPT_RESPONSES] } : MODELS[engine];
  const modelToken = modelKey || login?.token;
  const idSignature = login?.idToken?.split('.')[2];
  const needles = [...new Set([
    modelKey, login?.token, login?.idToken, idSignature, login?.refreshToken, githubToken, githubPushToken, ...secrets,
  ])]
    .filter((secret) => typeof secret === 'string' && secret.length)
    .map((secret) => Buffer.from(secret));
  const checkBody = (bytes) => {
    if (needles.some((needle) => bytes.includes(needle))) throw new PublicationCredential();
  };
  const bearer = { Authorization: 'Bearer ' + modelToken };
  if (login?.accountId) bearer['ChatGPT-Account-Id'] = login.accountId;
  // #479: Only this checkout's GitHub repository can receive a publication.
  const origin = githubToken && (await git(['remote', 'get-url', 'origin'], { cwd: repo, signal })).stdout.trim();
  const repository = origin && GITHUB_REMOTE.exec(origin)?.[1];
  const fork = /^[\w.-]+\/[\w.-]+$/.test(githubFork ?? '') &&
    githubFork.toLowerCase() !== repository?.toLowerCase() ? githubFork : null;
  const ref = 'refs/heads/' + branch;
  const githubHeaders = (token) => ({
    Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'OpenTutor-dev-bot',
  });
  const requests = new Set();
  let pushing = false;
  let prUrl;
  let workspaceRoute;

  async function verifiedFork() {
    if (!fork || !githubPushToken || !trustedGit) return false;
    // #479: Same-repository PRs can put repository secrets in jobs running the branch's code.
    const response = await request(`https://api.github.com/repos/${fork}`, {
      headers: githubHeaders(githubPushToken), redirect: 'error', signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      return false;
    }
    const info = await response.json();
    return info.fork === true && info.private === false && info.parent?.private === false &&
      info.full_name?.toLowerCase() === fork.toLowerCase() &&
      info.parent?.full_name?.toLowerCase() === repository.toLowerCase();
  }

  async function publish(req) {
    if (pushing) throw new Error('Push is in progress');
    pushing = true;
    let directory;
    try {
      directory = await fs.mkdtemp(path.join(scratch, 'push-'));
      const bundle = path.join(directory, 'changes.bundle');
      const matches = streamMatcher(needles);
      let containsCredential = false;
      async function* inspect(chunks) {
        for await (const chunk of chunks) {
          containsCredential ||= matches(chunk);
          yield chunk;
        }
      }
      await pipeline(bounded(req, BUNDLE_LIMIT), inspect, createWriteStream(bundle), { signal });
      if (containsCredential) throw new PublicationCredential();
      // #479: Git receiving credentials must never run against agent-writable config, hooks or refs.
      const options = { cwd: trustedGit, signal };
      const { stdout } = await git(['bundle', 'list-heads', bundle], options);
      const [head, candidate, extra] = stdout.trim().split(/\s+/);
      if (extra || !/^(?:[a-f\d]{40}|[a-f\d]{64})$/.test(head) || candidate !== ref || head === baseline) {
        throw new Error('Bundle must contain one dev branch');
      }
      await git(['bundle', 'unbundle', bundle], options);
      await git(['merge-base', '--is-ancestor', baseline, head], options);
      // Bundles compress objects. Inspect the raw contents of every new object
      // that Git could send, including historical commits and deleted files.
      const { stdout: objects } = await git(['rev-list', '--objects', '--no-object-names', head, '^' + baseline], options);
      await git(['cat-file', '--batch'], {
        ...options, input: objects,
        async consume(stdout) {
          const matches = streamMatcher(needles);
          for await (const chunk of stdout) {
            if (matches(chunk)) throw new PublicationCredential();
          }
        },
      });
      if (!await verifiedFork()) return false;
      await git(['-c', 'push.followTags=false', 'push', '--no-verify',
        `https://github.com/${fork}.git`, `${head}:${ref}`], { ...options, token: githubPushToken });
      return true;
    } finally {
      if (directory) await fs.rm(directory, { recursive: true, force: true });
      pushing = false;
    }
  }

  async function github(req, res) {
    if (!repository) return reject(res, 403, 'GitHub publication is unavailable');
    const isIssue = req.url === '/opentutor/issue';
    if (req.url === '/opentutor/push') {
      if (!fork || !githubPushToken || !trustedGit || !await publish(req)) {
        return reject(res, 403, 'A dedicated public fork is required');
      }
      res.writeHead(204).end();
      return;
    }
    const body = ghBody(await jsonBody(req, 128 * 1024, checkBody));
    const isPr = !isIssue;
    if (isPr && !await verifiedFork()) return reject(res, 403, 'A dedicated public fork is required');
    // #479: Construct the endpoint, method and PR refs here. Ignore caller-supplied refs and repo names.
    const result = await request(`https://api.github.com/repos/${repository}/${isPr ? 'pulls' : 'issues'}`, {
      method: 'POST',
      headers: { ...githubHeaders(githubToken), 'Content-Type': 'application/json' },
      body: JSON.stringify(isPr ? {
        ...body, base: 'main', head: fork.split('/')[0] + ':' + branch, maintainer_can_modify: false,
      } : body),
      redirect: 'error', signal,
    });
    if (!result.ok) return reject(res, 502, 'GitHub publication failed');
    const { html_url: url } = await result.json();
    if (isPr && typeof url === 'string' && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(url)) prUrl = url;
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ url }));
  }

  async function inference(req, res, url) {
    const body = await jsonBody(req, 32 * 1024 * 1024);
    if (!localModelInput(body, engine)) return reject(res, 403, 'Hosted tools and remote inputs are disabled');
    if (login?.chatgpt && login.accountId && !await chatgptWorkspace()) {
      return reject(res, 403, 'Workspace routing is unavailable');
    }
    const headers = { 'Content-Type': 'application/json' };
    if (login) {
      // #510: Preserve the provider's CLI identification on login requests.
      for (const name of ['user-agent', engine === 'claude' ? 'x-app' : 'originator']) {
        if (req.headers[name]) headers[name] = req.headers[name];
      }
    }
    if (engine === 'claude') {
      if (login) Object.assign(headers, bearer);
      else headers['x-api-key'] = modelKey;
      headers['anthropic-version'] = req.headers['anthropic-version'] || '2023-06-01';
      if (req.headers['anthropic-beta']) headers['anthropic-beta'] = req.headers['anthropic-beta'];
    } else {
      Object.assign(headers, bearer);
      body.store = false;
    }
    const query = engine === 'claude' && url.searchParams.get('beta') === 'true' ? '?beta=true' : '';
    const response = await request(model.origin + url.pathname + query, {
      method: 'POST', headers, body: JSON.stringify(body),
      redirect: 'error', signal,
    });
    await modelResponse(response, res);
  }

  async function modelResponse(response, res) {
    if (!response.ok) {
      await response.body?.cancel();
      return reject(res, response.status, 'Model request failed');
    }
    res.writeHead(response.status, { 'Content-Type': response.headers.get('content-type') || 'application/json' });
    if (response.body) await pipeline(Readable.fromWeb(response.body), res, { signal });
    else res.end();
  }

  function chatgptWorkspace() {
    // #510: Only the selected workspace can use the gateway. Check the provider's
    // routing policy before inference, including requests made outside the CLI.
    return workspaceRoute ??= (async () => {
      const response = await request(CHATGPT + CHATGPT_ACCOUNT, { headers: bearer, redirect: 'error', signal });
      if (!response.ok) {
        await response.body?.cancel();
        return false;
      }
      const { accounts } = await response.json();
      const account = Array.isArray(accounts) && accounts.find((entry) => entry?.id === login.accountId);
      return account?.account_routing_override === 'NO_CONSTRAINT' &&
        ['NO_CONSTRAINT', CHATGPT].includes(account.workspace_backend_origin);
    })().then((allowed) => {
      if (!allowed) workspaceRoute = undefined;
      return allowed;
    }, (err) => {
      workspaceRoute = undefined;
      throw err;
    });
  }

  async function chatgptMetadata(res, url) {
    if (url.pathname === CHATGPT_ACCOUNT) {
      if (!login.accountId || !await chatgptWorkspace()) return reject(res, 403, 'Workspace routing is unavailable');
      // The HTTPS loopback is equivalent to the validated origin for this run.
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ accounts: [{
        id: login.accountId, workspace_backend_origin: 'NO_CONSTRAINT', account_routing_override: 'NO_CONSTRAINT',
      }] }));
    }
    if (login.accountId && !await chatgptWorkspace()) return reject(res, 403, 'Workspace routing is unavailable');
    const version = url.searchParams.get('client_version');
    const query = /^[\w.-]{1,40}$/.test(version || '') ? '?client_version=' + version : '';
    const response = await request(CHATGPT + CHATGPT_MODELS + query, { headers: bearer, redirect: 'error', signal });
    await modelResponse(response, res);
  }

  async function dispatch(req, res) {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'POST' && model.paths.includes(url.pathname)) return await inference(req, res, url);
      if (login?.chatgpt && req.method === 'GET' && [CHATGPT_MODELS, CHATGPT_ACCOUNT].includes(url.pathname)) {
        return await chatgptMetadata(res, url);
      }
      if (req.method === 'POST' && ['/opentutor/issue', '/opentutor/push', '/opentutor/pr'].includes(req.url)) {
        return await github(req, res);
      }
      reject(res, 403, 'Operation denied');
    } catch (err) {
      if (res.headersSent) res.destroy();
      else if (err instanceof PublicationCredential) reject(res, 403, 'Credentials are not allowed in publication requests');
      else reject(res, 502, 'Dev gateway request failed');
    }
  }

  const server = http.createServer((req, res) => {
    const handling = dispatch(req, res);
    requests.add(handling);
    void handling.finally(() => requests.delete(handling));
  });
  server.listen(socketPath);
  await once(server, 'listening');
  return {
    get prUrl() { return prUrl; },
    async close() {
      lifetime.abort();
      const closed = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections();
      await Promise.allSettled([closed, ...requests]);
    },
  };
}
