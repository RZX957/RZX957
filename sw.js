// Offline cache: network-first so updates land immediately, cache as fallback.
// Core files are precached on install so the game also boots offline.
const CACHE = 'pulp-v2';
const CORE = [
  './', 'index.html', 'style.css', 'manifest.webmanifest', 'assets/icon.svg', 'assets/fonts/fonts.css',
  'assets/fonts/Oswald-700-normal.woff2', 'assets/fonts/Oswald-500-normal.woff2', 'assets/fonts/SpecialElite-400-normal.woff2',
  'assets/fonts/EBGaramond-400-normal.woff2', 'assets/fonts/EBGaramond-400-italic.woff2', 'assets/fonts/EBGaramond-600-normal.woff2',
  'vendor/three.min.js',
  'src/main.js', 'src/game.js', 'src/ui.js', 'src/input.js', 'src/world.js', 'src/paper.js', 'src/physics.js',
  'src/hands.js', 'src/audio.js', 'src/story.js', 'src/gibberish.js', 'src/rng.js',
];
self.addEventListener('install', (e) => {
  self.skipWaiting();
  // best effort: a missing file must not block installation
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(CORE.map((u) => c.add(u).catch(() => {})))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('pulp-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(fetch(req).then((r) => {
    if (r && r.ok && r.type === 'basic') {
      const copy = r.clone();
      caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
    }
    return r;
  }).catch(() => caches.match(req, { ignoreSearch: true })
    .then((m) => m || (req.mode === 'navigate' ? caches.match('index.html') : undefined))
    .then((m) => m || new Response('Offline', { status: 503, statusText: 'Offline' }))));
});
