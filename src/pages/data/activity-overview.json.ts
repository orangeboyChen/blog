import type { APIRoute } from "astro";
import {
	activityNames,
	activityPreview,
	readActivities,
} from "@/features/activities/data/activities-server";

export const GET: APIRoute = async () => {
	const activities = await readActivities();
	return Response.json({
		activities: activities.map(activityPreview),
		names: activityNames(activities),
	});
};
