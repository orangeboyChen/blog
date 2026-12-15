const snapshots = new Map<string, string>();
const waiting: Array<() => void> = [];
let activeRenders = 0;
let databasePromise: Promise<IDBDatabase | null> | undefined;

function database(): Promise<IDBDatabase | null> {
	if (databasePromise) return databasePromise;
	databasePromise = new Promise((resolve) => {
		if (typeof indexedDB === "undefined") {
			resolve(null);
			return;
		}
		let request: IDBOpenDBRequest;
		try {
			request = indexedDB.open("blog-route-thumbnails", 1);
		} catch {
			resolve(null);
			return;
		}
		request.onupgradeneeded = () => {
			if (!request.result.objectStoreNames.contains("snapshots"))
				request.result.createObjectStore("snapshots");
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => resolve(null);
		request.onblocked = () => resolve(null);
	});
	return databasePromise;
}

export function thumbnailCacheKey(
	id: string,
	kind: string,
	route: [number, number][],
	dark: boolean,
): string {
	let hash = 2166136261;
	for (const [longitude, latitude] of route) {
		hash = Math.imul(hash ^ Math.round(longitude * 1_000_000), 16777619);
		hash = Math.imul(hash ^ Math.round(latitude * 1_000_000), 16777619);
	}
	const version = kind === "hike" ? "v3" : "v1";
	return `${version}:${id}:${kind}:${route.length}:${hash >>> 0}${dark ? ":dark" : ""}`;
}

export function cachedThumbnail(key: string): string | null {
	return snapshots.get(key) ?? null;
}

export async function loadThumbnail(key: string): Promise<string | null> {
	const cached = cachedThumbnail(key);
	if (cached) return cached;
	const db = await database();
	if (!db) return null;
	return new Promise((resolve) => {
		try {
			const request = db
				.transaction("snapshots", "readonly")
				.objectStore("snapshots")
				.get(key);
			request.onsuccess = () => {
				const image =
					typeof request.result === "string" ? request.result : null;
				if (image) snapshots.set(key, image);
				resolve(image);
			};
			request.onerror = () => resolve(null);
		} catch {
			resolve(null);
		}
	});
}

export async function saveThumbnail(key: string, image: string): Promise<void> {
	snapshots.set(key, image);
	const db = await database();
	if (!db) return;
	try {
		db.transaction("snapshots", "readwrite")
			.objectStore("snapshots")
			.put(image, key);
	} catch {
		// Browser storage is optional; the in-memory image remains available.
	}
}

export async function withThumbnailRender<T>(
	render: () => Promise<T>,
): Promise<T> {
	if (activeRenders < 2) activeRenders++;
	else await new Promise<void>((resolve) => waiting.push(resolve));
	try {
		return await render();
	} finally {
		const next = waiting.shift();
		if (next) next();
		else activeRenders--;
	}
}
