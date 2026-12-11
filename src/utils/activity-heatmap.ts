import type { Activity } from "../data/activities";

export type HeatmapDay = {
	date: string;
	count: number;
	distanceKm: number;
	level: number;
};

export type ActivityHeatmap = {
	days: (HeatmapDay | null)[];
	months: { label: string; week: number }[];
	weekCount: number;
};

const dateFormat = new Intl.DateTimeFormat("en-US", {
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
	timeZone: "Asia/Shanghai",
});

function activityDay(value: string): string {
	const parts = dateFormat.formatToParts(new Date(value));
	const year = parts.find((part) => part.type === "year")?.value;
	const month = parts.find((part) => part.type === "month")?.value;
	const day = parts.find((part) => part.type === "day")?.value;
	return `${year}-${month}-${day}`;
}

function intensity(distanceKm: number, count: number): number {
	if (distanceKm === 0) return count > 0 ? Math.min(4, count) : 0;
	if (distanceKm < 3) return 1;
	if (distanceKm < 5) return 2;
	if (distanceKm < 10) return 3;
	return 4;
}

export function createActivityHeatmap(
	activities: Activity[],
	year: number,
): ActivityHeatmap {
	const daily = new Map<string, { count: number; distanceKm: number }>();
	for (const activity of activities) {
		const activityDate = activityDay(activity.date);
		if (!activityDate.startsWith(`${year}-`)) continue;
		const previous = daily.get(activityDate) ?? { count: 0, distanceKm: 0 };
		daily.set(activityDate, {
			count: previous.count + 1,
			distanceKm: previous.distanceKm + activity.distanceKm,
		});
	}

	const firstWeekday = (new Date(Date.UTC(year, 0, 1)).getUTCDay() + 6) % 7;
	const dayCount = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86400000;
	const days: (HeatmapDay | null)[] = Array.from(
		{ length: firstWeekday },
		() => null,
	);
	for (let day = 0; day < dayCount; day++) {
		const date = new Date(Date.UTC(year, 0, day + 1))
			.toISOString()
			.slice(0, 10);
		const value = daily.get(date) ?? { count: 0, distanceKm: 0 };
		days.push({
			date,
			...value,
			level: intensity(value.distanceKm, value.count),
		});
	}
	const months = Array.from({ length: 12 }, (_, month) => ({
		label: `${month + 1}月`,
		week: Math.floor(
			(firstWeekday +
				(Date.UTC(year, month, 1) - Date.UTC(year, 0, 1)) / 86400000) /
				7,
		),
	}));
	return { days, months, weekCount: Math.ceil(days.length / 7) };
}
