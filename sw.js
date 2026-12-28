/**
 * 屏東公車通 - 輕量 Service Worker
 * 絕對不快取任何即時 API、天氣與地圖圖磚；HTML/CSS/JS 採 Network-First
 */

const SHELL_CACHE = 'ptbus-shell-v12';

const NETWORK_ONLY_HOSTS = [
  'ebus.pthg.gov.tw',
  'api.open-meteo.com',
  'tile.openstreetmap.org',
  'a.tile.openstreetmap.org',
  'b.tile.openstreetmap.org',
  'c.tile.openstreetmap.org',
  'tdx.transportdata.tw'
];

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== SHELL_CACHE)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // 絕對不快取即時 API、外部動態網、天氣與地圖圖磚
  if (
    url.pathname.startsWith('/api/') ||
    NETWORK_ONLY_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`)) ||
    url.hostname.includes('tile.')
  ) {
    return;
  }

  // 僅針對同源的網頁殼層（HTML / CSS / JS / manifest）採 Network-First
  if (url.origin !== self.location.origin) return;

  const isShellAsset =
    req.mode === 'navigate' ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('.css') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.json') ||
    url.pathname === '/';

  if (!isShellAsset) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
