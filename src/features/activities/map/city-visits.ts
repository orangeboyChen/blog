import type { Activity } from "../data/activities";
import type { MapPoint } from "./region-highlights";

export type CityVisit = {
	name: string;
	longitude: number;
	latitude: number;
	count: number;
	activityIds: string[];
};

export function routeCenter(route: MapPoint[]): MapPoint {
	let west = Number.POSITIVE_INFINITY;
	let east = Number.NEGATIVE_INFINITY;
	let south = Number.POSITIVE_INFINITY;
	let north = Number.NEGATIVE_INFINITY;
	for (const [longitude, latitude] of route) {
		west = Math.min(west, longitude);
		east = Math.max(east, longitude);
		south = Math.min(south, latitude);
		north = Math.max(north, latitude);
	}
	return [(west + east) / 2, (south + north) / 2];
}

export function collectCities(items: Activity[]): CityVisit[] {
	const visits = new Map<string, CityVisit>();
	for (const activity of items) {
		const city = activity.city;
		if (!city || activity.route.length < 2) continue;
		const point = routeCenter(activity.route);
		const current = visits.get(city.name);
		visits.set(
			city.name,
			current
				? {
						...current,
						longitude:
							(current.longitude * current.count + point[0]) /
							(current.count + 1),
						latitude:
							(current.latitude * current.count + point[1]) /
							(current.count + 1),
						count: current.count + 1,
						activityIds: [...current.activityIds, activity.id],
					}
				: {
						name: city.name,
						longitude: point[0],
						latitude: point[1],
						count: 1,
						activityIds: [activity.id],
					},
		);
	}
	let unnamedCount = 0;
	for (const activity of items) {
		if (activity.city || activity.route.length < 2) continue;
		const point = routeCenter(activity.route);
		const nearby = [...visits.values()].find(
			(city) =>
				Math.hypot(
					(point[0] - city.longitude) *
						111 *
						Math.cos((point[1] * Math.PI) / 180),
					(point[1] - city.latitude) * 111,
				) < 30,
		);
		if (nearby) {
			visits.set(nearby.name, {
				...nearby,
				longitude:
					(nearby.longitude * nearby.count + point[0]) / (nearby.count + 1),
				latitude:
					(nearby.latitude * nearby.count + point[1]) / (nearby.count + 1),
				count: nearby.count + 1,
				activityIds: [...nearby.activityIds, activity.id],
			});
		} else {
			const name = `unmapped-area-${++unnamedCount}`;
			visits.set(name, {
				name,
				longitude: point[0],
				latitude: point[1],
				count: 1,
				activityIds: [activity.id],
			});
		}
	}
	return [...visits.values()].sort((a, b) => b.count - a.count);
}
