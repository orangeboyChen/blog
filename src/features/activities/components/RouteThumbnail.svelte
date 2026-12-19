<script lang="ts">
import Icon from "@iconify/svelte";
import type { Map as ThumbnailMap } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { onMount } from "svelte";
import { pendingMapRendering } from "@/utils/navigation-animation";
import { darkTheme } from "@/utils/setting-utils";
import { url } from "@/utils/url-utils";
import type { Activity, ActivityKind } from "../data/activities";
import {
	activityRouteDataPath,
	activityThumbnailPath,
} from "../data/activity-links";
import { DARK_MAP_STYLE, LIGHT_MAP_STYLE } from "../map/map-styles";
import {
	cachedThumbnail,
	loadThumbnail,
	saveThumbnail,
	thumbnailCacheKey,
	withThumbnailRender,
} from "../map/route-thumbnail-cache";

export let routeRevision: string | undefined = undefined;
export let kind: ActivityKind;
export let id: string;
export let waitForMap = false;

let thumbnail: HTMLDivElement;
let container: HTMLDivElement;
let snapshot: string | null = null;

const colors = {
	hike: { wash: "#7896c3", light: "#385a8d", dark: "#abc3ea" },
	ride: { wash: "#65ad8e", light: "#388f77", dark: "#88c9ae" },
	walk: { wash: "#a395d0", light: "#8069c2", dark: "#bbaae8" },
	run: { wash: "#e79868", light: "#d5693f", dark: "#edaa87" },
};

function renderThumbnail(cacheKey: string, dark: boolean, revision: string) {
	const palette =
		colors[
			kind === "hike" || kind === "walk" || kind === "ride" ? kind : "run"
		];
	let mounted = true;
	const card = thumbnail.closest(".activity-card");
	let timer: number | undefined;
	let cancelRender: (() => void) | undefined;
	let queued = false;
	const controller = new AbortController();

	async function capture(): Promise<string | null> {
		const routeUrl = url(
			activityRouteDataPath({ id, routeRevision: revision }),
		);
		const [maplibregl, route] = await Promise.all([
			import("maplibre-gl").catch(() => null),
			fetch(routeUrl, { signal: controller.signal })
				.then(
					async (response): Promise<Activity["route"] | null> =>
						response.ok ? response.json() : null,
				)
				.catch(() => null),
		]);
		if (!mounted || !maplibregl || !Array.isArray(route) || route.length < 2)
			return null;
		return new Promise((resolve) => {
			let preview: ThumbnailMap | undefined;
			let timeout: number | undefined;
			let finished = false;
			const finish = (image: string | null) => {
				if (finished) return;
				finished = true;
				if (timeout !== undefined) window.clearTimeout(timeout);
				preview?.remove();
				cancelRender = undefined;
				resolve(image);
			};
			cancelRender = () => finish(null);
			try {
				maplibregl.setWorkerUrl(workerUrl);
				preview = new maplibregl.Map({
					container,
					style: dark ? DARK_MAP_STYLE : LIGHT_MAP_STYLE,
					center: route[0],
					zoom: 12,
					interactive: false,
					attributionControl: false,
					fadeDuration: 0,
					canvasContextAttributes: { preserveDrawingBuffer: true },
				});
				preview.once("load", () => {
					if (!mounted || !preview) return finish(null);
					try {
						preview.addLayer({
							id: "thumbnail-wash",
							type: "background",
							paint: {
								"background-color": palette.wash,
								"background-opacity": dark ? 0.16 : 0.22,
							},
						});
						preview.addSource("thumbnail-route", {
							type: "geojson",
							tolerance: 0,
							data: {
								type: "Feature",
								properties: {},
								geometry: { type: "LineString", coordinates: route },
							},
						});
						preview.addLayer({
							id: "thumbnail-route-line",
							type: "line",
							source: "thumbnail-route",
							layout: { "line-cap": "round", "line-join": "round" },
							paint: {
								"line-color": dark ? palette.dark : palette.light,
								"line-width": 2,
							},
						});
						const bounds = new maplibregl.LngLatBounds();
						for (const point of route) bounds.extend(point);
						preview.fitBounds(bounds, { padding: 7, maxZoom: 15, duration: 0 });
						preview.once("idle", () => {
							if (!preview) return finish(null);
							try {
								const image = preview.getCanvas().toDataURL("image/png");
								finish(image.startsWith("data:image/png") ? image : null);
							} catch {
								finish(null);
							}
						});
					} catch {
						finish(null);
					}
				});
				timeout = window.setTimeout(() => finish(null), 10_000);
			} catch {
				finish(null);
			}
		});
	}

	async function queueRender() {
		timer = undefined;
		if (queued) return;
		queued = true;
		const cached = await loadThumbnail(cacheKey);
		if (!mounted) return;
		if (cached) {
			card?.removeEventListener("scroll", deferRender, true);
			snapshot = cached;
			return;
		}
		await withThumbnailRender(async () => {
			queued = false;
			// Scrolling may have resumed while both render slots were busy.
			if (!mounted || timer !== undefined) return;
			card?.removeEventListener("scroll", deferRender, true);
			const cached = cachedThumbnail(cacheKey);
			if (cached) {
				snapshot = cached;
				return;
			}
			const image = await capture();
			if (image && mounted) {
				void saveThumbnail(cacheKey, image);
				snapshot = image;
			}
		});
	}

	function deferRender() {
		window.clearTimeout(timer);
		timer = window.setTimeout(queueRender, 160);
	}

	if (card) {
		// Capture scroll on the mobile card and its desktop list.
		card.addEventListener("scroll", deferRender, {
			capture: true,
			passive: true,
		});
		deferRender();
	} else {
		void queueRender();
	}

	return () => {
		mounted = false;
		controller.abort();
		window.clearTimeout(timer);
		card?.removeEventListener("scroll", deferRender, true);
		cancelRender?.();
	};
}

onMount(() => {
	const revision = routeRevision;
	if (!revision) return;
	let cancel: (() => void) | undefined;
	let unsubscribe: (() => void) | undefined;
	const stop = () => {
		unsubscribe?.();
		unsubscribe = undefined;
		cancel?.();
		cancel = undefined;
	};
	// The mobile list grows to its full height. Use the viewport so the
	// browser clips each row against whichever ancestor actually scrolls.
	const observer = new IntersectionObserver(
		(entries) => {
			if (!thumbnail?.isConnected || !entries.at(-1)?.isIntersecting) {
				stop();
				return;
			}
			unsubscribe ??= darkTheme.subscribe((dark) => {
				cancel?.();
				const key = thumbnailCacheKey(id, kind, revision, dark);
				snapshot = cachedThumbnail(key);
				cancel = snapshot ? undefined : renderThumbnail(key, dark, revision);
			});
		},
		{ rootMargin: thumbnail.closest(".activity-card") ? "0px" : "400px" },
	);
	const start = () => {
		if (thumbnail?.isConnected) observer.observe(thumbnail);
	};
	const entry = pendingMapRendering();
	const activityMap = thumbnail
		.closest(".activity-stage")
		?.querySelector(".activity-map");
	if (
		waitForMap &&
		activityMap &&
		!activityMap.hasAttribute("data-map-painted")
	)
		document.addEventListener("activity-map-painted", start, { once: true });
	else if (entry) void entry.then(start);
	else start();
	return () => {
		document.removeEventListener("activity-map-painted", start);
		observer.disconnect();
		stop();
	};
});
</script>

<div bind:this={thumbnail} class="route-thumbnail activity-card-thumbnail" class:hike={kind === "hike"} class:walk={kind === "walk"} class:ride={kind === "ride"} aria-hidden="true">
	{#if routeRevision}
		{#if snapshot}
			<img class="route-snapshot" src={snapshot} alt="" />
		{:else}
			<img class="route-fallback" src={url(activityThumbnailPath({ id, routeRevision }))} loading="lazy" decoding="async" alt="" />
		{/if}
		<div bind:this={container} class="render-target"></div>
	{:else}
		<Icon icon="material-symbols:route-rounded" width="28" height="28" />
	{/if}
</div>

<style lang="scss">
	.route-thumbnail { background: #f4eee9; color: #d5693f; }
	.route-thumbnail.hike { background: #e8eef8; color: #385a8d; }
	.route-thumbnail.ride { background: #eaf3ef; color: #388f77; }
	.route-thumbnail.walk { background: #efecf7; color: #8069c2; }
	:global(.dark) .route-thumbnail { background: #49352f; color: #edaa87; }
	:global(.dark) .route-thumbnail.hike { background: #26384f; color: #abc3ea; }
	:global(.dark) .route-thumbnail.ride { background: #29453c; color: #88c9ae; }
	:global(.dark) .route-thumbnail.walk { background: #39334b; color: #bbaae8; }
	.route-fallback, .render-target, .route-snapshot { position: absolute; inset: 0; width: 100%; height: 100%; }
	.route-fallback { padding: .2rem; }
	:global(.dark) .route-fallback { filter: brightness(1.5); }
	.render-target { opacity: 0; pointer-events: none; }
	.route-snapshot { object-fit: cover; animation: thumbnail-reveal 180ms ease-out; }
	@keyframes thumbnail-reveal { from { opacity: 0; } to { opacity: 1; } }
	@media (prefers-reduced-motion: reduce) { .route-snapshot { animation: none; } }
</style>
