import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';

export function tmpRoot(prefix) {
  const root = mkdtempSync(join(tmpdir(), prefix));
  // Register each fixture with its test so multiple roots and failed tests are cleaned up (#326).
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
