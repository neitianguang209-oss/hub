// Service Worker(手書き・ビルド不要)。全パスは相対。
// アプリを更新して公開するたび、毎回 CACHE_NAME の数字を上げる。
const CACHE_NAME = 'hub-v29';
const APP_SHELL = [
  './', './index.html', './aikotoba.js', './manifest.json', './styles.css',
  './src/main.js', './src/core.js', './src/icons.js', './src/notify.js', './src/prefs.js', './src/outbox.js', './src/motion.js', './src/nav.js', './src/ui.js', './src/menu.js', './src/overview.js',
  './src/todo/index.js', './src/todo/jobs.js', './src/todo/store.js', './src/todo/quick.js', './src/todo/clean.js', './src/todo/morning.js', './src/todo/today.js', './src/todo/upcoming.js',
  './src/todo/common.js', './src/todo/detail.js', './src/todo/manage.js',
  './src/health/index.js', './src/health/store.js', './src/moved.js',
  './icons/icon-192.png', './icons/icon-180.png', './icons/favicon-32.png',
].map((p) => new URL(p, self.registration.scope).toString());
const INDEX_URL = new URL('./index.html', self.registration.scope).toString();
const LIBS = 'https://esm.sh';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(APP_SHELL.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('hub-') && k !== CACHE_NAME && k !== 'hub-libs').map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 部品(React など。版を固定しているので中身は変わらない)は控えを先に使う。圏外でも開けるように
  if (url.origin === LIBS) {
    event.respondWith(caches.open('hub-libs').then(async (c) => (await c.match(req)) || fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; })));
    return;
  }
  // データのやりとりは通信に任せる。同じ github.io のほかのアプリには手を出さない
  if (url.origin !== self.location.origin || !req.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const net = fetch(req, { cache: 'no-cache' }).then((res) => { if (res && res.ok) cache.put(req, res.clone()); return res; });
    event.waitUntil(net.catch(() => {}));
    try {
      const res = await Promise.race([net, new Promise((r) => setTimeout(r, 4000))]);
      if (res) return res;
    } catch (_) { /* 通信できない */ }
    const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
    if (hit) return hit;
    if (req.mode === 'navigate') { const idx = await cache.match(INDEX_URL); if (idx) return idx; }
    return net;
  })());
});

// 朝の通知(Edge Function hub-push から届く)。v6 から ToDo・エンタメ・健康を別々の通知で送る(題がセクション名)
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (_) { d = { body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(d.title || '進捗管理', {
    body: d.body || '', icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: d.tag || 'hub-morning', data: { url: d.url || './' },
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const to = event.notification.data?.url || './';
  // エンタメの通知は別アプリ「みるもの」を開く
  if (to.includes('#/entame')) { event.waitUntil(self.clients.openWindow(new URL('../futajimaku/#/works', self.registration.scope).toString())); return; }
  const url = new URL(to, self.registration.scope).toString();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const c = list.find((x) => x.url.startsWith(self.registration.scope));
    if (c) { c.navigate(url).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
