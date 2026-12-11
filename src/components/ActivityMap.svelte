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
	isTrackKind,
	loadActivities,
} from "../data/activities";
import { type LinkPreset, type NavBarLink } from "../types/config";
import { createActivityHeatmap } from "../utils/activity-heatmap";
import { isLoopRoute, matchKnownRoutePlace } from "../utils/activity-route";
import {
	highlightVisitedRegions,
	type MapPoint,
	type RegionCollection,
} from "../utils/region-highlights";
import { url } from "../utils/url-utils";
import ActivityGoalCards from "./ActivityGoalCards.svelte";
import MobileSheetControls, {
	type SheetMode,
	type SheetTab,
} from "./MobileSheetControls.svelte";
import RouteThumbnail from "./RouteThumbnail.svelte";

let mapContainer: HTMLDivElement;
let menuContainer: HTMLDivElement;
let activityPanel: HTMLElement;
let map: MapLibreMap | undefined;
let mapReady = false;
let activities: Activity[] = [];
let loaded = false;
type ActivityTab = "all" | "run" | "hike" | "walk" | "other";
let selectedKind: ActivityTab = "all";
let selectedYear = "all";
let selectedDay: string | null = null;
let mobileSheetMode: SheetMode = "short";
let mobileSheetTab: SheetTab = "goals";
let sheetDragHeight: number | null = null;
let sheetDragging = false;
let sheetSettleFrame: number | undefined;
let sheetFinishFrame: number | undefined;
let sheetTouchStartY: number | null = null;
let sheetScrollStartTop = 0;
let menuOpen = false;
let boundaries: RegionCollection | null = null;
let selectedActivityId: string | null = null;
let pendingActivity: Activity | undefined;
let animationFrame: number | undefined;
let selectionPopup: maplibregl.Popup | undefined;
let kilometerMarkers: maplibregl.Marker[] = [];
let endpointMarkers: maplibregl.Marker[] = [];
const navLinks: NavBarLink[] = navBarConfig.links.map((item) =>
	typeof item === "number" ? LinkPresets[item as LinkPreset] : item,
);
const shanghaiDateFormat = new Intl.DateTimeFormat("en-US", {
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
	timeZone: "Asia/Shanghai",
});

function shanghaiDay(value: string | Date): string {
	const parts = shanghaiDateFormat.formatToParts(new Date(value));
	const year = parts.find((part) => part.type === "year")?.value;
	const month = parts.find((part) => part.type === "month")?.value;
	const day = parts.find((part) => part.type === "day")?.value;
	return `${year}-${month}-${day}`;
}

const today = shanghaiDay(new Date());
const currentYear = today.slice(0, 4);

function formatTotalTime(minutes: number): string {
	const rounded = Math.round(minutes);
	const hours = Math.floor(rounded / 60);
	return hours ? `${hours} 小时 ${rounded % 60} 分` : `${rounded} 分钟`;
}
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
		activities.map((activity) =>
			Number(shanghaiDay(activity.date).slice(0, 4)),
		),
	),
]
	.filter(Number.isFinite)
	.sort((a, b) => b - a);
$: selectedActivities = activities.filter(
	(activity) =>
		(selectedKind === "all" ||
			(selectedKind === "other"
				? !isTrackKind(activity.kind)
				: activity.kind === selectedKind)) &&
		(selectedYear === "all" ||
			shanghaiDay(activity.date).slice(0, 4) === selectedYear),
);
$: filtered = selectedActivities.filter(
	(activity) =>
		isTrackKind(activity.kind) &&
		(selectedDay === null || shanghaiDay(activity.date) === selectedDay),
);
$: otherActivities = selectedActivities.filter(
	(activity) =>
		!isTrackKind(activity.kind) &&
		(selectedDay === null || shanghaiDay(activity.date) === selectedDay),
);
$: distance = selectedActivities.reduce(
	(sum, activity) => sum + activity.distanceKm,
	0,
);
$: durationMinutes = selectedActivities.reduce(
	(sum, activity) => sum + activity.durationMinutes,
	0,
);
$: cities = collectCities(filtered);
$: namedRoutes = activities.flatMap((activity) =>
	isTrackKind(activity.kind) &&
	activity.place?.trim() &&
	activity.route.length >= 2
		? [{ route: activity.route, place: activity.place.trim() }]
		: [],
);
$: activityPlaces = new Map<string, string>(
	activities.flatMap((activity) => {
		const place =
			activity.place?.trim() ||
			matchKnownRoutePlace(activity.route, namedRoutes);
		return place ? [[activity.id, place]] : [];
	}),
);

function activityName(activity: Activity, place: string | undefined): string {
	const name =
		place ??
		activity.city?.name ??
		(activity.route.length >= 2 ? "户外路线" : "未记录地点");
	const loop =
		place &&
		isLoopRoute(activity.route, activity.distanceKm) &&
		!place.endsWith("环线")
			? "环线"
			: "";
	return `${name}${loop}${activityLabel(activity.kind)}`;
}

$: activityNames = new Map(
	activities.map((activity) => [
		activity.id,
		activityName(activity, activityPlaces.get(activity.id)),
	]),
);
$: focusedActivity = activities.find(
	(activity) => activity.id === selectedActivityId,
);

function formatCardDate(date: string): string {
	const day = shanghaiDay(date);
	return day.startsWith(currentYear) ? day.slice(5) : day;
}

function formatPace(activity: Activity): string {
	if (activity.distanceKm <= 0 || activity.durationMinutes <= 0) return "—";
	const seconds = Math.round(
		(activity.durationMinutes * 60) / activity.distanceKm,
	);
	return `${Math.floor(seconds / 60)}'${String(seconds % 60).padStart(2, "0")}''`;
}
$: heatmapYear = selectedYear === "all" ? years[0] : Number(selectedYear);
$: heatmap = Number.isFinite(heatmapYear)
	? createActivityHeatmap(selectedActivities, heatmapYear)
	: null;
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
		attributionControl: false,
	});
	map.addControl(
		new maplibregl.AttributionControl({ compact: window.innerWidth <= 800 }),
		"bottom-right",
	);
	if (window.innerWidth <= 800)
		map.once("idle", () => {
			mapContainer
				.querySelector("details.maplibregl-ctrl-attrib")
				?.removeAttribute("open");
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
				"line-color": [
					"match",
					["get", "kind"],
					"run",
					"#c96643",
					"hike",
					"#388f77",
					"#8069c2",
				],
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
		if (pendingActivity) {
			const activity = pendingActivity;
			pendingActivity = undefined;
			focusActivity(activity);
		}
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
	});
	return () => {
		if (sheetSettleFrame !== undefined) cancelAnimationFrame(sheetSettleFrame);
		if (sheetFinishFrame !== undefined) cancelAnimationFrame(sheetFinishFrame);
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
	regionSource.setData(
		selected ? { type: "FeatureCollection", features: [] } : visitedRegions,
	);
	citySource.setData({
		type: "FeatureCollection",
		features: (selected ? [] : cityVisits).map((city) => ({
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
	for (const marker of endpointMarkers) marker.remove();
	endpointMarkers = [];
	if (map?.getLayer("selected-route-line"))
		map.setPaintProperty("selected-route-line", "line-gradient", null);
	for (const id of ["selected-route", "selected-marker"]) {
		const source = map?.getSource(id) as GeoJSONSource | undefined;
		source?.setData({ type: "FeatureCollection", features: [] });
	}
}

function clearSelection() {
	pendingActivity = undefined;
	selectedActivityId = null;
	if (mobileSheetMode === "focused") mobileSheetMode = "short";
	stopAnimation();
	renderRoutes(filtered, cities);
}

const weatherIconPaths = {
	temperature:
		"M14 11q-.425 0-.712-.288T13 10t.288-.712T14 9h3q.425 0 .713.288T18 10t-.288.713T17 11zm0-4q-.425 0-.712-.288T13 6t.288-.712T14 5h6q.425 0 .713.288T21 6t-.288.713T20 7zM4.463 19.538Q3 18.075 3 16q0-1.2.525-2.238T5 12V6q0-1.25.875-2.125T8 3t2.125.875T11 6v6q.95.725 1.475 1.763T13 16q0 2.075-1.463 3.538T8 21t-3.537-1.463M5 16h6q0-.725-.312-1.35T9.8 13.6L9 13V6q0-.425-.288-.712T8 5t-.712.288T7 6v7l-.8.6q-.575.425-.888 1.05T5 16",
	humidity:
		"M6.288 19.65Q4 17.3 4 13.8q0-1.55.7-3.1t1.75-2.975T8.725 5.05T11 2.875q.2-.2.463-.287T12 2.5t.538.088t.462.287q1.05.925 2.275 2.175t2.275 2.675T19.3 10.7t.7 3.1q0 3.5-2.287 5.85T12 22t-5.712-2.35m9.275-2.087Q16 17.125 16 16.5t-.437-1.062T14.5 15t-1.062.438T13 16.5t.438 1.063T14.5 18t1.063-.437M9.45 17.55q.4 0 .7-.3l5.1-5.1q.3-.3.3-.7t-.3-.7t-.712-.3t-.713.3L8.75 15.825q-.3.3-.3.713t.3.712t.7.3m1.113-4.988Q11 12.126 11 11.5t-.437-1.062T9.5 10t-1.062.438T8 11.5t.438 1.063T9.5 13t1.063-.437",
};

function weatherPiece(kind: keyof typeof weatherIconPaths, value: string) {
	const piece = document.createElement("span");
	piece.className = "popup-weather-piece";
	const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	icon.setAttribute("viewBox", "0 0 24 24");
	icon.setAttribute("width", "15");
	icon.setAttribute("height", "15");
	icon.setAttribute("aria-hidden", "true");
	const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
	path.setAttribute("fill", "currentColor");
	path.setAttribute("d", weatherIconPaths[kind]);
	icon.append(path);
	piece.append(icon, document.createTextNode(value));
	return piece;
}

function showSelectionPopup(activity: Activity) {
	if (!map || map.getZoom() < 7) return;
	const content = document.createElement("div");
	content.className = "selected-route-popup";
	const title = document.createElement("strong");
	title.textContent = activityNames.get(activity.id) ?? activity.title;
	const details = document.createElement("span");
	details.textContent = `${activity.distanceKm.toFixed(1)} km · ${activity.durationMinutes} 分钟`;
	content.append(title, details);
	if (
		activity.temperatureCelsius !== undefined ||
		activity.humidityPercent !== undefined ||
		activity.airQualityIndex !== undefined
	) {
		const weather = document.createElement("span");
		weather.className = "popup-weather";
		if (activity.temperatureCelsius !== undefined)
			weather.append(
				weatherPiece("temperature", `${activity.temperatureCelsius}°C`),
			);
		if (activity.humidityPercent !== undefined)
			weather.append(weatherPiece("humidity", `${activity.humidityPercent}%`));
		if (activity.airQualityIndex !== undefined) {
			const aqi = document.createElement("span");
			aqi.className = "popup-weather-piece";
			aqi.textContent = `AQI ${activity.airQualityIndex}`;
			weather.append(aqi);
		}
		content.append(weather);
	}
	const point = activity.route[Math.floor(activity.route.length / 2)];
	const projected = map.project(point);
	const cardEdge =
		window.innerWidth > 800
			? activityPanel.getBoundingClientRect().right + 16
			: 16;
	const roomLeft = projected.x - cardEdge;
	const roomRight = map.getContainer().clientWidth - projected.x - 16;
	const anchor =
		roomLeft >= 100 && roomRight >= 100
			? "bottom"
			: roomRight > roomLeft
				? "left"
				: "right";
	selectionPopup = new maplibregl.Popup({
		closeButton: false,
		offset: 12,
		anchor,
		maxWidth: "180px",
		className: "activity-popup",
	})
		.setLngLat(point)
		.setDOMContent(content)
		.addTo(map);
}

function showEndpointMarker(
	point: [number, number],
	label: "起" | "终",
	offset: [number, number] = [0, 0],
) {
	if (!map) return;
	const element = document.createElement("div");
	element.className = `activity-endpoint-marker ${label === "起" ? "start" : "finish"}`;
	element.textContent = label;
	element.setAttribute("aria-label", label === "起" ? "轨迹起点" : "轨迹终点");
	endpointMarkers.push(
		new maplibregl.Marker({ element, anchor: "center", offset })
			.setLngLat(point)
			.addTo(map),
	);
}

function showKilometerMarker(
	kilometer: number,
	point: [number, number],
	kind: ActivityKind,
) {
	if (!map) return;
	const element = document.createElement("div");
	element.className = `activity-km-marker ${kind}`;
	element.textContent = String(kilometer);
	element.setAttribute("aria-label", `第 ${kilometer} 公里`);
	element.style.display = map.getZoom() >= 7 ? "" : "none";
	kilometerMarkers.push(
		new maplibregl.Marker({ element, anchor: "center" })
			.setLngLat(point)
			.addTo(map),
	);
}

function animateActivity(activity: Activity) {
	const line = map?.getSource("selected-route") as GeoJSONSource | undefined;
	const marker = map?.getSource("selected-marker") as GeoJSONSource | undefined;
	if (!line || !marker || activity.route.length < 2) return;
	const route = activity.route;
	const loopRoute = isLoopRoute(route, activity.distanceKm);
	const duration = activity.distanceKm * 650;
	const color =
		activity.kind === "run"
			? "#c96643"
			: activity.kind === "hike"
				? "#388f77"
				: "#8069c2";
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
	showEndpointMarker(route[0], "起", loopRoute ? [-12, 0] : [0, 0]);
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
				activity.kind,
			);
			nextKilometer++;
		}
		if (progress === 1 && endpointMarkers.length === 1)
			showEndpointMarker(
				route.at(-1) ?? route[0],
				"终",
				loopRoute ? [12, 0] : [0, 0],
			);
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
		padding: mapPadding(),
		maxZoom: items.length === 1 ? 15 : 12,
		duration: 500,
	});
}

function mapPadding() {
	if (window.innerWidth <= 800)
		return {
			top: 78,
			bottom:
				mobileSheetMode === "focused"
					? 130
					: mobileSheetMode === "short" && mobileSheetTab === "goals"
						? selectedKind === "run"
							? 300
							: 215
						: mobileSheetMode === "short"
							? Math.min(350, window.innerHeight - 96) + 14
							: Math.round(window.innerHeight * 0.8) + 14,
			left: 28,
			right: 28,
		};
	return {
		top: 160,
		bottom: 80,
		left: Math.round(activityPanel.getBoundingClientRect().right + 24),
		right: 70,
	};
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
	if (!mapReady) {
		pendingActivity = activity;
		return;
	}
	stopAnimation();
	selectedActivityId = activity.id;
	if (window.innerWidth <= 800) mobileSheetMode = "focused";
	renderRoutes(filtered, cities);
	const bounds = new maplibregl.LngLatBounds();
	for (const point of activity.route) bounds.extend(point);
	map.fitBounds(bounds, {
		padding: mapPadding(),
		maxZoom: 16,
		duration: 850,
	});
	animateActivity(activity);
}

function selectKind(kind: ActivityTab) {
	clearSelection();
	selectedKind = kind;
	selectedYear = "all";
	selectedDay = null;
	mobileSheetTab = kind === "all" || kind === "run" ? "goals" : "activities";
	mobileSheetMode = "short";
}

function selectYear(year: string) {
	clearSelection();
	selectedYear = year;
	selectedDay = null;
}

function selectHeatmapDay(day: string) {
	clearSelection();
	selectedDay = selectedDay === day ? null : day;
}

function showAllActivities() {
	clearSelection();
	selectedDay = null;
}

function returnToMobileActivities() {
	clearSelection();
	mobileSheetMode = "short";
	mobileSheetTab = "activities";
	fitToActivities(filtered, cities);
}

function onSheetTouchStart(event: TouchEvent) {
	if (
		window.innerWidth > 800 ||
		mobileSheetTab !== "activities" ||
		mobileSheetMode !== "short" ||
		event.touches.length !== 1 ||
		(event.target instanceof Element && event.target.closest(".sheet-grabber"))
	)
		return;
	sheetTouchStartY = event.touches[0]?.clientY ?? null;
	sheetScrollStartTop =
		activityPanel.querySelector(".activity-items")?.scrollTop ?? 0;
}

function onSheetTouchEnd(event: TouchEvent) {
	if (sheetTouchStartY === null) return;
	const upwardDistance =
		sheetTouchStartY - (event.changedTouches[0]?.clientY ?? sheetTouchStartY);
	sheetTouchStartY = null;
	if (upwardDistance > 36 && mobileSheetMode === "short") {
		mobileSheetMode = "expanded";
		if (sheetScrollStartTop === 0) {
			const list = activityPanel.querySelector(".activity-items");
			if (list) list.scrollTop = 0;
		}
	}
}

function onSheetWheel(event: WheelEvent) {
	if (
		window.innerWidth <= 800 &&
		mobileSheetTab === "activities" &&
		mobileSheetMode === "short" &&
		event.deltaY > 0
	) {
		event.preventDefault();
		mobileSheetMode = "expanded";
	}
}

function changeMobileSheetTab(tab: SheetTab) {
	mobileSheetTab = tab;
	if (tab === "goals") mobileSheetMode = "short";
}

function changeMobileSheetMode(mode: SheetMode) {
	if (mobileSheetTab === "goals" && mode === "expanded") return;
	mobileSheetMode = mode;
}

function updateSheetDragHeight(height: number) {
	if (sheetSettleFrame !== undefined) cancelAnimationFrame(sheetSettleFrame);
	if (sheetFinishFrame !== undefined) cancelAnimationFrame(sheetFinishFrame);
	sheetSettleFrame = undefined;
	sheetFinishFrame = undefined;
	sheetDragging = true;
	sheetDragHeight = height;
}

function finishSheetDrag(mode: SheetMode | null) {
	if (sheetDragHeight === null) {
		if (mode) changeMobileSheetMode(mode);
		return;
	}
	sheetDragging = false;
	sheetSettleFrame = requestAnimationFrame(() => {
		sheetSettleFrame = undefined;
		sheetFinishFrame = requestAnimationFrame(() => {
			sheetFinishFrame = undefined;
			sheetDragHeight = null;
			if (mode) changeMobileSheetMode(mode);
		});
	});
}
</script>

<div class={`activity-stage kind-${selectedKind}`} class:sheet-focused={mobileSheetMode === "focused"} class:sheet-expanded={mobileSheetMode === "expanded"} class:sheet-goals={mobileSheetTab === "goals"}>
	<div bind:this={mapContainer} class="activity-map" aria-label="跑步、徒步和户外步行轨迹地图"></div>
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
			<button class:active={selectedKind === "walk"} aria-pressed={selectedKind === "walk"} onclick={() => selectKind("walk")}>户外步行</button>
			<button class:active={selectedKind === "other"} aria-pressed={selectedKind === "other"} onclick={() => selectKind("other")}>其他运动</button>
		</div>
	</div>

	{#snippet activityRow(activity: Activity)}
		<button class:selected={selectedActivityId === activity.id} class="activity-item" aria-label={`${activityNames.get(activity.id) ?? activity.title}，${formatCardDate(activity.date)}，${activityLabel(activity.kind)} ${activity.distanceKm.toFixed(1)} 公里，配速 ${formatPace(activity)}`} aria-pressed={selectedActivityId === activity.id} onclick={() => focusActivity(activity)}>
			<RouteThumbnail id={activity.id} route={activity.route} kind={activity.kind} />
			<span class="activity-copy">
				<strong class="item-title">{activityNames.get(activity.id) ?? activity.title}</strong>
				<span class="activity-meta">
					<span class="meta-piece"><Icon icon="material-symbols:schedule-rounded" width="15" height="15" /><span>{formatCardDate(activity.date)}</span></span>
					<span class="meta-piece"><Icon icon={activity.kind === "run" ? "material-symbols:directions-run-rounded" : activity.kind === "hike" ? "material-symbols:hiking-rounded" : "material-symbols:directions-walk-rounded"} width="15" height="15" /><span>{activity.distanceKm.toFixed(1)} 公里</span></span>
					<span class="meta-piece"><Icon icon="material-symbols:speed-rounded" width="15" height="15" /><span>{formatPace(activity)}</span></span>
				</span>
			</span>
		</button>
	{/snippet}
	{#snippet otherActivityRow(activity: Activity)}
		<div class="activity-item other-item">
			<span class="other-symbol"><Icon icon={activity.kind === "volleyball" ? "material-symbols:sports-volleyball-rounded" : activity.kind === "swim" ? "material-symbols:pool-rounded" : activity.kind === "strength" ? "material-symbols:fitness-center-rounded" : activity.kind === "yoga" ? "material-symbols:self-improvement-rounded" : activity.kind === "elliptical" ? "material-symbols:exercise-rounded" : "material-symbols:stairs-rounded"} width="23" height="23" /></span>
			<span class="activity-copy"><strong class="item-title">{activityLabel(activity.kind)}</strong><span class="activity-meta"><span class="meta-piece"><Icon icon="material-symbols:schedule-rounded" width="15" height="15" /><span>{formatCardDate(activity.date)}</span></span><span class="meta-piece"><Icon icon="material-symbols:timer-rounded" width="15" height="15" /><span>{activity.durationMinutes} 分钟</span></span>{#if activity.distanceKm > 0}<span class="meta-piece"><Icon icon="material-symbols:straighten-rounded" width="15" height="15" /><span>{activity.distanceKm.toFixed(1)} 公里</span></span>{/if}</span></span>
		</div>
	{/snippet}

	<aside bind:this={activityPanel} class:sheet-expanded={mobileSheetMode === "expanded"} class:sheet-focused={mobileSheetMode === "focused"} class:sheet-goals={mobileSheetTab === "goals"} class:sheet-day-filtered={selectedDay !== null} class:sheet-dragging={sheetDragging} class="activity-panel" aria-label="轨迹详情" style:height={sheetDragHeight === null ? undefined : `${sheetDragHeight}px`} ontouchstart={onSheetTouchStart} ontouchend={onSheetTouchEnd} onwheel={onSheetWheel}>
		<div class="mobile-sheet-top"><MobileSheetControls mode={mobileSheetMode} activeTab={mobileSheetTab} showGoals={selectedKind === "all" || selectedKind === "run"} goalLabel={selectedKind === "run" ? "跑量" : "目标"} onModeChange={changeMobileSheetMode} onTabChange={changeMobileSheetTab} onReturn={returnToMobileActivities} onDragHeight={updateSheetDragHeight} onDragEnd={finishSheetDrag} /></div>
		{#if focusedActivity}<div class="focused-activity">{@render activityRow(focusedActivity)}</div>{/if}
		{#if selectedKind === "all" || selectedKind === "run"}<div class:mobile-hidden={mobileSheetTab !== "goals" || mobileSheetMode === "focused"}><ActivityGoalCards activities={activities} kind={selectedKind} /></div>{/if}
		<section class="activity-card" class:mobile-hidden={mobileSheetTab !== "activities" || mobileSheetMode === "focused"} class:day-filtered={selectedDay !== null} aria-label="沿途记录">
			<div class="panel-intro"><h1>活动</h1></div>
			<div class="heatmap-section">
				<div class="heatmap-heading">
					<h2>活动热力图</h2>
					{#if years.length > 0}<div class="year-selector" role="group" aria-label="筛选年份"><button class:active={selectedYear === "all"} aria-pressed={selectedYear === "all"} onclick={() => selectYear("all")}>全部</button><div class="year-scroll">{#each years as year}<button class:active={selectedYear === String(year)} aria-pressed={selectedYear === String(year)} onclick={() => selectYear(String(year))}>{year}</button>{/each}</div></div>{/if}
				</div>
				{#if heatmap}
					<div class="heatmap-scroll" aria-label={`${heatmapYear}年活动热力图`}>
						<div class="heatmap-calendar">
							<div class="heatmap-months" aria-hidden="true">
								{#each heatmap.months as month}<span style={`left: ${(month.week / heatmap.weekCount) * 100}%`}>{month.label}</span>{/each}
							</div>
							<div class="heatmap-days" aria-hidden="true">
								{#each heatmap.days as day}
									{#if day && day.count > 0}<button class={`heatmap-day level-${day.level}`} class:selected={selectedDay === day.date} title={`${day.date} · ${day.count} 次 · ${day.distanceKm.toFixed(1)} km`} aria-label={`${day.date}，${day.count} 次活动`} aria-pressed={selectedDay === day.date} onclick={() => selectHeatmapDay(day.date)}></button>
									{:else if day}<span class={`heatmap-day level-${day.level}`}></span>
									{:else}<span class="heatmap-day empty"></span>{/if}
								{/each}
							</div>
						</div>
					</div>
				{/if}
				<div class="heatmap-summary" aria-label="活动统计">
					<div><Icon icon="material-symbols:fitness-center-rounded" width="19" height="19" /><span><small>总运动次数</small><strong>{selectedActivities.length} 次</strong></span></div>
					<div><Icon icon="material-symbols:schedule-rounded" width="19" height="19" /><span><small>总时间</small><strong>{formatTotalTime(durationMinutes)}</strong></span></div>
					<div><Icon icon="material-symbols:route-rounded" width="19" height="19" /><span><small>总距离</small><strong>{distance.toFixed(1)} 公里</strong></span></div>
				</div>
			</div>
			<div class="activity-section">
				<div class="activity-heading"><h2>{selectedKind === "other" ? "其他运动" : "活动轨迹"}{selectedDay ? ` · ${selectedDay}` : ""}</h2><button onclick={showAllActivities}>{selectedDay ? "显示全部日期" : selectedKind === "other" ? "显示全部活动" : "显示全部轨迹"}</button></div>
				{#if selectedKind === "other" && otherActivities.length > 0}
					<div class="activity-items">
						{#each otherActivities as activity (activity.id)}
							{@render otherActivityRow(activity)}
						{/each}
					</div>
				{:else if filtered.length > 0}
					<div class="activity-items">
						{#each filtered as activity (activity.id)}
							{@render activityRow(activity)}
						{/each}
					</div>
				{:else if loaded}
					<p class="empty">{activities.length ? "这个筛选下没有活动。" : "活动数据尚未接入。"}</p>
				{/if}
			</div>
		</section>
	</aside>
</div>

<style>
	.activity-stage { position: relative; width: 100%; height: 100svh; overflow: hidden; background: #f2f2ef; color: #1f2b31; }
	.activity-stage.kind-run { --heat-1: #f0d2b4; --heat-2: #edb27e; --heat-3: #dc8758; --heat-4: #b95738; }
	.activity-stage.kind-hike { --heat-1: #cbe9dc; --heat-2: #91cbb4; --heat-3: #5da88d; --heat-4: #2d8068; }
	.activity-stage.kind-walk { --heat-1: #ddd6ee; --heat-2: #bdb0dc; --heat-3: #9985c6; --heat-4: #735ca7; }
	.activity-stage.kind-other { --heat-1: #cfdeec; --heat-2: #9ebfdc; --heat-3: #6a9dc5; --heat-4: #3d759f; }
	.mobile-sheet-top, .focused-activity { display: none; }
	.activity-map { position: absolute; inset: 0; }
	.activity-toolbar { position: absolute; z-index: 20; top: 1rem; left: 1rem; display: flex; align-items: start; gap: .75rem; }
	.activity-menu { position: relative; }
	.menu-trigger, .activity-switch { min-height: 3.5rem; border-radius: .9rem; background: rgba(255, 255, 255, .96); box-shadow: 0 8px 30px #26303620; }
	.menu-trigger { display: flex; align-items: center; gap: .55rem; padding: 0 1.05rem; border: 0; color: #263238; font-size: 1rem; font-weight: 700; cursor: pointer; white-space: nowrap; }
	.menu-trigger:hover { background: #fff; }
	.menu-panel { position: absolute; top: calc(100% + .5rem); left: 0; min-width: 11rem; display: grid; gap: .15rem; padding: .45rem; border-radius: .8rem; background: rgba(255, 255, 255, .98); box-shadow: 0 14px 34px #26303630; opacity: 0; visibility: hidden; pointer-events: none; transform: translateY(-10px) scale(.97); transform-origin: top left; transition: opacity 260ms ease, transform 260ms ease, visibility 0s linear 260ms; }
	.menu-panel.open { opacity: 1; visibility: visible; pointer-events: auto; transform: translateY(0) scale(1); transition: opacity 260ms ease, transform 260ms ease, visibility 0s; }
	.menu-panel a { display: block; padding: .6rem .8rem; border-radius: .5rem; color: #344347; font-size: .88rem; font-weight: 600; text-decoration: none; }
	.menu-panel a:hover, .menu-panel a[aria-current="page"] { background: #edf0ee; }
	.activity-switch { display: flex; gap: .25rem; align-items: center; padding: .35rem; white-space: nowrap; }
	.activity-switch button, .year-selector button { border: 0; border-radius: .58rem; background: transparent; padding: .55rem .8rem; color: #344347; cursor: pointer; font-weight: 600; }
	.activity-switch button.active, .year-selector button.active { background: #24323b; color: white; }
	.activity-switch button:hover:not(.active), .year-selector button:hover:not(.active) { background: #ecf0ef; }
	.activity-panel { --panel-width: min(40rem, calc(100vw - 2rem)); --thumbnail-size: 3rem; position: absolute; top: 5.5rem; left: 1rem; display: flex; flex-direction: column; gap: .75rem; width: var(--panel-width); height: min(48rem, calc(100svh - 6.75rem)); }
	.activity-card { border-radius: 1rem; background: rgba(255, 255, 255, .96); }
	.activity-card { display: flex; flex: 1; flex-direction: column; min-height: 0; overflow: hidden; padding: 1rem 1.05rem 0 1.1rem; }
	.activity-card.day-filtered { flex: none; padding-bottom: .75rem; }
	.activity-card.day-filtered .activity-section { flex: none; }
	.panel-intro { display: flex; align-items: baseline; gap: .7rem; }
	.panel-intro h1 { margin: 0; font-size: 1.18rem; letter-spacing: -.03em; line-height: 1.4; }
	.panel-intro p { margin: 0; color: #778487; font-size: .78rem; }
	.heatmap-section { min-height: 0; margin-top: .75rem; }
	.heatmap-heading { display: flex; align-items: center; justify-content: space-between; gap: .65rem; margin-bottom: .45rem; }
	.heatmap-heading h2 { margin: 0; white-space: nowrap; }
	.year-selector { display: flex; align-items: center; gap: .2rem; max-width: 72%; min-width: 0; }
	.year-selector button { flex: none; padding: .32rem .55rem; border: 1px solid #e5eae8; font-size: .78rem; }
	.year-scroll { display: flex; gap: .2rem; min-width: 0; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
	.year-scroll::-webkit-scrollbar { height: 0; }
	h2 { margin: 0 0 .4rem; color: #839093; font-size: .78rem; font-weight: 700; }
	.heatmap-scroll { width: 100%; overflow-y: hidden; overflow-x: hidden; scrollbar-width: none; }
	.heatmap-scroll::-webkit-scrollbar { width: 0; }
	.heatmap-calendar { width: 100%; }
	.heatmap-months { position: relative; height: 1rem; color: #839093; font-size: .62rem; }
	.heatmap-months span { position: absolute; top: 0; white-space: nowrap; }
	.heatmap-days { display: grid; grid-template-rows: repeat(7, 10px); grid-auto-flow: column; grid-auto-columns: minmax(10px, 1fr); gap: 1px; }
	.heatmap-day { width: 100%; height: 10px; border-radius: 2px; background: #e9eeeb; }
	.heatmap-day.empty { background: transparent; }
	.heatmap-day.level-1 { background: var(--heat-1, #f0d2b4); }
	.heatmap-day.level-2 { background: var(--heat-2, #edb27e); }
	.heatmap-day.level-3 { background: var(--heat-3, #dc8758); }
	.heatmap-day.level-4 { background: var(--heat-4, #b95738); }
	button.heatmap-day { border: 0; padding: 0; cursor: pointer; }
	button.heatmap-day.selected { outline: 2px solid #263238; outline-offset: 1px; }
	.heatmap-summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; margin-top: .75rem; }
	.heatmap-summary > div { display: flex; align-items: center; gap: .4rem; min-width: 0; }
	.heatmap-summary :global(svg) { flex: none; color: #899497; }
	.heatmap-summary span { display: grid; gap: .1rem; min-width: 0; }
	.heatmap-summary small { color: #879396; font-size: .7rem; }
	.heatmap-summary strong { overflow: hidden; color: #2a3539; font-size: .84rem; text-overflow: ellipsis; white-space: nowrap; }
	.activity-section { display: flex; flex: 1; flex-direction: column; min-height: 0; margin-top: .9rem; }
	.activity-heading { display: flex; align-items: center; justify-content: space-between; gap: .5rem; }
	.activity-heading button { border: 0; background: transparent; color: #9c5438; font-size: .75rem; font-weight: 700; cursor: pointer; }
	.activity-items { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: start; gap: .2rem .35rem; min-height: 0; margin-inline: -.45rem; padding-bottom: .8rem; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; scrollbar-width: none; }
	.activity-items::-webkit-scrollbar { width: 0; }
	.activity-item { display: flex; align-items: center; min-width: 0; gap: .6rem; padding: .35rem .45rem; border: 0; border-radius: .8rem; background: transparent; text-align: left; color: inherit; cursor: pointer; transition: background-color 160ms ease; }
	.activity-item:hover { background: #f4f7f5; }
	.activity-item.selected { background: #fff0e8; }
	.other-item { cursor: default; }
	.other-item:hover { background: transparent; }
	.other-symbol { display: grid; place-items: center; width: var(--thumbnail-size, 3rem); height: var(--thumbnail-size, 3rem); flex: none; border-radius: .72rem; background: #eaf0f5; color: #5d87a8; }
	:global(.activity-popup .maplibregl-popup-content) { border-radius: .7rem; padding: .65rem .8rem; box-shadow: 0 8px 24px #26303630; }
	:global(.selected-route-popup) { display: grid; gap: .2rem; font-size: .8rem; }
	:global(.selected-route-popup span) { color: #667579; font-size: .72rem; }
	:global(.selected-route-popup .popup-weather) { display: flex; align-items: center; gap: .7rem; }
	:global(.selected-route-popup .popup-weather-piece) { display: inline-flex; align-items: center; gap: .18rem; white-space: nowrap; }
	:global(.selected-route-popup .popup-weather-piece svg) { flex: none; color: #8b9699; }
	:global(.activity-km-marker) { --km-color: #c96643; display: grid; place-items: center; width: 1.4rem; height: 1.4rem; border: 2px solid #fff; border-radius: 50%; background: var(--km-color); box-shadow: 0 2px 7px #26303640; color: #fff; font-size: .68rem; font-weight: 800; line-height: 1; pointer-events: none; }
	:global(.activity-km-marker.hike) { --km-color: #388f77; }
	:global(.activity-km-marker.walk) { --km-color: #8069c2; }
	:global(.activity-endpoint-marker) { display: grid; place-items: center; width: 1.6rem; height: 1.6rem; border: 2px solid #fff; border-radius: 50%; box-shadow: 0 2px 8px #26303650; color: #fff; font-size: .75rem; font-weight: 800; line-height: 1; pointer-events: none; }
	:global(.activity-endpoint-marker.start) { background: #388f77; }
	:global(.activity-endpoint-marker.finish) { background: #c96643; }
	.activity-copy { display: grid; min-width: 0; row-gap: .18rem; }
	.item-title { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .88rem; font-weight: 700; line-height: 1.2rem; }
	.activity-meta { display: flex; align-items: center; gap: .4rem; min-height: 1rem; color: #718083; font-size: .69rem; line-height: 1rem; }
	.meta-piece { display: inline-flex; align-items: center; gap: .24rem; line-height: inherit; white-space: nowrap; }
	.meta-piece :global(svg) { display: block; flex: none; color: #8b9699; }
	.empty { color: #778487; font-size: .88rem; line-height: 1.65; }
	button:focus-visible { outline: 3px solid #6553b3; outline-offset: 2px; }
	@media (max-width: 800px) {
		.activity-stage { --map-controls-bottom: calc(min(350px, 100svh - 6rem) + .8rem); overflow: visible; }
		.activity-map { top: calc(0px - env(safe-area-inset-top)); }
		.activity-stage.sheet-focused { --map-controls-bottom: calc(110px + .8rem); }
		.activity-stage.sheet-goals:not(.sheet-expanded):not(.sheet-focused) { --map-controls-bottom: calc(13.5rem + .8rem); }
		.activity-stage.kind-run.sheet-goals:not(.sheet-expanded):not(.sheet-focused) { --map-controls-bottom: calc(18rem + .8rem); }
		.activity-toolbar { top: calc(20px + env(safe-area-inset-top)); left: calc(.75rem + env(safe-area-inset-left)); right: calc(.75rem + env(safe-area-inset-right)); gap: .4rem; }
		.menu-trigger, .activity-switch { min-height: 3rem; border-radius: .8rem; }
		.menu-trigger { padding: 0 .7rem; }
		.activity-switch { flex: 1; min-width: 0; overflow-x: auto; scrollbar-width: none; }
		.activity-switch::-webkit-scrollbar { height: 0; }
		.activity-switch button { padding: .55rem .55rem; }
		.activity-panel { --panel-width: 100%; --thumbnail-size: 2.65rem; top: auto; right: 0; bottom: 0; left: 0; width: 100%; height: min(350px, calc(100svh - 6rem)); gap: 0; overflow: hidden; border-radius: 1.1rem 1.1rem 0 0; background: rgba(255, 255, 255, .97); padding: 0 0 env(safe-area-inset-bottom); transition: height 280ms cubic-bezier(.2, .8, .2, 1); }
		.activity-panel.sheet-expanded { height: 92svh; }
		.activity-panel.sheet-focused { height: calc(110px + env(safe-area-inset-bottom)); min-height: 110px; }
		.activity-panel.sheet-goals:not(.sheet-expanded):not(.sheet-focused) { height: auto; }
		.activity-panel.sheet-day-filtered:not(.sheet-expanded):not(.sheet-focused) { height: auto; }
		.activity-panel.sheet-dragging { transition: none; }
		.mobile-sheet-top { display: block; flex: none; }
		.activity-panel .mobile-hidden { display: none; }
		.activity-panel.sheet-focused .focused-activity { display: block; padding: .25rem .65rem .55rem; }
		.activity-panel.sheet-focused .activity-card { display: none; }
		.focused-activity .activity-item { width: 100%; min-height: 3.25rem; }
		.activity-card { border-radius: 0; background: transparent; }
		.activity-card { padding: .55rem .8rem 0; }
		.panel-intro { display: none; }
		.heatmap-section { margin-top: 0; }
		.heatmap-scroll { overflow-x: auto; }
		.heatmap-calendar { width: 590px; }
		.heatmap-summary { gap: .25rem; margin-top: .55rem; }
		.heatmap-summary strong { font-size: .72rem; }
		.heatmap-summary small { font-size: .63rem; }
		.activity-section { margin-top: .7rem; }
		.heatmap-days { grid-template-rows: repeat(7, 10px); grid-auto-columns: minmax(10px, 1fr); gap: 1px; }
		.heatmap-day { height: 10px; }
		.activity-items { grid-template-columns: 1fr; max-height: 7.65rem; margin-inline: -.35rem; padding-bottom: max(.85rem, env(safe-area-inset-bottom)); }
		.activity-panel.sheet-expanded .activity-items { max-height: none; }
		.activity-item { min-height: 3.3rem; padding: .3rem .35rem; }
	}
	@media (min-width: 801px) and (max-height: 800px) {
		.activity-panel { --thumbnail-size: 2.5rem; }
		.activity-card { padding-top: .75rem; }
		.heatmap-section { margin-top: .5rem; }
		.heatmap-summary { margin-top: .5rem; }
		.activity-section { margin-top: .55rem; }
		.activity-item { padding-top: .15rem; padding-bottom: .15rem; }
		.activity-copy { row-gap: .12rem; }
	}
	@media (prefers-reduced-motion: reduce) { .activity-panel, .menu-panel, .menu-panel.open { transition: none; } }
</style>
