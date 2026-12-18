import type { APIRoute, GetStaticPaths } from "astro";
import sharp from "sharp";
import type { Activity } from "@/features/activities/data/activities";
import { readActivities } from "@/features/activities/data/activities-server";
import { activityRouteKey } from "@/features/activities/data/activity-links";
import { routeBounds } from "@/features/activities/map/activity-route";

export const getStaticPaths = (async () => {
	const activities = await readActivities();
	return activities
		.filter(({ route }) => route.length >= 2)
		.map(({ id, kind, route }) => ({
			params: { id: activityRouteKey(id) },
			props: { kind, route },
		}));
}) satisfies GetStaticPaths;

const strokeColors = {
	run: "#d5693f",
	hike: "#385a8d",
	ride: "#388f77",
	walk: "#8069c2",
};

export const GET: APIRoute = async ({ props }) => {
	const { kind, route } = props as Pick<Activity, "kind" | "route">;
	const bounds = routeBounds(route);
	if (!bounds) return new Response(null, { status: 404 });
	const [west, south, east, north] = bounds;
	const latitudeScale = Math.cos((route[0][1] * Math.PI) / 180);
	const longitudeSpan = (east - west) * latitudeScale;
	const latitudeSpan = north - south;
	const scale = 36 / Math.max(longitudeSpan, latitudeSpan, 0.00001);
	const left = (48 - longitudeSpan * scale) / 2;
	const top = (48 - latitudeSpan * scale) / 2;
	const points = route
		.map(([longitude, latitude]) => {
			const x = left + (longitude - west) * latitudeScale * scale;
			const y = top + (north - latitude) * scale;
			return `${x.toFixed(2)},${y.toFixed(2)}`;
		})
		.join(" ");
	const stroke =
		kind === "hike" || kind === "ride" || kind === "walk"
			? strokeColors[kind]
			: strokeColors.run;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 48 48"><polyline fill="none" stroke="${stroke}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${points}"/></svg>`;
	return new Response(
		new Uint8Array(await sharp(Buffer.from(svg)).png().toBuffer()),
		{
			headers: { "Content-Type": "image/png" },
		},
	);
};
