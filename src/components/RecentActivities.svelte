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
			.slice(0, 4);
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
		<h2 id="recent-activities-title">活动</h2>
	</div>
	{#if ready && activities.length > 0}
		<div class="activity-list">
			{#each activities as activity (activity.id)}
				<a class="activity-row" href={url(`/activities/?activity=${encodeURIComponent(activity.id)}`)}>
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
		<p class="empty">还没有可展示的活动。</p>
	{/if}
	<a class="card-action" href={url("/activities/")}>查看活动</a>
</section>

<style lang="scss">
	@use "../styles/activity-card" as sharedCard;
	.recent-activities { @include sharedCard.shell; --thumbnail-size: 3rem; display: flex; flex-direction: column; height: 100%; }
	.section-top { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
	h2 { @include sharedCard.heading; }
	.activity-list { @include sharedCard.list; flex: 1; align-content: start; margin-top: 1.2rem; }
	.activity-row { @include sharedCard.row; }
	.activity-row:hover { @include sharedCard.row-hover; }
	.activity-row:focus-visible, .card-action:focus-visible { outline: 3px solid var(--primary); outline-offset: 2px; }
	.activity-copy { @include sharedCard.copy; }
	.item-title { @include sharedCard.item-title; }
	.activity-meta { @include sharedCard.metadata; flex-wrap: wrap; color: var(--deep-text); }
	.meta-piece { @include sharedCard.metadata-piece; }
	.meta-piece :global(svg) { flex: none; color: var(--activity-meta-icon); }
	.empty { margin: 1.2rem .45rem 0; line-height: 1.7; }
	.card-action { @include sharedCard.action; margin-top: 1rem; }
	.card-action:hover { @include sharedCard.action-hover; }
</style>
