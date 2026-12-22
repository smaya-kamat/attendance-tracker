// sw.js - the service worker. It keeps a copy of every app file on the device,
// so the app opens with no internet.
//
// HOW TO RELEASE AN UPDATE:
//   1. Change the app files.
//   2. Raise CACHE_VERSION below (v1 -> v2 -> v3 ...).
//   3. If you added a new file, add it to APP_FILES.
//   4. Publish. Installed phones download the new files and show
//      "Update available - tap to refresh".
//
// This file only stores APP FILES. Attendance data is in IndexedDB,
// which this file never touches, so updates never delete attendance.

const CACHE_VERSION = 'v2';
const CACHE_NAME = `attendance-app-${CACHE_VERSION}`;

const APP_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/app.js',
  './js/calc.js',
  './js/data.js',
  './js/db.js',
  './js/ui.js',
  './js/subject-editor.js',
  './js/setup.js',
  './js/home.js',
  './js/subject.js',
  './js/plan.js',
  './js/settings.js',
  './js/export.js',
  './js/college-parse.js',
  './js/college-merge.js',
  './js/pdf-read.js',
  './js/import-flow.js',
  './js/welcome.js',
  './lib/exceljs.min.js',
  './lib/pdfjs/pdf.min.mjs',
  './lib/pdfjs/pdf.worker.min.mjs',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
];

// Install: download every app file into a new cache.
// { cache: 'reload' } skips the browser's normal cache so we always get the newest files.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(APP_FILES.map((url) => new Request(url, { cache: 'reload' })))),
  );
  // We do NOT take over straight away. The app shows "Update available" and
  // the user decides when to refresh.
});

// The page sends this message when the user taps "Update available".
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

// Activate: delete caches from older versions of THIS app (app files only).
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith('attendance-app-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// Fetch: answer from the cache first. Use the network only for files not in the cache.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) return cached;
      // Opening the app (any page address) always gets index.html.
      if (req.mode === 'navigate') {
        const page = await cache.match('./index.html');
        if (page) return page;
      }
      return fetch(req);
    }),
  );
});
