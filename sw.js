// Block Bloom service worker — caches the whole app so it runs fully offline.
// Bump VERSION whenever you change any file so players get the update.
const VERSION = 'bb-v37';
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest',
  'css/palette.css', 'css/style.css',
  'js/game.js', 'js/palette.js', 'js/pieces.js', 'js/audio.js', 'js/storage.js', 'js/fx.js', 'js/rewards.js', 'js/ads.js', 'js/shop.js', 'js/billing.js',
  'assets/ui/crown.svg', 'assets/ui/gear.svg', 'assets/ui/star.svg', 'assets/ui/replay.svg',
  'assets/ui/gem.svg', 'assets/ui/trophy.svg', 'assets/ui/hand.svg', 'assets/ui/lock.svg',
  ...['coin', 'bomb', 'rocket', 'hammer', 'shuffle', 'wheel', 'shop', 'gift', 'treasure', 'wheel-disc', 'wheel-pin'].map((n) => `assets/ui/${n}.svg`),
  ...['jelly', 'fruit', 'chocolate'].flatMap((t) => [1, 2, 3, 4, 5, 6, 7].map((i) => `assets/themes/${t}/${i}.png`)),
  ...['great', 'excellent', 'amazing', 'outstanding', 'phenomenal', 'superb', 'wow', 'insane', 'legendary', 'unreal', 'stunning', 'dazzling', 'level_up', 'new_highscore'].map((n) => `assets/voice/hype/${n}.mp3`),
  'assets/icons/icon.svg', 'assets/icons/favicon-32.png', 'assets/icons/apple-touch-icon.png',
  'assets/icons/icon-192.png', 'assets/icons/icon-512.png',
  'assets/icons/maskable-192.png', 'assets/icons/maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION) && !k.endsWith('-fonts')).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Stale-while-revalidate: answer instantly from cache (works offline),
// then refresh the cache in the background so the next launch gets updates.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.host === 'fonts.googleapis.com' || url.host === 'fonts.gstatic.com') {
    e.respondWith(caches.open(VERSION + '-fonts').then(async (cache) => {
      const hit = await cache.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok || res.type === 'opaque') cache.put(e.request, res.clone());
      return res;
    }));
    return;
  }
  if (url.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const hit = await cache.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then((res) => {
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    }).catch(() => hit || cache.match('index.html'));
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net;
  }));
});
