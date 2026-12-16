<script lang="ts">
import Icon from "@iconify/svelte";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import * as maplibregl from "maplibre-gl";
import { OverlayScrollbars } from "overlayscrollbars";
import { onMount, tick } from "svelte";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import LightDarkSwitch from "@/components/navigation/LightDarkSwitch.svelte";
import SiteMenu from "@/components/navigation/SiteMenu.svelte";
import { siteConfig } from "@/config";
import { pendingMapRendering } from "@/utils/navigation-animation";
import { pathsEqual, url } from "@/utils/url-utils";
import {
	type Activity,
	type ActivityKind,
	activityDisplayLabel,
	activityLabel,
	activitySourceLabel,
	isTrackKind,
} from "../data/activities";
import {
	activityTrackIcon,
	formatActivityDate,
	formatActivityMotion,
	formatHikingAscent,
	shanghaiDay,
} from "../data/activity-format";
import {
	createActivityHeatmap,
	type HeatmapGroup,
	type HeatmapSegment,
} from "../data/activity-heatmap";
import {
	ACTIVITY_OVERVIEW_PATH,
	type ActivityTab,
	activityCategoryPath,
	activityCategoryTitle,
	activityDetailPath,
	activityRouteKey,
	activityTabs,
} from "../data/activity-links";
import {
	activityIndexDescription,
	activityShareDetails,
} from "../data/activity-sharing";
import { activitySourceIcons } from "../data/activity-source-icons";
import { activityWeather } from "../data/activity-weather";
import {
	detailRouteAtZoom,
	FULL_ROUTE_ZOOM,
	isLoopRoute,
	ROUTE_REFINEMENT_ZOOM,
} from "../map/activity-route";
import { type CityVisit, collectCities, routeCenter } from "../map/city-visits";
import { DARK_MAP_STYLE, LIGHT_MAP_STYLE } from "../map/map-styles";
import {
	highlightVisitedRegions,
	type MapPoint,
	type RegionCollection,
} from "../map/region-highlights";
import ActivityBadges from "./ActivityBadges.svelte";
import ActivityGoalCards from "./ActivityGoalCards.svelte";
import MobileActivityDetail from "./MobileActivityDetail.svelte";
import MobileSheetControls, {
	type SheetMode,
	type SheetTab,
} from "./MobileSheetControls.svelte";
import RouteThumbnail from "./RouteThumbnail.svelte";

let mapContainer: HTMLDivElement;
let kindScroller: HTMLDivElement;
let activityPanel: HTMLElement;
let map: MapLibreMap | undefined;
let mapReady = false;
export let activities: Activity[];
export let names: Record<string, string>;
export let detailActivityId: string | undefined = undefined;
export let initialKind: ActivityTab = "all";
const initialDetail = activities.find(({ id }) => id === detailActivityId);
let standalone = Boolean(detailActivityId);
let overviewStatus: "pending" | "loading" | "ready" | "failed" =
	detailActivityId ? "pending" : "ready";
let loadActivityOverview: (() => Promise<void>) | undefined;
let keepViewportOnOverviewLoad = false;
let selectedKind: ActivityTab = initialDetail
	? isTrackKind(initialDetail.kind)
		? initialDetail.kind
		: "other"
	: initialKind;
let selectedYear = "all";
let selectedDay: string | null = null;
let mobileSheetMode: SheetMode = detailActivityId ? "focused" : "short";
let mobileSheetTab: SheetTab = "activities";
let sheetDragHeight: number | null = null;
let sheetDragging = false;
let sheetSettleFrame: number | undefined;
let sheetFinishFrame: number | undefined;
let sheetTouch: {
	x: number;
	y: number;
	lastY: number;
	pullFrom: number | null;
} | null = null;
let boundaries: RegionCollection | null = null;
const regionCities = new Map<string, MapPoint[]>();
let expandedRegionalOverview = false;
let selectedActivityId: string | null = null;
let activityWithoutTrack: Activity | undefined;
let workoutPopupOpen = false;
let preserveViewport = false;
let previousMapView: {
	center: [number, number];
	zoom: number;
	bearing: number;
	pitch: number;
} | null = null;
let focusCameraSettled = false;
let selectionZoomChanged = false;
let pendingActivity: Activity | undefined;
let detailedActivity: Activity | undefined;
let routeRequest: AbortController | undefined;
let animationFrame: number | undefined;
let finishSelectedAnimation: (() => void) | undefined;
let selectionPopup: maplibregl.Popup | undefined;
let selectionPopupIsOverview = false;
let selectionAnimationComplete = false;
const overviewRouteDetails = new Map<
	string,
	{
		route: Activity["route"];
		display?: { zoom: number; points: Activity["route"] };
	}
>();
let overviewRouteZoom = 0;
let kilometerMarkers: maplibregl.Marker[] = [];
let endpointMarkers: maplibregl.Marker[] = [];
let progressMarker: maplibregl.Marker | undefined;
function activityAtLocation() {
	const legacyID = new URLSearchParams(location.search).get("activity");
	return activities.find(({ id }) =>
		legacyID
			? id === legacyID
			: location.pathname === url(activityDetailPath(id)),
	);
}

function activityDetailHref(id: string, kind: ActivityTab) {
	const path = url(activityDetailPath(id));
	return kind === "all" ? `${path}?category=all` : path;
}

function visitActivityIndex(kind: ActivityTab = "all") {
	const destination = url(activityCategoryPath(kind));
	if (window.swup) void window.swup.navigate(destination);
	else location.assign(destination);
}

function updateActivityTitle(activity?: Activity) {
	const title = !activity
		? activityCategoryTitle(selectedKind)
		: isTrackKind(activity.kind)
			? (names[activity.id] ?? activity.title)
			: activityDisplayLabel(activity);
	document.title = `${title} · ${siteConfig.title}`;
	const robotsTag = document.head.querySelector<HTMLMetaElement>(
		"meta[data-activity-robots]",
	);
	if (activity && !robotsTag) {
		const meta = document.createElement("meta");
		meta.name = "robots";
		meta.content = "noindex, noimageindex";
		meta.dataset.activityRobots = "";
		document.head.append(meta);
	} else if (!activity) {
		robotsTag?.remove();
	}
	document.head.querySelector('meta[name="description"]')?.setAttribute(
		"content",
		activity
			? activityShareDetails(activity)
					.map(({ text }) => text)
					.join(" · ")
			: activityIndexDescription,
	);
}

function usesStandaloneNavigation() {
	return standalone && window.innerWidth <= 800;
}

function syncActivityUrl(id: string | null, { replace = false } = {}) {
	if (usesStandaloneNavigation()) {
		if (!id) visitActivityIndex();
		return;
	}
	const next = new URL(window.location.href);
	next.pathname = url(
		id ? activityDetailPath(id) : activityCategoryPath(selectedKind),
	);
	next.searchParams.delete("activity");
	next.searchParams.delete("kind");
	if (id && selectedKind === "all") next.searchParams.set("category", "all");
	else next.searchParams.delete("category");
	next.searchParams.delete("tab");

	if (next.href !== window.location.href) {
		const href = `${next.pathname}${next.search}${next.hash}`;
		// Swup reads the target URL from the history entry on popstate.
		const state = { ...window.history.state, url: href };
		window.history[replace ? "replaceState" : "pushState"](state, "", href);
	}
	updateActivityTitle(activities.find((activity) => activity.id === id));
}

const CITY_DETAIL_ZOOM = 5.8;
const ROUTE_DETAIL_ZOOM = 8.5;
const cityLayers = ["city-highlights", "city-dots", "city-hits"];

function formatTotalTime(minutes: number): string {
	const rounded = Math.round(minutes);
	const hours = Math.floor(rounded / 60);
	return hours ? `${hours} 小时 ${rounded % 60} 分` : `${rounded} 分钟`;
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
$: displayedActivities = selectedActivities.filter(
	(activity) =>
		(selectedDay === null || shanghaiDay(activity.date) === selectedDay) &&
		(selectedKind !== "all" ||
			isTrackKind(activity.kind) ||
			selectedDay !== null ||
			activity.id === activityWithoutTrack?.id),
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
$: displayedActivityId =
	pendingActivity?.id ?? selectedActivityId ?? activityWithoutTrack?.id;
$: focusedActivity =
	activities.find((activity) => activity.id === displayedActivityId) ??
	activityWithoutTrack ??
	initialDetail;

$: heatmapYear = selectedYear === "all" ? years[0] : Number(selectedYear);
$: heatmap = Number.isFinite(heatmapYear)
	? createActivityHeatmap(selectedActivities, heatmapYear)
	: null;
$: renderRoutes(filtered, cities);

const heatmapGroupColors: Record<HeatmapGroup, string> = {
	run: "#d98c58",
	hike: "#5474a5",
	ride: "#4f9c7a",
	walk: "#9272b8",
	other: "#5b91bd",
};

function segmentFill(segment: HeatmapSegment): string {
	const color = heatmapGroupColors[segment.group];
	const red = Number.parseInt(color.slice(1, 3), 16);
	const green = Number.parseInt(color.slice(3, 5), 16);
	const blue = Number.parseInt(color.slice(5, 7), 16);
	const opacity = [0, 0.35, 0.55, 0.75, 0.95][segment.level] ?? 0.95;
	return `rgba(${red}, ${green}, ${blue}, ${opacity})`;
}

function allHeatmapFill(segments: HeatmapSegment[]): string {
	if (segments.length === 0) return "#e9eeeb";
	if (segments.length === 1) return segmentFill(segments[0]);
	const share = 100 / segments.length;
	return `linear-gradient(to bottom, ${segments
		.map(
			(segment, index) =>
				`${segmentFill(segment)} ${index * share}% ${(index + 1) * share}%`,
		)
		.join(", ")})`;
}

onMount(() => {
	let darkMap = document.documentElement.classList.contains("dark");
	const syncThemeColor = () => {
		const meta = document.querySelector<HTMLMetaElement>(
			'meta[name="theme-color"]',
		);
		if (meta) meta.content = darkMap ? "#171d20" : "#f2f2ef";
	};
	syncThemeColor();
	const themeObserver = new MutationObserver(() => {
		const nextDarkMap = document.documentElement.classList.contains("dark");
		if (nextDarkMap === darkMap) return;
		darkMap = nextDarkMap;
		syncThemeColor();
		finishSelectedAnimation?.();
		mapReady = false;
		map?.setStyle(darkMap ? DARK_MAP_STYLE : LIGHT_MAP_STYLE, { diff: false });
	});
	themeObserver.observe(document.documentElement, {
		attributes: true,
		attributeFilter: ["class"],
	});
	window.addEventListener("popstate", restoreActivityFromUrl);
	void restoreActivityFromUrl();

	const desktop = window.matchMedia("(width > 800px)");
	const overviewRequest = new AbortController();
	loadActivityOverview = async () => {
		if (overviewStatus !== "pending" && overviewStatus !== "failed") return;
		const retry = overviewStatus === "failed";
		overviewStatus = "loading";
		try {
			const response = await fetch(url(ACTIVITY_OVERVIEW_PATH), {
				signal: overviewRequest.signal,
				cache: retry ? "reload" : "default",
			});
			if (!response.ok) throw new Error("Activity overview unavailable");
			const overview: {
				activities: Activity[];
				names: Record<string, string>;
			} = await response.json();
			if (overviewRequest.signal.aborted) return;
			if (!Array.isArray(overview?.activities) || !overview.names)
				throw new Error("Invalid activity overview");
			const keepViewport = keepViewportOnOverviewLoad;
			if (keepViewport) preserveViewport = true;
			activities = overview.activities;
			names = overview.names;
			overviewStatus = "ready";
			await tick();
			if (keepViewport) preserveViewport = false;
			if (desktop.matches && displayedActivityId)
				void scrollActivityIntoView(displayedActivityId, "instant");
		} catch {
			if (!overviewRequest.signal.aborted) overviewStatus = "failed";
		}
	};
	const loadDesktopOverview = () => {
		if (desktop.matches) void loadActivityOverview?.();
	};
	desktop.addEventListener("change", loadDesktopOverview);
	void loadDesktopOverview();

	let cleanupMap: (() => void) | undefined;
	const start = () => {
		if (!mapContainer?.isConnected) return;
		cleanupMap = mountMap(darkMap);
	};
	const entry = pendingMapRendering();
	if (entry) void entry.then(start);
	else start();
	return () => {
		themeObserver.disconnect();
		desktop.removeEventListener("change", loadDesktopOverview);
		overviewRequest.abort();
		window.removeEventListener("popstate", restoreActivityFromUrl);
		cleanupMap?.();
	};
});

async function restoreActivityFromUrl() {
	const activity = activityAtLocation();
	if (activity) {
		const category = new URLSearchParams(location.search).get("category");
		selectedKind =
			category === "all"
				? "all"
				: isTrackKind(activity.kind)
					? activity.kind
					: "other";
		selectedYear = "all";
		selectedDay = null;
		mobileSheetTab = "activities";
		await tick();
		if (!mapContainer?.isConnected || activityAtLocation()?.id !== activity.id)
			return;
		kindScroller.querySelector('button[aria-pressed="true"]')?.scrollIntoView({
			block: "nearest",
			inline: "nearest",
		});
		focusActivity(activity, false, false);
		if (!usesStandaloneNavigation())
			syncActivityUrl(activity.id, { replace: true });
		await tick();
	} else {
		const kind =
			activityTabs.find((tab) =>
				pathsEqual(location.pathname, url(activityCategoryPath(tab))),
			) ?? "all";
		if (
			kind !== selectedKind ||
			selectedActivityId ||
			pendingActivity ||
			activityWithoutTrack
		)
			applyCategory(kind);
		mobileSheetTab = "activities";
		updateActivityTitle();
		await tick();
		kindScroller.querySelector('button[aria-pressed="true"]')?.scrollIntoView({
			block: "nearest",
			inline: "nearest",
		});
	}
	if (mapContainer?.isConnected)
		document.documentElement.classList.remove("activity-link-pending");
}

function mountMap(darkMap: boolean) {
	const finishAnimationOnMapInput = () => {
		if (!selectedActivityId) return;
		selectionZoomChanged = true;
		finishSelectedAnimation?.();
	};
	mapContainer.addEventListener("wheel", finishAnimationOnMapInput, {
		passive: true,
	});
	mapContainer.addEventListener("touchmove", finishAnimationOnMapInput, {
		passive: true,
	});
	maplibregl.setWorkerUrl(workerUrl);
	const overviewRequests = new Map<string, AbortController>();
	const failedOverviewRoutes = new Set<string>();
	let overviewRoutesChanged = false;
	const instance = new maplibregl.Map({
		container: mapContainer,
		style: darkMap ? DARK_MAP_STYLE : LIGHT_MAP_STYLE,
		center: [113.95, 22.55],
		zoom: 9,
	});
	map = instance;
	const attribution = mapContainer.querySelector<HTMLDetailsElement>(
		".maplibregl-ctrl-attrib",
	);
	// MapLibre expands the compact control as soon as it has attribution to show.
	const closeInitialAttribution = () => {
		const toggle = attribution?.querySelector<HTMLElement>(
			".maplibregl-compact-show > summary",
		);
		if (!toggle) return;
		attributionObserver.disconnect();
		toggle.click();
	};
	const attributionObserver = new MutationObserver(closeInitialAttribution);
	if (attribution) {
		attributionObserver.observe(attribution, {
			attributes: true,
			attributeFilter: ["class"],
		});
		closeInitialAttribution();
	}
	map.addControl(
		new maplibregl.NavigationControl({ showCompass: false }),
		"bottom-right",
	);
	instance.on("moveend", () => failedOverviewRoutes.clear());
	instance.on("idle", () => {
		if (!mapReady || selectedActivityId) return;
		const currentZoom = instance.getZoom();
		const zoom =
			currentZoom < ROUTE_REFINEMENT_ZOOM
				? 0
				: Math.min(FULL_ROUTE_ZOOM, Math.floor(currentZoom * 2) / 2);
		if (zoom !== overviewRouteZoom || overviewRoutesChanged) {
			overviewRouteZoom = zoom;
			overviewRoutesChanged = false;
			if (overviewRouteDetails.size) renderOverviewRoutes(filtered);
		}
		if (zoom < ROUTE_REFINEMENT_ZOOM) return;
		const visible = instance.queryRenderedFeatures({
			layers: ["activity-route-hits"],
		});
		for (const feature of visible) {
			if (overviewRequests.size >= 4) break;
			const id: unknown = feature.properties?.id;
			if (
				typeof id !== "string" ||
				overviewRouteDetails.has(id) ||
				overviewRequests.has(id) ||
				failedOverviewRoutes.has(id)
			)
				continue;
			const request = new AbortController();
			overviewRequests.set(id, request);
			void fetch(url(`/data/activity-routes/${activityRouteKey(id)}.json`), {
				signal: request.signal,
			})
				.then(async (response) => {
					if (!response.ok) throw new Error("Route details unavailable");
					const route: Activity["route"] = await response.json();
					if (
						!Array.isArray(route) ||
						route.length < 2 ||
						!route.every(
							(point) =>
								Array.isArray(point) &&
								point.length === 2 &&
								point.every(Number.isFinite),
						)
					)
						throw new Error("Invalid route geometry");
					if (request.signal.aborted) return;
					overviewRouteDetails.set(id, { route });
					overviewRoutesChanged = true;
				})
				.catch(() => {
					if (!request.signal.aborted) failedOverviewRoutes.add(id);
				})
				.finally(() => {
					overviewRequests.delete(id);
					if (map === instance && !request.signal.aborted)
						instance.triggerRepaint();
				});
		}
	});
	map.once("load", () => {
		mapContainer.dataset.mapPainted = "";
		document.dispatchEvent(new Event("activity-map-painted"));
	});
	const selectedRouteLayers = [
		"selected-route-hits",
		"selected-route-overview-hit",
	];
	instance.on("click", (event) => {
		if (!mapReady || (!selectedActivityId && !activityWithoutTrack)) return;
		// An overview layer may still have rendered features during the transition.
		event.preventDefault();
		if (activityWithoutTrack) {
			if (window.innerWidth > 800) workoutPopupOpen = !workoutPopupOpen;
			return;
		}
		const hit = instance.queryRenderedFeatures(event.point, {
			layers: selectedRouteLayers,
		});
		if (hit.length) {
			keepViewportOnOverviewLoad = true;
			const mobile = window.innerWidth <= 800;
			if (standalone) {
				standalone = false;
				void loadActivityOverview?.();
			}
			if (mobile) mobileSheetTab = "activities";
			syncActivityUrl(null);
			clearSelection(false, true);
			instance.stop();
			return;
		}
		if (finishSelectedAnimation) {
			finishSelectedAnimation();
			return;
		}
		if (selectionAnimationComplete && detailedActivity) {
			if (selectionPopup) hideSelectionPopup();
			else showSelectionPopup(detailedActivity);
		}
	});
	instance.on("click", "city-hits", (event) => {
		if (event.defaultPrevented || selectedActivityId || activityWithoutTrack)
			return;
		const city = cities.find(
			(item) => item.name === event.features?.[0]?.properties?.name,
		);
		if (city) focusCity(city);
	});
	instance.on("click", "region-single-city-hits", (event) => {
		if (event.defaultPrevented || selectedActivityId || activityWithoutTrack)
			return;
		const city = cities.find(
			(item) => item.name === event.features?.[0]?.properties?.name,
		);
		if (city) focusCity(city);
	});
	instance.on("click", "region-count-circles", (event) => {
		if (event.defaultPrevented || selectedActivityId || activityWithoutTrack)
			return;
		const points = regionCities.get(event.features?.[0]?.properties?.shapeID);
		if (!points?.length) return;
		const bounds = new maplibregl.LngLatBounds(points[0], points[0]);
		for (const point of points) bounds.extend(point);
		const padding = mapPadding();
		const camera = instance.cameraForBounds(bounds, {
			padding,
			maxZoom: ROUTE_DETAIL_ZOOM - 0.1,
		});
		if (!camera) return;
		setRegionalOverview((camera.zoom ?? CITY_DETAIL_ZOOM) < CITY_DETAIL_ZOOM);
		instance.easeTo({ ...camera, duration: 650 });
	});
	instance.on("click", "activity-route-hits", (event) => {
		if (event.defaultPrevented || selectedActivityId || activityWithoutTrack)
			return;
		const id = event.features?.[0]?.properties?.id;
		const activity = activities.find((item) => item.id === id);
		if (activity) focusActivity(activity);
	});
	const interactiveLayers = [
		"activity-route-hits",
		...selectedRouteLayers,
		"city-hits",
		"region-single-city-hits",
		"region-count-circles",
	];
	for (const layer of interactiveLayers) {
		instance.on("mouseenter", layer, () => {
			instance.getCanvas().style.cursor = "pointer";
		});
		instance.on("mouseleave", layer, () => {
			instance.getCanvas().style.cursor = "";
		});
	}
	instance.on("zoom", () => {
		if (!mapReady) return;
		const showRoutes = instance.getZoom() >= ROUTE_DETAIL_ZOOM;
		if (progressMarker)
			progressMarker.getElement().style.display = showRoutes ? "" : "none";
		for (const marker of kilometerMarkers) {
			marker.getElement().style.display = showRoutes ? "" : "none";
		}
		for (const marker of endpointMarkers) {
			marker.getElement().style.display = showRoutes ? "" : "none";
		}
		if (
			detailedActivity &&
			selectionPopup &&
			selectionPopupIsOverview === showRoutes
		)
			showSelectionPopup(detailedActivity);
	});
	instance.on("zoomstart", (event) => {
		if (event.originalEvent) setRegionalOverview(false);
		if (selectedActivityId && focusCameraSettled) selectionZoomChanged = true;
	});
	instance.on("dragstart", () => {
		finishAnimationOnMapInput();
	});
	instance.on("zoomend", () => {
		const selected = activities.find(
			(activity) => activity.id === selectedActivityId,
		);
		if (mapReady && selected) ensureSelectedOverviewVisible(selected);
	});
	let hasLoadedStyle = false;
	instance.on("style.load", () => {
		expandedRegionalOverview = false;
		map?.addSource("visited-regions", {
			type: "geojson",
			data: { type: "FeatureCollection", features: [] },
		});
		map?.addSource("region-counts", {
			type: "geojson",
			data: { type: "FeatureCollection", features: [] },
		});
		map?.addLayer({
			id: "visited-regions-fill",
			type: "fill",
			source: "visited-regions",
			maxzoom: ROUTE_DETAIL_ZOOM,
			paint: {
				"fill-color": "#d88960",
				"fill-opacity": [
					"interpolate",
					["linear"],
					["get", "cityCount"],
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
			maxzoom: ROUTE_DETAIL_ZOOM + 2,
			layout: { "line-cap": "round", "line-join": "round" },
			paint: {
				"line-color": "#c27653",
				"line-width": 1.75,
				"line-opacity": [
					"interpolate",
					["linear"],
					["zoom"],
					ROUTE_DETAIL_ZOOM,
					0.85,
					ROUTE_DETAIL_ZOOM + 2,
					0,
				],
			},
		});
		map?.addLayer({
			id: "region-count-circles",
			type: "circle",
			source: "region-counts",
			maxzoom: CITY_DETAIL_ZOOM,
			filter: [">", ["get", "cityCount"], 1],
			paint: {
				"circle-radius": 11,
				"circle-color": "#e7bca8",
				"circle-stroke-color": "#fff9f5",
				"circle-stroke-width": 1.5,
			},
		});
		map?.addLayer({
			id: "region-single-city-dots",
			type: "circle",
			source: "region-counts",
			maxzoom: CITY_DETAIL_ZOOM,
			filter: ["==", ["get", "cityCount"], 1],
			paint: {
				"circle-radius": 4,
				"circle-color": "#c87855",
			},
		});
		map?.addLayer({
			id: "region-single-city-hits",
			type: "circle",
			source: "region-counts",
			maxzoom: CITY_DETAIL_ZOOM,
			filter: ["==", ["get", "cityCount"], 1],
			paint: {
				"circle-radius": 14,
				"circle-color": "#c87855",
				"circle-opacity": 0.001,
			},
		});
		map?.addLayer({
			id: "region-count-labels",
			type: "symbol",
			source: "region-counts",
			maxzoom: CITY_DETAIL_ZOOM,
			filter: [">", ["get", "cityCount"], 1],
			layout: {
				"text-field": ["to-string", ["get", "cityCount"]],
				"text-font": ["Noto Sans Bold"],
				"text-size": 13,
				"text-allow-overlap": true,
			},
			paint: {
				"text-color": "#92543e",
			},
		});
		map?.addSource("activities", {
			type: "geojson",
			maxzoom: 22,
			data: { type: "FeatureCollection", features: [] },
		});
		map?.addLayer({
			id: "activity-routes",
			type: "line",
			source: "activities",
			minzoom: ROUTE_DETAIL_ZOOM,
			layout: { "line-cap": "round", "line-join": "round" },
			paint: {
				"line-color": [
					"match",
					["get", "kind"],
					"run",
					"#cb7454",
					"hike",
					"#5474a5",
					"ride",
					"#4c9880",
					"#8069c2",
				],
				"line-width": 2.5,
				"line-opacity": 0.88,
			},
		});
		map?.addLayer({
			id: "activity-route-hits",
			type: "line",
			source: "activities",
			minzoom: ROUTE_DETAIL_ZOOM,
			layout: { "line-cap": "round", "line-join": "round" },
			paint: {
				"line-color": "#c87855",
				"line-width": 12,
				"line-opacity": 0.001,
			},
		});
		map?.addSource("selected-route", {
			type: "geojson",
			data: { type: "FeatureCollection", features: [] },
		});
		map?.addLayer({
			id: "selected-route-line",
			type: "line",
			source: "selected-route",
			minzoom: ROUTE_DETAIL_ZOOM,
			layout: { "line-cap": "round", "line-join": "round" },
			paint: {
				"line-color": [
					"match",
					["get", "kind"],
					"run",
					"#c96643",
					"hike",
					"#385a8d",
					"ride",
					"#388f77",
					"#8069c2",
				],
				"line-width": 3.5,
			},
		});
		map?.addLayer({
			id: "selected-route-hits",
			type: "line",
			source: "selected-route",
			minzoom: ROUTE_DETAIL_ZOOM,
			layout: { "line-cap": "round", "line-join": "round" },
			paint: {
				"line-color": "#c87855",
				"line-width": 12,
				"line-opacity": 0.001,
			},
		});
		map?.addSource("selected-route-overview", {
			type: "geojson",
			data: { type: "FeatureCollection", features: [] },
		});
		map?.addLayer({
			id: "selected-route-overview-dot",
			type: "circle",
			source: "selected-route-overview",
			maxzoom: ROUTE_DETAIL_ZOOM,
			paint: {
				"circle-radius": 5,
				"circle-color": [
					"match",
					["get", "kind"],
					"run",
					"#c96643",
					"hike",
					"#385a8d",
					"ride",
					"#388f77",
					"#8069c2",
				],
			},
		});
		map?.addLayer({
			id: "selected-route-overview-hit",
			type: "circle",
			source: "selected-route-overview",
			maxzoom: ROUTE_DETAIL_ZOOM,
			paint: {
				"circle-radius": 14,
				"circle-color": "#c87855",
				"circle-opacity": 0.001,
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
			minzoom: CITY_DETAIL_ZOOM,
			maxzoom: ROUTE_DETAIL_ZOOM,
			paint: {
				"circle-radius": 9,
				"circle-color": "#ce7552",
				"circle-opacity": 0.12,
			},
		});
		map?.addLayer({
			id: "city-dots",
			type: "circle",
			source: "cities",
			minzoom: CITY_DETAIL_ZOOM,
			maxzoom: ROUTE_DETAIL_ZOOM,
			paint: {
				"circle-radius": 4,
				"circle-color": "#c87855",
			},
		});
		map?.addLayer({
			id: "city-hits",
			type: "circle",
			source: "cities",
			minzoom: CITY_DETAIL_ZOOM,
			maxzoom: ROUTE_DETAIL_ZOOM,
			paint: {
				"circle-radius": 14,
				"circle-color": "#c87855",
				"circle-opacity": 0.001,
			},
		});
		mapReady = true;
		preserveViewport = hasLoadedStyle;
		hasLoadedStyle = true;
		renderRoutes(filtered, cities);
		preserveViewport = false;
		if (pendingActivity) {
			const activity = pendingActivity;
			pendingActivity = undefined;
			focusActivity(activity);
			return;
		}
		const focused =
			detailedActivity ??
			activities.find((item) => item.id === selectedActivityId);
		if (!focused) return;
		showSelectedOverview(focused);
		if (detailedActivity && !selectionAnimationComplete) {
			drawDetailedRoute(detailedActivity);
			return;
		}
		(instance.getSource("selected-route") as GeoJSONSource).setData({
			type: "FeatureCollection",
			features: [
				{
					type: "Feature",
					properties: { kind: focused.kind },
					geometry: { type: "LineString", coordinates: focused.route },
				},
			],
		});
	});
	instance.once("style.load", () => {
		fetch(`${import.meta.env.BASE_URL}data/china-provinces.geojson`)
			.then((response) => response.json())
			.then((data: RegionCollection) => {
				if (map !== instance) return;
				boundaries = data;
				renderRoutes(filtered, cities, keepViewportOnOverviewLoad);
			})
			.catch(() => {
				// Routes still render when boundary data is unavailable.
			});
	});
	return () => {
		attributionObserver.disconnect();
		if (sheetSettleFrame !== undefined) cancelAnimationFrame(sheetSettleFrame);
		if (sheetFinishFrame !== undefined) cancelAnimationFrame(sheetFinishFrame);
		stopAnimation();
		for (const request of overviewRequests.values()) request.abort();
		mapContainer.removeEventListener("wheel", finishAnimationOnMapInput);
		mapContainer.removeEventListener("touchmove", finishAnimationOnMapInput);
		instance.remove();
		map = undefined;
		mapReady = false;
	};
}

function overviewRoutePoints(activity: Activity): Activity["route"] {
	if (overviewRouteZoom < ROUTE_REFINEMENT_ZOOM) return activity.route;
	const detail = overviewRouteDetails.get(activity.id);
	if (!detail) return activity.route;
	if (detail.display?.zoom !== overviewRouteZoom)
		detail.display = {
			zoom: overviewRouteZoom,
			points: detailRouteAtZoom(detail.route, overviewRouteZoom),
		};
	return detail.display.points;
}

function renderOverviewRoutes(items: Activity[]) {
	const source = map?.getSource("activities") as GeoJSONSource | undefined;
	if (!source) return;
	source.setData({
		type: "FeatureCollection",
		features: items
			.filter(({ route }) => route.length > 1)
			.map((activity) => ({
				type: "Feature",
				properties: { id: activity.id, kind: activity.kind },
				geometry: {
					type: "LineString",
					coordinates: overviewRoutePoints(activity),
				},
			})),
	});
}

function renderRoutes(
	items: Activity[],
	cityVisits: CityVisit[],
	keepViewport = false,
) {
	if (!map || !mapReady) return;
	const source = map.getSource("activities") as GeoJSONSource | undefined;
	const citySource = map.getSource("cities") as GeoJSONSource | undefined;
	const regionSource = map.getSource("visited-regions") as
		| GeoJSONSource
		| undefined;
	const countSource = map.getSource("region-counts") as
		| GeoJSONSource
		| undefined;
	if (!source || !citySource || !regionSource || !countSource) return;
	const selected = items.find((activity) => activity.id === selectedActivityId);
	if (selectedActivityId && !selected) {
		selectedActivityId = null;
		stopAnimation();
	}
	renderOverviewRoutes(selected ? [] : items);
	const cityLocations: MapPoint[] = cityVisits.map((city) => [
		city.longitude,
		city.latitude,
	]);
	const visitedRegions = boundaries
		? highlightVisitedRegions(boundaries, cityLocations)
		: { type: "FeatureCollection", features: [] };
	regionCities.clear();
	for (const region of visitedRegions.features) {
		if (region.properties.cityPoints)
			regionCities.set(region.properties.shapeID, region.properties.cityPoints);
	}
	regionSource.setData(visitedRegions);
	countSource.setData({
		type: "FeatureCollection",
		features: selected
			? []
			: visitedRegions.features.flatMap((region) =>
					region.properties.labelPoint
						? [
								{
									type: "Feature" as const,
									properties: {
										shapeID: region.properties.shapeID,
										cityCount: region.properties.cityCount,
										name:
											region.properties.cityCount === 1
												? cityVisits.find(
														(city) =>
															city.longitude ===
																region.properties.labelPoint?.[0] &&
															city.latitude ===
																region.properties.labelPoint?.[1],
													)?.name
												: undefined,
									},
									geometry: {
										type: "Point" as const,
										coordinates: region.properties.labelPoint,
									},
								},
							]
						: [],
				),
	});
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
	if (!selected && !activityWithoutTrack && !preserveViewport && !keepViewport)
		fitToActivities(items, cityVisits, visitedRegions);
}

function stopRoutePlayback() {
	if (animationFrame !== undefined) cancelAnimationFrame(animationFrame);
	animationFrame = undefined;
	finishSelectedAnimation = undefined;
	progressMarker?.remove();
	progressMarker = undefined;
}

function clearRouteMarkers() {
	stopRoutePlayback();
	for (const marker of kilometerMarkers) marker.remove();
	kilometerMarkers = [];
	for (const marker of endpointMarkers) marker.remove();
	endpointMarkers = [];
}

function stopAnimation() {
	routeRequest?.abort();
	routeRequest = undefined;
	detailedActivity = undefined;
	selectionAnimationComplete = false;
	hideSelectionPopup();
	clearRouteMarkers();
	for (const id of ["selected-route", "selected-route-overview"]) {
		const source = map?.getSource(id) as GeoJSONSource | undefined;
		source?.setData({ type: "FeatureCollection", features: [] });
	}
}

function clearSelection(updateUrl = true, keepViewport = false) {
	if (
		updateUrl &&
		(selectedActivityId || pendingActivity || activityWithoutTrack)
	)
		syncActivityUrl(null);
	pendingActivity = undefined;
	activityWithoutTrack = undefined;
	selectedActivityId = null;
	previousMapView = null;
	focusCameraSettled = false;
	selectionZoomChanged = false;
	if (mobileSheetMode === "focused") mobileSheetMode = "short";
	stopAnimation();
	renderRoutes(filtered, cities, keepViewport);
}

function weatherPiece({
	label,
	path,
}: ReturnType<typeof activityWeather>[number]) {
	const piece = document.createElement("span");
	piece.className = "popup-weather-piece";
	if (path) {
		const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
		icon.setAttribute("viewBox", "0 0 24 24");
		icon.setAttribute("width", "15");
		icon.setAttribute("height", "15");
		icon.setAttribute("aria-hidden", "true");
		const shape = document.createElementNS(
			"http://www.w3.org/2000/svg",
			"path",
		);
		shape.setAttribute("fill", "currentColor");
		shape.setAttribute("d", path);
		icon.append(shape);
		piece.append(icon);
	}
	piece.append(document.createTextNode(label));
	return piece;
}

function hideSelectionPopup() {
	selectionPopup?.remove();
	selectionPopup = undefined;
	selectionPopupIsOverview = false;
}

function createActivityPopupContent(activity: Activity, name: string) {
	const content = document.createElement("div");
	content.className = "selected-route-popup";
	const heading = document.createElement("div");
	heading.className = "popup-detail-heading";
	const date = document.createElement("span");
	date.textContent = formatActivityDate(activity.date);
	const title = document.createElement("strong");
	title.textContent = name;
	heading.append(date, title);
	content.append(heading);

	const stats = document.createElement("dl");
	stats.className = "popup-detail-stats";
	const addStat = (label: string, value: string, unit?: string) => {
		const cell = document.createElement("div");
		const caption = document.createElement("dt");
		caption.textContent = label;
		const amount = document.createElement("dd");
		amount.textContent = value;
		if (unit) {
			const unitLabel = document.createElement("span");
			unitLabel.textContent = ` ${unit}`;
			amount.append(unitLabel);
		}
		cell.append(caption, amount);
		stats.append(cell);
	};
	if (activity.distanceKm > 0) {
		addStat("距离", activity.distanceKm.toFixed(1), "公里");
	}
	if (activity.durationMinutes > 0) {
		const minutes = Math.round(activity.durationMinutes);
		if (minutes > 0) {
			addStat("时长", String(minutes), "分钟");
		} else {
			addStat(
				"时长",
				String(Math.max(1, Math.round(activity.durationMinutes * 60))),
				"秒",
			);
		}
	}
	const motion = formatActivityMotion(activity);
	if (motion !== "—")
		addStat(activity.kind === "ride" ? "均速" : "配速", motion);
	const ascent = formatHikingAscent(activity);
	if (ascent !== undefined) addStat("累计爬升", ascent);
	const metricCount = stats.childElementCount;
	if (metricCount > 0) {
		stats.style.setProperty(
			"--metric-columns",
			String(metricCount === 4 ? 2 : metricCount),
		);
		content.append(stats);
	}

	const metadata = document.createElement("div");
	metadata.className = "popup-activity-metadata";
	const metrics = activityWeather(activity);
	if (metrics.length) {
		const weather = document.createElement("span");
		weather.className = "popup-weather";
		weather.append(...metrics.map(weatherPiece));
		metadata.append(weather);
	}
	const sourceLabel = activitySourceLabel(activity);
	if (sourceLabel) {
		const source = document.createElement("span");
		source.className = "popup-activity-source";
		const iconUrl = activity.source && activitySourceIcons[activity.source];
		if (iconUrl) {
			const icon = document.createElement("img");
			icon.src = iconUrl;
			icon.alt = "";
			icon.width = 14;
			icon.height = 14;
			source.append(icon);
		}
		source.append(document.createTextNode(sourceLabel));
		metadata.append(source);
	}
	if (metadata.childElementCount) content.append(metadata);
	return content;
}

function renderWorkoutPopup(node: HTMLElement, activity: Activity) {
	const render = (workout: Activity) =>
		node.replaceChildren(
			createActivityPopupContent(workout, activityDisplayLabel(workout)),
		);
	render(activity);
	return { update: render };
}

function showSelectionPopup(activity: Activity) {
	if (!map || window.innerWidth <= 800) return;
	const overview = map.getZoom() < ROUTE_DETAIL_ZOOM;
	selectionPopup?.remove();
	selectionPopupIsOverview = overview;
	const content = createActivityPopupContent(
		activity,
		names[activity.id] ?? activity.title,
	);
	const point = overview
		? routeCenter(activity.route)
		: activity.route[Math.floor(activity.route.length / 2)];
	const projected = map.project(point);
	const cardEdge = activityPanel.getBoundingClientRect().right + 16;
	const mapWidth = map.getContainer().clientWidth;
	const roomLeft = projected.x - cardEdge;
	const roomRight = mapWidth - projected.x - 16;
	const width = Math.min(284, Math.max(180, mapWidth - cardEdge - 24));
	content.style.inlineSize = `${width - 28}px`;
	const anchor =
		roomLeft >= width / 2 && roomRight >= width / 2
			? "bottom"
			: roomRight > roomLeft
				? "left"
				: "right";
	selectionPopup = new maplibregl.Popup({
		closeButton: false,
		closeOnClick: false,
		offset: 12,
		anchor,
		maxWidth: `${width}px`,
		className: "activity-popup",
	})
		.setLngLat(point)
		.setDOMContent(content)
		.addTo(map);
}

function ensureSelectedOverviewVisible(activity: Activity) {
	if (!map || map.getZoom() >= ROUTE_DETAIL_ZOOM) return;
	const point = map.project(routeCenter(activity.route));
	const mapRect = mapContainer.getBoundingClientRect();
	const panelRect = activityPanel.getBoundingClientRect();
	const minX =
		window.innerWidth > 800 ? panelRect.right - mapRect.left + 110 : 80;
	const maxX = mapContainer.clientWidth - 100;
	const desiredX = Math.max(Math.min(minX, maxX), Math.min(point.x, maxX));
	const minY = window.innerWidth > 800 ? 100 : 130;
	const maxY =
		window.innerWidth > 800
			? mapContainer.clientHeight - 100
			: panelRect.top - mapRect.top - 120;
	const desiredY = Math.max(Math.min(minY, maxY), Math.min(point.y, maxY));
	if (Math.abs(point.x - desiredX) > 1 || Math.abs(point.y - desiredY) > 1)
		map.panBy([desiredX - point.x, desiredY - point.y], {
			duration: 250,
		});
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
	element.style.display = map.getZoom() >= ROUTE_DETAIL_ZOOM ? "" : "none";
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
	element.style.display = map.getZoom() >= ROUTE_DETAIL_ZOOM ? "" : "none";
	kilometerMarkers.push(
		new maplibregl.Marker({ element, anchor: "center" })
			.setLngLat(point)
			.addTo(map),
	);
}

function routeProgressStroke(
	instance: MapLibreMap,
	route: Activity["route"],
	currentPoint: [number, number],
	segmentIndex: number,
): string {
	// Draw only the last 24 screen pixels above the kilometer markers.
	const origin = instance.project(currentPoint);
	const points = ["0,0"];
	let previous = origin;
	let remaining = 24;
	for (let index = segmentIndex - 1; index >= 0 && remaining > 0; index--) {
		const point = instance.project(route[index]);
		const distance = previous.dist(point);
		const fraction = distance > remaining ? remaining / distance : 1;
		const x = previous.x + (point.x - previous.x) * fraction - origin.x;
		const y = previous.y + (point.y - previous.y) * fraction - origin.y;
		points.push(`${x},${y}`);
		remaining -= distance;
		previous = point;
	}
	return points.join(" ");
}

function animateActivity(activity: Activity) {
	const instance = map;
	const line = instance?.getSource("selected-route") as
		| GeoJSONSource
		| undefined;
	if (!instance || !line || activity.route.length < 2) return;
	clearRouteMarkers();
	const route = activity.route;
	const loopRoute = isLoopRoute(route, activity.distanceKm);
	const duration = activity.distanceKm * 650;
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
	let segmentIndex = 1;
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
	showEndpointMarker(route[0], "起", loopRoute ? [-12, 0] : [0, 0]);
	const reduceMotion = window.matchMedia(
		"(prefers-reduced-motion: reduce)",
	).matches;
	let stroke: SVGPolylineElement | undefined;
	if (!reduceMotion) {
		// Kilometer labels are DOM markers, so the playback head needs the same layer.
		const element = document.createElement("div");
		element.className = `activity-progress-marker ${activity.kind}`;
		element.setAttribute("aria-hidden", "true");
		element.style.display =
			instance.getZoom() >= ROUTE_DETAIL_ZOOM ? "" : "none";
		const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
		svg.setAttribute("width", "1");
		svg.setAttribute("height", "1");
		stroke = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
		svg.append(stroke);
		element.append(svg);
		progressMarker = new maplibregl.Marker({
			element,
			anchor: "center",
			subpixelPositioning: true,
		})
			.setLngLat(route[0])
			.addTo(instance);
	}
	let startedAt: number | undefined;
	const draw = (progress: number) => {
		const targetDistance = totalDistance * progress;
		while (
			segmentIndex < route.length - 1 &&
			distances[segmentIndex] < targetDistance
		)
			segmentIndex++;
		const currentPoint = positionAtDistance(targetDistance);
		line.setData({
			type: "FeatureCollection",
			features: [
				{
					type: "Feature",
					properties: { kind: activity.kind },
					geometry: {
						type: "LineString",
						coordinates: [...route.slice(0, segmentIndex), currentPoint],
					},
				},
			],
		});
		if (progressMarker && stroke) {
			progressMarker.setLngLat(currentPoint);
			stroke.setAttribute(
				"points",
				routeProgressStroke(instance, route, currentPoint, segmentIndex),
			);
		}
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
	const finish = () => {
		stopRoutePlayback();
		draw(1);
		selectionAnimationComplete = true;
		showSelectionPopup(activity);
	};
	finishSelectedAnimation = finish;
	if (reduceMotion) {
		finish();
		return;
	}
	const frame = (now: number) => {
		startedAt ??= now;
		const progress = Math.min((now - startedAt) / duration, 1);
		draw(progress);
		if (progress < 1) {
			animationFrame = requestAnimationFrame(frame);
		} else {
			finish();
		}
	};
	animationFrame = requestAnimationFrame(frame);
}

function fitToActivities(
	items: Activity[],
	cityVisits = collectCities(items),
	visitedRegions?: RegionCollection,
) {
	if (!map) return;
	setRegionalOverview(false);
	const bounds = new maplibregl.LngLatBounds();
	for (const activity of items) {
		for (const point of activity.route) bounds.extend(point);
	}
	for (const city of cityVisits) bounds.extend([city.longitude, city.latitude]);
	for (const region of visitedRegions?.features ?? []) {
		const polygons =
			region.geometry.type === "Polygon"
				? [region.geometry.coordinates]
				: region.geometry.coordinates;
		for (const polygon of polygons) {
			for (const point of polygon[0]) bounds.extend(point as MapPoint);
		}
	}
	if (bounds.isEmpty()) return;
	map.fitBounds(bounds, {
		padding: mapPadding(),
		maxZoom: items.length === 1 ? 15 : 12,
		duration: 500,
	});
}

function setRegionalOverview(expanded: boolean) {
	if (!map || !mapReady || expandedRegionalOverview === expanded) return;
	expandedRegionalOverview = expanded;
	for (const layer of cityLayers)
		map.setLayerZoomRange(
			layer,
			expanded ? 0 : CITY_DETAIL_ZOOM,
			ROUTE_DETAIL_ZOOM,
		);
	for (const layer of [
		"region-count-circles",
		"region-count-labels",
		"region-single-city-dots",
		"region-single-city-hits",
	])
		map.setLayoutProperty(layer, "visibility", expanded ? "none" : "visible");
}

function mapPadding() {
	const zoomButton = mapContainer
		.querySelector(".maplibregl-ctrl-zoom-in")
		?.getBoundingClientRect();
	const zoomInset = zoomButton?.width
		? Math.ceil(
				mapContainer.getBoundingClientRect().right - zoomButton.left + 16,
			)
		: 0;
	if (window.innerWidth <= 800) {
		const toolbarBottom =
			mapContainer.parentElement
				?.querySelector(".activity-toolbar")
				?.getBoundingClientRect().bottom ?? 64;
		const top = Math.max(78, Math.round(toolbarBottom) + 14);
		const wantedBottom =
			mobileSheetMode === "focused"
				? 300
				: mobileSheetMode === "short"
					? Math.min(350, window.innerHeight - 96) + 14
					: Math.round(window.innerHeight * 0.8) + 14;
		return {
			top,
			bottom: Math.max(
				0,
				Math.min(wantedBottom, window.innerHeight - top - 40),
			),
			left: 28,
			right: Math.max(28, zoomInset),
		};
	}
	return {
		top: 160,
		bottom: 80,
		left: Math.round(activityPanel.getBoundingClientRect().right + 24),
		right: Math.max(70, zoomInset),
	};
}

function focusCity(city: CityVisit) {
	if (city.activityIds.length === 1) {
		const activity = filtered.find((item) => item.id === city.activityIds[0]);
		if (activity) {
			focusActivity(activity);
			return;
		}
	}
	preserveViewport = true;
	clearSelection();
	preserveViewport = false;
	if (!map) return;
	const bounds = new maplibregl.LngLatBounds();
	for (const activity of filtered) {
		if (!city.activityIds.includes(activity.id)) continue;
		for (const point of activity.route) bounds.extend(point);
	}
	if (bounds.isEmpty()) return;
	map.fitBounds(bounds, {
		padding: mapPadding(),
		maxZoom: 12,
		duration: 650,
	});
}

function focusActivity(
	activity: Activity,
	toggleOnRepeat = true,
	updateUrl = true,
) {
	if (activity.route.length < 2) {
		if (toggleOnRepeat && activityWithoutTrack?.id === activity.id) {
			clearSelection(updateUrl, true);
			return;
		}
		keepViewportOnOverviewLoad = true;
		clearSelection(false, true);
		activityWithoutTrack = activity;
		map?.stop();
		workoutPopupOpen = true;
		if (updateUrl) syncActivityUrl(activity.id);
		if (window.innerWidth <= 800) mobileSheetMode = "focused";
		else void scrollActivityIntoView(activity.id);
		return;
	}
	activityWithoutTrack = undefined;
	if (selectedActivityId === activity.id) {
		if (toggleOnRepeat) showAllRoutesAtCurrentZoom();
		else if (updateUrl) syncActivityUrl(activity.id);
		return;
	}
	if (!map || !mapReady) {
		pendingActivity = activity;
		if (window.innerWidth <= 800) mobileSheetMode = "focused";
		if (updateUrl) syncActivityUrl(activity.id);
		return;
	}
	const center = map.getCenter();
	previousMapView = {
		center: [center.lng, center.lat],
		zoom: map.getZoom(),
		bearing: map.getBearing(),
		pitch: map.getPitch(),
	};
	focusCameraSettled = false;
	selectionZoomChanged = false;
	stopAnimation();
	selectedActivityId = activity.id;
	if (updateUrl) syncActivityUrl(activity.id);
	if (window.innerWidth <= 800) mobileSheetMode = "focused";
	renderRoutes(filtered, cities);
	showSelectedOverview(activity);
	void scrollActivityIntoView(activity.id);
	const request = new AbortController();
	routeRequest = request;
	void tick().then(async () => {
		let route = activity.route;
		try {
			const response = await fetch(
				url(`/data/activity-routes/${activityRouteKey(activity.id)}.json`),
				{ signal: request.signal },
			);
			if (response.ok) route = await response.json();
		} catch {
			// The rendered overview is also usable if the detailed route is unavailable.
		}
		if (request.signal.aborted || !map || selectedActivityId !== activity.id)
			return;
		detailedActivity = { ...activity, route };
		if (mapReady) drawDetailedRoute(detailedActivity);
	});
}

function showSelectedOverview(activity: Activity) {
	const source = map?.getSource("selected-route-overview") as
		| GeoJSONSource
		| undefined;
	source?.setData({
		type: "Feature",
		properties: { kind: activity.kind },
		geometry: { type: "Point", coordinates: routeCenter(activity.route) },
	});
}

function drawDetailedRoute(activity: Activity) {
	if (!map) return;
	const bounds = new maplibregl.LngLatBounds();
	for (const point of activity.route) bounds.extend(point);
	map.fitBounds(bounds, {
		padding: mapPadding(),
		maxZoom: 16,
		duration: 850,
	});
	map.once("moveend", () => {
		if (selectedActivityId === activity.id) focusCameraSettled = true;
	});
	animateActivity(activity);
}

async function selectBestEffortActivity(activity: Activity) {
	selectedYear = "all";
	selectedDay = null;
	await tick();
	focusActivity(activity, false);
}

function showAllRoutesAtCurrentZoom(updateUrl = true) {
	if (updateUrl) syncActivityUrl(null);
	const view = previousMapView;
	const restoreView = !selectionZoomChanged;
	preserveViewport = true;
	pendingActivity = undefined;
	stopAnimation();
	selectedActivityId = null;
	previousMapView = null;
	focusCameraSettled = false;
	selectionZoomChanged = false;
	if (mobileSheetMode === "focused") mobileSheetMode = "short";
	void tick().then(() => {
		renderRoutes(filtered, cities);
		preserveViewport = false;
		if (view && restoreView) map?.easeTo({ ...view, duration: 650 });
	});
}

function openWorkout(event: MouseEvent, activity: Activity) {
	if (
		event.button !== 0 ||
		event.metaKey ||
		event.ctrlKey ||
		event.shiftKey ||
		event.altKey
	)
		return;
	event.preventDefault();
	focusActivity(activity);
}

async function scrollActivityIntoView(
	id: string,
	behavior: ScrollBehavior = "smooth",
) {
	await tick();
	const row = [
		...activityPanel.querySelectorAll<HTMLElement>(
			".activity-items .activity-item",
		),
	].find((item) => item.dataset.activityId === id);
	const entry = row?.closest<HTMLElement>(".activity-entry");
	const list = entry?.closest<HTMLElement>(".activity-items");
	if (!entry || !list || list.clientHeight === 0) return;
	const rowRect = entry.getBoundingClientRect();
	const listRect = list.getBoundingClientRect();
	if (rowRect.top >= listRect.top && rowRect.bottom <= listRect.bottom) return;
	list.scrollTo({
		top:
			list.scrollTop +
			rowRect.top -
			listRect.top -
			(listRect.height - rowRect.height) / 2,
		behavior,
	});
}

async function scrollMobileActivitiesIntoView() {
	if (window.innerWidth > 800) return;
	await tick();
	const card = activityPanel.querySelector<HTMLElement>(".activity-card");
	const section = card?.querySelector<HTMLElement>(".activity-section");
	if (!card || !section) return;
	card.scrollTop +=
		section.getBoundingClientRect().top - card.getBoundingClientRect().top - 8;
}

async function resetActivityScroll() {
	await tick();
	for (const scroller of activityPanel.querySelectorAll<HTMLElement>(
		".activity-card, .activity-items, .goal-content",
	)) {
		scroller.scrollTop = 0;
	}
}

function selectKind(kind: ActivityTab) {
	if (usesStandaloneNavigation()) {
		visitActivityIndex(kind);
		return;
	}
	applyCategory(kind);
	syncActivityUrl(null);
}

function applyCategory(kind: ActivityTab) {
	clearSelection(false);
	selectedKind = kind;
	selectedYear = "all";
	selectedDay = null;
	mobileSheetTab = "activities";
	mobileSheetMode = "short";
	void resetActivityScroll();
}

function selectYear(year: string) {
	clearSelection();
	selectedYear = year;
	selectedDay = null;
}

async function selectHeatmapDay(day: string) {
	// Let the new day's routes determine the map view.
	clearSelection(true, true);
	selectedDay = selectedDay === day ? null : day;
	if (!selectedDay) return;
	if (window.innerWidth <= 800) {
		void scrollMobileActivitiesIntoView();
		return;
	}

	await tick();
	if (selectedDay !== day || displayedActivities.length !== 1) return;
	const [activity] = displayedActivities;
	focusActivity(activity, false);
}

function returnToMobileActivities() {
	if (standalone) {
		visitActivityIndex(selectedKind);
		return;
	}
	const keepViewport = Boolean(activityWithoutTrack);
	clearSelection(false, keepViewport);
	syncActivityUrl(null);
	mobileSheetMode = "short";
	mobileSheetTab = "activities";
	if (!keepViewport) fitToActivities(filtered, cities);
}

function sheetIsAtTop() {
	return (activityPanel.querySelector(".activity-card")?.scrollTop ?? 0) <= 1;
}

function scrollYears(scroller: HTMLDivElement) {
	const view = OverlayScrollbars(
		{
			target: scroller,
			elements: { viewport: scroller },
			scrollbars: { slot: scroller.parentElement },
		},
		{
			overflow: { x: "scroll", y: "hidden" },
			scrollbars: {
				theme: "year-scroll-progress scrollbar-auto",
				autoHide: "scroll",
				autoHideDelay: 600,
			},
		},
	);
	const scroll = (event: WheelEvent) => {
		if (
			event.ctrlKey ||
			event.shiftKey ||
			Math.abs(event.deltaX) >= Math.abs(event.deltaY)
		)
			return;

		const unit =
			event.deltaMode === WheelEvent.DOM_DELTA_LINE
				? 16
				: event.deltaMode === WheelEvent.DOM_DELTA_PAGE
					? scroller.clientWidth
					: 1;
		const next = Math.min(
			scroller.scrollWidth - scroller.clientWidth,
			Math.max(0, scroller.scrollLeft + event.deltaY * unit),
		);
		if (next === scroller.scrollLeft) return;
		event.preventDefault();
		scroller.scrollLeft = next;
	};
	scroller.addEventListener("wheel", scroll, { passive: false });
	return {
		destroy() {
			scroller.removeEventListener("wheel", scroll);
			view.destroy();
		},
	};
}

function onSheetTouchStart(event: TouchEvent) {
	sheetTouch = null;
	if (
		window.innerWidth > 800 ||
		mobileSheetTab !== "activities" ||
		mobileSheetMode === "focused" ||
		event.touches.length !== 1 ||
		(event.target instanceof Element &&
			event.target.closest(".sheet-grabber, .year-selector"))
	)
		return;
	const { clientX: x, clientY: y } = event.touches[0];
	sheetTouch = { x, y, lastY: y, pullFrom: sheetIsAtTop() ? y : null };
}

function onSheetTouchMove(event: TouchEvent) {
	if (event.touches.length !== 1) {
		sheetTouch = null;
		return;
	}
	if (!sheetTouch || mobileSheetMode !== "expanded") return;
	const { clientX: x, clientY: y } = event.touches[0];
	const pullingDown = y > sheetTouch.lastY;
	sheetTouch.lastY = y;
	if (!pullingDown || !sheetIsAtTop()) {
		sheetTouch.pullFrom = null;
		return;
	}
	sheetTouch.pullFrom ??= y;
	if (
		y - sheetTouch.pullFrom > 36 &&
		y - sheetTouch.y > Math.abs(x - sheetTouch.x)
	) {
		sheetTouch = null;
		mobileSheetMode = "short";
	}
}

function onSheetTouchEnd(event: TouchEvent) {
	const start = sheetTouch;
	sheetTouch = null;
	const touch = event.changedTouches[0];
	if (!start || !touch) return;
	const distance = touch.clientY - start.y;
	if (Math.abs(distance) <= Math.abs(touch.clientX - start.x)) return;
	if (distance < -36 && mobileSheetMode === "short") {
		mobileSheetMode = "expanded";
	} else if (
		mobileSheetMode === "expanded" &&
		start.pullFrom !== null &&
		touch.clientY - start.pullFrom > 36 &&
		sheetIsAtTop()
	) {
		mobileSheetMode = "short";
	}
}

function onSheetWheel(event: WheelEvent) {
	if (
		window.innerWidth > 800 ||
		Math.abs(event.deltaX) >= Math.abs(event.deltaY) ||
		mobileSheetTab !== "activities" ||
		(event.target instanceof Element && event.target.closest(".year-selector"))
	)
		return;
	if (mobileSheetMode === "short" && event.deltaY > 0) {
		event.preventDefault();
		mobileSheetMode = "expanded";
	} else if (
		mobileSheetMode === "expanded" &&
		event.deltaY < 0 &&
		sheetIsAtTop()
	) {
		event.preventDefault();
		mobileSheetMode = "short";
	}
}

function changeMobileSheetTab(tab: SheetTab) {
	mobileSheetTab = tab;
	if (tab !== "activities") mobileSheetMode = "short";
	void resetActivityScroll();
}

function changeMobileSheetMode(mode: SheetMode) {
	if (mobileSheetTab !== "activities" && mode === "expanded") return;
	if (mobileSheetMode === "focused" && mode === "short") {
		returnToMobileActivities();
		return;
	}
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
	<div bind:this={mapContainer} class="activity-map transition-swup-fade" aria-label="跑步、徒步、步行和骑行轨迹地图"></div>
	{#if activityWithoutTrack && workoutPopupOpen}
		<section class="workout-popup transition-swup-fade" aria-label="活动详情" use:renderWorkoutPopup={activityWithoutTrack}></section>
	{/if}
	<div class="activity-toolbar">
		<div class="toolbar-start">
			<SiteMenu currentPath="/activities/" currentLabel="活动" />
			<div class="activity-switch toolbar-secondary" role="group" aria-label="筛选活动类型">
				<div bind:this={kindScroller} class="toolbar-segment-content">
					{#each activityTabs as tab}
						<button class:active={selectedKind === tab} aria-pressed={selectedKind === tab} onclick={() => selectKind(tab)}>{tab === "all" ? "全部" : tab === "other" ? "其他运动" : activityLabel(tab)}</button>
					{/each}
				</div>
			</div>
		</div>
		<LightDarkSwitch />
	</div>

	{#snippet trackCardMeta(activity: Activity)}
		<span class="activity-card-meta">
			<span class="activity-card-meta-piece"><Icon icon="material-symbols:schedule-rounded" width="15" height="15" /><span>{formatActivityDate(activity.date)}</span></span>
			<span class="activity-card-meta-piece"><Icon icon={activityTrackIcon(activity.kind)} width="15" height="15" /><span>{activity.distanceKm.toFixed(1)} 公里</span></span>
			<span class="activity-card-meta-piece"><Icon icon="material-symbols:speed-rounded" width="15" height="15" /><span>{formatActivityMotion(activity)}</span></span>
		</span>
	{/snippet}
	{#snippet activityRow(activity: Activity)}
		<button class="activity-item activity-card-row" data-activity-id={activity.id} aria-label={`${names[activity.id] ?? activity.title}，${formatActivityDate(activity.date)}，${activityLabel(activity.kind)} ${activity.distanceKm.toFixed(1)} 公里，${activity.kind === "ride" ? "均速" : "配速"} ${formatActivityMotion(activity)}`} aria-pressed={displayedActivityId === activity.id} onclick={() => focusActivity(activity)}>
			<RouteThumbnail id={activity.id} route={activity.route} kind={activity.kind} />
			<span class="activity-card-copy">
				<strong class="activity-card-title">{names[activity.id] ?? activity.title}</strong>
				{@render trackCardMeta(activity)}
			</span>
		</button>
	{/snippet}
	{#snippet otherActivityRow(activity: Activity, kind: ActivityTab)}
		<a class="activity-item activity-card-row" data-activity-id={activity.id} href={activityDetailHref(activity.id, kind)} aria-current={displayedActivityId === activity.id ? "page" : undefined} onclick={(event) => openWorkout(event, activity)}>
			<span class="other-symbol"><Icon icon={activity.kind === "volleyball" ? "material-symbols:sports-volleyball-rounded" : activity.kind === "swim" ? "material-symbols:pool-rounded" : activity.kind === "strength" || activity.kind === "workout" ? "material-symbols:fitness-center-rounded" : activity.kind === "yoga" ? "material-symbols:self-improvement-rounded" : activity.kind === "elliptical" ? "iconoven:elliptical-trainer" : activity.kind === "stair" ? "mingcute:stair-stepper-line" : activity.kind === "indoor_walk" ? "material-symbols:directions-walk-rounded" : "material-symbols:directions-run-rounded"} width="23" height="23" /></span>
			<span class="activity-card-copy"><strong class="activity-card-title">{activityDisplayLabel(activity)}</strong><span class="activity-card-meta"><span class="activity-card-meta-piece"><Icon icon="material-symbols:schedule-rounded" width="15" height="15" /><span>{formatActivityDate(activity.date)}</span></span><span class="activity-card-meta-piece"><Icon icon="material-symbols:timer-rounded" width="15" height="15" /><span>{Math.round(activity.durationMinutes)} 分钟</span></span>{#if activity.distanceKm > 0}<span class="activity-card-meta-piece"><Icon icon="material-symbols:straighten-rounded" width="15" height="15" /><span>{activity.distanceKm.toFixed(1)} 公里</span></span>{/if}</span></span>
		</a>
	{/snippet}

	<aside bind:this={activityPanel} class:sheet-expanded={mobileSheetMode === "expanded"} class:sheet-focused={mobileSheetMode === "focused"} class:sheet-goals={mobileSheetTab === "goals"} class:sheet-day-filtered={selectedDay !== null} class:sheet-dragging={sheetDragging} class:standalone class="activity-panel transition-swup-fade" aria-label="轨迹详情" style:height={sheetDragHeight === null ? undefined : `${sheetDragHeight}px`} ontouchstart={onSheetTouchStart} ontouchmove={onSheetTouchMove} ontouchend={onSheetTouchEnd} ontouchcancel={() => (sheetTouch = null)} onwheel={onSheetWheel}>
		{#if !standalone}<div class="mobile-sheet-top"><MobileSheetControls mode={mobileSheetMode} activeTab={mobileSheetTab} showGoals={selectedKind === "all" || selectedKind === "run"} showData={selectedKind === "run" || selectedKind === "hike" || selectedKind === "ride"} goalLabel={selectedKind === "run" ? "跑量" : "目标"} onModeChange={changeMobileSheetMode} onTabChange={changeMobileSheetTab} onDragHeight={updateSheetDragHeight} onDragEnd={finishSheetDrag} /></div>{/if}
		{#if focusedActivity}<div class="focused-activity"><MobileActivityDetail activity={focusedActivity} title={names[focusedActivity.id] ?? focusedActivity.title} dateLabel={formatActivityDate(focusedActivity.date)} {standalone} onBack={returnToMobileActivities} /></div>{/if}
		{#if overviewStatus !== "ready"}
			<section class="activity-card overview-status" aria-label="沿途记录">
				{#if overviewStatus === "failed"}
					<p class="empty" role="status">活动列表加载失败。</p>
					<button type="button" class="btn-plain" onclick={() => void loadActivityOverview?.()}>重试</button>
				{:else}
					<p class="empty" role="status">正在加载活动列表…</p>
				{/if}
			</section>
		{:else}
		{#if selectedKind === "all" || selectedKind === "run" || selectedKind === "hike" || selectedKind === "ride"}<div class="goal-content" class:mobile-hidden={mobileSheetTab === "activities" || mobileSheetMode === "focused"}><ActivityGoalCards {activities} kind={selectedKind} mobileSection={mobileSheetTab === "data" ? "data" : "goals"} onSelectActivity={selectBestEffortActivity} /></div>{/if}
		<section class="activity-card" class:mobile-hidden={mobileSheetTab !== "activities" || mobileSheetMode === "focused"} class:day-filtered={selectedDay !== null} aria-label="沿途记录">
			<div class="panel-intro"><h1>{activityCategoryTitle(selectedKind)}</h1></div>
			<div class="heatmap-section">
				<div class="heatmap-heading">
					<h2>活动热力图</h2>
					{#if years.length > 0}<div class="year-selector" role="group" aria-label="筛选年份"><button class:active={selectedYear === "all"} aria-pressed={selectedYear === "all"} onclick={() => selectYear("all")}>全部</button><div class="year-scroll-frame"><div class="year-scroll" use:scrollYears>{#each years as year}<button class:active={selectedYear === String(year)} aria-pressed={selectedYear === String(year)} onclick={() => selectYear(String(year))}>{year}</button>{/each}</div></div></div>{/if}
				</div>
				{#if heatmap}
					<div class="heatmap-scroll" role="region" tabindex="0" aria-label={`${heatmapYear}年活动热力图`}>
						<div class="heatmap-calendar" style:--heatmap-week-count={heatmap.weekCount}>
							<div class="heatmap-months" aria-hidden="true">
								{#each heatmap.months as month}<span style={`left: ${(month.week / heatmap.weekCount) * 100}%`}>{month.label}</span>{/each}
							</div>
							<div class="heatmap-days" class:day-selected={selectedDay !== null}>
								{#each heatmap.days as day}
									{#if day && day.count > 0}<button class={`heatmap-day level-${day.level}`} class:selected={selectedDay === day.date} style:background={selectedKind === "all" ? allHeatmapFill(day.segments) : undefined} title={`${day.date} · ${day.count} 次 · ${day.distanceKm.toFixed(1)} km`} aria-label={`${day.date}，${day.count} 次活动`} aria-pressed={selectedDay === day.date} onclick={() => selectHeatmapDay(day.date)}></button>
									{:else if day}<span class={`heatmap-day level-${day.level}`}></span>
									{:else}<span class="heatmap-day empty"></span>{/if}
								{/each}
							</div>
						</div>
					</div>
					{#if selectedKind === "all"}<div class="heatmap-legend" aria-label="活动颜色说明"><span><i style:background={heatmapGroupColors.run}></i>跑步</span><span><i style:background={heatmapGroupColors.hike}></i>徒步</span><span><i style:background={heatmapGroupColors.walk}></i>步行</span><span><i style:background={heatmapGroupColors.ride}></i>骑行</span><span><i style:background={heatmapGroupColors.other}></i>其他运动</span></div>{/if}
				{/if}
				<div class="heatmap-summary" class:without-distance={selectedKind === "other"} aria-label="活动统计">
					<div><Icon icon="material-symbols:fitness-center-rounded" width="19" height="19" /><span><small>总运动次数</small><strong>{selectedActivities.length} 次</strong></span></div>
					<div><Icon icon="material-symbols:schedule-rounded" width="19" height="19" /><span><small>总时间</small><strong>{formatTotalTime(durationMinutes)}</strong></span></div>
					{#if selectedKind !== "other"}<div><Icon icon="material-symbols:route-rounded" width="19" height="19" /><span><small>总距离</small><strong>{distance.toFixed(1)} 公里</strong></span></div>{/if}
				</div>
			</div>
			<div class="activity-section">
				<div class="activity-heading"><h2>{selectedKind === "other" ? "其他运动" : selectedKind === "all" && selectedDay ? "活动" : "活动轨迹"}{selectedDay ? ` · ${selectedDay}` : ""}</h2></div>
				{#if displayedActivities.length > 0}
					<div class="activity-items">
						{#each displayedActivities as activity (activity.id)}
							<div class="activity-entry" class:selected={displayedActivityId === activity.id}>
								{#if isTrackKind(activity.kind)}{@render activityRow(activity)}{:else}{@render otherActivityRow(activity, selectedKind)}{/if}
								{#if activity.race || activity.runningRecords?.length}
									<div class="activity-entry-badges"><ActivityBadges {activity} /></div>
								{/if}
							</div>
						{/each}
					</div>
				{:else}
					<p class="empty">{activities.length ? "这个筛选下没有活动。" : "活动数据尚未接入。"}</p>
				{/if}
			</div>
		</section>
		{/if}
	</aside>
</div>

<style lang="scss">
	@use "../../../styles/activity-card" as sharedCard;
	@use "../../../styles/nav-segment" as segment;
	.activity-stage { --activity-edge: 1rem; --panel-width: min(40rem, calc(100% - 2 * var(--activity-edge))); position: relative; width: 100%; height: 100svh; overflow: hidden; background: var(--activity-stage-bg); color: var(--activity-text); }
	.activity-stage.kind-run { --heat-1: #f6e3d1; --heat-2: #efc7a2; --heat-3: #e7aa7c; --heat-4: #d98c58; }
	.activity-stage.kind-hike { --heat-1: #dce6f4; --heat-2: #b6c9e4; --heat-3: #7896c3; --heat-4: #385a8d; }
	.activity-stage.kind-ride { --heat-1: #cbe9dc; --heat-2: #91cbb4; --heat-3: #5da88d; --heat-4: #2d8068; }
	.activity-stage.kind-walk { --heat-1: #ddd6ee; --heat-2: #bdb0dc; --heat-3: #9985c6; --heat-4: #735ca7; }
	.activity-stage.kind-other { --heat-1: #cfdeec; --heat-2: #9ebfdc; --heat-3: #6a9dc5; --heat-4: #3d759f; }
	.mobile-sheet-top, .focused-activity { display: none; }
	.activity-item[href] { text-decoration: none; }
	.activity-map { position: absolute; inset: 0; }
	.activity-toolbar { position: absolute; z-index: 50; top: calc(var(--activity-edge) + env(safe-area-inset-top)); inset-inline: var(--activity-edge); display: flex; align-items: start; gap: .75rem; container: blog-toolbar / inline-size; }
	.activity-toolbar :global(.theme-control) { flex: none; margin-inline-start: auto; }
	.activity-switch { @include segment.group; overflow: clip; padding: 0; }
	.toolbar-segment-content { display: flex; min-width: 0; gap: inherit; padding: .35rem; scroll-padding-inline: .35rem; }
	.activity-switch button, .year-selector button { @include segment.item; }
	.activity-switch button.active, .year-selector button.active { @include segment.selected; }
	.kind-run .activity-switch button.active { background: rgba(231, 152, 104, .24); color: #b95d36; }
	.kind-hike .activity-switch button.active { background: rgba(120, 150, 195, .24); color: #34527e; }
	.kind-ride .activity-switch button.active { background: rgba(101, 173, 142, .24); color: #277a61; }
	.kind-walk .activity-switch button.active { background: rgba(163, 149, 208, .24); color: #7159a4; }
	.kind-other .activity-switch button.active { background: rgba(107, 158, 199, .24); color: #386f99; }
	.activity-switch button:hover:not(.active), .year-selector button:hover:not(.active) { background: var(--nav-hover); }
	:global(.dark) .kind-run .activity-switch button.active { color: #f1a17b; }
	:global(.dark) .kind-hike .activity-switch button.active { color: #abc3ea; }
	:global(.dark) .kind-ride .activity-switch button.active { color: #87c8ab; }
	:global(.dark) .kind-walk .activity-switch button.active { color: #b7a6e5; }
	:global(.dark) .kind-other .activity-switch button.active { color: #a3c9e6; }
	.activity-panel { --thumbnail-size: 3rem; position: absolute; top: 5.5rem; left: var(--activity-edge); display: flex; flex-direction: column; gap: .75rem; width: var(--panel-width); height: min(48rem, calc(100svh - 6.75rem)); }
	.activity-card { border-radius: 1rem; background: var(--activity-surface); }
	.activity-card { @include sharedCard.shell; --activity-card-inline-padding: 1.1rem; display: flex; flex: 1; flex-direction: column; min-height: 0; overflow: hidden; padding-inline: 0; padding-bottom: 0; }
	.activity-card.overview-status { align-items: start; gap: .55rem; padding-inline: var(--activity-card-inline-padding); }
	.overview-status .empty { margin: 0; }
	.activity-card.day-filtered { flex: none; }
	.activity-card.day-filtered .activity-section { flex: none; }
	.panel-intro, .heatmap-legend, .heatmap-summary, .activity-section { padding-inline: var(--activity-card-inline-padding); }
	.panel-intro { display: flex; align-items: baseline; gap: .7rem; }
	.panel-intro h1 { @include sharedCard.heading; }
	.panel-intro p { margin: 0; color: var(--activity-muted); font-size: .78rem; }
	.heatmap-section { min-height: 0; margin-top: .75rem; }
	.heatmap-heading { display: flex; align-items: center; justify-content: space-between; gap: .65rem; padding-inline-start: var(--activity-card-inline-padding); margin-bottom: .35rem; }
	.heatmap-heading h2 { margin: 0; white-space: nowrap; }
	.year-selector { --year-button-height: 1.875rem; display: flex; align-items: flex-start; max-width: 72%; min-width: 0; }
	.year-selector button { display: inline-flex; align-items: center; justify-content: center; flex: none; box-sizing: border-box; block-size: var(--year-button-height); padding: 0 .55rem; border: 1px solid var(--activity-border); font-size: .78rem; }
	.year-selector > button { margin-inline-end: .35rem; }
	.year-scroll-frame { position: relative; min-width: 0; }
	.year-scroll-frame::before { position: absolute; inset-block-start: 0; inset-inline-start: 0; z-index: 1; width: 1px; block-size: var(--year-button-height); background: var(--activity-border); content: ""; pointer-events: none; }
	.year-scroll { display: flex; gap: .2rem; min-width: 0; padding: 0 var(--activity-card-inline-padding) .35rem .35rem; overflow-x: auto; overflow-y: hidden; overscroll-behavior-x: contain; touch-action: pan-x; scrollbar-width: none; }
	.year-scroll::-webkit-scrollbar { height: 0; }
	.year-scroll-frame :global(.year-scroll-progress) { --os-size: 3px; --os-handle-border-radius: 3px; inset-inline: .35rem var(--activity-card-inline-padding); }
	h2 { margin: 0 0 .4rem; color: var(--activity-faint); font-size: .78rem; font-weight: 700; }
	.heatmap-scroll { width: 100%; padding-inline: var(--activity-card-inline-padding); overflow-y: hidden; overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none; }
	.heatmap-scroll::-webkit-scrollbar { height: 0; }
	.heatmap-calendar {
		--heatmap-cell: 10px;
		--heatmap-gap: 1px;
		--heatmap-grid-padding: 4px;
		min-width: calc(var(--heatmap-week-count) * (var(--heatmap-cell) + var(--heatmap-gap)) - var(--heatmap-gap) + 2 * var(--heatmap-grid-padding));
	}
	.heatmap-months { position: relative; height: 1rem; color: var(--activity-faint); font-size: .62rem; }
	.heatmap-months span { position: absolute; top: 0; white-space: nowrap; }
	.heatmap-days { display: grid; box-sizing: border-box; isolation: isolate; grid-template-rows: repeat(7, var(--heatmap-cell)); grid-auto-flow: column; grid-auto-columns: minmax(var(--heatmap-cell), 1fr); gap: var(--heatmap-gap); padding: var(--heatmap-grid-padding); }
	.heatmap-day { width: 100%; height: var(--heatmap-cell); border-radius: 2px; background: var(--activity-empty); transition: opacity 260ms ease, transform 260ms ease; }
	.heatmap-day.empty { background: transparent; }
	.heatmap-day.level-1 { background: var(--heat-1, #f0d2b4); }
	.heatmap-day.level-2 { background: var(--heat-2, #edb27e); }
	.heatmap-day.level-3 { background: var(--heat-3, #dc8758); }
	.heatmap-day.level-4 { background: var(--heat-4, #b95738); }
	button.heatmap-day { position: relative; border: 0; padding: 0; cursor: pointer; }
	.heatmap-days.day-selected button.heatmap-day:not(.selected) { opacity: .45; }
	button.heatmap-day.selected { z-index: 2; outline: 2px solid var(--activity-text); outline-offset: 1px; transform: scale(1.06); }
	.heatmap-legend { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: .3rem .65rem; margin-top: .45rem; color: var(--activity-muted); font-size: .66rem; }
	.heatmap-legend span { display: inline-flex; align-items: center; gap: .22rem; white-space: nowrap; }
	.heatmap-legend i { display: inline-block; width: .55rem; height: .55rem; border-radius: 2px; }
	.heatmap-summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; margin-top: .75rem; }
	.heatmap-summary.without-distance { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	.heatmap-summary > div { display: flex; align-items: center; gap: .4rem; min-width: 0; }
	.heatmap-summary :global(svg) { flex: none; color: var(--activity-faint); }
	.heatmap-summary span { display: grid; gap: .1rem; min-width: 0; }
	.heatmap-summary small { color: var(--activity-faint); font-size: .7rem; }
	.heatmap-summary strong { overflow: hidden; color: var(--activity-text); font-size: .84rem; text-overflow: ellipsis; white-space: nowrap; }
	.activity-section { display: flex; flex: 1; flex-direction: column; min-height: 0; margin-top: .9rem; }
	.activity-heading { display: flex; align-items: center; gap: .5rem; }
	.activity-items { @include sharedCard.list; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: start; column-gap: .35rem; min-height: 0; padding-block-end: .75rem; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; scrollbar-color: var(--activity-scrollbar) transparent; scrollbar-width: thin; }
	.activity-items::-webkit-scrollbar { width: 6px; }
	.activity-items::-webkit-scrollbar-thumb { border-radius: 1rem; background: var(--activity-scrollbar); }
	.activity-entry { min-width: 0; align-self: start; border-radius: .8rem; transition: background-color 160ms ease; }
	.activity-entry > .activity-item { width: 100%; }
	.activity-entry > .activity-item:hover { background-color: transparent; }
	@media (hover: hover) {
		.activity-entry:hover { @include sharedCard.row-hover; }
	}
	.activity-entry.selected { background-color: var(--activity-selected); }
	.activity-entry:has(.activity-entry-badges) > .activity-item { padding-block-end: 0; }
	.activity-entry-badges { margin-inline: calc(var(--thumbnail-size) + 1.05rem) .45rem; padding-bottom: .35rem; }
	.other-symbol { display: grid; place-items: center; width: var(--thumbnail-size, 3rem); height: var(--thumbnail-size, 3rem); flex: none; border-radius: .72rem; background: var(--activity-other); color: #5d87a8; }
	.workout-popup { position: absolute; z-index: 1; top: 50%; inset-inline: calc(var(--panel-width) + 2 * var(--activity-edge)) var(--activity-edge); transform: translateY(-50%); width: min(17.75rem, calc(100% - var(--panel-width) - 3 * var(--activity-edge))); margin-inline: auto; background: var(--activity-surface-solid); color: var(--activity-text); overflow-wrap: anywhere; }
	.workout-popup,
	:global(.activity-popup .maplibregl-popup-content) { border-radius: .95rem; padding: .8rem .875rem; box-shadow: 0 8px 24px #26303630; }
	:global(.dark .activity-popup .maplibregl-popup-content) { background: var(--activity-surface-solid); color: var(--activity-text); }
	:global(.dark .activity-popup.maplibregl-popup-anchor-bottom .maplibregl-popup-tip) { border-top-color: var(--activity-surface-solid); }
	:global(.dark .activity-popup.maplibregl-popup-anchor-left .maplibregl-popup-tip) { border-right-color: var(--activity-surface-solid); }
	:global(.dark .activity-popup.maplibregl-popup-anchor-right .maplibregl-popup-tip) { border-left-color: var(--activity-surface-solid); }
	:global(.selected-route-popup) { display: grid; gap: .65rem; min-width: 0; color: var(--activity-text); }
	:global(.popup-detail-heading) { display: grid; gap: .16rem; }
	:global(.popup-detail-heading > span) { color: var(--activity-faint); font-size: .7rem; }
	:global(.popup-detail-heading > strong) { font-size: 1rem; line-height: 1.4; overflow-wrap: anywhere; }
	:global(.popup-detail-stats) { display: grid; grid-template-columns: repeat(var(--metric-columns), minmax(0, 1fr)); gap: .5rem; margin: 0; padding: .55rem .65rem; border-radius: .7rem; background: var(--activity-soft); }
	:global(.popup-detail-stats div) { display: grid; gap: .1rem; }
	:global(.popup-detail-stats dt) { color: var(--activity-faint); font-size: .68rem; }
	:global(.popup-detail-stats dd) { margin: 0; color: var(--activity-text); font-weight: 700; font-size: .9rem; font-variant-numeric: tabular-nums; }
	:global(.popup-detail-stats dd span) { font-size: .7rem; font-weight: 500; }
	:global(.popup-activity-metadata) { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem .6rem; font-size: .72rem; color: var(--activity-muted); }
	:global(.popup-activity-source) { display: inline-flex; align-items: center; justify-content: flex-end; gap: .25rem; margin-inline-start: auto; text-align: right; overflow-wrap: anywhere; }
	:global(.popup-activity-source img) { flex: none; border-radius: .2rem; }
	:global(.selected-route-popup .popup-weather) { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem .7rem; }
	:global(.selected-route-popup .popup-weather-piece) { display: inline-flex; align-items: center; gap: .18rem; white-space: nowrap; }
	:global(.selected-route-popup .popup-weather-piece svg) { flex: none; color: var(--activity-faint); }
	:global(.activity-km-marker), :global(.activity-progress-marker) { --route-marker-color: #c96643; pointer-events: none; }
	:global(.activity-km-marker.hike), :global(.activity-progress-marker.hike) { --route-marker-color: #385a8d; }
	:global(.activity-km-marker.ride), :global(.activity-progress-marker.ride) { --route-marker-color: #388f77; }
	:global(.activity-km-marker.walk), :global(.activity-progress-marker.walk) { --route-marker-color: #8069c2; }
	:global(.activity-km-marker) { display: grid; place-items: center; width: 1.4rem; height: 1.4rem; border: 2px solid #fff; border-radius: 50%; background: var(--route-marker-color); box-shadow: 0 2px 7px #26303640; color: #fff; font-size: .68rem; font-weight: 800; line-height: 1; }
	:global(.activity-progress-marker) { z-index: 1; width: 20px; height: 20px; }
	:global(.activity-progress-marker svg) { position: absolute; top: 50%; left: 50%; overflow: visible; fill: none; stroke: var(--route-marker-color); stroke-width: 3.5; stroke-linecap: round; stroke-linejoin: round; }
	:global(.activity-progress-marker::after) { position: absolute; inset: 0; border: 3px solid var(--route-marker-color); border-radius: 50%; background: #fff; content: ""; }
	:global(.activity-endpoint-marker) { display: grid; place-items: center; width: 1.6rem; height: 1.6rem; border: 2px solid #fff; border-radius: 50%; box-shadow: 0 2px 8px #26303650; color: #fff; font-size: .75rem; font-weight: 800; line-height: 1; pointer-events: none; }
	:global(.activity-endpoint-marker.start) { background: #388f77; }
	:global(.activity-endpoint-marker.finish) { background: #c96643; }
	.activity-card-meta-piece :global(svg) { color: var(--activity-meta-icon); }
	.empty { color: var(--activity-muted); font-size: .88rem; line-height: 1.65; }
	button:focus-visible { outline: 3px solid #6553b3; outline-offset: 2px; }
	@media (max-width: 800px) {
		.activity-stage { --browser-bar-extent: max(0px, calc(100lvh - 100dvh + env(safe-area-inset-bottom) + 60px)); --sheet-expanded-top: calc(20px + env(safe-area-inset-top) + 3rem + .75rem); --sheet-available-height: max(0px, calc(100dvh - var(--sheet-expanded-top))); --sheet-expanded-height: calc(var(--sheet-available-height) + var(--browser-bar-extent)); --sheet-short-height: calc(min(350px, var(--sheet-available-height)) + var(--browser-bar-extent)); --sheet-detail-height: calc(min(calc(240px + env(safe-area-inset-bottom)), var(--sheet-available-height)) + var(--browser-bar-extent)); --map-controls-bottom: calc(var(--sheet-short-height) - var(--browser-bar-extent) + .8rem); height: calc(100lvh + env(safe-area-inset-bottom) + 60px); }
		.activity-map { position: fixed; top: 0; height: 100dvh; }
		.activity-stage.sheet-focused { --map-controls-bottom: calc(var(--sheet-detail-height) - var(--browser-bar-extent) + .8rem); }
		.activity-stage.sheet-expanded { --map-controls-bottom: calc(var(--sheet-expanded-height) - var(--browser-bar-extent) + .8rem); }
		.activity-toolbar { position: fixed; top: calc(20px + env(safe-area-inset-top)); left: calc(.75rem + env(safe-area-inset-left)); right: calc(.75rem + env(safe-area-inset-right)); gap: .4rem; }
		.activity-switch { min-height: 3rem; border-radius: .8rem; width: max-content; max-width: min(14.5rem, calc(100cqw - 10.2rem)); min-width: 0; }
		.toolbar-segment-content { overflow-x: auto; overscroll-behavior-x: contain; touch-action: pan-x; scrollbar-width: none; }
		.activity-switch button { flex: 0 0 auto; min-width: 3.2rem; padding: .55rem; font-size: clamp(.75rem, 3.4vw, .86rem); }
		.activity-panel { --panel-width: 100%; --thumbnail-size: 2.65rem; top: auto; right: 0; bottom: 0; left: 0; width: 100%; height: var(--sheet-short-height); max-height: var(--sheet-expanded-height); gap: 0; overflow: hidden; border-radius: 1.1rem 1.1rem 0 0; background: var(--activity-surface); padding: 0; transition: height 280ms cubic-bezier(.2, .8, .2, 1), opacity var(--page-fade-duration) ease; }
		.activity-panel.sheet-expanded { height: var(--sheet-expanded-height); }
		.activity-panel.sheet-focused { height: var(--sheet-detail-height); min-height: 0; }
		.activity-panel.sheet-dragging { transition: none; }

		.mobile-sheet-top { display: block; flex: none; }
		.activity-panel.sheet-focused .mobile-sheet-top { display: none; }
		.activity-panel .mobile-hidden { display: none; }
		.activity-panel.sheet-focused .focused-activity { display: flex; flex: 1; min-height: 0; }
		.activity-panel.sheet-focused .activity-card { display: none; }
		.goal-content { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior-y: contain; padding-bottom: var(--browser-bar-extent); scrollbar-color: var(--activity-scrollbar) transparent; scrollbar-width: thin; }
		.goal-content::-webkit-scrollbar { width: 5px; }
		.goal-content::-webkit-scrollbar-thumb { border-radius: 1rem; background: var(--activity-scrollbar); }
		.activity-card { border-radius: 0; background: transparent; }
		.activity-card { --activity-card-inline-padding: .8rem; padding: .55rem 0 calc(env(safe-area-inset-bottom) + var(--browser-bar-extent) + .75rem); overflow-x: hidden; overflow-y: auto; overscroll-behavior-y: contain; scrollbar-color: var(--activity-scrollbar) transparent; scrollbar-width: thin; }
		.activity-card::-webkit-scrollbar { width: 5px; }
		.activity-card::-webkit-scrollbar-thumb { border-radius: 1rem; background: var(--activity-scrollbar); }
		.activity-card.day-filtered { flex: 1; min-height: 0; }
		.panel-intro, .heatmap-legend, .heatmap-summary, .activity-section { padding-inline: var(--activity-card-inline-padding); }
	.panel-intro { display: none; }
		.heatmap-section { flex: none; min-height: auto; margin-top: 0; }
		.heatmap-summary { gap: .25rem; margin-top: .55rem; }
		.heatmap-summary strong { font-size: .72rem; }
		.heatmap-summary small { font-size: .63rem; }
		.activity-section { flex: none; min-height: auto; margin-top: .7rem; }
		.activity-items { grid-template-columns: 1fr; max-height: none; margin-inline: -.35rem; padding-block-end: 0; overflow: visible; }
		.workout-popup { display: none; }
		.activity-entry-badges { margin-inline-start: calc(var(--thumbnail-size) + .95rem); }
		.activity-item { min-height: 3.3rem; padding: .3rem .35rem; }
	}
	@media (min-width: 801px) and (max-height: 800px) {
		.activity-panel { --thumbnail-size: 2.5rem; }
		.activity-card { padding-top: .75rem; }
		.heatmap-section { margin-top: .5rem; }
		.heatmap-summary { margin-top: .5rem; }
		.activity-section { margin-top: .55rem; }
		.activity-item { padding-top: .15rem; padding-bottom: .15rem; }
		.activity-card-copy { row-gap: .12rem; }
	}
	@media (prefers-reduced-motion: reduce) { .activity-panel, .heatmap-day, .year-scroll-frame :global(.year-scroll-progress) { transition: none; } }
</style>
