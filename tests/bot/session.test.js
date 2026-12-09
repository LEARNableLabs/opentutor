import { vi, describe, it, expect, beforeEach } from 'vitest';
import path from 'path';
import { tmpRoot } from '../helpers/tmp.js';

const paths = vi.hoisted(() => ({ sessions: '' }));

vi.mock('../../platforms/messaging/logger.js', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('../../platforms/messaging/config.js', () => ({ PATHS: paths }));

import { appendMessage, getRecentHistory, clearSession, getSessionPath } from '../../platforms/messaging/session.js';

describe('session', () => {
  beforeEach(() => {
    // Parallel test processes must never read or remove each other's sessions (#296).
    paths.sessions = tmpRoot('opentutor-test-sessions-');
  });

  it('returns empty history for nonexistent session', () => {
    const history = getRecentHistory('nonexistent');
    expect(history).toEqual([]);
  });

  it('appends and retrieves messages', () => {
    appendMessage('test-chan', 'user', 'hello');
    appendMessage('test-chan', 'assistant', 'hi there');

    const history = getRecentHistory('test-chan');
    expect(history).toHaveLength(2);
    expect(history[0]).toEqual({ role: 'user', content: 'hello' });
    expect(history[1]).toEqual({ role: 'assistant', content: 'hi there' });
  });

  it('respects the limit parameter', () => {
    for (let i = 0; i < 5; i++) {
      appendMessage('limit-test', 'user', `msg ${i}`);
    }
    const history = getRecentHistory('limit-test', 3);
    expect(history).toHaveLength(3);
    expect(history[0].content).toBe('msg 2');
  });

  it('clears a session', () => {
    appendMessage('clear-test', 'user', 'hello');
    clearSession('clear-test');
    const history = getRecentHistory('clear-test');
    expect(history).toEqual([]);
  });

  it('generates correct session path', () => {
    const p = getSessionPath('12345');
    expect(p).toBe(path.join(paths.sessions, '12345.jsonl'));
  });
});
