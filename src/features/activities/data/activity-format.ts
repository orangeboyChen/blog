import { formatDateToYYYYMMDD as shanghaiDay } from "../../../utils/date-utils";
import type { Activity } from "./activities";

export { shanghaiDay };

export function formatActivityDate(date: string): string {
	const day = shanghaiDay(date);
	const currentYear = shanghaiDay(new Date()).slice(0, 4);
	return day.startsWith(currentYear) ? day.slice(5) : day;
}

export function formatActivityPace(activity: Activity): string {
	if (activity.distanceKm <= 0 || activity.durationMinutes <= 0) return "—";
	const seconds = Math.round(
		(activity.durationMinutes * 60) / activity.distanceKm,
	);
	return `${Math.floor(seconds / 60)}'${String(seconds % 60).padStart(2, "0")}''`;
}
