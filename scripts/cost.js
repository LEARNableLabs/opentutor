import { getState } from '../api/_lib/init.js';
import { readCostReport } from '../lib/core/cost-report.js';

const usd = (value) => value == null ? '—' : `$${value.toFixed(6)}`;

let store;
try {
  store = await getState();
  const { byDay, byPurpose, byPayer, lesson, trial } = await readCostReport(store);
  console.log('Model call costs (estimated USD from reported tokens, up to 90 days)');
  console.log('By day (UTC)');
  console.table(byDay);
  console.log('By purpose');
  console.table(byPurpose);
  console.log('By payer');
  console.table(byPayer);
  console.log(`Estimated cost per completed lesson ${usd(lesson.averageUsd)} across ${lesson.completed} completions`
    + (lesson.since ? ` since ${lesson.since} UTC` : '') + '.');
  console.log(`Trial on ${trial.day} UTC used ${trial.claimed}/${trial.limit} call slots with estimated spend of ${usd(trial.estimatedUsd)}.`);
  console.log(`Calls without estimates include ${lesson.failed + lesson.unpriced + lesson.unknownUsage} lesson calls and ${trial.failed + trial.unpriced + trial.unknownUsage} trial calls.`);
} catch {
  console.error('Could not read model call costs. Check the store configuration and migrations.');
  process.exitCode = 1;
} finally {
  store?.close?.();
}
