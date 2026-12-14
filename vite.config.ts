/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        manualChunks: { three: ['three'] },
      },
    },
  },
  server: { host: true, port: 5173 },
  // Les copies de travail des agents Claude (.claude/worktrees) contiennent
  // tout le dépôt : sans cette exclusion, vitest y lancerait les tests en double.
  test: { include: ['tests/**/*.test.ts'] },
});
