<script lang="ts">
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import * as maplibregl from "maplibre-gl";
import { onMount } from "svelte";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import {
	type Activity,
	type ActivityKind,
	activityLabel,
	formatActivityDate,
	loadActivities,
} from "../data/activities";

let mapContainer: HTMLDivElement;
let map: MapLibreMap | undefined;
let mapReady = false;
let activities: Activity[] = [];
let demo = false;
let loaded = false;
let selectedKind: "all" | ActivityKind = "all";
let selectedYear = "all";
let panelOpen = true;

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
$: if (mapReady && map) renderRoutes(filtered);

onMount(() => {
	maplibregl.setWorkerUrl(workerUrl);
	map = new maplibregl.Map({
		container: mapContainer,
		style: "https://tiles.openfreemap.org/styles/liberty",
		center: [113.95, 22.55],
		zoom: 9,
		attributionControl: true,
	});
	map.addControl(
		new maplibregl.NavigationControl({ showCompass: false }),
		"top-right",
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
		mapReady = true;
	});
	loadActivities().then((feed) => {
		activities = feed.activities;
		demo = feed.demo;
		loaded = true;
	});
	return () => map?.remove();
});

function renderRoutes(items: Activity[]) {
	if (!map) return;
	const source = map.getSource("activities") as GeoJSONSource | undefined;
	if (!source) return;
	const routes = items.filter((activity) => activity.route.length > 1);
	source.setData({
		type: "FeatureCollection",
		features: routes.map((activity) => ({
			type: "Feature" as const,
			properties: { kind: activity.kind, title: activity.title },
			geometry: { type: "LineString" as const, coordinates: activity.route },
		})),
	});
	if (routes.length > 0) {
		const bounds = new maplibregl.LngLatBounds();
		for (const activity of routes) {
			for (const point of activity.route) bounds.extend(point);
		}
		map.fitBounds(bounds, {
			padding:
				window.innerWidth > 800
					? { top: 90, bottom: 80, left: 70, right: 420 }
					: { top: 60, bottom: 330, left: 35, right: 35 },
			maxZoom: 12,
			duration: 500,
		});
	}
}

function focusActivity(activity: Activity) {
	if (!map || activity.route.length < 2) return;
	const bounds = new maplibregl.LngLatBounds();
	for (const point of activity.route) bounds.extend(point);
	map.fitBounds(bounds, { padding: 80, maxZoom: 13, duration: 650 });
}

function selectKind(kind: "all" | ActivityKind) {
	selectedKind = kind;
	selectedYear = "all";
}
</script>

<div class="activity-stage">
	<div bind:this={mapContainer} class="activity-map" aria-label="跑步和徒步轨迹地图"></div>
	<div class="map-heading">
		<span class="heading-dot"></span>
		<div><strong>我的轨迹</strong><small>跑步与徒步，沿途记录</small></div>
	</div>
	<div class="activity-switch" role="group" aria-label="筛选活动类型">
		<button class:active={selectedKind === "all"} aria-pressed={selectedKind === "all"} onclick={() => selectKind("all")}>全部</button>
		<button class:active={selectedKind === "run"} aria-pressed={selectedKind === "run"} onclick={() => selectKind("run")}>跑步</button>
		<button class:active={selectedKind === "hike"} aria-pressed={selectedKind === "hike"} onclick={() => selectKind("hike")}>徒步</button>
		<span class="future-kind" title="飞行记录将在确定数据来源后接入">飞行 · 待接入</span>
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
			<div class="filter-section activity-section">
				<h2>活动</h2>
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
	.activity-stage { position: relative; width: 100%; height: max(42rem, calc(100svh - 4.5rem)); overflow: hidden; background: #e7ebe9; color: #1f2b31; }
	.activity-map { position: absolute; inset: 0; }
	.map-heading { position: absolute; top: 1.25rem; left: max(1.25rem, calc((100vw - 82rem) / 2)); display: flex; gap: .75rem; align-items: center; padding: .72rem 1rem; border-radius: .9rem; background: rgba(255, 255, 255, .94); box-shadow: 0 8px 30px #26303620; }
	.heading-dot { width: .75rem; height: .75rem; border-radius: 50%; background: #cb7454; box-shadow: 0 0 0 .25rem #cb74542b; }
	.map-heading div { display: grid; gap: .05rem; }
	.map-heading strong { font-size: .92rem; }
	.map-heading small { font-size: .72rem; color: #68777b; }
	.activity-switch { position: absolute; top: 1.25rem; left: 50%; transform: translateX(-50%); display: flex; gap: .35rem; align-items: center; padding: .4rem; border-radius: .85rem; background: rgba(255, 255, 255, .96); box-shadow: 0 8px 30px #26303620; white-space: nowrap; }
	.activity-switch button, .year-list button { border: 0; border-radius: .58rem; background: transparent; padding: .55rem .8rem; color: #344347; cursor: pointer; font-weight: 600; }
	.activity-switch button.active, .year-list button.active { background: #24323b; color: white; }
	.activity-switch button:hover:not(.active), .year-list button:hover:not(.active) { background: #ecf0ef; }
	.future-kind { padding: .55rem .7rem; font-size: .78rem; color: #8a999c; }
	.activity-panel { position: absolute; top: 1.25rem; bottom: 1.25rem; right: max(1.25rem, calc((100vw - 82rem) / 2)); width: min(23rem, 34vw); border-radius: 1rem; background: rgba(255, 255, 255, .96); box-shadow: 0 16px 50px #2630362e; overflow: hidden; }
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
	@media (max-width: 1000px) { .map-heading { left: 1rem; } .activity-panel { right: 1rem; width: 20rem; } .activity-switch { left: 45%; } }
	@media (max-width: 800px) {
		.activity-stage { height: max(43rem, calc(100svh - 4.5rem)); }
		.map-heading { top: .8rem; left: .8rem; }
		.activity-switch { top: 4.5rem; left: .8rem; transform: none; max-width: calc(100vw - 1.6rem); overflow-x: auto; }
		.activity-panel { top: auto; right: 0; bottom: 0; width: 100%; height: 41%; border-radius: 1.1rem 1.1rem 0 0; transition: height .2s ease; }
		.activity-panel.collapsed { height: 3rem; }
		.panel-handle { display: grid; place-items: center; height: 2rem; width: 100%; border: 0; background: transparent; cursor: pointer; }
		.panel-handle span { width: 2.3rem; height: .25rem; border-radius: 1rem; background: #ccd5d3; }
		.panel-content { height: calc(100% - 2rem); padding: .4rem 1rem 1.5rem; }
	}
	@media (prefers-reduced-motion: reduce) { .activity-panel { transition: none; } }
</style>
