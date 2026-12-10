import type { Activity } from "../data/activities";

type Point = [longitude: number, latitude: number];

type Place = {
	name: string;
	center: Point;
	radiusMeters: number;
};

// Public OpenStreetMap place anchors. Match the route's traveled distance near
// each place, rather than naming it from a single start or midpoint coordinate.
const places: Place[] = [
	{
		name: "深圳市体育中心",
		center: [114.08653736114502, 22.561480140070998],
		radiusMeters: 500,
	},
	{
		name: "洪湖公园",
		center: [114.11449670791626, 22.567464285630123],
		radiusMeters: 850,
	},
	{
		name: "莲花山公园",
		center: [114.05324041843414, 22.55662526165804],
		radiusMeters: 1100,
	},
	{
		name: "深圳湾",
		center: [113.95935773849487, 22.522026830906952],
		radiusMeters: 3500,
	},
];

function distanceMeters(a: Point, b: Point): number {
	const radians = Math.PI / 180;
	const latA = a[1] * radians;
	const latB = b[1] * radians;
	const latDelta = latB - latA;
	const lonDelta = (b[0] - a[0]) * radians;
	const haversine =
		Math.sin(latDelta / 2) ** 2 +
		Math.cos(latA) * Math.cos(latB) * Math.sin(lonDelta / 2) ** 2;
	return 12742000 * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

function routeCoverage(route: Point[], place: Place): number {
	let total = 0;
	let nearby = 0;
	for (let index = 1; index < route.length; index++) {
		const previous = route[index - 1];
		const current = route[index];
		const segment = distanceMeters(previous, current);
		total += segment;
		const midpoint: Point = [
			(previous[0] + current[0]) / 2,
			(previous[1] + current[1]) / 2,
		];
		if (distanceMeters(midpoint, place.center) <= place.radiusMeters) {
			nearby += segment;
		}
	}
	return total > 0 ? nearby / total : 0;
}

export function identifyActivityPlace(activity: Activity): string {
	let best: Place | undefined;
	let bestCoverage = 0.75;
	for (const place of places) {
		const coverage = routeCoverage(activity.route, place);
		if (coverage > bestCoverage) {
			best = place;
			bestCoverage = coverage;
		}
	}
	return best?.name ?? activity.city?.name ?? "户外路线";
}
