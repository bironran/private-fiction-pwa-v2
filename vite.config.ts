import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig } from 'vite';
import { releaseEnvironment, storageContract } from './src/environment';

const builtAt = process.env.PF_BUILD_TIME || new Date().toISOString();
const channel = process.env.PF_CHANNEL ?? 'stable';
if (channel !== 'stable' && channel !== 'beta') throw new Error('Unknown release environment');
const env = releaseEnvironment(channel === 'beta');
const { base, cachePrefix } = env;
const articleSlugs = ['ai-roleplay', 'story-memory', 'character-agency', 'story-builder', 'cost', 'models', 'privacy'];
const informationPages = [
  { path: 'about/', file: 'info/about.html', index: 'about/index.html' },
  { path: 'privacy', file: 'info/privacy.html' },
  { path: 'terms', file: 'info/terms.html' },
  ...articleSlugs.map(slug => ({
    path: `about/${slug}/`, file: `info/articles/${slug}.html`, index: `about/${slug}/index.html`,
  })),
];
const informationRoutes = new Map<string, typeof informationPages[number]>();
const directoryRedirects = new Map<string, string>();
for (const page of informationPages) {
  const { path, file, index } = page;
  const alternate = index ? path.slice(0, -1) : path + '/';
  for (const alias of [path, alternate, file]) informationRoutes.set(base + alias, page);
  if (index) {
    informationRoutes.set(base + index, page);
    directoryRedirects.set(base + alternate, base + path);
  }
}
const offlineInformationRoutes = [...informationRoutes].map(([path, { file }]) => [path, base + file]);
const publicShell = [
  'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'info/info.css',
  ...informationPages.map(({ file }) => file),
];
const readPublic = (name: string) => readFileSync(new URL('public/' + name, import.meta.url), 'utf8');

function scopeCss(css: string) {
  return env.beta ? css.replace(/(url\(\s*["']?)\/(?!\/|beta(?:\/|[?#)]|$))/g, `$1${base}`) : css;
}

function renderInformationPage(html: string, path: string) {
  if (!env.beta) return withCanonical(html, base + path, origin);
  const scoped = html
    .replace(/(\s(?:href|src)=["'])\/(?!\/|beta(?:\/|[?#"']|$))/g, `$1${base}`)
    .replace(/(\ssrcset=)(["'])(.*?)\2/gs, (_all, attribute, quote, sources: string) =>
      attribute + quote + sources.replace(/(^|,\s*)\/(?!\/|beta(?:\/|[?#,\s]|$))/g, `$1${base}`) + quote);
  return scopeCss(scoped).replace('</head>', '  <meta name="robots" content="noindex">\n</head>');
}

function informationRequest(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return;
  const url = req.url ?? '';
  const path = url.split('?')[0];
  const redirect = directoryRedirects.get(path);
  if (env.beta && (path === '/beta' || path.startsWith(base))) res.setHeader('X-Robots-Tag', 'noindex');
  if (redirect) {
    res.statusCode = 301;
    res.setHeader('Location', redirect + url.slice(path.length));
    res.end();
    return;
  }
  return informationRoutes.get(path);
}

function canonicalOrigin(value?: string) {
  if (!value) return undefined;
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.href !== url.origin + '/') {
    throw new Error('PF_SITE_ORIGIN must be an absolute HTTP(S) origin without a path, credentials, query or fragment');
  }
  return url.origin;
}

function withCanonical(html: string, path: string, origin?: string) {
  if (!origin) return html;
  const href = (origin + path).replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  return html.replace('</head>', `  <link rel="canonical" href="${href}">\n</head>`);
}

const origin = env.beta ? undefined : canonicalOrigin(process.env.PF_SITE_ORIGIN);

export default defineConfig(({ command }) => ({
  base,
  server: {
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', 'venice.env', 'hypercove.env', 'nanogpt.env'] },
  },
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
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const page = informationRequest(req, res);
        if (res.writableEnded) return;
        if (!page) return next();
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(renderInformationPage(readPublic(page.file), page.path));
      });
      server.middlewares.use((req, res, next) => {
        if (!env.beta || req.url?.split('?')[0] !== base + 'info/info.css') return next();
        res.setHeader('Content-Type', 'text/css; charset=utf-8');
        res.end(scopeCss(readPublic('info/info.css')));
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const page = informationRequest(req, res);
        if (page) req.url = base + page.file;
        if (!res.writableEnded) next();
      });
    },
    transformIndexHtml(html) {
      return command === 'build' ? withCanonical(html, base, origin) : html;
    },
    generateBundle(_options, bundle) {
      const bundleNames = Object.keys(bundle).sort();
      const files = ['index.html', ...publicShell, ...bundleNames].map(name => base + name);
      const renderedPages = informationPages.map(page => ({ ...page, html: renderInformationPage(readPublic(page.file), page.path) }));
      const infoCss = scopeCss(readPublic('info/info.css'));
      const version = createHash('sha256').update(bundleNames.join('\n')).update(origin ?? '')
        .update(JSON.stringify(offlineInformationRoutes)).update(infoCss);
      for (const { html } of renderedPages) version.update(html);
      for (const file of ['index.html', ...publicShell.filter(name => !name.startsWith('info/')).map(name => 'public/' + name)]) {
        version.update(readFileSync(new URL(file, import.meta.url)));
      }
      const cache = cachePrefix + version.digest('hex');
      const manifest = JSON.parse(readPublic('manifest.webmanifest'));
      Object.assign(manifest, { id: base, start_url: base, scope: base });
      if (env.beta) Object.assign(manifest, { name: env.name, short_name: env.name });
      for (const image of [...manifest.icons, ...manifest.screenshots]) image.src = base + image.src.slice(1);
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: JSON.stringify(manifest, null, 2) });
      if (env.beta) this.emitFile({ type: 'asset', fileName: '404.html',
        source: '<!doctype html><html lang="en"><meta charset="utf-8"><title>File unavailable</title><h1>File unavailable</h1><p>Reload the app online to retrieve its current files.</p></html>' });
      if (env.beta) this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"/>\n' });
      this.emitFile({ type: 'asset', fileName: 'info/info.css', source: infoCss });
      for (const { file, index, html } of renderedPages) {
        this.emitFile({ type: 'asset', fileName: file, source: html });
        if (index) this.emitFile({ type: 'asset', fileName: index, source: html });
      }
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: `
const cacheName = ${JSON.stringify(cache)};
const shell = ${JSON.stringify(files)};
const informationRoutes = new Map(${JSON.stringify(offlineInformationRoutes)});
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
      (await caches.match(informationRoutes.get(url.pathname) ?? url.pathname, { cacheName })) ||
      caches.match(${JSON.stringify(base + 'index.html')}, { cacheName })));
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
