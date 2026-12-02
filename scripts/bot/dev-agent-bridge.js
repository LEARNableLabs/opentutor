// #479: This process runs inside the dev namespace. Its only route to the host is
// the broker socket, which accepts inference and narrowly scoped GitHub operations.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const [engine, socketPath, ...args] = process.argv.slice(2);
const server = http.createServer((req, res) => {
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
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');

const url = `http://127.0.0.1:${server.address().port}`;
const env = {
  ...process.env,
  ANTHROPIC_BASE_URL: url,
  ANTHROPIC_API_KEY: 'sandbox-placeholder',
  OPENAI_BASE_URL: url + '/v1',
  OPENAI_API_KEY: 'sandbox-placeholder',
  BOT_DEV_GATEWAY: url,
};
const child = spawn(engine, args, { env, stdio: ['inherit', 'inherit', 'inherit'], shell: false });
child.on('error', () => process.exit(1));
child.on('close', (code) => process.exit(code ?? 1));
