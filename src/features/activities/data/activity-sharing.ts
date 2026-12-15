import { type Activity, isTrackKind } from "./activities";
import {
	activityTrackIcon,
	formatActivityMotion,
	shanghaiDay,
} from "./activity-format";

export const activityIndexTitle = "活动";
export const activityIndexDescription =
	"orangeboy 的跑步、徒步、步行与骑行记录";

export function activityShareDetails(activity: Activity) {
	const date = {
		icon: "calendar-today-rounded",
		text: shanghaiDay(activity.date),
	};
	const distance = {
		icon: isTrackKind(activity.kind)
			? activityTrackIcon(activity.kind).split(":")[1]
			: "straighten-rounded",
		text: `${activity.distanceKm.toFixed(1)} 公里`,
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
		text: `${Math.round(activity.durationMinutes)} 分钟`,
	};
	return activity.distanceKm > 0
		? [date, duration, distance]
		: [date, duration];
}
