import { readFile } from "node:fs/promises";
import {
	isLoopRoute,
	matchKnownRoutePlace,
	routeSamples,
} from "../map/activity-route";
import {
	type Activity,
	activityLabel,
	isTrackKind,
	parseActivityFeed,
} from "./activities";

export async function readActivities(): Promise<Activity[]> {
	try {
		const feed = await readFile("public/data/activities.json", "utf8");
		return parseActivityFeed(JSON.parse(feed)).activities;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
		throw error;
	}
}

export function activityNames(
	activities: Activity[],
	items = activities,
): Record<string, string> {
	const namedRoutes = activities.flatMap((activity) =>
		isTrackKind(activity.kind) &&
		activity.route.length >= 2 &&
		activity.place?.trim()
			? [{ route: activity.route, place: activity.place.trim() }]
			: [],
	);
	return Object.fromEntries(
		items.map((activity) => {
			const place =
				activity.place?.trim() ||
				matchKnownRoutePlace(activity.route, namedRoutes);
			const name =
				place ??
				activity.city?.name ??
				(activity.route.length >= 2 ? "户外路线" : "未记录地点");
			const loop =
				place &&
				!place.endsWith("环线") &&
				isLoopRoute(activity.route, activity.distanceKm);
			return [
				activity.id,
				`${name}${loop ? "环线" : ""}${activityLabel(activity.kind)}`,
			];
		}),
	);
}

export function activityPreview(activity: Activity): Activity {
	return {
		...activity,
		route: routeSamples(activity.route, 160).map(([longitude, latitude]) => [
			Number(longitude.toFixed(6)),
			Number(latitude.toFixed(6)),
		]),
	};
}
