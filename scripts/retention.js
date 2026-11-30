import { getState } from '../api/_lib/init.js';
import { readLearningReport } from '../lib/core/learning-report.js';

let store;
try {
  store = await getState();
  const { recall } = await readLearningReport(store);
  console.log('Recall by delay since teaching (days)');
  console.table(recall.map(({ delay, checks, recalled, rate }) => ({
    delay, checks, recalled, rate: rate == null ? '—' : `${(100 * rate).toFixed(1)}%`,
  })));
} catch {
  console.error('Could not read recall rates. Check the store configuration and migrations.');
  process.exitCode = 1;
} finally {
  store?.close?.();
}
