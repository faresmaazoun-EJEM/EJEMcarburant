// L'appli s'ouvre depuis le téléphone, tout de suite et sans réseau, puis ses fichiers sont relus derrière pour la prochaine ouverture.
// Les pleins faits hors ligne attendent dans le téléphone (app.js). À chaque mise en ligne, changer CACHE : les nouveaux fichiers sont alors pris sur le serveur.
const CACHE = 'carburant-v14';
const FICHIERS = ['./', 'index.html', 'style.css', 'app.js', 'config.js', 'logo.png', 'icon-192.png', 'manifest.json'];
const APPLI = FICHIERS.map((f) => new URL(f, location.href).pathname);
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const garder = (r) => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(CACHE).then((x) => x.put(e.request, c))); } return r; };
  if (!APPLI.includes(u.pathname)) return e.respondWith(fetch(e.request).then(garder).catch(() => caches.match(e.request)));
  const cle = u.origin + u.pathname;      // sans ?… : un seul exemplaire par fichier
  const frais = () => fetch(cle, { cache: 'no-cache' }).then((r) => { if (r.ok) { const c = r.clone(); return caches.open(CACHE).then((x) => x.put(cle, c)).then(() => r); } return r; });
  e.respondWith(caches.open(CACHE).then((x) => x.match(cle)).then((r) => { if (!r) return frais(); e.waitUntil(frais().catch(() => { })); return r; }));
});
