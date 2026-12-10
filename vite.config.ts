import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const publicShell = [
  'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png',
  'info/about.html', 'info/privacy.html', 'info/terms.html', 'info/info.css',
];
const builtAt = new Date().toISOString();

export default defineConfig(({ command }) => ({
  define: { __APP_BUILT_AT__: JSON.stringify(command === 'build' ? builtAt : null) },
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      onwarn(warning, warn) {
        // Zod 4.6.7 mentions the pure annotation in two prose comments. Remove this after zod#6729 ships.
        if (warning.code === 'INVALID_ANNOTATION') {
          const id = warning.id?.replaceAll('\\', '/');
          if (id?.endsWith('/node_modules/zod/v4/core/regexes.js') && warning.message.includes('Anchors a pattern source.')) return;
          if (id?.endsWith('/node_modules/zod/v4/core/util.js') && warning.message.includes('Wrapped in a `@__PURE__` IIFE:')) return;
        }
        warn(warning);
      },
    },
  },
  plugins: [{
    name: 'offline-shell',
    apply: 'build',
    generateBundle(_options, bundle) {
      const bundleNames = Object.keys(bundle).sort();
      const files = ['/index.html', ...publicShell.map(name => '/' + name), ...bundleNames.map(name => '/' + name)];
      const version = createHash('sha256').update(bundleNames.join('\n'));
      for (const file of ['index.html', ...publicShell.map(name => 'public/' + name)]) {
        version.update(readFileSync(new URL(file, import.meta.url)));
      }
      const cache = 'private-fiction-v2-shell-' + version.digest('hex');
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: `
const cacheName = ${JSON.stringify(cache)};
const shell = ${JSON.stringify(files)};
self.addEventListener('install', event => event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys =>
  Promise.all(keys.filter(key => key.startsWith('private-fiction-v2-shell-') && key !== cacheName).map(key => caches.delete(key))))));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(async () =>
      (await caches.match(url.pathname, { cacheName })) || caches.match('/index.html', { cacheName })));
  } else if (shell.includes(url.pathname)) {
    event.respondWith(caches.match(url.pathname, { cacheName }).then(hit => hit || fetch(event.request)));
  }
});
` });
      this.emitFile({ type: 'asset', fileName: 'build-identity.json',
        source: JSON.stringify({ app: 'private-fiction-v2', builtAt }, null, 2) + '\n' });
    },
  }],
}));
