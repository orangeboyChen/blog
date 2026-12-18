/// <reference lib="webworker" />

const worker = self as unknown as ServiceWorkerGlobalScope;
const cachePrefix = "blog-activity-basemap-";
const cacheName = `${cachePrefix}v1`;
const maxEntries = 256;
const maxAgeSeconds = 7 * 24 * 60 * 60;
const expiresHeader = "x-blog-tile-cache-expires";
let pendingWrites = Promise.resolve();

worker.addEventListener("install", (event) => {
	event.waitUntil(worker.skipWaiting());
});

worker.addEventListener("activate", (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(
					keys
						.filter((key) => key.startsWith(cachePrefix) && key !== cacheName)
						.map((key) => caches.delete(key)),
				),
			)
			.catch(() => {})
			.then(() => worker.clients.claim()),
	);
});

function isVersionedTile(request: Request) {
	if (
		request.method !== "GET" ||
		request.mode !== "cors" ||
		request.credentials === "include" ||
		request.cache === "no-store" ||
		request.headers.has("Authorization") ||
		request.headers.has("Range") ||
		request.headers.has("If-None-Match")
	) {
		return false;
	}
	const url = new URL(request.url);
	if (url.protocol !== "https:" || url.search) return false;
	return (
		(url.hostname === "tiles.openfreemap.org" &&
			/^\/planet\/[^/]+\/\d+\/\d+\/\d+\.pbf$/.test(url.pathname)) ||
		(url.hostname === "tiles.basemaps.cartocdn.com" &&
			/^\/v\/[^/]+\/vectortiles\/[^/]+\/v\d+\/\d+\/\d+\/\d+\.mvt$/.test(
				url.pathname,
			))
	);
}

function expiration(response: Response) {
	if (response.status !== 200 || response.type !== "cors") return 0;
	const cacheControl = response.headers.get("Cache-Control") ?? "";
	if (/\b(no-store|no-cache|private)\b/i.test(cacheControl)) return 0;
	const maxAge = Number(cacheControl.match(/\bmax-age=(\d+)/i)?.[1] ?? 0);
	const age = Number(response.headers.get("Age") ?? 0);
	return maxAge > age
		? Date.now() + 1000 * Math.min(maxAge - age, maxAgeSeconds)
		: 0;
}

function storeTile(
	cache: Cache,
	request: Request,
	response: Response,
	expiresAt: number,
) {
	const headers = new Headers(response.headers);
	headers.set(expiresHeader, String(expiresAt));
	headers.delete("Content-Encoding");
	headers.delete("Content-Length");
	const entry = new Response(response.clone().body, { headers });
	pendingWrites = pendingWrites
		.then(async () => {
			await cache.put(request, entry);
			const keys = await cache.keys();
			await Promise.all(
				keys
					.slice(0, Math.max(0, keys.length - maxEntries))
					.map((key) => cache.delete(key)),
			);
		})
		.catch(() => {});
	return pendingWrites;
}

async function tileResponse(event: FetchEvent) {
	const { request } = event;
	let cache: Cache | undefined;
	try {
		cache = await caches.open(cacheName);
		const cached = await cache.match(request);
		const expiresAt = Number(cached?.headers.get(expiresHeader));
		if (cached && expiresAt > Date.now()) {
			const headers = new Headers(cached.headers);
			headers.delete(expiresHeader);
			headers.set(
				"Cache-Control",
				`public, max-age=${Math.floor((expiresAt - Date.now()) / 1000)}`,
			);
			return new Response(cached.body, { headers });
		}
	} catch {
		// In private browsing or when storage is full, fall back to the HTTP cache.
	}

	const response = await fetch(request);
	const expiresAt = expiration(response);
	if (cache && expiresAt)
		event.waitUntil(storeTile(cache, request, response, expiresAt));
	return response;
}

worker.addEventListener("fetch", (event) => {
	if (isVersionedTile(event.request)) event.respondWith(tileResponse(event));
});
