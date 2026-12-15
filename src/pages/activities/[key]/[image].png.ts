import type { APIRoute, GetStaticPaths } from "astro";
import { activityShareEntries } from "@/features/activities/data/activities-server";
import { renderActivityShareImage } from "@/features/activities/data/activity-share-image";
import { activityShareTitleEn } from "@/features/activities/data/activity-sharing";

export const getStaticPaths = (async () => {
	const entries = await activityShareEntries();
	return entries.flatMap(({ params, props }) =>
		(["zh", "en"] as const).map((locale) => ({
			params: { ...params, image: locale === "en" ? "preview-en" : "preview" },
			props: { ...props, locale },
		})),
	);
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) => {
	const { activity, title, locale } = props as Awaited<
		ReturnType<typeof getStaticPaths>
	>[number]["props"];
	const image = await renderActivityShareImage(
		activity,
		locale === "en" ? activityShareTitleEn(activity) : title,
		!process.env.ACTIVITY_FIXTURE_PATH,
		locale,
	);
	return new Response(new Uint8Array(image), {
		headers: { "Content-Type": "image/png" },
	});
};
