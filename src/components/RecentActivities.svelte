<script lang="ts">
import Icon from "@iconify/svelte";
import { onMount } from "svelte";
import {
	type Activity,
	activityLabel,
	isTrackKind,
	loadActivities,
} from "../data/activities";
import { isLoopRoute, matchKnownRoutePlace } from "../utils/activity-route";
import { url } from "../utils/url-utils";
import RouteThumbnail from "./RouteThumbnail.svelte";

let activities: Activity[] = [];
let namedRoutes: { route: Activity["route"]; place: string }[] = [];
let ready = false;

const dateFormatter = new Intl.DateTimeFormat("en-US", {
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
	timeZone: "Asia/Shanghai",
});
const currentYear = new Intl.DateTimeFormat("en-US", {
	year: "numeric",
	timeZone: "Asia/Shanghai",
}).format(new Date());

function cardDate(value: string): string {
	const parts = dateFormatter.formatToParts(new Date(value));
	const year = parts.find((part) => part.type === "year")?.value;
	const month = parts.find((part) => part.type === "month")?.value;
	const day = parts.find((part) => part.type === "day")?.value;
	const date = `${year}-${month}-${day}`;
	return year === currentYear ? date.slice(5) : date;
}

function pace(activity: Activity): string {
	if (activity.distanceKm <= 0 || activity.durationMinutes <= 0) return "—";
	const seconds = Math.round(
		(activity.durationMinutes * 60) / activity.distanceKm,
	);
	return `${Math.floor(seconds / 60)}'${String(seconds % 60).padStart(2, "0")}''`;
}

function activityName(activity: Activity): string {
	const place =
		activity.place?.trim() || matchKnownRoutePlace(activity.route, namedRoutes);
	const name = place ?? activity.city?.name ?? "户外路线";
	const loop =
		place &&
		isLoopRoute(activity.route, activity.distanceKm) &&
		!place.endsWith("环线")
			? "环线"
			: "";
	return `${name}${loop}${activityLabel(activity.kind)}`;
}

onMount(() => {
	let mounted = true;
	const refresh = async () => {
		const feed = await loadActivities();
		if (!mounted) return;
		namedRoutes = feed.activities.flatMap((activity) =>
			isTrackKind(activity.kind) &&
			activity.place?.trim() &&
			activity.route.length >= 2
				? [{ route: activity.route, place: activity.place.trim() }]
				: [],
		);
		activities = feed.activities
			.filter(
				(activity) => isTrackKind(activity.kind) && activity.route.length >= 2,
			)
			.slice(0, 3);
		ready = true;
	};
	const refreshWhenVisible = () => {
		if (document.visibilityState === "visible") void refresh();
	};
	void refresh();
	const interval = window.setInterval(refreshWhenVisible, 60_000);
	document.addEventListener("visibilitychange", refreshWhenVisible);
	return () => {
		mounted = false;
		window.clearInterval(interval);
		document.removeEventListener("visibilitychange", refreshWhenVisible);
	};
});
</script>

<section class="recent-activities card-base" aria-labelledby="recent-activities-title">
	<div class="section-top">
		<h2 id="recent-activities-title">最近的轨迹</h2>
		<a class="section-link" href={url("/tracks/")}>查看轨迹</a>
	</div>
	{#if ready && activities.length > 0}
		<div class="activity-list">
			{#each activities as activity (activity.id)}
				<a class="activity-row" href={url(`/tracks/?activity=${encodeURIComponent(activity.id)}`)}>
					<RouteThumbnail id={activity.id} route={activity.route} kind={activity.kind} />
					<span class="activity-copy">
						<strong class="item-title">{activityName(activity)}</strong>
						<span class="activity-meta">
							<span class="meta-piece"><Icon icon="material-symbols:schedule-rounded" width="15" height="15" />{cardDate(activity.date)}</span>
							<span class="meta-piece"><Icon icon={activity.kind === "run" ? "material-symbols:directions-run-rounded" : activity.kind === "hike" ? "material-symbols:hiking-rounded" : "material-symbols:directions-walk-rounded"} width="15" height="15" />{activity.distanceKm.toFixed(1)} 公里</span>
							<span class="meta-piece"><Icon icon="material-symbols:speed-rounded" width="15" height="15" />{pace(activity)}</span>
						</span>
					</span>
				</a>
			{/each}
		</div>
	{:else if ready}
		<p class="empty">还没有可展示的轨迹。</p>
	{/if}
</section>

<style lang="scss">
	.recent-activities { --thumbnail-size: 3rem; height: 100%; padding: 1.5rem; border-radius: var(--radius-large); }
	.section-top { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
	h2 { margin: 0; font-size: 1.35rem; font-weight: 700; }
	.section-link { color: var(--primary); font-weight: 700; white-space: nowrap; }
	.activity-list { display: grid; gap: .2rem; margin-top: 1.2rem; }
	.activity-row { display: flex; align-items: center; gap: .6rem; min-width: 0; padding: .35rem .45rem; border-radius: .8rem; color: inherit; }
	.activity-row:hover { background: #f4f7f5; }
	.activity-row:focus-visible, .section-link:focus-visible { outline: 3px solid var(--primary); outline-offset: 2px; }
	.activity-copy { display: grid; min-width: 0; row-gap: .18rem; }
	.item-title { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .88rem; font-weight: 700; line-height: 1.2rem; }
	.activity-meta { display: flex; align-items: center; flex-wrap: wrap; gap: .4rem; min-height: 1rem; color: #718083; font-size: .69rem; line-height: 1rem; }
	.meta-piece { display: inline-flex; align-items: center; gap: .24rem; white-space: nowrap; }
	.meta-piece :global(svg) { flex: none; color: #899497; }
	.empty { margin: 1.2rem .45rem 0; line-height: 1.7; }
	@media (max-width: 480px) { .recent-activities { padding: 1.1rem; } }
</style>
