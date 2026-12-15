import { SITE_TIME_ZONE } from "../../../utils/date-utils";

export const trackKinds = ["run", "hike", "walk", "ride"] as const;
export type TrackKind = (typeof trackKinds)[number];

export type ActivityKind =
	| TrackKind
	| "indoor_walk"
	| "treadmill"
	| "volleyball"
	| "swim"
	| "strength"
	| "workout"
	| "yoga"
	| "elliptical"
	| "stair";

export function isTrackKind(kind: ActivityKind): kind is TrackKind {
	return trackKinds.some((track) => track === kind);
}

export type ActivityCity = {
	name: string;
	nameEn?: string;
	longitude: number;
	latitude: number;
};

export type Activity = {
	id: string;
	kind: ActivityKind;
	title: string;
	date: string;
	source?: "health" | "zepp" | "xiaomi" | "tcx";
	deviceName?: string;
	distanceKm: number;
	durationMinutes: number;
	temperatureCelsius?: number;
	humidityPercent?: number;
	airQualityIndex?: number;
	ascentMeters?: number;
	city?: ActivityCity;
	place?: string | null;
	placeEn?: string;
	bestEfforts?: Partial<Record<"5k" | "10k" | "half" | "full", number>>;
	route: [longitude: number, latitude: number][];
};

export type ActivityFeed = {
	updatedAt: string | null;
	activities: Activity[];
};

function isActivity(value: unknown): value is Activity {
	if (!value || typeof value !== "object") return false;
	const item = value as Partial<Activity>;
	return (
		typeof item.id === "string" &&
		[
			...trackKinds,
			"indoor_walk",
			"treadmill",
			"volleyball",
			"swim",
			"strength",
			"workout",
			"yoga",
			"elliptical",
			"stair",
		].includes(item.kind ?? "") &&
		typeof item.title === "string" &&
		(item.source === undefined ||
			item.source === "health" ||
			item.source === "zepp" ||
			item.source === "xiaomi" ||
			item.source === "tcx") &&
		(item.deviceName === undefined || typeof item.deviceName === "string") &&
		typeof item.date === "string" &&
		Number.isFinite(Date.parse(item.date)) &&
		typeof item.distanceKm === "number" &&
		Number.isFinite(item.distanceKm) &&
		item.distanceKm >= 0 &&
		typeof item.durationMinutes === "number" &&
		Number.isFinite(item.durationMinutes) &&
		item.durationMinutes >= 0 &&
		(item.temperatureCelsius === undefined ||
			Number.isFinite(item.temperatureCelsius)) &&
		(item.humidityPercent === undefined ||
			Number.isFinite(item.humidityPercent)) &&
		(item.airQualityIndex === undefined ||
			(Number.isFinite(item.airQualityIndex) && item.airQualityIndex >= 0)) &&
		Array.isArray(item.route) &&
		item.route.every(
			(point) =>
				Array.isArray(point) &&
				point.length === 2 &&
				point.every(Number.isFinite),
		) &&
		(item.place === undefined ||
			item.place === null ||
			typeof item.place === "string") &&
		(item.placeEn === undefined || typeof item.placeEn === "string") &&
		(item.bestEfforts === undefined ||
			(item.bestEfforts !== null &&
				typeof item.bestEfforts === "object" &&
				Object.values(item.bestEfforts).every(
					(seconds) =>
						typeof seconds === "number" &&
						Number.isFinite(seconds) &&
						seconds > 0,
				))) &&
		(item.city === undefined ||
			(item.city !== null &&
				typeof item.city.name === "string" &&
				(item.city.nameEn === undefined ||
					typeof item.city.nameEn === "string") &&
				Number.isFinite(item.city.longitude) &&
				Number.isFinite(item.city.latitude)))
	);
}

export function parseActivityFeed(feed: unknown): ActivityFeed {
	if (!feed || typeof feed !== "object") {
		return { activities: [], updatedAt: null };
	}
	const data = feed as { updatedAt?: unknown; activities?: unknown };
	return {
		activities: Array.isArray(data.activities)
			? data.activities.filter(isActivity)
			: [],
		updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : null,
	};
}

export function activityLabel(kind: ActivityKind): string {
	const labels: Record<ActivityKind, string> = {
		run: "跑步",
		hike: "徒步",
		walk: "步行",
		ride: "骑行",
		indoor_walk: "室内步行",
		treadmill: "跑步机",
		volleyball: "排球",
		swim: "游泳",
		strength: "传统力量训练",
		workout: "自由训练",
		yoga: "瑜伽",
		elliptical: "椭圆机",
		stair: "爬楼机",
	};
	return labels[kind];
}

export function activitySourceLabel(activity: Activity): string | undefined {
	if (activity.source === "health") return "Apple健康";
	if (activity.source === "xiaomi")
		return activity.deviceName?.trim() || "小米运动健康";
	if (activity.source === "zepp")
		return activity.deviceName?.trim() || undefined;
}

export function activityDisplayLabel(activity: Activity): string {
	if (activity.source === "zepp") {
		if (activity.title === "Workout") return "锻炼";
		if (activity.title === "Tennis") return "网球";
	}
	return activityLabel(activity.kind);
}

export function formatActivityDate(value: string): string {
	return new Intl.DateTimeFormat("zh-CN", {
		month: "long",
		day: "numeric",
		year: "numeric",
		timeZone: SITE_TIME_ZONE,
	}).format(new Date(value));
}

export function formatActivityShortDate(value: string): string {
	const parts = new Intl.DateTimeFormat("zh-CN", {
		month: "numeric",
		day: "numeric",
		timeZone: SITE_TIME_ZONE,
	}).formatToParts(new Date(value));
	const month = parts.find(({ type }) => type === "month")?.value;
	const day = parts.find(({ type }) => type === "day")?.value;
	return `${month}-${day}`;
}

export function formatActivityPeriod(value: string): string {
	const parts = new Intl.DateTimeFormat("zh-CN", {
		hour: "numeric",
		hourCycle: "h23",
		timeZone: SITE_TIME_ZONE,
	}).formatToParts(new Date(value));
	const hour = Number(parts.find(({ type }) => type === "hour")?.value);
	if (hour < 5) return "凌晨";
	if (hour < 11) return "早晨";
	if (hour < 14) return "中午";
	if (hour < 17) return "下午";
	if (hour < 19) return "傍晚";
	return "晚上";
}
