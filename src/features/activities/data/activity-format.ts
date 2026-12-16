import { formatDateToYYYYMMDD as shanghaiDay } from "../../../utils/date-utils";
import {
	type Activity,
	type ActivityKind,
	isTrackKind,
	type TrackKind,
} from "./activities";

export { shanghaiDay };

export function formatActivityDate(date: string): string {
	const day = shanghaiDay(date);
	const currentYear = shanghaiDay(new Date()).slice(0, 4);
	return day.startsWith(currentYear) ? day.slice(5) : day;
}

const trackIcons: Record<TrackKind, string> = {
	run: "material-symbols:directions-run-rounded",
	hike: "material-symbols:hiking-rounded",
	walk: "material-symbols:directions-walk-rounded",
	ride: "material-symbols:directions-bike-rounded",
};

export function activityTrackIcon(kind: ActivityKind): string {
	return trackIcons[isTrackKind(kind) ? kind : "walk"];
}

export function formatHikingAscent(activity: Activity): string | undefined {
	if (
		activity.kind === "hike" &&
		activity.ascentMeters !== undefined &&
		Number.isFinite(activity.ascentMeters) &&
		activity.ascentMeters >= 0
	) {
		return `${Math.round(activity.ascentMeters)} 米`;
	}
}

export function formatActivityMotion(activity: Activity): string {
	if (activity.distanceKm <= 0 || activity.durationMinutes <= 0) return "—";
	if (activity.kind === "ride") {
		return `${((activity.distanceKm * 60) / activity.durationMinutes).toFixed(1)} km/h`;
	}
	const distance = activity.distanceKm * (activity.kind === "swim" ? 10 : 1);
	const seconds = Math.round((activity.durationMinutes * 60) / distance);
	const pace = `${Math.floor(seconds / 60)}'${String(seconds % 60).padStart(2, "0")}''`;
	return activity.kind === "swim" ? `${pace} / 100 米` : pace;
}
