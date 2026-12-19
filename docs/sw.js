const prefix = 'ohagi-notebook-web-'
const cacheName = prefix + '14'
const assets = ['index.html','supabase.js','ohagi.js','route.js','investigator.js','drawer.js','voice.js','app.css','app.js','bridge.js','manifest.webmanifest','icon192.png','icon512.png']
const paths = new Map(assets.map(name => [new URL(name,self.registration.scope).pathname,name]))
paths.set(new URL(self.registration.scope).pathname,'index.html')
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(assets.map(name => new Request(name,{cache:'reload'})))))
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  const asset = paths.get(url.pathname)
  if (event.request.method !== 'GET' || url.origin !== location.origin || !asset) return
  event.respondWith(caches.open(cacheName).then(async cache =>
    (await cache.match(asset)) || fetch(event.request)))
})
