#!/usr/bin/env node
// Lance un script de reproduction de l'audit (TypeScript headless).
// Usage, depuis la racine du dépôt :
//   node docs/audit/repro/run.mjs sim/p14_famine.ts [arguments...]
// Le script est empaqueté par esbuild dans audit-out/bundle/ puis exécuté
// avec Node. Les sorties (JSON, journaux) vont dans audit-out/ (ignoré par git).
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const [rel, ...args] = process.argv.slice(2);
if (!rel) {
  console.error('Usage : node docs/audit/repro/run.mjs <dossier>/<script>.ts [args]');
  process.exit(1);
}
for (const d of ['bundle', 'sim', 'play', 'data', 'ui', 'render', 'stress', 'sim/out']) {
  mkdirSync(join(root, 'audit-out', d), { recursive: true });
}
const entry = resolve(here, rel);
const outfile = join(root, 'audit-out', 'bundle', basename(rel).replace(/\.ts$/, '.mjs'));
await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'warning' });
const r = spawnSync(process.execPath, [outfile, ...args], { stdio: 'inherit', cwd: root });
process.exit(r.status ?? 1);
