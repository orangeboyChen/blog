import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";

const TILE_ZOOM = 14;
const PLACE_CLASSES = new Set([
	"park",
	"sports_centre",
	"stadium",
	"nature_reserve",
	"attraction",
	"garden",
]);
const EARTH_RADIUS_METERS = 6371000;

function tileAt([longitude, latitude]) {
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

function distanceMeters([longitudeA, latitudeA], [longitudeB, latitudeB]) {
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

function sampledRoute(route) {
	const samples = [route[0]];
	let sinceLast = 0;
	for (let index = 1; index < route.length; index++) {
		sinceLast += distanceMeters(route[index - 1], route[index]);
		if (sinceLast >= 350) {
			samples.push(route[index]);
			sinceLast = 0;
		}
	}
	if (route.length > 1) samples.push(route.at(-1));
	return samples;
}

function tilesForActivities(activities) {
	const tiles = new Set();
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

function placeName(properties) {
	const name =
		properties["name:zh-Hans"] ??
		properties["name:zh"] ??
		properties["name:nonlatin"] ??
		properties.name;
	return typeof name === "string" && name.trim() ? name.trim() : null;
}

function placesInTile(bytes, x, y) {
	const layers = new VectorTile(new PbfReader(bytes)).layers;
	const places = [];
	for (const layerName of ["poi", "water_name"]) {
		const layer = layers[layerName];
		if (!layer) continue;
		for (let index = 0; index < layer.length; index++) {
			const feature = layer.feature(index);
			const kind = feature.properties.class;
			if (layerName === "poi" ? !PLACE_CLASSES.has(kind) : kind !== "bay")
				continue;
			const name = placeName(feature.properties);
			if (!name) continue;
			const geometry = feature.toGeoJSON(x, y, TILE_ZOOM).geometry;
			if (geometry.type !== "Point" && geometry.type !== "LineString") continue;
			places.push({ name, kind, geometry });
		}
	}
	return places;
}

function distanceToPlace(point, place) {
	if (place.geometry.type === "Point")
		return distanceMeters(point, place.geometry.coordinates);
	let best = Number.POSITIVE_INFINITY;
	const [longitude, latitude] = point;
	const xScale = 111195 * Math.cos((latitude * Math.PI) / 180);
	for (let index = 1; index < place.geometry.coordinates.length; index++) {
		const start = place.geometry.coordinates[index - 1];
		const end = place.geometry.coordinates[index];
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

function placeScore(activity, place) {
	const radius =
		place.kind === "bay"
			? 4000
			: place.kind === "park" || place.kind === "nature_reserve"
				? 1150
				: place.kind === "sports_centre" || place.kind === "stadium"
					? 550
					: 450;
	let nearby = 0;
	let total = 0;
	let closeness = 0;
	for (let index = 1; index < activity.route.length; index++) {
		const start = activity.route[index - 1];
		const end = activity.route[index];
		const segment = distanceMeters(start, end);
		if (segment > 100) continue;
		total += segment;
		const midpoint = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
		const distance = distanceToPlace(midpoint, place);
		if (distance <= radius) nearby += segment;
		closeness += segment * Math.max(0, 1 - distance / radius);
	}
	if (!total) return 0;
	const weight =
		place.kind === "sports_centre"
			? 1.25
			: place.kind === "stadium" || place.kind === "bay"
				? 1.15
				: 1;
	return (nearby / total + (closeness / total) * 0.12) * weight;
}

function bestPlace(activity, places) {
	let best = null;
	let bestScore = 0.55;
	for (const place of places) {
		const score = placeScore(activity, place);
		if (score > bestScore) {
			best = place;
			bestScore = score;
		}
	}
	return best?.name.split(/\s[-–]\s/).at(-1) ?? null;
}

export async function addActivityPlaces(activities, fetcher = fetch) {
	const tileKeys = tilesForActivities(activities);
	if (tileKeys.length === 0) return activities;
	const response = await fetcher("https://tiles.openfreemap.org/planet");
	if (!response.ok)
		throw new Error(`Map tile metadata returned HTTP ${response.status}`);
	const tileJson = await response.json();
	const tileTemplate = tileJson.tiles?.[0];
	if (typeof tileTemplate !== "string") throw new Error("Missing map tile URL");
	const places = new Map();
	let next = 0;
	await Promise.all(
		Array.from({ length: Math.min(6, tileKeys.length) }, async () => {
			while (next < tileKeys.length) {
				const key = tileKeys[next++];
				const [x, y] = key.split("/").map(Number);
				const tileUrl = tileTemplate
					.replace("{z}", String(TILE_ZOOM))
					.replace("{x}", String(x))
					.replace("{y}", String(y));
				const tileResponse = await fetcher(tileUrl);
				if (!tileResponse.ok) continue;
				const bytes = new Uint8Array(await tileResponse.arrayBuffer());
				for (const place of placesInTile(bytes, x, y)) {
					const id = `${place.name}:${place.kind}:${JSON.stringify(place.geometry.coordinates)}`;
					places.set(id, place);
				}
			}
		}),
	);
	const candidates = [...places.values()];
	return activities.map((activity) => ({
		...activity,
		place: bestPlace(activity, candidates) ?? activity.city?.name ?? null,
	}));
}
