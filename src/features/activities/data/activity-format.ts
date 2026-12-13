import type { Activity } from "./activities";

const shanghaiDateFormat = new Intl.DateTimeFormat("en-US", {
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
	timeZone: "Asia/Shanghai",
});

export function shanghaiDay(value: string | Date): string {
	const parts = shanghaiDateFormat.formatToParts(new Date(value));
	const year = parts.find((part) => part.type === "year")?.value;
	const month = parts.find((part) => part.type === "month")?.value;
	const day = parts.find((part) => part.type === "day")?.value;
	return `${year}-${month}-${day}`;
}

const currentYear = shanghaiDay(new Date()).slice(0, 4);

export function formatActivityDate(date: string): string {
	const day = shanghaiDay(date);
	return day.startsWith(currentYear) ? day.slice(5) : day;
}

export function formatActivityPace(activity: Activity): string {
	if (activity.distanceKm <= 0 || activity.durationMinutes <= 0) return "—";
	const seconds = Math.round(
		(activity.durationMinutes * 60) / activity.distanceKm,
	);
	return `${Math.floor(seconds / 60)}'${String(seconds % 60).padStart(2, "0")}''`;
}
