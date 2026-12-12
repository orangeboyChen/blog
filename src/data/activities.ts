export type ActivityKind =
	| "run"
	| "hike"
	| "walk"
	| "indoor_walk"
	| "treadmill"
	| "volleyball"
	| "swim"
	| "strength"
	| "yoga"
	| "elliptical"
	| "stair";

export type TrackKind = "run" | "hike" | "walk";

export function isTrackKind(kind: ActivityKind): kind is TrackKind {
	return kind === "run" || kind === "hike" || kind === "walk";
}

export type ActivityCity = {
	name: string;
	longitude: number;
	latitude: number;
};

export type Activity = {
	id: string;
	kind: ActivityKind;
	title: string;
	date: string;
	distanceKm: number;
	durationMinutes: number;
	temperatureCelsius?: number;
	humidityPercent?: number;
	airQualityIndex?: number;
	ascentMeters?: number;
	city?: ActivityCity;
	place?: string | null;
	bestEfforts?: Partial<Record<"5k" | "10k" | "half" | "full", number>>;
	route: [longitude: number, latitude: number][];
};

export type ActivityFeed = {
	updatedAt: string | null;
	activities: Activity[];
};

const MIN_ACTIVITY_DISTANCE_KM = 2;

function isActivity(value: unknown): value is Activity {
	if (!value || typeof value !== "object") return false;
	const item = value as Partial<Activity>;
	return (
		typeof item.id === "string" &&
		[
			"run",
			"hike",
			"walk",
			"indoor_walk",
			"treadmill",
			"volleyball",
			"swim",
			"strength",
			"yoga",
			"elliptical",
			"stair",
		].includes(item.kind ?? "") &&
		typeof item.title === "string" &&
		typeof item.date === "string" &&
		typeof item.distanceKm === "number" &&
		Number.isFinite(item.distanceKm) &&
		item.distanceKm >=
			(isTrackKind(item.kind as ActivityKind) ? MIN_ACTIVITY_DISTANCE_KM : 0) &&
		typeof item.durationMinutes === "number" &&
		(item.temperatureCelsius === undefined ||
			Number.isFinite(item.temperatureCelsius)) &&
		(item.humidityPercent === undefined ||
			Number.isFinite(item.humidityPercent)) &&
		(item.airQualityIndex === undefined ||
			(Number.isFinite(item.airQualityIndex) && item.airQualityIndex >= 0)) &&
		Array.isArray(item.route) &&
		(item.place === undefined ||
			item.place === null ||
			typeof item.place === "string") &&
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
			(typeof item.city.name === "string" &&
				Number.isFinite(item.city.longitude) &&
				Number.isFinite(item.city.latitude)))
	);
}

export async function loadActivities(): Promise<ActivityFeed> {
	let activities: Activity[] = [];
	let updatedAt: string | null = null;
	try {
		const response = await fetch(
			`${import.meta.env.BASE_URL}data/activities.json`,
			{ cache: "no-store" },
		);
		if (response.ok) {
			const feed: unknown = await response.json();
			if (feed && typeof feed === "object") {
				const data = feed as { updatedAt?: unknown; activities?: unknown };
				if (Array.isArray(data.activities)) {
					activities = data.activities.filter(isActivity);
				}
				updatedAt = typeof data.updatedAt === "string" ? data.updatedAt : null;
			}
		}
	} catch {
		// A missing feed is expected before Google Drive is connected.
	}

	return { activities, updatedAt };
}

export function activityLabel(kind: ActivityKind): string {
	const labels: Record<ActivityKind, string> = {
		run: "跑步",
		hike: "徒步",
		walk: "步行",
		indoor_walk: "室内步行",
		treadmill: "跑步机",
		volleyball: "排球",
		swim: "游泳",
		strength: "传统力量训练",
		yoga: "瑜伽",
		elliptical: "椭圆机",
		stair: "爬楼机",
	};
	return labels[kind];
}

export function formatActivityDate(value: string): string {
	return new Intl.DateTimeFormat("zh-CN", {
		month: "long",
		day: "numeric",
		year: "numeric",
	}).format(new Date(value));
}

export function formatActivityShortDate(value: string): string {
	const parts = new Intl.DateTimeFormat("zh-CN", {
		month: "numeric",
		day: "numeric",
		timeZone: "Asia/Shanghai",
	}).formatToParts(new Date(value));
	const month = parts.find(({ type }) => type === "month")?.value;
	const day = parts.find(({ type }) => type === "day")?.value;
	return `${month}-${day}`;
}

export function formatActivityPeriod(value: string): string {
	const parts = new Intl.DateTimeFormat("zh-CN", {
		hour: "numeric",
		hourCycle: "h23",
		timeZone: "Asia/Shanghai",
	}).formatToParts(new Date(value));
	const hour = Number(parts.find(({ type }) => type === "hour")?.value);
	if (hour < 5) return "凌晨";
	if (hour < 11) return "早晨";
	if (hour < 14) return "中午";
	if (hour < 17) return "下午";
	if (hour < 19) return "傍晚";
	return "晚上";
}
