import { activityLabel, trackKinds } from "./activities";

const ACTIVITY_INDEX_PATH = "/activities/";
export const ACTIVITY_OVERVIEW_PATH = "/data/activity-overview.json";
export const activityTabs = ["all", ...trackKinds, "other"] as const;
export type ActivityTab = (typeof activityTabs)[number];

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

export function activityRouteKey(id: string): string {
	if (/^[a-z\d][a-z\d._-]*$/i.test(id)) return id;
	const bytes = new TextEncoder().encode(id);
	return `~${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export function activityDetailPath(id: string): string {
	return `${ACTIVITY_INDEX_PATH}${activityRouteKey(id)}/`;
}

export function activityRouteDataPath(id: string): string {
	return `/data/activity-routes/${activityRouteKey(id)}.json`;
}

export function activityImagePath(id: string): string {
	return `${activityDetailPath(id)}preview.png`;
}

export function isActivityDetailPath(path: string): boolean {
	return /^\/activities\/[^/]+\/?$/.test(path);
}
