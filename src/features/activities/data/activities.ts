import {
	formatDateToYYYYMMDD,
	SITE_TIME_ZONE,
} from "../../../utils/date-utils";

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

export const runningEfforts = ["5k", "10k", "half", "full"] as const;
export type RunningEffort = (typeof runningEfforts)[number];
export type RunningBest = RunningEffort | "longest";
export type RunningRecord = RunningBest | `first-${RunningEffort}`;
export type AnnualRunningRecords = { year: string; records: RunningBest[] };
export type ActivityRace = { name: string; url?: string };

export type Activity = {
	id: string;
	kind: ActivityKind;
	title: string;
	date: string;
	dayOrder?: number;
	source?: "health" | "zepp" | "xiaomi" | "tcx";
	deviceName?: string;
	distanceKm: number;
	durationMinutes: number;
	temperatureCelsius?: number;
	humidityPercent?: number;
	airQualityIndex?: number;
	ascentMeters?: number;
	city?: Pick<ActivityCity, "name">;
	place?: string | null;
	placeEn?: string;
	bestEfforts?: Partial<Record<RunningEffort, number>>;
	race?: ActivityRace;
	runningRecords?: RunningRecord[];
	annualRunningRecords?: AnnualRunningRecords;
	route: [longitude: number, latitude: number][];
};

export type RouteBounds = [
	west: number,
	south: number,
	east: number,
	north: number,
];

export type ActivityPreview = Activity & {
	routeBounds?: RouteBounds;
	routeRevision?: string;
};

export function hasActivityRoute(
	activity: Pick<ActivityPreview, "route" | "routeRevision">,
): boolean {
	return Boolean(activity.routeRevision) || activity.route.length >= 2;
}

export type ActivityFeed = {
	activities: Activity[];
};

type FeedActivity = Omit<
	Activity,
	"title" | "race" | "bestEfforts" | "runningRecords" | "annualRunningRecords"
> & {
	title?: string;
	race?: unknown;
	bestEfforts?: unknown;
};

function parseBestEfforts(value: unknown): Activity["bestEfforts"] {
	if (!value || typeof value !== "object") return;
	const source = value as Partial<Record<RunningEffort, unknown>>;
	const efforts: NonNullable<Activity["bestEfforts"]> = {};
	for (const key of runningEfforts) {
		const seconds = source[key];
		if (typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0)
			efforts[key] = seconds;
	}
	return Object.keys(efforts).length ? efforts : undefined;
}

function parseActivityRace(value: unknown): ActivityRace | undefined {
	if (!value || typeof value !== "object") return;
	const race = value as { name?: unknown; url?: unknown };
	if (typeof race.name !== "string" || !race.name.trim()) return;
	const name = race.name.trim();
	if (typeof race.url === "string") {
		try {
			const url = new URL(race.url.trim());
			if (
				(url.protocol === "https:" || url.protocol === "http:") &&
				!url.username &&
				!url.password
			)
				return { name, url: url.href };
		} catch {
			return { name };
		}
	}
	return { name };
}

function isActivity(value: unknown): value is FeedActivity {
	if (!value || typeof value !== "object") return false;
	const item = value as Partial<FeedActivity>;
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
		(item.title === undefined || typeof item.title === "string") &&
		(item.source === undefined ||
			item.source === "health" ||
			item.source === "zepp" ||
			item.source === "xiaomi" ||
			item.source === "tcx") &&
		(item.deviceName === undefined || typeof item.deviceName === "string") &&
		typeof item.date === "string" &&
		Number.isFinite(Date.parse(item.date)) &&
		(item.dayOrder === undefined ||
			(Number.isSafeInteger(item.dayOrder) && item.dayOrder > 0)) &&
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
		(item.city === undefined ||
			(item.city !== null && typeof item.city.name === "string"))
	);
}

export function parseActivityFeed(feed: unknown): ActivityFeed {
	if (!feed || typeof feed !== "object") return { activities: [] };
	const data = feed as { activities?: unknown };
	if (!Array.isArray(data.activities)) return { activities: [] };
	const sorted = data.activities
		.filter(isActivity)
		.map((activity) => ({
			activity,
			day: formatDateToYYYYMMDD(activity.date),
		}))
		.sort(
			(a, b) =>
				b.day.localeCompare(a.day) ||
				(b.activity.dayOrder ?? 0) - (a.activity.dayOrder ?? 0) ||
				Date.parse(b.activity.date) - Date.parse(a.activity.date),
		);
	const days = new Map<string, number>();
	const activities = new Array<Activity>(sorted.length);
	for (let index = sorted.length - 1; index >= 0; index--) {
		const { activity: item, day } = sorted[index];
		const dayOrder = (days.get(day) ?? 0) + 1;
		days.set(day, dayOrder);
		activities[index] = {
			id: item.id,
			date: day,
			dayOrder: item.dayOrder ?? dayOrder,
			kind: item.kind,
			title: item.title ?? activityLabel(item.kind),
			source: item.source,
			deviceName: item.deviceName,
			distanceKm: item.distanceKm,
			durationMinutes: item.durationMinutes,
			temperatureCelsius: item.temperatureCelsius,
			humidityPercent: item.humidityPercent,
			airQualityIndex: item.airQualityIndex,
			ascentMeters: item.ascentMeters,
			place: item.place,
			race: parseActivityRace(item.race),
			bestEfforts: parseBestEfforts(item.bestEfforts),
			city: item.city && { name: item.city.name },
			route: item.route,
		};
	}
	return { activities };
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
	if (activity.source === "xiaomi")
		return activity.deviceName?.trim() || "小米运动健康";
	if (activity.source === "health") return "Apple健康";
	if (activity.source === "zepp") {
		const deviceName = activity.deviceName?.trim();
		if (deviceName?.toUpperCase() === "A1609") return "Amazfit 运动手表 2";
		return deviceName || undefined;
	}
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
