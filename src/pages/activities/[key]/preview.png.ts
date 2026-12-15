import type { APIRoute, GetStaticPaths } from "astro";
import { activityShareEntries } from "@/features/activities/data/activities-server";
import { renderActivityShareImage } from "@/features/activities/data/activity-share-image";

export const getStaticPaths = (async () =>
	activityShareEntries()) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) => {
	const { activity, title } = props as Awaited<
		ReturnType<typeof activityShareEntries>
	>[number]["props"];
	const image = await renderActivityShareImage(
		activity,
		title,
		!process.env.ACTIVITY_FIXTURE_PATH,
	);
	return new Response(new Uint8Array(image), {
		headers: { "Content-Type": "image/png" },
	});
};
