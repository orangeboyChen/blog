export type ActivityKind = "run" | "hike";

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
	ascentMeters?: number;
	city?: ActivityCity;
	route: [longitude: number, latitude: number][];
};

export type ActivityFeed = {
	updatedAt: string | null;
	activities: Activity[];
	demo: boolean;
};

const demoActivities: Activity[] = [
	{
		id: "demo-run-shenzhen",
		kind: "run",
		title: "南山晨跑 · 预览",
		date: "2026-11-22T07:12:00+08:00",
		distanceKm: 8.4,
		durationMinutes: 48,
		city: { name: "深圳", longitude: 114.06, latitude: 22.55 },
		route: [
			[113.932, 22.538],
			[113.939, 22.538],
			[113.946, 22.539],
			[113.953, 22.542],
			[113.958, 22.546],
			[113.957, 22.551],
			[113.949, 22.552],
			[113.94, 22.547],
		],
	},
	{
		id: "demo-hike-wutong",
		kind: "hike",
		title: "梧桐山徒步 · 预览",
		date: "2026-11-10T08:30:00+08:00",
		distanceKm: 11.6,
		durationMinutes: 245,
		ascentMeters: 760,
		city: { name: "深圳", longitude: 114.06, latitude: 22.55 },
		route: [
			[114.204, 22.565],
			[114.209, 22.568],
			[114.214, 22.57],
			[114.218, 22.576],
			[114.222, 22.579],
			[114.226, 22.583],
			[114.229, 22.588],
		],
	},
];

function isActivity(value: unknown): value is Activity {
	if (!value || typeof value !== "object") return false;
	const item = value as Partial<Activity>;
	return (
		typeof item.id === "string" &&
		(item.kind === "run" || item.kind === "hike") &&
		typeof item.title === "string" &&
		typeof item.date === "string" &&
		typeof item.distanceKm === "number" &&
		typeof item.durationMinutes === "number" &&
		Array.isArray(item.route) &&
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

	const showDemo =
		import.meta.env.DEV ||
		new URLSearchParams(window.location.search).has("demo");
	return activities.length > 0
		? { activities, updatedAt, demo: false }
		: { activities: showDemo ? demoActivities : [], updatedAt, demo: showDemo };
}

export function activityLabel(kind: ActivityKind): string {
	return kind === "run" ? "跑步" : "徒步";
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
