import type { Activity, RouteBounds } from "../data/activities";

type Route = Activity["route"];

const METERS_PER_DEGREE = 111_195;

export function routeSamples(route: Route, limit: number): Route {
	const step = Math.max(1, Math.ceil(route.length / limit));
	const samples = route.filter((_, index) => index % step === 0);
	const last = route.at(-1);
	if (last && samples.at(-1) !== last) samples.push(last);
	return samples;
}

const ROUTE_REFINEMENT_ZOOM = 13;
export const MAX_DETAIL_ROUTE_ZOOM = 16;

export function overviewRouteZoom(zoom: number, detailZoom: number) {
	if (zoom >= detailZoom) return MAX_DETAIL_ROUTE_ZOOM;
	if (zoom >= ROUTE_REFINEMENT_ZOOM) return Math.floor(zoom * 2) / 2;
}

export function detailRouteAtZoom(route: Route, zoom: number): Route {
	return zoom >= MAX_DETAIL_ROUTE_ZOOM
		? route
		: simplifyRoute(route, 4 * 2 ** (ROUTE_REFINEMENT_ZOOM - zoom));
}

export function routeBounds(route: Route): RouteBounds | undefined {
	const start = route[0];
	if (!start) return;
	let [west, south] = start;
	let [east, north] = start;
	for (const [longitude, latitude] of route) {
		west = Math.min(west, longitude);
		south = Math.min(south, latitude);
		east = Math.max(east, longitude);
		north = Math.max(north, latitude);
	}
	return [west, south, east, north];
}

export function simplifyRoute(route: Route, toleranceMeters: number): Route {
	if (route.length <= 2) return route;
	const longitudeScale =
		METERS_PER_DEGREE * Math.cos((route[0][1] * Math.PI) / 180);
	const limit = toleranceMeters * toleranceMeters;
	const kept = new Uint8Array(route.length);
	kept[0] = kept[route.length - 1] = 1;
	const segments: [number, number][] = [[0, route.length - 1]];
	for (let segment = segments.pop(); segment; segment = segments.pop()) {
		const [start, end] = segment;
		const [longitude, latitude] = route[start];
		const dx = (route[end][0] - longitude) * longitudeScale;
		const dy = (route[end][1] - latitude) * METERS_PER_DEGREE;
		const lengthSquared = dx * dx + dy * dy;
		let furthest = start;
		let maxDistanceSquared = limit;
		for (let index = start + 1; index < end; index++) {
			const x = (route[index][0] - longitude) * longitudeScale;
			const y = (route[index][1] - latitude) * METERS_PER_DEGREE;
			const t = lengthSquared
				? Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared))
				: 0;
			const distanceSquared = (x - t * dx) ** 2 + (y - t * dy) ** 2;
			if (distanceSquared > maxDistanceSquared) {
				maxDistanceSquared = distanceSquared;
				furthest = index;
			}
		}
		if (furthest !== start) {
			kept[furthest] = 1;
			segments.push([start, furthest], [furthest, end]);
		}
	}
	return route.filter((_, index) => kept[index] === 1);
}

function pointDistanceMeters(a: Route[number], b: Route[number]): number {
	const longitudeScale =
		METERS_PER_DEGREE * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
	return Math.hypot(
		(a[0] - b[0]) * longitudeScale,
		(a[1] - b[1]) * METERS_PER_DEGREE,
	);
}

export function matchKnownRoutePlace(
	route: Route,
	namedRoutes: { route: Route; place: string }[],
): string | null {
	if (route.length < 2) return null;
	const samples = routeSamples(route, 100);
	let bestPlace: string | null = null;
	let bestCoverage = 0.75;
	for (const named of namedRoutes) {
		if (named.route.length < 2) continue;
		const reference = routeSamples(named.route, 200);
		const nearby = samples.filter((point) =>
			reference.some(
				(candidate) => pointDistanceMeters(point, candidate) <= 100,
			),
		).length;
		const coverage = nearby / samples.length;
		if (coverage > bestCoverage) {
			bestCoverage = coverage;
			bestPlace = named.place;
		}
	}
	return bestPlace;
}

export function isLoopRoute(route: Route, distanceKm: number): boolean {
	if (route.length < 3 || distanceKm < 0.5) return false;
	const origin = route[0];
	const longitudeScale =
		METERS_PER_DEGREE * Math.cos((origin[1] * Math.PI) / 180);
	const points = route.map(([longitude, latitude]) => [
		(longitude - origin[0]) * longitudeScale,
		(latitude - origin[1]) * METERS_PER_DEGREE,
	]);
	const end = points.at(-1);
	if (
		!end ||
		Math.hypot(end[0], end[1]) > Math.min(150, Math.max(60, distanceKm * 30))
	)
		return false;
	let signedArea = 0;
	let minX = 0;
	let maxX = 0;
	let minY = 0;
	let maxY = 0;
	for (let index = 0; index < points.length; index++) {
		const [x, y] = points[index];
		const [nextX, nextY] = points[(index + 1) % points.length];
		signedArea += x * nextY - nextX * y;
		minX = Math.min(minX, x);
		maxX = Math.max(maxX, x);
		minY = Math.min(minY, y);
		maxY = Math.max(maxY, y);
	}
	const boundsArea = (maxX - minX) * (maxY - minY);
	return boundsArea > 0 && Math.abs(signedArea) / (2 * boundsArea) >= 0.12;
}
