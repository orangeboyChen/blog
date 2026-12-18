import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
	isLoopRoute,
	matchKnownRoutePlace,
	routeBounds,
	simplifyRoute,
} from "../map/activity-route";
import {
	type Activity,
	type ActivityPreview,
	activityDisplayLabel,
	activityLabel,
	isTrackKind,
	parseActivityFeed,
} from "./activities";
import { fetchActivityFeed } from "./activity-feed";
import { activityRouteKey } from "./activity-links";
import { addActivityPlaces, specificRoutePlace } from "./activity-places";
import { withRunningRecords } from "./activity-records";

let activitiesSnapshot: Promise<Activity[]> | undefined;
let overviewSnapshot: ReturnType<typeof buildActivityOverview> | undefined;

async function loadActivities(): Promise<Activity[]> {
	const {
		ACTIVITY_FEED_URL,
		ACTIVITY_FEED_TOKEN,
		ACTIVITY_FEED_REQUIRED,
		ACTIVITY_FIXTURE_PATH,
	} = process.env;
	if (
		ACTIVITY_FEED_REQUIRED === "true" ||
		ACTIVITY_FEED_URL ||
		ACTIVITY_FEED_TOKEN
	) {
		const feed = await fetchActivityFeed(
			ACTIVITY_FEED_URL,
			ACTIVITY_FEED_TOKEN,
		);
		return addActivityPlaces(feed.activities).catch(() => {
			console.warn(
				"Activity place lookup unavailable; using relay labels for this build.",
			);
			return feed.activities;
		});
	}
	if (ACTIVITY_FIXTURE_PATH) {
		const fixture = await readFile(ACTIVITY_FIXTURE_PATH, "utf8");
		return parseActivityFeed(JSON.parse(fixture)).activities;
	}
	return [];
}

export function readActivities(): Promise<Activity[]> {
	activitiesSnapshot ??= loadActivities().then(withRunningRecords);
	return activitiesSnapshot;
}

function activityRevision(value: unknown): string {
	return createHash("sha256")
		.update(JSON.stringify(value))
		.digest("hex")
		.slice(0, 16);
}

export function activityRouteRevision(
	route: Activity["route"],
): string | undefined {
	return route.length >= 2 ? activityRevision(route) : undefined;
}

async function buildActivityOverview() {
	const activities = await readActivities();
	const data = {
		activities: activities.map(activityPreview),
		names: activityNames(activities),
	};
	return { data, revision: activityRevision(data) };
}

export function readActivityOverview() {
	overviewSnapshot ??= buildActivityOverview();
	return overviewSnapshot;
}

export function activityNames(
	activities: Activity[],
	items = activities,
): Record<string, string> {
	const namedRoutes = activities.flatMap((activity) => {
		const place = specificRoutePlace(activity);
		return place && isTrackKind(activity.kind) && activity.route.length >= 2
			? [{ route: activity.route, place }]
			: [];
	});
	return Object.fromEntries(
		items.map((activity) => {
			const place =
				specificRoutePlace(activity) ??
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

export async function activityShareEntries() {
	const activities = await readActivities();
	const names = activityNames(activities);
	return activities.map((activity) => ({
		params: { key: activityRouteKey(activity.id) },
		props: {
			activity,
			title: isTrackKind(activity.kind)
				? names[activity.id]
				: activityDisplayLabel(activity),
		},
	}));
}

export function activityPreview(activity: Activity): ActivityPreview {
	const { place, placeEn, dayOrder, ...preview } = activity;
	return {
		...preview,
		routeRevision: activityRouteRevision(activity.route),
		routeBounds: routeBounds(activity.route),
		route: simplifyRoute(activity.route, 4).map(([longitude, latitude]) => [
			Number(longitude.toFixed(6)),
			Number(latitude.toFixed(6)),
		]),
	};
}
