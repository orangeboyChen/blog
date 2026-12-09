<script lang="ts">
import Icon from "@iconify/svelte";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import * as maplibregl from "maplibre-gl";
import { onMount } from "svelte";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { navBarConfig } from "../config";
import { LinkPresets } from "../constants/link-presets";
import {
	type Activity,
	type ActivityKind,
	activityLabel,
	formatActivityDate,
	loadActivities,
} from "../data/activities";
import { type LinkPreset, type NavBarLink } from "../types/config";
import { url } from "../utils/url-utils";

let mapContainer: HTMLDivElement;
let menuContainer: HTMLDivElement;
let map: MapLibreMap | undefined;
let mapReady = false;
let activities: Activity[] = [];
let demo = false;
let loaded = false;
let selectedKind: "all" | ActivityKind = "all";
let selectedYear = "all";
let panelOpen = true;
let menuOpen = false;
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
$: if (mapReady && map) renderRoutes(filtered, cities);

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
		map?.addSource("activities", {
			type: "geojson",
			data: { type: "FeatureCollection", features: [] },
		});
		map?.addLayer({
			id: "activity-routes",
			type: "line",
			source: "activities",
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
				"line-width": 4.5,
				"line-opacity": 0.88,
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
		map?.on("mouseenter", "city-dots", () => {
			if (map) map.getCanvas().style.cursor = "pointer";
		});
		map?.on("mouseleave", "city-dots", () => {
			if (map) map.getCanvas().style.cursor = "";
		});
		mapReady = true;
	});
	loadActivities().then((feed) => {
		activities = feed.activities;
		demo = feed.demo;
		loaded = true;
	});
	return () => {
		document.removeEventListener("click", closeMenuOutside);
		document.removeEventListener("keydown", closeMenuOnEscape);
		map?.remove();
	};
});

function renderRoutes(items: Activity[], cityVisits: CityVisit[]) {
	if (!map) return;
	const source = map.getSource("activities") as GeoJSONSource | undefined;
	const citySource = map.getSource("cities") as GeoJSONSource | undefined;
	if (!source || !citySource) return;
	const routes = items.filter((activity) => activity.route.length > 1);
	source.setData({
		type: "FeatureCollection",
		features: routes.map((activity) => ({
			type: "Feature" as const,
			properties: { kind: activity.kind, title: activity.title },
			geometry: { type: "LineString" as const, coordinates: activity.route },
		})),
	});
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
	fitToActivities(items, cityVisits);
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
				: { top: 150, bottom: 330, left: 35, right: 35 },
		maxZoom: 12,
		duration: 500,
	});
}

function focusCity(city: CityVisit) {
	map?.flyTo({
		center: [city.longitude, city.latitude],
		zoom: 10,
		duration: 650,
	});
}

function focusActivity(activity: Activity) {
	if (!map || activity.route.length < 2) return;
	const bounds = new maplibregl.LngLatBounds();
	for (const point of activity.route) bounds.extend(point);
	map.fitBounds(bounds, {
		padding:
			window.innerWidth > 800
				? { top: 160, bottom: 80, left: 420, right: 70 }
				: { top: 150, bottom: 330, left: 35, right: 35 },
		maxZoom: 13,
		duration: 650,
	});
}

function selectKind(kind: "all" | ActivityKind) {
	selectedKind = kind;
	selectedYear = "all";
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
				{#if demo}<span class="demo-badge">预览数据</span>{/if}
			</div>
			<div class="stats">
				<div><strong>{distance.toFixed(1)}</strong><small>公里</small></div>
				<div><strong>{filtered.length}</strong><small>次活动</small></div>
				<div><strong>{routeCount}</strong><small>条路线</small></div>
			</div>
			{#if demo}<p class="demo-description">当前路线仅展示页面效果。接入 Google Drive 后会显示真实记录。</p>{/if}
			{#if years.length > 0}
				<div class="filter-section">
					<h2>年份</h2>
					<div class="year-list">
						<button class:active={selectedYear === "all"} aria-pressed={selectedYear === "all"} onclick={() => selectedYear = "all"}>全部</button>
						{#each years as year}<button class:active={selectedYear === String(year)} aria-pressed={selectedYear === String(year)} onclick={() => selectedYear = String(year)}>{year}</button>{/each}
					</div>
				</div>
			{/if}
			<div class="filter-section">
				<h2>图例</h2>
				<div class="legend"><span class="legend-line run"></span>跑步<span class="legend-line hike"></span>徒步</div>
			</div>
			{#if cities.length > 0}
				<div class="filter-section">
					<h2>到过的城市 · {cities.length}</h2>
					<div class="city-list">
						{#each cities as city (city.name)}
							<button class="city-item" onclick={() => focusCity(city)}><span>{city.name}</span><strong>{city.count}</strong></button>
						{/each}
						</div>
				</div>
			{/if}
			<div class="filter-section activity-section">
				<div class="activity-heading"><h2>活动</h2><button onclick={() => fitToActivities(filtered)}>显示全部轨迹</button></div>
				{#if filtered.length > 0}
					<div class="activity-items">
						{#each filtered as activity (activity.id)}
							<button class="activity-item" onclick={() => focusActivity(activity)}>
								<span class:run={activity.kind === "run"} class:hike={activity.kind === "hike"} class="item-type"></span>
								<span class="item-copy"><strong>{activity.title}</strong><small>{activityLabel(activity.kind)} · {formatActivityDate(activity.date)}</small></span>
								<span class="item-distance">{activity.distanceKm.toFixed(1)} km</span>
							</button>
						{/each}
					</div>
				{:else if loaded}
					<p class="empty">{activities.length ? "这个筛选下没有轨迹。" : "轨迹数据尚未接入。完成 Google Drive 设置后，每天会自动更新。"}</p>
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
	.demo-badge { white-space: nowrap; background: #f7ebd9; color: #815f2c; border-radius: .45rem; padding: .25rem .5rem; font-size: .7rem; font-weight: 700; }
	.stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: .45rem; margin-top: 1.25rem; }
	.stats div { display: grid; gap: .15rem; padding: .8rem .65rem; border: 1px solid #e5eae8; border-radius: .7rem; }
	.stats strong { font-size: 1.2rem; letter-spacing: -.03em; }
	.stats small { color: #7b898b; font-size: .72rem; }
	.demo-description { font-size: .75rem; line-height: 1.5; padding: .65rem; border-radius: .6rem; background: #faf4eb; color: #78674f; }
	.filter-section { margin-top: 1.4rem; }
	h2 { margin: 0 0 .65rem; color: #839093; font-size: .78rem; font-weight: 700; }
	.year-list { display: flex; flex-wrap: wrap; gap: .35rem; }
	.year-list button { padding: .4rem .62rem; font-size: .78rem; border: 1px solid #e5eae8; }
	.legend { display: flex; align-items: center; gap: .45rem; font-size: .82rem; }
	.legend-line { display: inline-block; width: 1rem; height: .22rem; border-radius: .2rem; }
	.legend-line.run { background: #cb7454; }
	.legend-line.hike { margin-left: .7rem; background: #4c9880; }
	.city-list { display: flex; flex-wrap: wrap; gap: .4rem; }
	.city-item { display: inline-flex; align-items: center; gap: .5rem; padding: .38rem .55rem; border: 1px solid #e5eae8; border-radius: .55rem; background: #fff; color: #344347; cursor: pointer; }
	.city-item strong { display: grid; place-items: center; min-width: 1.2rem; height: 1.2rem; border-radius: 50%; background: #f1d7c9; color: #9c5438; font-size: .7rem; }
	.activity-heading { display: flex; align-items: center; justify-content: space-between; gap: .5rem; }
	.activity-heading button { border: 0; background: transparent; color: #9c5438; font-size: .75rem; font-weight: 700; cursor: pointer; }
	.activity-items { display: grid; }
	.activity-item { width: 100%; display: flex; align-items: center; gap: .65rem; padding: .75rem .1rem; border: 0; border-top: 1px solid #e8edeb; background: transparent; text-align: left; color: inherit; cursor: pointer; }
	.activity-item:hover { background: #f4f7f5; }
	.item-type { flex: none; width: .5rem; height: .5rem; border-radius: 50%; }
	.item-type.run { background: #cb7454; }
	.item-type.hike { background: #4c9880; }
	.item-copy { display: grid; min-width: 0; gap: .2rem; flex: 1; }
	.item-copy strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .84rem; }
	.item-copy small { color: #8a9698; font-size: .7rem; }
	.item-distance { white-space: nowrap; font-size: .75rem; font-weight: 700; }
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
