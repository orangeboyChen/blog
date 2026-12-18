<script lang="ts">
import Icon from "@iconify/svelte";
import type { Map as ThumbnailMap } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { onMount } from "svelte";
import { pendingMapRendering } from "@/utils/navigation-animation";
import { darkTheme } from "@/utils/setting-utils";
import type { Activity, ActivityKind } from "../data/activities";
import { DARK_MAP_STYLE, LIGHT_MAP_STYLE } from "../map/map-styles";
import {
	cachedThumbnail,
	loadThumbnail,
	saveThumbnail,
	thumbnailCacheKey,
	withThumbnailRender,
} from "../map/route-thumbnail-cache";

export let route: Activity["route"];
export let kind: ActivityKind;
export let id: string;
export let waitForMap = false;

let thumbnail: HTMLDivElement;
let container: HTMLDivElement;
let snapshot: string | null = null;

function routePath(points: Activity["route"]): string {
	if (points.length < 2) return "";
	const step = Math.max(1, Math.ceil(points.length / 250));
	const samples = points.filter((_, index) => index % step === 0);
	const last = points.at(-1);
	if (last && samples.at(-1) !== last) samples.push(last);
	const latitudeScale = Math.cos((samples[0][1] * Math.PI) / 180);
	const projected = samples.map(([longitude, latitude]) => [
		longitude * latitudeScale,
		-latitude,
	]);
	const xs = projected.map(([x]) => x);
	const ys = projected.map(([, y]) => y);
	const minX = Math.min(...xs);
	const maxX = Math.max(...xs);
	const minY = Math.min(...ys);
	const maxY = Math.max(...ys);
	const scale = 36 / Math.max(maxX - minX, maxY - minY, 0.00001);
	const offsetX = 24 - ((maxX + minX) / 2) * scale;
	const offsetY = 24 - ((maxY + minY) / 2) * scale;
	return projected
		.map(
			([x, y], index) =>
				`${index ? "L" : "M"}${(x * scale + offsetX).toFixed(1)} ${(y * scale + offsetY).toFixed(1)}`,
		)
		.join(" ");
}

const path = routePath(route);
const colors = {
	hike: { wash: "#7896c3", light: "#385a8d", dark: "#abc3ea" },
	ride: { wash: "#65ad8e", light: "#388f77", dark: "#88c9ae" },
	walk: { wash: "#a395d0", light: "#8069c2", dark: "#bbaae8" },
	run: { wash: "#e79868", light: "#d5693f", dark: "#edaa87" },
};

function renderThumbnail(cacheKey: string, dark: boolean) {
	const palette =
		colors[
			kind === "hike" || kind === "walk" || kind === "ride" ? kind : "run"
		];
	let mounted = true;
	let observer: IntersectionObserver | undefined;
	let cancelRender: (() => void) | undefined;
	let rendering = false;

	async function capture(): Promise<string | null> {
		const maplibregl = await import("maplibre-gl").catch(() => null);
		if (!mounted || !maplibregl) return null;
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

	function scheduleRender() {
		if (rendering) return;
		rendering = true;
		observer?.disconnect();
		void withThumbnailRender(async () => {
			if (!mounted) return;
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

	void loadThumbnail(cacheKey).then((cached) => {
		if (!mounted) return;
		if (cached) {
			snapshot = cached;
			return;
		}
		observer = new IntersectionObserver(
			([entry]) => {
				if (entry.isIntersecting) scheduleRender();
			},
			{ root: thumbnail.closest(".activity-items"), rootMargin: "400px" },
		);
		observer.observe(thumbnail);
	});

	return () => {
		mounted = false;
		observer?.disconnect();
		cancelRender?.();
	};
}

onMount(() => {
	if (route.length < 2) return;
	let cancel: (() => void) | undefined;
	let unsubscribe: (() => void) | undefined;
	const start = () => {
		if (!thumbnail?.isConnected) return;
		unsubscribe = darkTheme.subscribe((dark) => {
			cancel?.();
			const key = thumbnailCacheKey(id, kind, route, dark);
			snapshot = cachedThumbnail(key);
			cancel = snapshot ? undefined : renderThumbnail(key, dark);
		});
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
		unsubscribe?.();
		cancel?.();
	};
});
</script>

<div bind:this={thumbnail} class="route-thumbnail activity-card-thumbnail" class:hike={kind === "hike"} class:walk={kind === "walk"} class:ride={kind === "ride"} aria-hidden="true">
	{#if route.length >= 2}
		<svg class="route-fallback" viewBox="0 0 48 48" fill="none" aria-hidden="true"><path d={path} stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
		<div bind:this={container} class="render-target"></div>
	{:else}
		<Icon icon="material-symbols:route-rounded" width="28" height="28" />
	{/if}
	{#if snapshot}<img src={snapshot} alt="" />{/if}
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
	.route-fallback, .render-target, img { position: absolute; inset: 0; width: 100%; height: 100%; }
	.route-fallback { padding: .2rem; }
	.render-target { opacity: 0; pointer-events: none; }
	img { object-fit: cover; animation: thumbnail-reveal 180ms ease-out; }
	@keyframes thumbnail-reveal { from { opacity: 0; } to { opacity: 1; } }
	@media (prefers-reduced-motion: reduce) { img { animation: none; } }
</style>
