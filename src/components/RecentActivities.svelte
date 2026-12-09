<script lang="ts">
import { onMount } from "svelte";
import {
	type Activity,
	activityLabel,
	formatActivityDate,
	loadActivities,
} from "../data/activities";
import { url } from "../utils/url-utils";

let activities: Activity[] = [];
let demo = false;
let ready = false;

onMount(async () => {
	const feed = await loadActivities();
	activities = feed.activities.slice(0, 3);
	demo = feed.demo;
	ready = true;
});

function routePath(route: Activity["route"]): string {
	if (route.length < 2) return "";
	const lons = route.map(([lon]) => lon);
	const lats = route.map(([, lat]) => lat);
	const left = Math.min(...lons);
	const top = Math.min(...lats);
	const width = Math.max(Math.max(...lons) - left, 0.001);
	const height = Math.max(Math.max(...lats) - top, 0.001);
	return route
		.map(
			([lon, lat], index) =>
				`${index === 0 ? "M" : "L"}${8 + ((lon - left) / width) * 84},${92 - ((lat - top) / height) * 84}`,
		)
		.join(" ");
}
</script>

<section class="recent-activities card-base" aria-labelledby="recent-activities-title">
	<div class="section-top">
		<div>
			<h2 id="recent-activities-title">最近的轨迹</h2>
			<p>在路上，也在记录。</p>
		</div>
		<a class="section-link" href={url("/tracks/")}>查看轨迹</a>
	</div>
	{#if demo}
		<p class="demo-note">以下为页面预览数据，接入 Google Drive 后会显示真实记录。</p>
	{/if}
	{#if ready && activities.length > 0}
		<div class="activity-list">
			{#each activities as activity (activity.id)}
				<a class="activity-row" href={url("/tracks/")}>
					<span class:run={activity.kind === "run"} class:hike={activity.kind === "hike"} class="route-thumb" aria-hidden="true">
						<svg viewBox="0 0 100 100"><path d={routePath(activity.route)} /></svg>
					</span>
					<span class="activity-copy">
						<strong>{activity.title}</strong>
						<small>{activityLabel(activity.kind)} · {formatActivityDate(activity.date)}</small>
					</span>
					<span class="distance">{activity.distanceKm.toFixed(1)} <small>km</small></span>
				</a>
			{/each}
		</div>
	{:else if ready}
		<p class="empty">轨迹数据尚未接入。跑步和徒步记录将从 Google Drive 每日更新。</p>
	{/if}
</section>

<style>
	.recent-activities { padding: 1.5rem; border-radius: var(--radius-large); }
	.section-top { display: flex; align-items: start; justify-content: space-between; gap: 1rem; }
	h2 { margin: 0; font-size: 1.35rem; font-weight: 700; }
	p { margin: .35rem 0 0; opacity: .6; }
	.section-link { color: var(--primary); font-weight: 700; white-space: nowrap; }
	.demo-note { padding: .65rem .85rem; border-radius: .75rem; background: color-mix(in srgb, var(--primary) 10%, transparent); font-size: .8rem; }
	.activity-list { margin-top: 1.1rem; display: grid; gap: .65rem; }
	.activity-row { display: flex; align-items: center; gap: .9rem; padding: .5rem; border-radius: .9rem; color: inherit; }
	.activity-row:hover, .activity-row:focus-visible { background: color-mix(in srgb, var(--primary) 8%, transparent); outline: none; }
	.route-thumb { flex: none; display: grid; place-items: center; width: 3.5rem; height: 3.5rem; border-radius: .75rem; background: #f8eee9; color: #bd7758; }
	.route-thumb.hike { background: #eaf3ef; color: #498d7c; }
	svg { width: 2.8rem; height: 2.8rem; fill: none; stroke: currentColor; stroke-width: 4; stroke-linecap: round; stroke-linejoin: round; }
	.activity-copy { display: grid; min-width: 0; gap: .2rem; flex: 1; }
	.activity-copy strong { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
	.activity-copy small, .distance small { opacity: .55; font-size: .8rem; }
	.distance { font-weight: 700; font-size: 1.05rem; white-space: nowrap; }
	.empty { padding: 1.5rem .25rem .3rem; line-height: 1.7; }
	@media (max-width: 480px) { .recent-activities { padding: 1.1rem; } .route-thumb { width: 2.8rem; height: 2.8rem; } }
</style>
