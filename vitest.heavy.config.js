import { defineConfig } from 'vitest/config';
import { heavyTests, testEnv } from './vitest.shared.js';

// `npm run test:heavy` (#470). Browser tests skip cleanly when no Chromium is found.
export default defineConfig({
  test: { include: heavyTests, env: testEnv },
});
