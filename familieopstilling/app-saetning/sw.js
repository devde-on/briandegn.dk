// Offline: appens filer og sætningsbanken gemmes, så passiv lytning og Lyt og gentag virker uden net
// (talegenkendelse kan stadig kræve net, afhængigt af telefonen).
const CACHE = 'sa-2026-12-08-9242247';
const FILER = ['./', 'index.html', 'app.css', 'ikon.svg', 'manifest.webmanifest', 'data/saetningsbank.json',
  'js/main.js', 'js/version.js', 'js/lager.js', 'js/log.js', 'js/tale.js', 'js/tur.js', 'js/tekst.js', 'js/plan.js', 'js/ai.js'];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILER)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Net først (så nye versioner slår igennem), cache som reserve.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // no-cache: spørg altid serveren, om der er en ny version (browserens egen cache ville ellers give gamle filer i op til 10 min).
  const net = e.request.mode === 'navigate' ? fetch(e.request.url, { cache: 'no-cache' }) : fetch(e.request, { cache: 'no-cache' });
  e.respondWith(net.then(r => {
    const kopi = r.clone();
    caches.open(CACHE).then(c => c.put(e.request, kopi));
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
