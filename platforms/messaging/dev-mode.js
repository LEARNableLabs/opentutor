import { log } from './logger.js';
import { markSeen, replyingTo } from './ack.js';
import { readVoice } from './voice.js';

const IDLE_MS = 60 * 60_000;

export function createDevMode({ owner, read, write, run, channel, agentName = 'Claude Code' }) {
  // #536: Say who is listening when dev mode turns on; replies inside it stay short.
  const intro = `Dev mode on 👋 I'm ${agentName}, your coding agent for OpenTutor. I work in a sandboxed copy of the repo and report back here. `
    + 'Send what to build or fix. "[dev] status" shows the queue, "[dev] stop" cancels the current run, and "[/dev]" leaves dev mode.';
  let timer;
  let current;
  let closed = false;
  const queue = [];

  async function send(to, message, via = channel) {
    try {
      await via.sendMessage(to, message, { plainText: true, link_preview_options: { is_disabled: true } });
    } catch {
      // #479: Telegram errors can quote sent text. Keep them out of the bot log.
    }
  }

  function clearMode() {
    clearTimeout(timer);
    write(null);
  }

  function arm(until) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        clearMode();
        void send(owner, 'Dev mode ended after 60 minutes idle.');
      } catch {
        void send(owner, 'Could not save dev mode state.');
      }
    }, Math.max(0, until - Date.now()));
    timer.unref?.();
  }

  async function drain() {
    if (closed || current || !queue.length) return;
    current = queue.shift();
    const { id, instruction, controller } = current;
    const started = Date.now();
    let status = 'failed';
    let summary = '';
    try {
      ({ status, summary } = await run({ id, instruction, signal: controller.signal }));
    } catch {
      // #479: Spawn and upstream errors may contain paths, credentials or the prompt.
    } finally {
      log.info({ run_id: id, status, duration_ms: Date.now() - started }, 'dev run finished');
      current = null;
    }
    if (!closed) {
      const headline = {
        completed: 'Dev run completed', failed: 'Dev run failed',
        stopped: 'Dev run stopped', timedOut: 'Dev run timed out',
      }[status];
      void send(owner, `${headline} (${id}).${summary ? '\n\n' + summary : ''}`);
      void drain();
    }
  }

  const saved = read();
  if (saved?.owner === owner && Number.isSafeInteger(saved.until)) arm(saved.until);

  return {
    async handle(message, { scoped = false } = {}) {
      // #479: A forward has the forwarding owner's from.id, so origin must be checked separately.
      if (closed || scoped || !Number.isSafeInteger(owner) || owner <= 0 ||
          message?.chat?.type !== 'private' || message.chat.id !== owner || message.from?.id !== owner ||
          message.from.is_bot || message.sender_chat || message.is_automatic_forward ||
          ['forward_origin', 'forward_from', 'forward_from_chat', 'forward_from_message_id',
            'forward_sender_name', 'forward_signature', 'forward_date'].some((key) => key in message)) return false;

      const text = message.text?.trim() ?? message.caption?.trim();
      const tagged = text?.startsWith('[dev]');
      const leaving = text === '[/dev]';
      const saved = read();
      const active = saved?.owner === owner && saved.until > Date.now();
      if (!tagged && !leaving && !active) return false;

      const reply = replyingTo(channel, message);
      try {
        markSeen(reply);
        if (leaving) {
          clearMode();
          await send(owner, 'Dev mode off.', reply);
          return true;
        }

        const until = Date.now() + IDLE_MS;
        write({ owner, until });
        arm(until);

        let instruction = tagged ? text.slice('[dev]'.length).trim() : text;
        if (!tagged && !instruction && message.voice) {
          // #479: Once in dev mode, voice is instruction text too. A transcript cannot toggle the mode.
          instruction = await readVoice(message.voice, owner, channel, { echo: false });
          const latest = read();
          if (!instruction || closed || latest?.owner !== owner || latest.until <= Date.now()) return true;
        }
        if (tagged && instruction === 'status') {
          const pending = queue.slice(0, 50).map(({ id }) => id).join(', ');
          const more = queue.length > 50 ? ` and ${queue.length - 50} more` : '';
          await send(owner, `Current run: ${current?.id ?? 'none'}. Queue: ${pending || 'empty'}${more}.`, reply);
        } else if (tagged && instruction === 'stop') {
          current?.controller.abort();
          await send(owner, current ? 'Stopping the current dev run.' : 'No dev run to stop.', reply);
        } else if (instruction) {
          // #479: Claim the slot before awaiting Telegram, so concurrent updates keep arrival order.
          const id = new Date().toISOString().replace(/[-:.TZ]/g, '') + '-' + crypto.randomUUID().slice(0, 8);
          queue.push({ id, instruction, controller: new AbortController() });
          const ack = send(owner, active ? 'Working on it' : `${intro}\n\nWorking on it.`, reply);
          void drain();
          await ack;
        } else {
          await send(owner, tagged ? (active ? 'Dev mode is on. Send an instruction, or [/dev] to leave.' : intro) : 'Send a text instruction or type [/dev] to leave dev mode.', reply);
        }
      } catch {
        await send(owner, 'Could not process the dev message.', reply);
      }
      return true;
    },
    close() {
      closed = true;
      clearTimeout(timer);
      queue.length = 0;
      current?.controller.abort();
    },
  };
}
