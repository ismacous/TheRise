// Configuration isolée : ces sondes ne font pas partie de `npm test`.
// Lancer : npx vitest run --config docs/audit/repro/data/vitest.config.mjs
import { defineConfig } from 'vitest/config';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  test: { root: dirname(fileURLToPath(import.meta.url)), include: ['*.repro.ts'], testTimeout: 600000 },
});
