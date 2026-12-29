import { defineConfig, type Plugin } from 'vite';
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
// @ts-ignore -- plain .mjs build helper, unit-tested in tests/review-fixes.test.ts
import { collectPrecache, precacheVersion, renderServiceWorker } from './tools/precache.mjs';

/**
 * M7: after the bundle is written, generate dist/sw.js with a
 * versioned precache of the shell + hashed JS/CSS startup deps, so
 * first-visit-then-offline never white-screens. (public/sw.js was
 * removed: the generated worker is the only one shipped.)
 */
function precachePlugin(): Plugin {
  return {
    name: 'panda-precache',
    apply: 'build',
    closeBundle() {
      const dist = join(process.cwd(), 'dist');
      const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        return statSync(full).isDirectory()
          ? walk(full)
          : [relative(dist, full).split('\\').join('/')];
      });
      const files = walk(dist).filter((f) => f !== 'sw.js');
      const precache = collectPrecache(files);
      const contents: Record<string, string> = {};
      for (const url of precache) {
        if (url === './') continue;
        try { contents[url] = readFileSync(join(dist, url.slice(2)), 'utf8'); } catch { /* shell file */ }
      }
      const version = precacheVersion(precache, contents);
      writeFileSync(join(dist, 'sw.js'), renderServiceWorker(precache, version));
    },
  };
}

export default defineConfig({
  base: './',
  esbuild: { jsx: 'automatic', jsxImportSource: 'preact' },
  build: { outDir: 'dist', sourcemap: false },
  plugins: [precachePlugin()],
});
