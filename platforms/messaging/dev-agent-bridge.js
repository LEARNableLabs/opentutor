// #479: This process runs inside the dev namespace. Its only route to the host is
// the broker socket, which accepts inference and narrowly scoped GitHub operations.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const [engine, socketPath, auth, ...args] = process.argv.slice(2);
function proxy(req, res) {
  const upstream = http.request({ socketPath, path: req.url, method: req.method, headers: req.headers }, (response) => {
    res.writeHead(response.statusCode, response.headers);
    response.pipe(res);
    res.on('close', () => response.destroy());
  });
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  req.pipe(upstream);
}

async function listen(server, scheme) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `${scheme}://127.0.0.1:${server.address().port}`;
}

const url = await listen(http.createServer(proxy), 'http');
const env = {
  ...process.env,
  ANTHROPIC_BASE_URL: url,
  OPENAI_BASE_URL: url + '/v1',
  BOT_DEV_GATEWAY: url,
};
// #510: A placeholder makes the CLI choose API-key auth instead of its saved login.
if (auth === 'key') {
  env.ANTHROPIC_API_KEY = 'sandbox-placeholder';
  env.OPENAI_API_KEY = 'sandbox-placeholder';
}
if (auth === 'chatgpt') {
  const cert = '/run/loopback.crt';
  const tls = await listen(https.createServer({
    key: await fs.readFile('/run/loopback.key'), cert: await fs.readFile(cert),
  }, proxy), 'https');
  env.SSL_CERT_FILE = cert;
  env.OPENAI_BASE_URL = tls + '/backend-api/codex';
  args.unshift('-c', `chatgpt_base_url=${JSON.stringify(tls + '/backend-api')}`,
    '-c', 'cli_auth_credentials_store="file"', '-c', 'features.apps=false',
    '-c', 'features.plugins=false', '-c', 'features.enable_request_compression=false',
    '-c', 'analytics.enabled=false');
} else if (auth === 'login' && engine.endsWith('/codex')) {
  args.unshift('-c', 'cli_auth_credentials_store="file"');
}
if (engine.endsWith('/codex')) {
  // #510: Pin the inference URL in Codex config so both auth modes use the broker.
  args.unshift('-c', `openai_base_url=${JSON.stringify(env.OPENAI_BASE_URL)}`);
}
const child = spawn(engine, args, { env, stdio: ['inherit', 'inherit', 'inherit'], shell: false });
child.on('error', () => process.exit(1));
child.on('close', (code) => process.exit(code ?? 1));
