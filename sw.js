// The app is at next/ and has its own worker. This one only keeps index.html, which leads
// there, so an icon that starts here also opens without internet. It replaces the worker of
// the old app and removes that app's files from the phone; nothing else on the phone is touched.
const CACHE = 'saulog-root-1'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.add(new Request('./index.html', { cache: 'reload' }))).then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('food-tracker-')).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.mode !== 'navigate' || url.pathname.includes('/next/')) return
  event.respondWith(caches.open(CACHE).then((cache) => cache.match('./index.html')).then((page) => page || fetch(event.request)))
})
