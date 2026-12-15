import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { releaseEnvironment, storageContract } from './src/environment';

const publicShell = [
  'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png',
  'info/about.html', 'info/privacy.html', 'info/terms.html', 'info/info.css',
];
const builtAt = process.env.PF_BUILD_TIME || new Date().toISOString();
const channel = process.env.PF_CHANNEL ?? 'stable';
if (channel !== 'stable' && channel !== 'beta') throw new Error('Unknown release environment');
const env = releaseEnvironment(channel === 'beta');
const { base, cachePrefix } = env;

export default defineConfig(({ command }) => ({
  base,
  define: { __BETA_BUILD__: JSON.stringify(env.beta), __APP_BUILT_AT__: JSON.stringify(command === 'build' ? builtAt : null) },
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
    configResolved(config) {
      if (config.base !== base) throw new Error('Build base does not match release environment');
    },
    generateBundle(_options, bundle) {
      const bundleNames = Object.keys(bundle).sort();
      const files = ['index.html', ...publicShell, ...bundleNames].map(name => base + name);
      const version = createHash('sha256').update(bundleNames.join('\n'));
      for (const file of ['index.html', ...publicShell.map(name => 'public/' + name)]) {
        version.update(readFileSync(new URL(file, import.meta.url)));
      }
      const cache = cachePrefix + version.digest('hex');
      const readPublic = (name: string) => readFileSync(new URL('public/' + name, import.meta.url), 'utf8');
      const manifest = JSON.parse(readPublic('manifest.webmanifest'));
      Object.assign(manifest, { id: base, start_url: base, scope: base });
      if (env.beta) Object.assign(manifest, { name: env.name, short_name: env.name });
      for (const image of [...manifest.icons, ...manifest.screenshots]) image.src = base + image.src.slice(1);
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: JSON.stringify(manifest, null, 2) });
      if (env.beta) this.emitFile({ type: 'asset', fileName: '404.html',
        source: '<!doctype html><html lang="en"><meta charset="utf-8"><title>File unavailable</title><h1>File unavailable</h1><p>Reload the app online to retrieve its current files.</p></html>' });
      if (env.beta) for (const name of publicShell.filter(name => name.endsWith('.html'))) {
        this.emitFile({ type: 'asset', fileName: name, source: readPublic(name).replaceAll('href="/', 'href="/beta/') });
      }
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: `
const cacheName = ${JSON.stringify(cache)};
const shell = ${JSON.stringify(files)};
self.addEventListener('install', event => event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys =>
  Promise.all(keys.filter(key => key.startsWith(${JSON.stringify(cachePrefix)}) && key !== cacheName).map(key => caches.delete(key))))));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  const betaPath = url.pathname === '/beta' || url.pathname.startsWith('/beta/');
  if (betaPath !== ${env.beta}) return;
  const demoPath = ${JSON.stringify(base + 'demo')};
  if (url.pathname === demoPath || url.pathname.startsWith(demoPath + '/')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(async () =>
      (await caches.match(url.pathname, { cacheName })) || caches.match(${JSON.stringify(base + 'index.html')}, { cacheName })));
  } else if (shell.includes(url.pathname)) {
    event.respondWith(caches.match(url.pathname, { cacheName }).then(hit => hit || fetch(event.request)));
  }
});
` });
      this.emitFile({ type: 'asset', fileName: 'build-identity.json',
        source: JSON.stringify({ app: 'private-fiction-v2', builtAt, channel, storageContract }, null, 2) + '\n' });
    },
  }],
}));
