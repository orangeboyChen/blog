import type { APIRoute, GetStaticPaths } from "astro";
import { readActivities } from "@/features/activities/data/activities-server";
import { activityRouteKey } from "@/features/activities/data/activity-links";

export const getStaticPaths = (async () => {
	const activities = await readActivities();
	return activities
		.filter(({ route }) => route.length >= 2)
		.map(({ id, route }) => ({
			params: { id: activityRouteKey(id) },
			props: { route },
		}));
}) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) => Response.json(props.route);
