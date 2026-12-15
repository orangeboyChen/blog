import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import {
	openFreeMapTileTemplate,
	openFreeMapTileUrl,
} from "./openfreemap-tiles";

export type RoutePoint = [longitude: number, latitude: number];
export type PlaceGeometry =
	| { type: "Point"; coordinates: RoutePoint }
	| { type: "LineString"; coordinates: RoutePoint[] }
	| { type: "MultiLineString"; coordinates: RoutePoint[][] }
	| { type: "Polygon"; coordinates: RoutePoint[][] }
	| { type: "MultiPolygon"; coordinates: RoutePoint[][][] };
export type Place = {
	name: string;
	nameEn?: string;
	kind: string;
	layerName: string;
	rank: number | null;
	elevation: number | null;
	geometry: PlaceGeometry;
	bounds: number[];
};
export type RouteActivity = {
	kind: string;
	route: RoutePoint[];
	city?: { name: string; nameEn?: string };
	place?: string | null;
	placeEn?: string;
};

const TILE_ZOOM = 14;
const PLACE_CLASSES = new Set([
	"park",
	"sports_centre",
	"stadium",
	"nature_reserve",
	"attraction",
	"garden",
]);
const NEIGHBORHOOD_CLASSES = new Set([
	"suburb",
	"quarter",
	"neighbourhood",
	"village",
	"town",
	"locality",
]);
const EARTH_RADIUS_METERS = 6371000;

function tileAt([longitude, latitude]: RoutePoint): RoutePoint {
	const count = 2 ** TILE_ZOOM;
	const latitudeRadians =
		(Math.max(-85.05113, Math.min(85.05113, latitude)) * Math.PI) / 180;
	return [
		Math.floor(((longitude + 180) / 360) * count),
		Math.floor(
			((1 - Math.asinh(Math.tan(latitudeRadians)) / Math.PI) / 2) * count,
		),
	];
}

function distanceMeters(
	[longitudeA, latitudeA]: RoutePoint,
	[longitudeB, latitudeB]: RoutePoint,
): number {
	const radians = Math.PI / 180;
	const latitudeDelta = (latitudeB - latitudeA) * radians;
	const longitudeDelta = (longitudeB - longitudeA) * radians;
	const a =
		Math.sin(latitudeDelta / 2) ** 2 +
		Math.cos(latitudeA * radians) *
			Math.cos(latitudeB * radians) *
			Math.sin(longitudeDelta / 2) ** 2;
	return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
}

function sampledRoute(route: RoutePoint[]): RoutePoint[] {
	const samples = [route[0]];
	let sinceLast = 0;
	for (let index = 1; index < route.length; index++) {
		sinceLast += distanceMeters(route[index - 1], route[index]);
		if (sinceLast >= 350) {
			samples.push(route[index]);
			sinceLast = 0;
		}
	}
	const last = route.at(-1);
	if (route.length > 1 && last) samples.push(last);
	return samples;
}

function tilesForActivities(activities: RouteActivity[]): string[] {
	const tiles = new Set<string>();
	for (const activity of activities) {
		if (activity.route.length < 2) continue;
		for (const point of sampledRoute(activity.route)) {
			const [x, y] = tileAt(point);
			for (let dx = -1; dx <= 1; dx++) {
				for (let dy = -1; dy <= 1; dy++) {
					tiles.add(`${x + dx}/${y + dy}`);
				}
			}
		}
	}
	return [...tiles];
}

function placeName(properties: Record<string, unknown>): string | null {
	const name =
		properties["name:zh-Hans"] ??
		properties["name:zh"] ??
		properties["name:nonlatin"] ??
		properties.name;
	return typeof name === "string" && name.trim() ? name.trim() : null;
}

function geometryBounds(geometry: { coordinates: unknown }): number[] {
	const bounds = [
		Number.POSITIVE_INFINITY,
		Number.POSITIVE_INFINITY,
		Number.NEGATIVE_INFINITY,
		Number.NEGATIVE_INFINITY,
	];
	function visit(coordinates: unknown) {
		if (!Array.isArray(coordinates)) return;
		if (typeof coordinates[0] === "number") {
			bounds[0] = Math.min(bounds[0], coordinates[0]);
			bounds[1] = Math.min(bounds[1], coordinates[1]);
			bounds[2] = Math.max(bounds[2], coordinates[0]);
			bounds[3] = Math.max(bounds[3], coordinates[1]);
			return;
		}
		for (const child of coordinates) visit(child);
	}
	visit(geometry.coordinates);
	return bounds;
}

function placesInTile(bytes: Uint8Array, x: number, y: number): Place[] {
	const layers = new VectorTile(new PbfReader(bytes)).layers;
	const places: Place[] = [];
	for (const layerName of [
		"poi",
		"park",
		"mountain_peak",
		"water_name",
		"place",
		"transportation_name",
	]) {
		const layer = layers[layerName];
		if (!layer) continue;
		for (let index = 0; index < layer.length; index++) {
			const feature = layer.feature(index);
			const kind =
				typeof feature.properties.class === "string"
					? feature.properties.class
					: "";
			if (
				(layerName === "poi" && !PLACE_CLASSES.has(kind)) ||
				(layerName === "park" &&
					!["park", "national_park", "nature_reserve"].includes(kind)) ||
				(layerName === "mountain_peak" && kind !== "peak") ||
				(layerName === "water_name" && kind !== "bay") ||
				(layerName === "place" && !NEIGHBORHOOD_CLASSES.has(kind)) ||
				(layerName === "transportation_name" && kind !== "path")
			)
				continue;
			const name = placeName(feature.properties);
			if (!name) continue;
			const alternate =
				feature.properties["name:en"] ?? feature.properties.name;
			const nameEn =
				typeof alternate === "string" && /\p{Script=Latin}/u.test(alternate)
					? alternate.trim()
					: undefined;
			const geometry = feature.toGeoJSON(x, y, TILE_ZOOM)
				.geometry as PlaceGeometry;
			if (
				![
					"Point",
					"LineString",
					"MultiLineString",
					"Polygon",
					"MultiPolygon",
				].includes(geometry.type)
			)
				continue;
			places.push({
				name,
				nameEn,
				kind,
				layerName,
				rank: Number(feature.properties.rank) || null,
				elevation: Number(feature.properties.ele) || null,
				geometry,
				bounds: geometryBounds(geometry),
			});
		}
	}
	return places;
}

function distanceToLine(point: RoutePoint, coordinates: RoutePoint[]): number {
	let best = Number.POSITIVE_INFINITY;
	const [longitude, latitude] = point;
	const xScale = 111195 * Math.cos((latitude * Math.PI) / 180);
	for (let index = 1; index < coordinates.length; index++) {
		const start = coordinates[index - 1];
		const end = coordinates[index];
		const sx = (start[0] - longitude) * xScale;
		const sy = (start[1] - latitude) * 111195;
		const ex = (end[0] - longitude) * xScale;
		const ey = (end[1] - latitude) * 111195;
		const dx = ex - sx;
		const dy = ey - sy;
		const t = Math.max(
			0,
			Math.min(1, -(sx * dx + sy * dy) / (dx * dx + dy * dy || 1)),
		);
		best = Math.min(best, Math.hypot(sx + t * dx, sy + t * dy));
	}
	return best;
}

function ringContainsPoint(
	[longitude, latitude]: RoutePoint,
	ring: RoutePoint[],
): boolean {
	let inside = false;
	for (
		let index = 0, previous = ring.length - 1;
		index < ring.length;
		previous = index++
	) {
		const [x1, y1] = ring[index];
		const [x2, y2] = ring[previous];
		if (
			y1 > latitude !== y2 > latitude &&
			longitude < ((x2 - x1) * (latitude - y1)) / (y2 - y1) + x1
		)
			inside = !inside;
	}
	return inside;
}

function distanceToPolygon(point: RoutePoint, rings: RoutePoint[][]): number {
	if (
		rings.length &&
		ringContainsPoint(point, rings[0]) &&
		!rings.slice(1).some((ring) => ringContainsPoint(point, ring))
	)
		return 0;
	return Math.min(...rings.map((ring) => distanceToLine(point, ring)));
}

function distanceToPlace(point: RoutePoint, place: Place): number {
	const { geometry } = place;
	switch (geometry.type) {
		case "Point":
			return distanceMeters(point, geometry.coordinates);
		case "LineString":
			return distanceToLine(point, geometry.coordinates);
		case "MultiLineString":
			return Math.min(
				...geometry.coordinates.map((line) => distanceToLine(point, line)),
			);
		case "Polygon":
			return distanceToPolygon(point, geometry.coordinates);
		case "MultiPolygon":
			return Math.min(
				...geometry.coordinates.map((polygon) =>
					distanceToPolygon(point, polygon),
				),
			);
		default:
			return Number.POSITIVE_INFINITY;
	}
}

function placeScore(samples: RoutePoint[], place: Place): number {
	const radius =
		place.kind === "bay"
			? 4000
			: place.layerName === "park"
				? 750
				: place.kind === "peak"
					? 900
					: place.layerName === "place"
						? 550
						: place.kind === "path"
							? 90
							: place.kind === "park" || place.kind === "nature_reserve"
								? 1150
								: place.kind === "sports_centre" || place.kind === "stadium"
									? 550
									: 450;
	let nearby = 0;
	let closeness = 0;
	for (const point of samples) {
		const distance = distanceToPlace(point, place);
		if (distance <= radius) nearby++;
		closeness += Math.max(0, 1 - distance / radius);
	}
	if (!samples.length) return 0;
	const weight =
		place.layerName === "park"
			? 1.3
			: place.kind === "sports_centre"
				? 1.25
				: place.kind === "stadium" || place.kind === "bay"
					? 1.15
					: 1;
	return (
		(nearby / samples.length + (closeness / samples.length) * 0.12) * weight
	);
}

function bestCoveringPlace(
	samples: RoutePoint[],
	candidates: Place[],
): Place | null {
	let best: Place | null = null;
	let bestScore = 0.55;
	for (const place of candidates) {
		const score = placeScore(samples, place);
		if (score > bestScore) {
			best = place;
			bestScore = score;
		}
	}
	return best;
}

function bestPlaceMatch(
	activity: RouteActivity,
	places: Place[],
): Place | null {
	if (activity.route.length < 2) return null;
	const samples = sampledRoute(activity.route);
	const bounds = geometryBounds({ coordinates: activity.route });
	const latitudePadding = 4000 / 111195;
	const longitudePadding =
		latitudePadding / Math.max(0.2, Math.cos((samples[0][1] * Math.PI) / 180));
	const nearbyPlaces = places.filter(
		(place) =>
			place.bounds[0] <= bounds[2] + longitudePadding &&
			place.bounds[2] >= bounds[0] - longitudePadding &&
			place.bounds[1] <= bounds[3] + latitudePadding &&
			place.bounds[3] >= bounds[1] - latitudePadding,
	);
	const landmarks = bestCoveringPlace(
		samples,
		nearbyPlaces.filter(
			(place) =>
				!["place", "transportation_name", "water_name"].includes(
					place.layerName,
				),
		),
	);
	if (landmarks) return landmarks;
	if (activity.kind === "hike") {
		let peak: Place | null = null;
		let peakScore = Number.POSITIVE_INFINITY;
		for (const place of nearbyPlaces) {
			if (place.layerName !== "mountain_peak" || place.rank !== 1) continue;
			const distance = Math.min(
				...samples.map((point) => distanceToPlace(point, place)),
			);
			if (distance > 1200) continue;
			const score = distance - Math.min(100, (place.elevation ?? 0) / 10);
			if (score < peakScore) {
				peak = place;
				peakScore = score;
			}
		}
		if (peak) return peak;
	}
	const groups = [
		nearbyPlaces.filter((place) => place.layerName === "water_name"),
		nearbyPlaces.filter(
			(place) =>
				place.layerName === "transportation_name" && activity.kind === "hike",
		),
		nearbyPlaces.filter((place) => place.layerName === "place"),
	];
	for (const candidates of groups) {
		const best = bestCoveringPlace(samples, candidates);
		if (best) return best;
	}
	const midpoint = activity.route[Math.floor(activity.route.length / 2)];
	let nearest: Place | null = null;
	let nearestScore = Number.POSITIVE_INFINITY;
	for (const place of nearbyPlaces) {
		if (place.layerName !== "place") continue;
		const radius =
			place.kind === "town" || place.kind === "suburb" ? 2500 : 900;
		const distance = distanceToPlace(midpoint, place);
		if (distance > radius) continue;
		const score = distance / radius;
		if (score < nearestScore) {
			nearest = place;
			nearestScore = score;
		}
	}
	if (nearest) return nearest;
	return null;
}

export function bestPlace(
	activity: RouteActivity,
	places: Place[],
): string | null {
	const match = bestPlaceMatch(activity, places);
	return match?.name.split(/\s[-–]\s/).at(-1) ?? null;
}

export function specificRoutePlace(
	activity: Pick<RouteActivity, "city" | "place">,
): string | null {
	const place = activity.place?.trim();
	return place && place !== activity.city?.name.trim() ? place : null;
}

export async function addActivityPlaces<T extends RouteActivity>(
	activities: T[],
	fetcher: typeof fetch = fetch,
): Promise<T[]> {
	const unnamed = activities.filter(
		(activity) => !specificRoutePlace(activity) || !activity.placeEn,
	);
	const tileKeys = tilesForActivities(unnamed);
	if (tileKeys.length === 0) return activities;

	const tileTemplate = await openFreeMapTileTemplate(fetcher);

	const budget = AbortSignal.timeout(45_000);
	const places = new Map<string, Place>();
	let next = 0;
	await Promise.all(
		Array.from({ length: Math.min(6, tileKeys.length) }, async () => {
			while (next < tileKeys.length && !budget.aborted) {
				const key = tileKeys[next++];
				const [x, y] = key.split("/").map(Number);
				const tileUrl = openFreeMapTileUrl(tileTemplate, TILE_ZOOM, x, y);
				try {
					const tileResponse = await fetcher(tileUrl, {
						signal: AbortSignal.any([budget, AbortSignal.timeout(5_000)]),
					});
					if (!tileResponse.ok) continue;
					const bytes = new Uint8Array(await tileResponse.arrayBuffer());
					for (const place of placesInTile(bytes, x, y)) {
						const id = `${place.name}:${place.kind}:${JSON.stringify(place.geometry.coordinates)}`;
						places.set(id, place);
					}
				} catch {
					// A missing tile can still leave enough nearby points of interest.
				}
			}
		}),
	);
	const candidates = [...places.values()];
	return activities.map((activity) => {
		const existing = specificRoutePlace(activity);
		if (existing && activity.placeEn) return activity;
		const match = bestPlaceMatch(activity, candidates);
		const name = match?.name.split(/\s[-–]\s/).at(-1);
		if (!name || (existing && existing !== name)) return activity;
		return {
			...activity,
			place: existing ?? name,
			placeEn: activity.placeEn ?? match?.nameEn,
		};
	});
}
