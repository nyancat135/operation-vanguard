/* Operation Vanguard service worker: caches the crossover game so it runs offline after the first load. */
const VERSION = 'operation-vanguard-v1';
const CORE = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/assets/map.glb',
  '/assets/menu-bg.jpg',
  '/assets/weapons-pack/scene.gltf',
  '/assets/weapons-pack/license.txt',
  '/assets/maps/resoforge/scene.gltf',
  '/assets/maps/resoforge/license.txt',
  '/assets/maps/industrial-zone/scene.gltf',
  '/assets/maps/industrial-zone/license.txt',
  '/assets/maps/fps-tdm-map/scene.gltf',
  '/assets/maps/fps-tdm-map/license.txt',
  '/assets/chars/soldier_m.glb',
  '/assets/chars/soldier_f.glb',
  '/assets/chars/miku.glb',
  '/assets/chars/chunli.glb',
  '/assets/chars/military_man.glb',
  '/assets/chars/enemy_soldier.glb',
  '/assets/chars/zombie_pirat.glb',
  '/assets/collision.glb',
  '/assets/grid.json',
  '/assets/poster.png',
  '/assets/poster_outpost.jpg',
  '/assets/poster_frost.jpg',
  '/assets/poster_harbor.jpg',
  '/assets/poster_neon.jpg',
  '/assets/poster_ruins.jpg',
  '/assets/PLAYER_MODEL_LICENSE.txt',
  '/assets/chars/QUATERNIUS_CHARS_LICENSE.txt',
  '/assets/chars/CHUNLI_LICENSE.txt',
  '/assets/chars/MILITARY_MAN_LICENSE.txt',
  '/assets/chars/FOREST_SOLDIER_LICENSE.txt',
  '/assets/chars/ZOMBIE_PIRAT_LICENSE.txt',
];

async function precache() {
  const cache = await caches.open(VERSION);
  const urls = new Set(CORE);
  try {
    const res = await fetch('/index.html', { cache: 'no-store' });
    if (res.ok) {
      const html = await res.text();
      await cache.put('/index.html', new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
      for (const m of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) urls.add(m[1]);
    }
  } catch (e) { /* offline install: use the core list only */ }
  await Promise.all([...urls].map(async (u) => {
    try {
      const r = await fetch(u, { cache: 'no-store' });
      if (r.ok) await cache.put(u, r);
    } catch (e) { /* skip one missing file */ }
  }));
}

self.addEventListener('install', (e) => {
  e.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) {
          const c = await caches.open(VERSION);
          await c.put('/index.html', res.clone());
        }
        return res;
      } catch (err) {
        const c = await caches.open(VERSION);
        return (await c.match('/index.html')) || (await c.match('/')) || Response.error();
      }
    })());
    return;
  }

  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    const hit = await c.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok && res.status === 200) await c.put(req, res.clone());
      return res;
    } catch (err) {
      return Response.error();
    }
  })());
});
