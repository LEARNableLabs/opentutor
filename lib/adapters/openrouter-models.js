/**
 * The OpenRouter models every OpenTutor surface uses (#538): lessons, the pipeline, the bot,
 * the cost report and the simulations all read them here, so OPENROUTER_MODEL (or the per-tier
 * OPENROUTER_STRONG_MODEL / OPENROUTER_CHEAP_MODEL overrides) moves everything at once.
 *
 * Dated snapshots, so a provider update can't change the tutor underneath a passing eval.
 */
export const DEFAULT_OPENROUTER_STRONG_MODEL = 'deepseek/deepseek-v4.1-flash-1017';
export const DEFAULT_OPENROUTER_CHEAP_MODEL = 'deepseek/deepseek-v4.1-flash-1017';

// #287: models that take no image input. Their callers get scene descriptions instead.
export const TEXT_ONLY_OPENROUTER_MODELS = new Set(['deepseek/deepseek-v4.1-flash']);

export function openRouterModels(env = process.env) {
  return {
    strong: env.OPENROUTER_STRONG_MODEL || env.OPENROUTER_MODEL || DEFAULT_OPENROUTER_STRONG_MODEL,
    cheap: env.OPENROUTER_CHEAP_MODEL || env.OPENROUTER_MODEL || DEFAULT_OPENROUTER_CHEAP_MODEL,
  };
}
