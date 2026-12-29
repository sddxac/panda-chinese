/**
 * PWA precache generation (review M7/M8).
 *
 * collectPrecache() turns the built dist file list into the versioned
 * precache manifest baked into dist/sw.js at build time: the app
 * shell plus every hashed JS/CSS startup dependency, so a first visit
 * followed by going offline never white-screens. Audio/lesson chunks
 * are runtime-cached on use (only complete HTTP 200 responses --
 * 206 Partial Content is never Cache.put, see renderServiceWorker).
 */
import { createHash } from 'node:crypto';

const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon.svg', './privacy.html'];

/** dist-relative paths -> sorted precache URLs ('./assets/index-*.js'). */
export function collectPrecache(distFiles) {
  const assets = distFiles
    .filter((f) => /^assets\/[^/]+\.(js|css)$/.test(f))
    .map((f) => `./${f}`)
    .sort();
  return [...SHELL, ...assets];
}

/** Cache version from precache contents: any asset change busts it. */
export function precacheVersion(precache, contents = {}) {
  const h = createHash('sha256');
  for (const url of precache) {
    h.update(url);
    if (contents[url]) h.update(contents[url]);
  }
  return h.digest('hex').slice(0, 12);
}

export function renderServiceWorker(precache, version) {
  return `// PandaChinese service worker (generated at build time, do not edit).
// Versioned precache of the shell + hashed JS/CSS startup deps (M7);
// runtime cache stores ONLY complete HTTP 200 responses, never 206
// Partial Content (M8); Range requests are served by slicing the
// cached full response when available.
const CACHE = 'panda-chinese-shell-${version}';
const PRECACHE = ${JSON.stringify(precache, null, 1)};

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function rangeFromCache(request) {
  const hit = await caches.match(request, { ignoreSearch: true });
  if (!hit) return null;
  const range = request.headers.get('range') || '';
  const m = /^bytes=(\\d+)-(\\d*)$/.exec(range);
  if (!m) return hit;
  const buf = await hit.arrayBuffer();
  const start = Number(m[1]);
  const end = m[2] ? Math.min(Number(m[2]), buf.byteLength - 1) : buf.byteLength - 1;
  if (start > end || start >= buf.byteLength) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': 'bytes */' + buf.byteLength },
    });
  }
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': hit.headers.get('Content-Type') || 'application/octet-stream',
      'Content-Range': 'bytes ' + start + '-' + end + '/' + buf.byteLength,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
    },
  });
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    if (e.request.headers.has('range')) {
      const ranged = await rangeFromCache(e.request);
      if (ranged) return ranged;
      // Not cached: let the network answer the Range request as-is.
      // A 206 response must never be Cache.put (it throws / poisons
      // the cache with a partial body), so it is returned uncached.
      const res = await fetch(e.request);
      if (res.status === 200) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    }
    const hit = await caches.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(e.request);
      if (res.status === 200) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    } catch (err) {
      // Offline navigation fallback: the precached shell.
      if (e.request.mode === 'navigate') {
        const shell = await caches.match('./index.html');
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
`;
}
