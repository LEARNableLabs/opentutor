import { publicCatalog } from '../lib/core/catalog.js';
import { demoHandler } from './_lib/demo.js';
import { keepaliveHandler } from './_lib/keepalive.js';
import { remindersHandler } from './_lib/reminders.js';
import { readsJson } from './_lib/body.js';
let catalog;
function catalogHandler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  catalog ||= publicCatalog();
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.status(200).json(catalog);
}
// One function serves /api/catalog, /api/demo, /api/keepalive and /api/reminders: the Hobby
// plan allows 12 functions per deployment, and vercel.json rewrites the others here with ?via=.
const demo = demoHandler();
const keepalive = keepaliveHandler();
const routes = new Map([['demo', demo], ['keepalive', keepalive], ['reminders', remindersHandler()]]);
export default readsJson((req, res) => (routes.get(req.query?.via) || catalogHandler)(req, res));
