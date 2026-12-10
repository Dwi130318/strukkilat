/// <reference lib="webworker" />
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { clientsClaim } from 'workbox-core';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare let self: ServiceWorkerGlobalScope;

const SHARE_CACHE_NAME = 'strukkilat-share-target-v1';
const SHARED_RECEIPT_CACHE_KEY = '/__shared-receipt__';

self.skipWaiting();
clientsClaim();

// Precache assets injected by VitePWA injectManifest (production only)
const manifestEntries = self.__WB_MANIFEST || [];
if (!import.meta.env.DEV) {
  precacheAndRoute(manifestEntries);
  cleanupOutdatedCaches();
}

// Intercept Web Share Target POST locally so sharing from BRImo / Gallery / WhatsApp
// never depends on server-side upload memory or cross-app proxy redirects.
self.addEventListener('fetch', (event: FetchEvent) => {
  if (event.request.method !== 'POST') return;

  const url = new URL(event.request.url);
  const isShareTarget =
    url.pathname === '/api/share-target' ||
    url.pathname === '/api/share-target.php' ||
    url.pathname === '/share-target';

  if (!isShareTarget) return;

  event.respondWith(
    (async () => {
      try {
        const formData = await event.request.formData();
        let sharedFile: File | null = null;

        const preferred = formData.get('receipt_image');
        if (preferred instanceof File && preferred.size > 0) {
          sharedFile = preferred;
        } else {
          for (const [, value] of formData.entries()) {
            if (value instanceof File && value.size > 0) {
              sharedFile = value;
              break;
            }
          }
        }

        if (!sharedFile) {
          const title = formData.get('title');
          const text = formData.get('text');
          if (title || text) {
            return Response.redirect('/?shared_error=no_image', 303);
          }
          return Response.redirect('/?shared_error=empty', 303);
        }

        const cache = await caches.open(SHARE_CACHE_NAME);
        const headers = new Headers();
        headers.set('Content-Type', sharedFile.type || 'application/octet-stream');
        headers.set('X-Shared-Filename', encodeURIComponent(sharedFile.name || 'brimo-receipt.jpg'));

        await cache.put(
          SHARED_RECEIPT_CACHE_KEY,
          new Response(sharedFile, {
            status: 200,
            headers,
          })
        );

        return Response.redirect('/?shared_local=1', 303);
      } catch (err) {
        console.error('Service Worker Share Target error:', err);
        return Response.redirect('/?shared_error=failed', 303);
      }
    })()
  );
});

// SPA offline navigation fallback in production builds
if (!import.meta.env.DEV && manifestEntries.length > 0) {
  try {
    registerRoute(
      new NavigationRoute(createHandlerBoundToURL('/index.html'), {
        denylist: [/^\/api/, /^\/__shared-receipt__/],
      })
    );
  } catch (err) {
    console.warn('NavigationRoute setup skipped:', err);
  }
}
