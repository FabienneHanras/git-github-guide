/**
 * sw.js — mise en cache pour un fonctionnement hors ligne.
 *
 * Tout ce dont dépend une conversion est mis en cache dès l'installation, polices
 * de substitution comprises : un PDF qui n'embarque pas ses polices doit se
 * convertir aussi bien dans le train que sur le réseau du bureau.
 *
 * Incrémenter VERSION à chaque modification des fichiers pour forcer la mise à jour.
 */

const VERSION = 'pdf2md-v1';

const POLICES = [
  'FoxitDingbats', 'FoxitFixed', 'FoxitFixedBold', 'FoxitFixedBoldItalic',
  'FoxitFixedItalic', 'FoxitSerif', 'FoxitSerifBold', 'FoxitSerifBoldItalic',
  'FoxitSerifItalic', 'FoxitSymbol',
].map((n) => `vendor/standard_fonts/${n}.pfb`).concat(
  ['Regular', 'Bold', 'Italic', 'BoldItalic']
    .map((n) => `vendor/standard_fonts/LiberationSans-${n}.ttf`),
);

const NOYAU = [
  './',
  'index.html',
  'app.css',
  'app.js',
  'manifest.webmanifest',
  'lib/convert.js',
  'lib/extract.js',
  'lib/layout.js',
  'lib/tables.js',
  'lib/figures.js',
  'lib/markdown.js',
  'lib/zip.js',
  'vendor/pdf.min.mjs',
  'vendor/pdf.worker.min.mjs',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  ...POLICES,
];

self.addEventListener('install', (evenement) => {
  evenement.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(NOYAU))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (evenement) => {
  evenement.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles.filter((c) => c !== VERSION).map((c) => caches.delete(c))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (evenement) => {
  const requete = evenement.request;
  if (requete.method !== 'GET') return;

  const url = new URL(requete.url);
  if (url.origin !== self.location.origin) return;

  // Une navigation hors ligne doit retomber sur la page d'accueil mise en cache.
  if (requete.mode === 'navigate') {
    evenement.respondWith(
      fetch(requete).catch(() => caches.match('index.html', { ignoreSearch: true })),
    );
    return;
  }

  evenement.respondWith(
    caches.match(requete, { ignoreSearch: true }).then((enCache) => enCache || fetch(requete)
      .then((reponse) => {
        if (reponse.ok && reponse.type === 'basic') {
          const copie = reponse.clone();
          caches.open(VERSION).then((cache) => cache.put(requete, copie));
        }
        return reponse;
      })),
  );
});
