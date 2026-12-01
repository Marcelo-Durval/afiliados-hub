/// <reference types="@sveltejs/kit" />
/**
 * Service worker mínimo: deixa o painel instalável no celular (PWA, necessário
 * para aparecer em "Compartilhar" do app da Shopee) e abre rápido.
 * - arquivos do build (versionados): cache;
 * - páginas: rede primeiro, cache se estiver sem internet;
 * - API (/api, /r/): nunca passa pelo cache.
 */
import { build, files, version } from '$service-worker';

const CACHE = `afiliados-${version}`;
const ARQUIVOS = [...build, ...files];

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((c) => c.addAll(ARQUIVOS))
			.then(() => self.skipWaiting())
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((chaves) => Promise.all(chaves.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
			.then(() => self.clients.claim())
	);
});

self.addEventListener('fetch', (event) => {
	const req = event.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin !== self.location.origin) return;
	if (
		url.pathname.startsWith('/api/') ||
		url.pathname.startsWith('/r/') ||
		url.pathname.startsWith('/_/')
	)
		return;

	if (ARQUIVOS.includes(url.pathname)) {
		event.respondWith(caches.match(url.pathname).then((r) => r || fetch(req)));
		return;
	}
	if (req.mode === 'navigate') {
		event.respondWith(
			fetch(req)
				.then((r) => {
					const copia = r.clone();
					caches.open(CACHE).then((c) => c.put('/', copia));
					return r;
				})
				.catch(() => caches.match('/').then((r) => r || Response.error()))
		);
	}
});
