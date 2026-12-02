/**
 * Shared initialization for Vercel serverless functions.
 * Resolves store (Supabase in production, SQLite locally),
 * LLM adapter, and skill files.
 */

import fs from 'fs';
import path from 'path';
import { createAdapterFromEnv, createPipelineAdapterFromEnv } from '../../lib/adapters/index.js';

let _adapter, _pipelineAdapter, _skills;

export function createStateGetter({ root = process.cwd(), domains, sharedDomains } = {}) {
  let state;
  async function open() {
    if (process.env.SUPABASE_URL && (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY)) {
      try {
        const { SupabaseStore } = await import('../../lib/core/supabase-store.js');
        return new SupabaseStore(root, { domains, sharedDomains });
      } catch (err) {
        // Don't silently fall back: SQLite cannot persist on a serverless
        // filesystem, so a fallback here looks healthy and loses every write.
        throw new Error(`SupabaseStore unavailable: ${err.message}`);
      }
    } else if (process.env.VERCEL) {
      // #217: deployed functions omit SQLite because it cannot persist there.
      throw new Error('Supabase configuration is required on Vercel');
    } else {
      const { TutorStore } = await import('../../lib/core/store.js');
      return new TutorStore(root, { domains, sharedDomains });
    }
  }
  return async function getState(userId = null, generation) {
    // Share the pending open as well as the resulting connection (#295).
    const store = await (state ??= open().catch((err) => {
      state = undefined;
      throw err;
    }));
    return userId == null ? store : store.forStudent(userId, generation);
  };
}

export const getState = createStateGetter();

export function getAdapter() {
  if (!_adapter) _adapter = createAdapterFromEnv();
  return _adapter;
}

export function getPipelineAdapter() {
  if (!_pipelineAdapter) _pipelineAdapter = createPipelineAdapterFromEnv();
  return _pipelineAdapter;
}

export function getSkills() {
  if (!_skills) {
    _skills = new Map();
    const load = (key, p) => { try { _skills.set(key, fs.readFileSync(p, 'utf-8')); } catch {} };
    const root = process.cwd();
    const skillsDir = path.join(root, 'skills', 'tutor');
    const refs = path.join(skillsDir, 'references');
    load('domain-template', path.join(skillsDir, 'templates', 'domain-template.md'));
    load('curriculum-format', path.join(refs, 'curriculum-format.md'));
    load('teaching-method', path.join(refs, 'teaching-method.md'));
    load('lesson-delivery', path.join(refs, 'lesson-delivery.md'));
    load('source-verification', path.join(refs, 'source-verification.md'));
    load('onboarding', path.join(refs, 'onboarding.md'));
  }
  return _skills;
}
