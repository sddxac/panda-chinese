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

// audio/manifest.json (89KB) is precached so the player knows every
// clip offline; the mp3s themselves (990 clips, ~14MB) stay
// runtime-cached on first play -- precaching all of them would make
// every first web visit download the whole audio library.
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './privacy.html', './audio/manifest.json'];

/** dist-relative paths -> sorted precache URLs ('./assets/index-*.js'). */
export function collectPrecache(distFiles) {
  const assets = distFiles
    .filter((f) => /^assets\/[^/]+\.(js|css)$/.test(f))
    .map((f) => `./${f}`)
    .sort();
  return [...SHELL, ...assets];
}

/**
 * Cache version from precache contents: any asset change busts it.
 * `extra` carries a fingerprint of runtime-cached audio (mp3 bytes):
 * audio lives in the same versioned cache, so a clip corrected under
 * the same filename must bust the version too, or the old worker
 * keeps serving the stale recording from cache-first fetch.
 */
export function precacheVersion(precache, contents = {}, extra = '') {
  const h = createHash('sha256');
  for (const url of precache) {
    h.update(url);
    if (contents[url]) h.update(contents[url]);
  }
  if (extra) h.update(extra);
  return h.digest('hex').slice(0, 12);
}

/** Fingerprint of runtime-cached audio files: name + content hash. */
export function audioFingerprint(entries) {
  const h = createHash('sha256');
  for (const [name, bytes] of [...entries].sort((a, b) => a[0].localeCompare(b[0]))) {
    h.update(name);
    h.update(bytes);
  }
  return h.digest('hex');
}

export function renderServiceWorker(precache, version) {
  return `// PandaChinese service worker (generated at build time, do not edit).
// Versioned precache of the shell + hashed JS/CSS startup deps (M7);
// runtime cache stores ONLY complete HTTP 200 responses, never 206
// Partial Content (M8); Range requests are served by slicing the
// cached full response, fetching+caching the full 200 on first use.
//
// Update safety (second-review M7): NO unconditional skipWaiting()
// and NO clients.claim(). A new worker waits until pages controlled
// by the old worker close, so activation (which deletes old caches)
// can never pull hashed lesson/stroke chunks out from under an open
// page that has not loaded them yet. The page may explicitly post
// {type:'SKIP_WAITING'} (e.g. after a user-confirmed refresh).
const CACHE = 'panda-chinese-shell-${version}';
const PRECACHE = ${JSON.stringify(precache, null, 1)};

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)));
});
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  // Reached only once old clients are gone (or explicit skip):
  // deleting superseded caches here cannot break an open page.
  e.waitUntil(
    caches.keys()
      // Only OUR superseded caches (review5 #7): other apps on the
      // same origin (e.g. sibling GitHub Pages projects) keep theirs.
      .then((keys) => Promise.all(keys
        .filter((k) => k.startsWith('panda-chinese-shell-') && k !== CACHE)
        .map((k) => caches.delete(k)))),
  );
});

async function sliceRange(hit, request) {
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
      const hit = await caches.match(e.request, { ignoreSearch: true });
      if (hit) return sliceRange(hit, e.request);
      // First play of this clip (second-review M8): fetch the FULL
      // resource (no Range header), cache the complete 200, then
      // slice the Range answer from it -- so a clip heard online is
      // also playable offline. A 206 is never Cache.put.
      try {
        const full = await fetch(e.request.url);
        if (full.status === 200) {
          const cache = await caches.open(CACHE);
          await cache.put(e.request, full.clone());
          return sliceRange(full, e.request);
        }
      } catch (err) { /* fall through to plain Range fetch */ }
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
