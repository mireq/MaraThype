const prefix = 'zen-type:shell:' + self.registration.scope + ':';
const cacheName = prefix + version;
const index = new URL('index.html', self.registration.scope).href;
const files = new Set(assets.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
	event.waitUntil(caches.open(cacheName).then(cache => cache.addAll([new Request(index, { cache: 'reload' }), ...files])));
});

async function activate() {
	for (const name of await caches.keys()) {
		if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
	}
	await self.clients.claim();
}

self.addEventListener('activate', event => event.waitUntil(activate()));

// Waits for the user's reload, so an open typing session keeps HTML and assets from one build.
self.addEventListener('message', event => {
	if (event.data === 'skip-waiting') self.skipWaiting();
});

async function navigate(request) {
	// Keep the installed HTML paired with its hashed assets while a newer worker waits.
	try {
		const response = await fetch(request, { cache: 'no-cache' });
		if (response.status < 500) return response;
		return await caches.match(index, { cacheName }) ?? response;
	}
	catch (error) {
		const fallback = await caches.match(index, { cacheName });
		if (!fallback) throw error;
		return fallback;
	}
}

self.addEventListener('fetch', event => {
	const { request } = event;
	if (request.method !== 'GET') return;
	if (request.mode === 'navigate') {
		const url = new URL(request.url);
		url.search = '';
		url.hash = '';
		if (url.href === self.registration.scope || url.href === index) event.respondWith(navigate(request));
	}
	else if (files.has(request.url)) {
		// Module and font requests can send a different Origin header than the install fetch.
		event.respondWith(caches.match(request, { cacheName, ignoreVary: true }).then(response => response ?? fetch(request)));
	}
});
