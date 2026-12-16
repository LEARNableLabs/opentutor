import { spawn } from 'child_process';
import { BaseLLMAdapter } from './base.js';
import { buildCliConversation } from './claude-cli.js';

export class AgyCLIAdapter extends BaseLLMAdapter {
  constructor(options = {}) {
    super({ name: 'agy', ...options });
    this.timeoutMs = options.timeoutMs || 120_000;
    const strong = options.strongModel || process.env.OPENTUTOR_AGY_STRONG_MODEL;
    const cheap = options.cheapModel || process.env.OPENTUTOR_AGY_CHEAP_MODEL;
    // Either override can select Agy on an account without Neon (#532). With neither and no
    // detected Neon model, agy chooses its own default rather than a name it may not list (#540).
    const defaultModel = options.defaultModel || strong || cheap;
    this.models = { strong: strong || defaultModel, cheap: cheap || defaultModel };
  }

  async generate(system, messages, options = {}) {
    const prompt = `${system}\n\n${buildCliConversation(messages)}`;
    // #533: a visual (Fable on Claude backends) is drawn by the strong tier elsewhere.
    const model = this.models[options.model === 'strong' || options.model === 'visual' ? 'strong' : 'cheap'];
    const timeoutMs = options.timeout || this.timeoutMs;
    if (options.beforeSend) await options.beforeSend();

    return new Promise((resolve, reject) => {
      // Agy treats the token immediately after -p as the prompt (#532).
      const args = [...(model ? ['--model', model] : []), '--output-format', 'text', '-p', prompt];
      const startError = () => new Error('Agy CLI could not be started');
      let child;
      try {
        child = spawn('agy', args, { stdio: ['ignore', 'pipe', 'pipe'] });
      } catch {
        reject(startError());
        return;
      }

      const timeout = setTimeout(() => {
        reject(new Error(`Agy CLI timed out after ${timeoutMs}ms`));
        child.kill();
      }, timeoutMs);

      let stdout = '';
      child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
      child.stderr.resume(); // Drain diagnostics that may contain credentials or prompt material (#532).

      child.on('error', () => {
        clearTimeout(timeout);
        reject(startError());
      });

      child.on('close', (code) => {
        clearTimeout(timeout);
        if (code !== 0) {
          reject(new Error(`Agy CLI exited with code ${code}`));
          return;
        }
        const text = stdout.trim();
        if (!text) {
          reject(new Error('Agy CLI returned empty response'));
          return;
        }
        resolve({ text, model: model || 'agy-default', usage: null });
      });
    });
  }
}
