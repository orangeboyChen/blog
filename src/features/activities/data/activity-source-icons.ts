import appleHealthIcon from "../assets/apple-health.jpg?url";
import miFitnessIcon from "../assets/mi-fitness.jpg?url";
import type { Activity } from "./activities";

export const activitySourceIcons: Partial<
	Record<NonNullable<Activity["source"]>, string>
> = { health: appleHealthIcon, xiaomi: miFitnessIcon };
