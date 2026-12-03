/* Service worker del gestionale: lo rende installabile come app (finestra sua, si riapre più in fretta).
   Rete per prima (gli aggiornamenti arrivano subito), copia salvata solo se manca la connessione.
   Tocca solo i file di questo sito: Firebase e il resto passano diretti. Cambia VERSIONE per svuotare la copia. */
const VERSIONE = 'gestione-v1';
self.addEventListener('install', () => self.skipWaiting());
/* si cancellano solo le copie vecchie del gestionale (l'app dei clienti sullo stesso sito ha le sue) */
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('gestione-') && x !== VERSIONE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  e.respondWith(fetch(r, { cache: 'no-cache' }).then(res => { if (res && res.ok) { const c = res.clone(); caches.open(VERSIONE).then(x => x.put(r, c)); } return res; })
    .catch(() => caches.match(r).then(x => x || (r.mode === 'navigate' ? caches.match('./').then(y => y || caches.match('./index.html')) : null)).then(x => x || Response.error())));
});