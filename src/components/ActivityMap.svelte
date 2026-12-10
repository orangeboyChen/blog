<script lang="ts">
import Icon from "@iconify/svelte";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import * as maplibregl from "maplibre-gl";
import { onMount, tick } from "svelte";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { navBarConfig } from "../config";
import { LinkPresets } from "../constants/link-presets";
import {
	type Activity,
	type ActivityKind,
	activityLabel,
	formatActivityPeriod,
	formatActivityShortDate,
	loadActivities,
} from "../data/activities";
import { type LinkPreset, type NavBarLink } from "../types/config";
import { createActivityHeatmap } from "../utils/activity-heatmap";
import { identifyActivityPlace } from "../utils/activity-places";
import {
	highlightVisitedRegions,
	type MapPoint,
	type RegionCollection,
} from "../utils/region-highlights";
import { url } from "../utils/url-utils";

let mapContainer: HTMLDivElement;
let menuContainer: HTMLDivElement;
let heatmapScroll: HTMLDivElement;
let map: MapLibreMap | undefined;
let mapReady = false;
let activities: Activity[] = [];
let loaded = false;
let selectedKind: "all" | ActivityKind = "all";
let selectedYear = "all";
let panelOpen = true;
let menuOpen = false;
let boundaries: RegionCollection | null = null;
let selectedActivityId: string | null = null;
let animationFrame: number | undefined;
let selectionPopup: maplibregl.Popup | undefined;
let kilometerMarkers: maplibregl.Marker[] = [];
const navLinks: NavBarLink[] = navBarConfig.links.map((item) =>
	typeof item === "number" ? LinkPresets[item as LinkPreset] : item,
);
type CityVisit = {
	name: string;
	longitude: number;
	latitude: number;
	count: number;
};

function collectCities(items: Activity[]): CityVisit[] {
	const visits = new Map<string, CityVisit>();
	for (const activity of items) {
		const city = activity.city;
		if (!city) continue;
		const current = visits.get(city.name);
		visits.set(
			city.name,
			current
				? { ...current, count: current.count + 1 }
				: { ...city, count: 1 },
		);
	}
	return [...visits.values()].sort((a, b) => b.count - a.count);
}

$: years = [
	...new Set(
		activities.map((activity) => new Date(activity.date).getFullYear()),
	),
]
	.filter(Number.isFinite)
	.sort((a, b) => b - a);
$: filtered = activities.filter(
	(activity) =>
		(selectedKind === "all" || activity.kind === selectedKind) &&
		(selectedYear === "all" ||
			new Date(activity.date).getFullYear().toString() === selectedYear),
);
$: distance = filtered.reduce((sum, activity) => sum + activity.distanceKm, 0);
$: routeCount = filtered.filter((activity) => activity.route.length > 1).length;
$: cities = collectCities(filtered);
$: activityPlaces = new Map(
	activities.map((activity) => [activity.id, identifyActivityPlace(activity)]),
);
$: activityTitles = new Map(
	activities.map((activity) => [
		activity.id,
		`${formatActivityShortDate(activity.date)}${formatActivityPeriod(activity.date)} ${activityPlaces.get(activity.id)} ${activity.distanceKm.toFixed(1)}km${activityLabel(activity.kind)}`,
	]),
);
$: heatmapYear = selectedYear === "all" ? years[0] : Number(selectedYear);
$: heatmap = Number.isFinite(heatmapYear)
	? createActivityHeatmap(filtered, heatmapYear)
	: null;
$: if (mapReady && map) renderRoutes(filtered, cities);

async function scrollHeatmapToLatest() {
	await tick();
	if (heatmapScroll)
		heatmapScroll.scrollLeft =
			heatmapScroll.scrollWidth - heatmapScroll.clientWidth;
}

onMount(() => {
	const closeMenuOutside = (event: MouseEvent) => {
		if (event.target instanceof Node && !menuContainer.contains(event.target)) {
			menuOpen = false;
		}
	};
	const closeMenuOnEscape = (event: KeyboardEvent) => {
		if (event.key === "Escape") menuOpen = false;
	};
	document.addEventListener("click", closeMenuOutside);
	document.addEventListener("keydown", closeMenuOnEscape);
	maplibregl.setWorkerUrl(workerUrl);
	map = new maplibregl.Map({
		container: mapContainer,
		style: "https://tiles.openfreemap.org/styles/positron",
		center: [113.95, 22.55],
		zoom: 9,
		attributionControl: true,
	});
	map.addControl(
		new maplibregl.NavigationControl({ showCompass: false }),
		"bottom-right",
	);
	map.on("load", () => {
		map?.addSource("visited-regions", {
			type: "geojson",
			data: { type: "FeatureCollection", features: [] },
		});
		map?.addLayer({
			id: "visited-regions-fill",
			type: "fill",
			source: "visited-regions",
			maxzoom: 7,
			paint: {
				"fill-color": "#d88960",
				"fill-opacity": [
					"interpolate",
					["linear"],
					["get", "visits"],
					1,
					0.16,
					10,
					0.32,
				],
			},
		});
		map?.addLayer({
			id: "visited-regions-outline",
			type: "line",
			source: "visited-regions",
			maxzoom: 7,
			paint: {
				"line-color": "#c27653",
				"line-width": 1.5,
				"line-opacity": 0.6,
			},
		});
		map?.addSource("activities", {
			type: "geojson",
			data: { type: "FeatureCollection", features: [] },
		});
		map?.addLayer({
			id: "activity-routes",
			type: "line",
			source: "activities",
			minzoom: 7,
			layout: { "line-cap": "round", "line-join": "round" },
			paint: {
				"line-color": [
					"match",
					["get", "kind"],
					"run",
					"#cb7454",
					"hike",
					"#4c9880",
					"#8069c2",
				],
				"line-width": 2.5,
				"line-opacity": 0.88,
			},
		});
		map?.addSource("selected-route", {
			type: "geojson",
			lineMetrics: true,
			data: { type: "FeatureCollection", features: [] },
		});
		map?.addLayer({
			id: "selected-route-line",
			type: "line",
			source: "selected-route",
			minzoom: 7,
			layout: { "line-cap": "round", "line-join": "round" },
			paint: {
				"line-color": ["match", ["get", "kind"], "run", "#c96643", "#388f77"],
				"line-width": 3.5,
			},
		});
		map?.addSource("selected-marker", {
			type: "geojson",
			data: { type: "FeatureCollection", features: [] },
		});
		map?.addLayer({
			id: "selected-marker-dot",
			type: "circle",
			source: "selected-marker",
			minzoom: 7,
			paint: {
				"circle-radius": 7,
				"circle-color": "#fff",
				"circle-stroke-color": "#c96643",
				"circle-stroke-width": 3,
			},
		});
		map?.addSource("cities", {
			type: "geojson",
			data: { type: "FeatureCollection", features: [] },
		});
		map?.addLayer({
			id: "city-highlights",
			type: "circle",
			source: "cities",
			paint: {
				"circle-radius": 25,
				"circle-color": "#ce7552",
				"circle-opacity": 0.2,
			},
		});
		map?.addLayer({
			id: "city-dots",
			type: "circle",
			source: "cities",
			paint: {
				"circle-radius": 15,
				"circle-color": "#c87855",
				"circle-stroke-color": "#fff",
				"circle-stroke-width": 2,
			},
		});
		map?.addLayer({
			id: "city-counts",
			type: "symbol",
			source: "cities",
			layout: {
				"text-field": ["to-string", ["get", "count"]],
				"text-size": 12,
				"text-allow-overlap": true,
			},
			paint: { "text-color": "#fff" },
		});
		map?.on("click", "city-dots", (event) => {
			const city = cities.find(
				(item) => item.name === event.features?.[0]?.properties?.name,
			);
			if (city) focusCity(city);
		});
		map?.on("click", "activity-routes", (event) => {
			const id = event.features?.[0]?.properties?.id;
			const activity = activities.find((item) => item.id === id);
			if (activity) focusActivity(activity);
		});
		map?.on("mouseenter", "activity-routes", () => {
			if (map) map.getCanvas().style.cursor = "pointer";
		});
		map?.on("mouseleave", "activity-routes", () => {
			if (map) map.getCanvas().style.cursor = "";
		});
		map?.on("mouseenter", "city-dots", () => {
			if (map) map.getCanvas().style.cursor = "pointer";
		});
		map?.on("mouseleave", "city-dots", () => {
			if (map) map.getCanvas().style.cursor = "";
		});
		map?.on("zoom", () => {
			const showRoutes = map && map.getZoom() >= 7;
			for (const marker of kilometerMarkers) {
				marker.getElement().style.display = showRoutes ? "" : "none";
			}
			if (!showRoutes) {
				selectionPopup?.remove();
				selectionPopup = undefined;
			}
		});
		mapReady = true;
		fetch(`${import.meta.env.BASE_URL}data/china-provinces.geojson`)
			.then((response) => response.json())
			.then((data: RegionCollection) => {
				boundaries = data;
				renderRoutes(filtered, cities);
			})
			.catch(() => {
				// Routes still render when boundary data is unavailable.
			});
	});
	loadActivities().then((feed) => {
		activities = feed.activities;
		loaded = true;
		void scrollHeatmapToLatest();
	});
	return () => {
		stopAnimation();
		document.removeEventListener("click", closeMenuOutside);
		document.removeEventListener("keydown", closeMenuOnEscape);
		map?.remove();
	};
});

function renderRoutes(items: Activity[], cityVisits: CityVisit[]) {
	if (!map) return;
	const source = map.getSource("activities") as GeoJSONSource | undefined;
	const citySource = map.getSource("cities") as GeoJSONSource | undefined;
	const regionSource = map.getSource("visited-regions") as
		| GeoJSONSource
		| undefined;
	if (!source || !citySource || !regionSource) return;
	const selected = items.find((activity) => activity.id === selectedActivityId);
	if (selectedActivityId && !selected) {
		selectedActivityId = null;
		stopAnimation();
	}
	const routes = selected
		? []
		: items.filter((activity) => activity.route.length > 1);
	source.setData({
		type: "FeatureCollection",
		features: routes.map((activity) => ({
			type: "Feature" as const,
			properties: {
				id: activity.id,
				kind: activity.kind,
				title: activity.title,
			},
			geometry: { type: "LineString" as const, coordinates: activity.route },
		})),
	});
	const regionLocations: MapPoint[] = items.flatMap((activity) => {
		const point = activity.city
			? [activity.city.longitude, activity.city.latitude]
			: activity.route[Math.floor(activity.route.length / 2)];
		return point ? [point as MapPoint] : [];
	});
	const visitedRegions = boundaries
		? highlightVisitedRegions(boundaries, regionLocations)
		: { type: "FeatureCollection", features: [] };
	regionSource.setData(visitedRegions);
	citySource.setData({
		type: "FeatureCollection",
		features: cityVisits.map((city) => ({
			type: "Feature" as const,
			properties: { name: city.name, count: city.count },
			geometry: {
				type: "Point" as const,
				coordinates: [city.longitude, city.latitude],
			},
		})),
	});
	if (!selected) fitToActivities(items, cityVisits);
}

function stopAnimation() {
	if (animationFrame !== undefined) cancelAnimationFrame(animationFrame);
	animationFrame = undefined;
	selectionPopup?.remove();
	selectionPopup = undefined;
	for (const marker of kilometerMarkers) marker.remove();
	kilometerMarkers = [];
	map?.setPaintProperty("selected-route-line", "line-gradient", null);
	for (const id of ["selected-route", "selected-marker"]) {
		const source = map?.getSource(id) as GeoJSONSource | undefined;
		source?.setData({ type: "FeatureCollection", features: [] });
	}
}

function clearSelection() {
	selectedActivityId = null;
	stopAnimation();
	renderRoutes(filtered, cities);
}

function showSelectionPopup(activity: Activity) {
	if (!map || map.getZoom() < 7) return;
	const content = document.createElement("div");
	content.className = "selected-route-popup";
	const title = document.createElement("strong");
	title.textContent = activityPlaces.get(activity.id) ?? activity.title;
	const details = document.createElement("span");
	details.textContent = `${activityLabel(activity.kind)} · ${activity.distanceKm.toFixed(1)} km · ${activity.durationMinutes} 分钟`;
	content.append(title, details);
	selectionPopup = new maplibregl.Popup({
		closeButton: false,
		offset: 12,
		className: "activity-popup",
	})
		.setLngLat(activity.route[Math.floor(activity.route.length / 2)])
		.setDOMContent(content)
		.addTo(map);
}

function showKilometerMarker(
	kilometer: number,
	point: [number, number],
	previousPoints: [number, number][],
	kind: ActivityKind,
) {
	if (!map) return;
	const latitude = point[1] * (Math.PI / 180);
	const nearbyCount = previousPoints.filter(
		(previous) =>
			Math.hypot(
				(point[0] - previous[0]) * 111320 * Math.cos(latitude),
				(point[1] - previous[1]) * 111320,
			) < 65,
	).length;
	const angle = (nearbyCount - 1) * 2.4 - Math.PI / 2;
	const radius = nearbyCount ? 28 + Math.floor((nearbyCount - 1) / 6) * 24 : 0;
	const element = document.createElement("div");
	element.className = `activity-km-marker ${kind}`;
	element.style.setProperty(
		"--km-offset-x",
		`${Math.round(Math.cos(angle) * radius)}px`,
	);
	element.style.setProperty(
		"--km-offset-y",
		`${Math.round(Math.sin(angle) * radius)}px`,
	);
	element.style.setProperty("--km-radius", `${radius}px`);
	element.style.setProperty("--km-angle", `${angle}rad`);
	const origin = document.createElement("span");
	origin.className = "km-origin";
	const connector = document.createElement("span");
	connector.className = "km-connector";
	const badge = document.createElement("span");
	badge.className = "km-badge";
	badge.textContent = `${kilometer}km`;
	element.append(origin, connector, badge);
	element.style.display = map.getZoom() >= 7 ? "" : "none";
	kilometerMarkers.push(
		new maplibregl.Marker({ element, anchor: "center" })
			.setLngLat(point)
			.addTo(map),
	);
	previousPoints.push(point);
}

function animateActivity(activity: Activity) {
	const line = map?.getSource("selected-route") as GeoJSONSource | undefined;
	const marker = map?.getSource("selected-marker") as GeoJSONSource | undefined;
	if (!line || !marker || activity.route.length < 2) return;
	const route = activity.route;
	const duration = activity.distanceKm * 450;
	const color = activity.kind === "run" ? "#c96643" : "#388f77";
	const distances = [0];
	for (let index = 1; index < route.length; index++) {
		const previous = route[index - 1];
		const current = route[index];
		const latitude = ((previous[1] + current[1]) / 2) * (Math.PI / 180);
		const segment = Math.hypot(
			(current[0] - previous[0]) * Math.cos(latitude),
			current[1] - previous[1],
		);
		distances.push(distances[index - 1] + segment);
	}
	const totalDistance = distances.at(-1) ?? 0;
	const kilometerPoints: [number, number][] = [];
	let nextKilometer = 1;
	const positionAtDistance = (targetDistance: number): [number, number] => {
		let low = 0;
		let high = distances.length - 1;
		while (low < high) {
			const middle = Math.floor((low + high) / 2);
			if (distances[middle] < targetDistance) low = middle + 1;
			else high = middle;
		}
		const index = Math.max(1, low);
		const previous = route[index - 1];
		const current = route[index];
		const segmentDistance = distances[index] - distances[index - 1];
		const fraction = segmentDistance
			? (targetDistance - distances[index - 1]) / segmentDistance
			: 0;
		return [
			previous[0] + (current[0] - previous[0]) * fraction,
			previous[1] + (current[1] - previous[1]) * fraction,
		];
	};
	map?.setPaintProperty("selected-route-line", "line-gradient", [
		"step",
		["line-progress"],
		color,
		0,
		"rgba(0, 0, 0, 0)",
	]);
	line.setData({
		type: "Feature",
		properties: { kind: activity.kind },
		geometry: { type: "LineString", coordinates: route },
	});
	let startedAt: number | undefined;
	const draw = (progress: number) => {
		map?.setPaintProperty("selected-route-line", "line-gradient", [
			"step",
			["line-progress"],
			color,
			progress,
			"rgba(0, 0, 0, 0)",
		]);
		const targetDistance = totalDistance * progress;
		marker.setData({
			type: "Feature",
			properties: {},
			geometry: {
				type: "Point",
				coordinates: positionAtDistance(targetDistance),
			},
		});
		while (nextKilometer <= Math.floor(activity.distanceKm * progress)) {
			showKilometerMarker(
				nextKilometer,
				positionAtDistance(
					(totalDistance * nextKilometer) / activity.distanceKm,
				),
				kilometerPoints,
				activity.kind,
			);
			nextKilometer++;
		}
	};
	draw(0);
	if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
		draw(1);
		showSelectionPopup(activity);
		return;
	}
	const frame = (now: number) => {
		startedAt ??= now;
		const progress = Math.min((now - startedAt) / duration, 1);
		draw(progress);
		if (progress < 1) {
			animationFrame = requestAnimationFrame(frame);
		} else {
			animationFrame = undefined;
			showSelectionPopup(activity);
		}
	};
	animationFrame = requestAnimationFrame(frame);
}

function fitToActivities(items: Activity[], cityVisits = collectCities(items)) {
	if (!map) return;
	const bounds = new maplibregl.LngLatBounds();
	for (const activity of items) {
		for (const point of activity.route) bounds.extend(point);
	}
	for (const city of cityVisits) bounds.extend([city.longitude, city.latitude]);
	if (bounds.isEmpty()) return;
	map.fitBounds(bounds, {
		padding:
			window.innerWidth > 800
				? { top: 160, bottom: 80, left: 420, right: 70 }
				: {
						top: 150,
						bottom: Math.round(window.innerHeight * 0.41) + 24,
						left: 35,
						right: 35,
					},
		maxZoom: 12,
		duration: 500,
	});
}

function focusCity(city: CityVisit) {
	clearSelection();
	map?.flyTo({
		center: [city.longitude, city.latitude],
		zoom: 10,
		duration: 650,
	});
}

function focusActivity(activity: Activity) {
	if (!map || activity.route.length < 2) return;
	stopAnimation();
	selectedActivityId = activity.id;
	renderRoutes(filtered, cities);
	const bounds = new maplibregl.LngLatBounds();
	for (const point of activity.route) bounds.extend(point);
	map.fitBounds(bounds, {
		padding:
			window.innerWidth > 800
				? { top: 160, bottom: 80, left: 420, right: 70 }
				: {
						top: 150,
						bottom: Math.round(window.innerHeight * 0.41) + 24,
						left: 35,
						right: 35,
					},
		maxZoom: 16,
		duration: 850,
	});
	animateActivity(activity);
}

function selectKind(kind: "all" | ActivityKind) {
	clearSelection();
	selectedKind = kind;
	selectedYear = "all";
}

function selectYear(year: string) {
	clearSelection();
	selectedYear = year;
	void scrollHeatmapToLatest();
}
</script>

<div class="activity-stage">
	<div bind:this={mapContainer} class="activity-map" aria-label="跑步和徒步轨迹地图"></div>
	<div class="activity-toolbar">
		<div class="activity-menu" bind:this={menuContainer}>
			<button class="menu-trigger" aria-label="打开博客菜单" aria-expanded={menuOpen} aria-controls="activity-nav" onclick={() => menuOpen = !menuOpen}>
				<Icon icon="material-symbols:menu-rounded" width="23" height="23" />
				<span>轨迹</span>
			</button>
				<nav id="activity-nav" class:open={menuOpen} class="menu-panel" aria-label="博客页面" aria-hidden={!menuOpen} inert={!menuOpen}>
					{#each navLinks as link}
						<a href={link.external ? link.url : url(link.url)} target={link.external ? "_blank" : undefined} aria-current={link.url === "/tracks/" ? "page" : undefined} onclick={() => menuOpen = false}>{link.name}</a>
					{/each}
				</nav>
		</div>
		<div class="activity-switch" role="group" aria-label="筛选活动类型">
			<button class:active={selectedKind === "all"} aria-pressed={selectedKind === "all"} onclick={() => selectKind("all")}>全部</button>
			<button class:active={selectedKind === "run"} aria-pressed={selectedKind === "run"} onclick={() => selectKind("run")}>跑步</button>
			<button class:active={selectedKind === "hike"} aria-pressed={selectedKind === "hike"} onclick={() => selectKind("hike")}>徒步</button>
		</div>
	</div>

	<aside class:collapsed={!panelOpen} class="activity-panel" aria-label="轨迹详情">
		<button class="panel-handle" aria-label={panelOpen ? "收起轨迹面板" : "展开轨迹面板"} onclick={() => panelOpen = !panelOpen}><span></span></button>
		<div class="panel-content">
			<div class="panel-intro">
				<div>
					<h1>{selectedKind === "all" ? "沿途记录" : selectedKind === "run" ? "跑步" : "徒步"}</h1>
					<p>每一段路，都有自己的节奏。</p>
				</div>
			</div>
			<div class="stats">
				<div><strong>{distance.toFixed(1)}</strong><small>公里</small></div>
				<div><strong>{filtered.length}</strong><small>次活动</small></div>
				<div><strong>{routeCount}</strong><small>条路线</small></div>
			</div>
			{#if years.length > 0}
				<div class="filter-section">
					<h2>年份</h2>
					<div class="year-list">
						<button class:active={selectedYear === "all"} aria-pressed={selectedYear === "all"} onclick={() => selectYear("all")}>全部</button>
						{#each years as year}<button class:active={selectedYear === String(year)} aria-pressed={selectedYear === String(year)} onclick={() => selectYear(String(year))}>{year}</button>{/each}
					</div>
				</div>
			{/if}
			{#if heatmap}
				<div class="filter-section">
					<h2>活动热力图</h2>
					<div class="heatmap-scroll" bind:this={heatmapScroll} role="img" aria-label={`${heatmapYear}年活动热力图`}>
						<div class="heatmap-calendar" style={`width: ${heatmap.weekCount * 12}px`}>
							<div class="heatmap-months" aria-hidden="true">
								{#each heatmap.months as month}<span style={`left: ${month.week * 12}px`}>{month.label}</span>{/each}
							</div>
							<div class="heatmap-days" aria-hidden="true">
								{#each heatmap.days as day}
									{#if day}<span class={`heatmap-day level-${day.level}`} title={`${day.date} · ${day.count} 次 · ${day.distanceKm.toFixed(1)} km`}></span>
									{:else}<span class="heatmap-day empty"></span>{/if}
								{/each}
							</div>
						</div>
					</div>
				</div>
			{/if}
			<div class="filter-section activity-section">
				<div class="activity-heading"><h2>活动</h2><button onclick={clearSelection}>显示全部轨迹</button></div>
				{#if filtered.length > 0}
					<div class="activity-items">
						{#each filtered as activity (activity.id)}
							<button class:selected={selectedActivityId === activity.id} class="activity-item" aria-label={activityTitles.get(activity.id) ?? activity.title} aria-pressed={selectedActivityId === activity.id} onclick={() => focusActivity(activity)}>
								<span class="item-title">{activityTitles.get(activity.id) ?? activity.title}</span>
							</button>
						{/each}
					</div>
				{:else if loaded}
					<p class="empty">{activities.length ? "这个筛选下没有轨迹。" : "轨迹数据尚未接入。"}</p>
				{/if}
			</div>
		</div>
	</aside>
</div>

<style>
	.activity-stage { position: relative; width: 100%; height: 100svh; overflow: hidden; background: #f2f2ef; color: #1f2b31; }
	.activity-map { position: absolute; inset: 0; }
	.activity-toolbar { position: absolute; z-index: 20; top: 1rem; left: max(1rem, calc((100vw - var(--page-width)) / 2 + 1rem)); display: flex; align-items: start; gap: .75rem; }
	.activity-menu { position: relative; }
	.menu-trigger, .activity-switch { min-height: 3.5rem; border-radius: .9rem; background: rgba(255, 255, 255, .96); box-shadow: 0 8px 30px #26303620; }
	.menu-trigger { display: flex; align-items: center; gap: .55rem; padding: 0 1.05rem; border: 0; color: #263238; font-size: 1rem; font-weight: 700; cursor: pointer; white-space: nowrap; }
	.menu-trigger:hover { background: #fff; }
	.menu-panel { position: absolute; top: calc(100% + .5rem); left: 0; min-width: 11rem; display: grid; gap: .15rem; padding: .45rem; border-radius: .8rem; background: rgba(255, 255, 255, .98); box-shadow: 0 14px 34px #26303630; opacity: 0; visibility: hidden; pointer-events: none; transform: translateY(-10px) scale(.97); transform-origin: top left; transition: opacity 260ms ease, transform 260ms ease, visibility 0s linear 260ms; }
	.menu-panel.open { opacity: 1; visibility: visible; pointer-events: auto; transform: translateY(0) scale(1); transition: opacity 260ms ease, transform 260ms ease, visibility 0s; }
	.menu-panel a { display: block; padding: .6rem .8rem; border-radius: .5rem; color: #344347; font-size: .88rem; font-weight: 600; text-decoration: none; }
	.menu-panel a:hover, .menu-panel a[aria-current="page"] { background: #edf0ee; }
	.activity-switch { display: flex; gap: .25rem; align-items: center; padding: .35rem; white-space: nowrap; }
	.activity-switch button, .year-list button { border: 0; border-radius: .58rem; background: transparent; padding: .55rem .8rem; color: #344347; cursor: pointer; font-weight: 600; }
	.activity-switch button.active, .year-list button.active { background: #24323b; color: white; }
	.activity-switch button:hover:not(.active), .year-list button:hover:not(.active) { background: #ecf0ef; }
	.activity-panel { position: absolute; top: 5.5rem; bottom: 1.25rem; left: max(1rem, calc((100vw - var(--page-width)) / 2 + 1rem)); width: min(23rem, 34vw); border-radius: 1rem; background: rgba(255, 255, 255, .96); box-shadow: 0 16px 50px #2630362e; overflow: hidden; }
	.panel-handle { display: none; }
	.panel-content { height: 100%; overflow: auto; padding: 1.55rem; }
	.panel-intro { display: flex; justify-content: space-between; align-items: start; gap: .6rem; }
	h1 { margin: 0; font-size: 1.5rem; letter-spacing: -.04em; }
	.panel-intro p { margin: .25rem 0 0; color: #778487; font-size: .87rem; }
	.stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: .45rem; margin-top: 1.25rem; }
	.stats div { display: grid; gap: .15rem; padding: .8rem .65rem; border: 1px solid #e5eae8; border-radius: .7rem; }
	.stats strong { font-size: 1.2rem; letter-spacing: -.03em; }
	.stats small { color: #7b898b; font-size: .72rem; }
	.filter-section { margin-top: 1.4rem; }
	h2 { margin: 0 0 .65rem; color: #839093; font-size: .78rem; font-weight: 700; }
	.year-list { display: flex; flex-wrap: wrap; gap: .35rem; }
	.year-list button { padding: .4rem .62rem; font-size: .78rem; border: 1px solid #e5eae8; }
	.heatmap-scroll { overflow-x: auto; padding-bottom: .45rem; scrollbar-width: thin; }
	.heatmap-calendar { max-width: none; }
	.heatmap-months { position: relative; height: 1.2rem; color: #839093; font-size: .66rem; }
	.heatmap-months span { position: absolute; top: 0; white-space: nowrap; }
	.heatmap-days { display: grid; grid-template-rows: repeat(7, 10px); grid-auto-flow: column; grid-auto-columns: 10px; gap: 2px; }
	.heatmap-day { width: 10px; height: 10px; border-radius: 2px; background: #e9eeeb; }
	.heatmap-day.empty { background: transparent; }
	.heatmap-day.level-1 { background: #f0d2b4; }
	.heatmap-day.level-2 { background: #edb27e; }
	.heatmap-day.level-3 { background: #dc8758; }
	.heatmap-day.level-4 { background: #b95738; }
	.activity-heading { display: flex; align-items: center; justify-content: space-between; gap: .5rem; }
	.activity-heading button { border: 0; background: transparent; color: #9c5438; font-size: .75rem; font-weight: 700; cursor: pointer; }
	.activity-items { display: grid; }
	.activity-item { width: 100%; display: flex; align-items: center; gap: .65rem; padding: .65rem .1rem; border: 0; border-top: 1px solid #e8edeb; background: transparent; text-align: left; color: inherit; cursor: pointer; }
	.activity-item:hover { background: #f4f7f5; }
	.activity-item.selected { background: #fff0e8; }
	:global(.activity-popup .maplibregl-popup-content) { border-radius: .7rem; padding: .65rem .8rem; box-shadow: 0 8px 24px #26303630; }
	:global(.selected-route-popup) { display: grid; gap: .2rem; font-size: .8rem; }
	:global(.selected-route-popup span) { color: #667579; font-size: .72rem; }
	:global(.activity-km-marker) { --km-color: #c96643; width: 0; height: 0; pointer-events: none; }
	:global(.activity-km-marker.hike) { --km-color: #388f77; }
	:global(.activity-km-marker .km-origin) { position: absolute; left: -3px; top: -3px; width: 6px; height: 6px; border-radius: 50%; background: var(--km-color); }
	:global(.activity-km-marker .km-connector) { position: absolute; left: 0; top: 0; width: var(--km-radius); height: 1px; background: var(--km-color); transform: rotate(var(--km-angle)); transform-origin: left center; }
	:global(.activity-km-marker .km-badge) { position: absolute; left: 0; top: 0; transform: translate(calc(-50% + var(--km-offset-x)), calc(-50% + var(--km-offset-y))); padding: .15rem .3rem; border: 2px solid white; border-radius: .4rem; background: var(--km-color); box-shadow: 0 2px 8px #26303630; color: white; font-size: .65rem; font-weight: 800; white-space: nowrap; }
	.item-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .81rem; font-weight: 650; }
	.empty { color: #778487; font-size: .88rem; line-height: 1.65; }
	button:focus-visible { outline: 3px solid #6553b3; outline-offset: 2px; }
	@media (max-width: 1000px) { .activity-panel, .activity-toolbar { left: 1rem; } .activity-panel { width: 20rem; } }
	@media (max-width: 800px) {
		.activity-toolbar { left: .8rem; right: .8rem; gap: .45rem; }
		.menu-trigger { padding: 0 .7rem; }
		.activity-switch { min-width: 0; }
		.activity-switch button { padding: .55rem .6rem; }
		.activity-panel { top: auto; left: 0; right: 0; bottom: 0; width: 100%; height: 41%; border-radius: 1.1rem 1.1rem 0 0; transition: height .2s ease; }
		.activity-panel.collapsed { height: 3rem; }
		.panel-handle { display: grid; place-items: center; height: 2rem; width: 100%; border: 0; background: transparent; cursor: pointer; }
		.panel-handle span { width: 2.3rem; height: .25rem; border-radius: 1rem; background: #ccd5d3; }
		.panel-content { height: calc(100% - 2rem); padding: .4rem 1rem 1.5rem; }
	}
	@media (prefers-reduced-motion: reduce) { .activity-panel, .menu-panel, .menu-panel.open { transition: none; } }
</style>
