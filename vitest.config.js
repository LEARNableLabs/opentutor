import { defineConfig } from 'vitest/config';
import { testEnv } from './vitest.shared.js';

// The whole suite: what CI's two jobs add up to (#470). `npm test` runs the fast part, `npm run test:heavy` the rest.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'],
    // Shell exports must not select live services or redirect test writes (#326).
    // Keep vitest.shared.js in sync with runtime settings read from process.env in api/, lib/ and scripts/.
    env: testEnv,
  },
});
