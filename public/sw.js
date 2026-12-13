/* LEXOS CODEX — service worker minimal.
   Assets : cache-first. Pages HTML : network-first (évite les index.html périmés
   après une mise à jour, qui cassent le démarrage de l'app). */
const CACHE = 'lexos-codex-v3'

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/index.html'])))
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.location.origin)) return
  // 3-2-1 Action : vidéos et images lourdes, jamais mises en cache
  if (new URL(e.request.url).pathname.startsWith('/action321/')) return

  // HTML (navigations) : réseau d'abord, cache en secours (hors-ligne)
  if (e.request.mode === 'navigate' || e.request.destination === 'document') {
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put(e.request, copy))
          return res
        })
        .catch(() => caches.match(e.request).then((hit) => hit || caches.match('/index.html')))
    )
    return
  }

  // Assets : cache-first avec remplissage
  e.respondWith(
    caches.match(e.request).then(
      (hit) =>
        hit ||
        fetch(e.request)
          .then((res) => {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(e.request, copy))
            return res
          })
          .catch(() => caches.match('/index.html'))
    )
  )
})
