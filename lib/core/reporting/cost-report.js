import { trialUsage } from '../llm-access.js';
import { modelCallCutoff } from '../model-calls.js';

// #298: Standard USD per million reported input and output tokens. Edit here
// when models or rates change. Cache and other billing adjustments are separate.
// https://developers.openai.com/api/docs/models
// https://platform.claude.com/docs/en/about-claude/pricing
// https://openrouter.ai/deepseek/deepseek-v4.1-flash (and the -1017 snapshot), https://openrouter.ai/thinkingmachines/inkling-2-mini
const PRICES = new Map([
  ['gpt-4o-mini', [0.15, 0.60]],
  ['gpt-4o', [2.50, 10.00]],
  ['gpt-5.4-mini-2026-03-17', [0.75, 4.50]],
  ['gpt-5.4-2026-03-05', [2.50, 15.00]],
  ['claude-haiku-4-5-20251001', [1, 5]],
  ['claude-sonnet-4-20250514', [3, 15]],
  ['claude-sonnet-5-5', [2, 10]],
  ['deepseek/deepseek-v4.1-flash', [0.051, 0.567]],
  // #538: OpenRouter's listed rates on 2026-12-04.
  ['deepseek/deepseek-v4.1-flash-1017', [0.02, 0.20]],
  ['thinkingmachines/inkling-2-mini', [0.06, 0.24]],
]);

function totals() {
  return { calls: 0, inputTokens: null, outputTokens: null, estimatedUsd: null, unknownUsage: 0, unpriced: 0, failed: 0 };
}

function add(total, row) {
  total.calls++;
  if (row.input_tokens != null) total.inputTokens = (total.inputTokens ?? 0) + row.input_tokens;
  if (row.output_tokens != null) total.outputTokens = (total.outputTokens ?? 0) + row.output_tokens;
  const price = PRICES.get(row.model);
  if (row.error) total.failed++;
  else if (row.input_tokens == null || row.output_tokens == null) total.unknownUsage++;
  else if (!price) total.unpriced++;
  else {
    const cost = (price[0] * row.input_tokens + price[1] * row.output_tokens) / 1_000_000;
    total.estimatedUsd = (total.estimatedUsd ?? 0) + cost;
  }
}

function group(map, label, row) {
  if (!map.has(label)) map.set(label, { label, ...totals() });
  add(map.get(label), row);
}

export async function readCostReport(store, now = new Date()) {
  const cutoff = modelCallCutoff(now);
  const today = now.toISOString().slice(0, 10);
  const [rows, trialCap] = await Promise.all([
    store.readModelCalls(cutoff), trialUsage(store, today),
  ]);
  const byDay = new Map(), byPurpose = new Map(), byPayer = new Map();
  const lesson = totals(), trial = { day: today, ...trialCap, ...totals() };
  let lessonSince = null;
  for (const row of rows) {
    const day = new Date(row.called_at).toISOString().slice(0, 10);
    group(byDay, day, row);
    group(byPurpose, row.purpose, row);
    group(byPayer, row.payer, row);
    if (day === today && row.trial) add(trial, row);
    if (row.purpose === 'lesson-plan' || row.purpose === 'lesson-turn') {
      lessonSince ??= day;
      add(lesson, row);
    }
  }

  // #298: Use real completions in the recorded period. Starts, partial lessons
  // and reviews can incur cost too, so they belong in the numerator.
  const completed = lessonSince ? await store.countCompletedLessons(lessonSince) : 0;
  return {
    byDay: [...byDay.values()].reverse(),
    byPurpose: [...byPurpose.values()],
    byPayer: [...byPayer.values()],
    lesson: { ...lesson, since: lessonSince, completed,
      averageUsd: completed && lesson.estimatedUsd != null ? lesson.estimatedUsd / completed : null },
    trial,
  };
}
