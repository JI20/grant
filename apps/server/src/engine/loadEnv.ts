// Side-effect module: load the repo-root .env BEFORE any other server module reads process.env.
// Imported first in src/index.ts (ESM evaluates imports in order).
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
for (const p of [resolve(here, '../../../../.env'), resolve(here, '../../.env'), resolve(process.cwd(), '.env')]) {
  try {
    if (existsSync(p)) { process.loadEnvFile(p); break; }
  } catch (e) {
    console.warn('[grant] could not load .env', p, e);
  }
}
