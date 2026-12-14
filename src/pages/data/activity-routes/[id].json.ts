import type { APIRoute, GetStaticPaths } from "astro";
import { readActivities } from "@/features/activities/data/activities-server";

export const getStaticPaths = (async () => {
	const activities = await readActivities();
	return activities
		.filter(({ route }) => route.length >= 2)
		.map(({ id, route }) => ({
			params: { id },
			props: { route },
		}));
}) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) => Response.json(props.route);
