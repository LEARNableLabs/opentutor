import fs from 'node:fs';

// One place for "where is Chromium". OPENTUTOR_CHROMIUM or CHROME_PATH, either one, applies to
// browser tests (#470) and scene exports (#287). Returns undefined when none exists.
const DEFAULTS = [
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/snap/bin/chromium', // last: the snap wrapper can't be driven over a debugging port from a child process
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

export function chromiumCandidates(env = process.env) {
  return [env.OPENTUTOR_CHROMIUM, env.CHROME_PATH, ...DEFAULTS];
}

export function findChromium(env = process.env, exists = fs.existsSync) {
  return chromiumCandidates(env).find((p) => p && exists(p));
}
