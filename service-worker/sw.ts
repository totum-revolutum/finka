/// <reference lib="webworker" />
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching'
import { clientsClaim } from 'workbox-core'

declare let self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>
}

const SHARE_CACHE_NAME = 'finka-share-target-v1'
const SHARED_FILE_KEY = '/__shared-statement'

self.skipWaiting()
clientsClaim()

cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST || [])

/**
 * Web Share Target API handler.
 * Intercepts POST /share-target from Android/OS "Share" sheet with a .pdf/.xlsx/.xls/.csv file,
 * stores the file strictly in browser Cache Storage (never touches Vercel server disk),
 * and redirects the user straight to /import?shared=1.
 */
self.addEventListener('fetch', (event: FetchEvent) => {
  const url = new URL(event.request.url)

  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData()
          const sharedFile = formData.get('statement')

          if (sharedFile && typeof sharedFile !== 'string') {
            const file = sharedFile as File
            const lowerName = (file.name || '').toLowerCase()
            const allowedExt = lowerName.endsWith('.pdf') || lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls') || lowerName.endsWith('.csv')
            const maxBytes = 10 * 1024 * 1024 // 10 MB
            if (!allowedExt || file.size <= 0 || file.size > maxBytes) {
              return Response.redirect('/import?shared=invalid', 303)
            }
            const cache = await caches.open(SHARE_CACHE_NAME)
            const headers = new Headers({
              'Content-Type': file.type || 'application/octet-stream',
              'X-File-Name': encodeURIComponent(file.name.slice(0, 180) || 'bank-statement.pdf'),
              'X-Shared-At': String(Date.now()),
            })
            await cache.put(SHARED_FILE_KEY, new Response(file, { headers }))
            return Response.redirect('/import?shared=1', 303)
          }

          return Response.redirect('/import?shared=empty', 303)
        }
        catch {
          return Response.redirect('/import?shared=error', 303)
        }
      })(),
    )
  }
})
