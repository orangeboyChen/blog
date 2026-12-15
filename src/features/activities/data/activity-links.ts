const ACTIVITY_INDEX_PATH = "/activities/";

export function activityRouteKey(id: string): string {
	if (/^[a-z\d][a-z\d._-]*$/i.test(id)) return id;
	const bytes = new TextEncoder().encode(id);
	return `~${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export function activityDetailPath(id: string): string {
	return `${ACTIVITY_INDEX_PATH}${activityRouteKey(id)}/`;
}

export function activityImagePath(
	id: string,
	locale: "zh" | "en" = "zh",
): string {
	return `${activityDetailPath(id)}preview${locale === "en" ? "-en" : ""}.png`;
}

export function isActivityDetailPath(path: string): boolean {
	return /^\/activities\/[^/]+\/?$/.test(path);
}
