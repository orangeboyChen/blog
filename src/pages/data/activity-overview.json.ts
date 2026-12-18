import type { APIRoute } from "astro";
import { readActivityOverview } from "@/features/activities/data/activities-server";

export const GET: APIRoute = async () => {
	const { data } = await readActivityOverview();
	return Response.json(data);
};
