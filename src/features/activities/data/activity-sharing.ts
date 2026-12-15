import { type Activity, type ActivityKind, isTrackKind } from "./activities";
import {
	activityTrackIcon,
	formatActivityMotion,
	shanghaiDay,
} from "./activity-format";

export const activityIndexTitle = "活动";
export const activityIndexDescription =
	"orangeboy 的跑步、徒步、步行与骑行记录";

export type ActivityShareLocale = "zh" | "en";

const activityNamesEn: Record<ActivityKind, string> = {
	run: "Outdoor Run",
	hike: "Hike",
	walk: "Outdoor Walk",
	ride: "Outdoor Ride",
	indoor_walk: "Indoor Walk",
	treadmill: "Treadmill Run",
	volleyball: "Volleyball",
	swim: "Swim",
	strength: "Strength Training",
	yoga: "Yoga",
	elliptical: "Elliptical",
	stair: "Stair Climbing",
};

export function activityShareTitleEn(activity: Activity) {
	const name =
		activity.placeEn ??
		activity.city?.nameEn ??
		activity.place ??
		activity.city?.name;
	const location = name && /\p{Script=Latin}/u.test(name) ? name.trim() : "";
	return location
		? `${location} · ${activityNamesEn[activity.kind]}`
		: activityNamesEn[activity.kind];
}

export function activityShareDetails(
	activity: Activity,
	locale: ActivityShareLocale = "zh",
) {
	const km = locale === "en" ? "km" : "公里";
	const minutes = locale === "en" ? "min" : "分钟";
	const date = {
		icon: "calendar-today-rounded",
		text: shanghaiDay(activity.date),
	};
	const distance = {
		icon: isTrackKind(activity.kind)
			? activityTrackIcon(activity.kind).split(":")[1]
			: "straighten-rounded",
		text: `${activity.distanceKm.toFixed(1)} ${km}`,
	};
	if (isTrackKind(activity.kind)) {
		return [
			date,
			distance,
			{ icon: "speed-rounded", text: formatActivityMotion(activity) },
		];
	}
	const duration = {
		icon: "timer-rounded",
		text: `${Math.round(activity.durationMinutes)} ${minutes}`,
	};
	return activity.distanceKm > 0
		? [date, duration, distance]
		: [date, duration];
}
