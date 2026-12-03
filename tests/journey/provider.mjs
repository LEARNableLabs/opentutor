import { createServer } from 'node:http';
import { once } from 'node:events';

export const students = [
  { id: '00000000-0000-4000-8000-000000000001', name: 'Alice', email: 'alice@example.test' },
  { id: '00000000-0000-4000-8000-000000000002', name: 'Bob', email: 'bob@example.test' },
];
export const password = 'journey-fixture-only';

export async function requestBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString());
}

export async function listen(server, host = '127.0.0.1') {
  server.listen(0, host);
  await once(server, 'listening');
  return server.address().port;
}

export async function startProvider() {
  const calls = [];
  const failures = [];
  const user = ({ id, email, name }) => ({
    // #467: these students signed up with the age statement, as every new account does.
    id, email, user_metadata: { name, age_statement_accepted_at: '2026-01-01T00:00:00Z' }, email_confirmed_at: '2026-01-01T00:00:00Z',
  });
  const access = ({ id }) => `journey-access-${id}`;
  const json = (res, data, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));

  // #296: stub upstream HTTP only so sign-in, trial metering, and adapter streaming use the production paths.
  const server = createServer(async (req, res) => {
    try {
      if (req.method === 'POST' && req.url === '/auth/v1/token?grant_type=password') {
        const credentials = await requestBody(req);
        const student = students.find(({ email }) => email === credentials.email && credentials.password === password);
        if (!student) return json(res, { message: 'Invalid fixture credentials' }, 400);
        return json(res, {
          user: user(student), access_token: access(student), refresh_token: `journey-refresh-${student.id}`,
          expires_in: 3600, token_type: 'bearer',
        });
      }
      if (req.method === 'GET' && req.url === '/auth/v1/user') {
        const student = students.find((entry) => req.headers.authorization === `Bearer ${access(entry)}`);
        return student ? json(res, user(student)) : json(res, { message: 'Invalid fixture session' }, 401);
      }
      if (req.method !== 'POST' || req.url !== '/v1/chat/completions') throw new Error('Unexpected upstream route');
      const { messages, stream } = await requestBody(req);
      const prompt = messages[0].content;
      const message = messages.at(-1).content;
      let kind;
      let reply;
      if (prompt.startsWith('## OpenTutor Onboarding')) {
        kind = 'onboard';
        reply = 'Which course would you like to start?\n<OPTIONS>Game Theory | Amateur radio</OPTIONS>';
      } else if (prompt.startsWith("## OpenTutor's greeting")) {
        kind = 'greeting';
        reply = 'You can find strategy in the smallest decisions.';
      } else if (message.startsWith('Plan a Socratic lesson for Day ')) {
        kind = 'plan';
        reply = JSON.stringify({
          goal: 'Explain a decision in your own words.',
          diagnostic: 'What is the first thing you would look for?',
          followUp: 'What example comes to mind?',
          application: 'How would you apply that idea?',
          commonMisconceptions: [],
        });
      } else if (message === 'What should I focus on next?') {
        // #296: a canned reply alone would hide a broken or unscoped personalization prompt.
        if (!prompt.includes('My name is Alice') || !prompt.includes('"activeTopics":["game-theory"]')) {
          throw new Error('Chat did not receive Alice’s profile and active course');
        }
        kind = 'chat';
        reply = 'Alice, continue with Game Theory.';
      } else if (prompt.endsWith('Return only polished text.')) {
        kind = 'answer';
        reply = '<assessment>{"score":0.9,"quality":"correct"}</assessment>\nThat is a useful observation.';
      } else {
        throw new Error('Unexpected model prompt');
      }

      calls.push({ kind, stream: Boolean(stream) });
      if (!stream) return json(res, { choices: [{ message: { content: reply } }] });
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const split = Math.floor(reply.length / 2);
      for (const content of [reply.slice(0, split), reply.slice(split)]) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
      }
      res.end('data: [DONE]\n\n');
    } catch (error) {
      failures.push(error.message);
      if (res.headersSent) return res.destroy();
      json(res, { error: 'Journey fixture failed' }, 500);
    }
  });
  const origin = `http://127.0.0.1:${await listen(server)}`;
  return { server, origin, calls, failures };
}
