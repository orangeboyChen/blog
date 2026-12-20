import { type ActivityPreview, activityLabel, trackKinds } from "./activities";

const ACTIVITY_INDEX_PATH = "/activities/";
export const activityTabs = ["all", ...trackKinds, "other"] as const;
export type ActivityTab = (typeof activityTabs)[number];

export function activityOverviewPath(revision?: string): string {
	const path = "/data/activity-overview.json";
	return revision ? `${path}?v=${revision}` : path;
}

export function activityCategoryPath(kind: ActivityTab): string {
	return kind === "all"
		? ACTIVITY_INDEX_PATH
		: `${ACTIVITY_INDEX_PATH}type/${kind}/`;
}

export function activityCategoryTitle(kind: ActivityTab): string {
	if (kind === "all") return "活动";
	if (kind === "other") return "其他活动";
	return `${activityLabel(kind)}活动`;
}

export function activityMapPreviewDirectory(
	kind: Exclude<ActivityTab, "other">,
) {
	return `/images/activity-map-previews/${kind}`;
}

export function activityRouteKey(id: string): string {
	if (/^[a-z\d][a-z\d._-]*$/i.test(id)) return id;
	const bytes = new TextEncoder().encode(id);
	return `~${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export function activityDetailPath(id: string): string {
	return `${ACTIVITY_INDEX_PATH}${activityRouteKey(id)}/`;
}

export function activityRouteDataPath(
	activity: Pick<ActivityPreview, "id" | "routeRevision">,
): string {
	const path = `/data/activity-routes/${activityRouteKey(activity.id)}.json`;
	return activity.routeRevision ? `${path}?v=${activity.routeRevision}` : path;
}

export function activityThumbnailPath(
	activity: Pick<ActivityPreview, "id" | "routeRevision">,
): string {
	const path = `/data/activity-thumbnails/${activityRouteKey(activity.id)}.png`;
	return activity.routeRevision ? `${path}?v=${activity.routeRevision}` : path;
}

export function activityImagePath(id: string): string {
	return `${activityDetailPath(id)}preview.png`;
}

export function isActivityDetailPath(path: string): boolean {
	return /^\/activities\/[^/]+\/?$/.test(path);
}
