import { defineConfig } from 'vitest/config';
import { heavyTests, testEnv } from './vitest.shared.js';

// `npm test` (#470): offline and quick. No browser, git, `npm pack` or subprocess isolation.
export default defineConfig({
  test: { include: ['tests/**/*.test.js'], exclude: ['**/node_modules/**', ...heavyTests], env: testEnv },
});
