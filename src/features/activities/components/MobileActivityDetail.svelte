<script lang="ts">
import NavbarIcon from "@/components/navigation/NavbarIcon.svelte";
import {
	type Activity,
	activityDisplayLabel,
	activitySourceLabel,
	isTrackKind,
} from "../data/activities";
import {
	formatActivityMotion,
	formatHikingAscent,
} from "../data/activity-format";
import { activitySourceIcons } from "../data/activity-source-icons";
import ActivityBadges from "./ActivityBadges.svelte";
import ActivityWeather from "./ActivityWeather.svelte";

export let activity: Activity;
export let title: string;
export let dateLabel: string;
export let standalone = false;
export let onBack: () => void;

$: ascent = formatHikingAscent(activity);
$: motion = formatActivityMotion(activity);
$: hasDistance = activity.distanceKm > 0;
$: hasDuration = activity.durationMinutes > 0;
$: sourceLabel = activitySourceLabel(activity);
$: sourceIcon = activity.source && activitySourceIcons[activity.source];
</script>

<section class="mobile-activity-detail" aria-label="活动详情">
	<div class="detail-content">
	<div class="detail-heading">
		<span>{dateLabel}</span>
		<svelte:element this={standalone ? "h1" : "h2"}>{isTrackKind(activity.kind) ? title : activityDisplayLabel(activity)}</svelte:element>
	</div>
	<ActivityBadges {activity} />
	{#if hasDistance || hasDuration || ascent !== undefined}
		<div class="detail-stats">
			{#if hasDistance}<div><small>距离</small><strong>{activity.distanceKm.toFixed(1)} <span>公里</span></strong></div>{/if}
			{#if hasDuration}<div><small>时长</small><strong>{Math.round(activity.durationMinutes)} <span>分钟</span></strong></div>{/if}
			{#if motion !== "—"}<div><small>{activity.kind === "ride" ? "均速" : "配速"}</small><strong>{motion}</strong></div>{/if}
			{#if ascent !== undefined}<div><small>累计爬升</small><strong>{ascent}</strong></div>{/if}
		</div>
	{/if}
	<div class="detail-metadata">
		<ActivityWeather {activity} />
		{#if sourceLabel}
			<span class="detail-source">
				{#if sourceIcon}<img src={sourceIcon} width="14" height="14" alt="" />{/if}
				<span>{sourceLabel}</span>
			</span>
		{/if}
	</div>
	</div>
	<button class="activity-card-action" onclick={onBack}><NavbarIcon name="back" class="shrink-0 text-[1.125rem]" />返回活动</button>
</section>

<style lang="scss">
	.mobile-activity-detail { display: flex; flex: 1; flex-direction: column; gap: .6rem; min-width: 0; min-height: 0; padding: .9rem 1rem max(1rem, calc(env(safe-area-inset-bottom) + var(--browser-bar-extent, 0px) + .7rem)); }
	.detail-content { display: flex; flex: 1; flex-direction: column; gap: .6rem; min-height: 0; overflow-y: auto; overscroll-behavior-y: contain; scrollbar-color: var(--activity-scrollbar) transparent; scrollbar-width: thin; }
	.detail-content::-webkit-scrollbar { width: 5px; }
	.detail-content::-webkit-scrollbar-thumb { border-radius: 1rem; background: var(--activity-scrollbar); }
	.detail-heading { display: grid; flex: none; gap: .16rem; }
	.detail-heading > span { color: var(--activity-faint); font-size: .7rem; }
	.detail-metadata { display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: .25rem .7rem; }
	.detail-metadata:empty { display: none; }
	.detail-source { display: inline-flex; align-items: center; max-width: 55%; margin-inline-start: auto; gap: .25rem; color: var(--activity-faint); font-size: .7rem; text-align: right; overflow-wrap: anywhere; }
	.detail-source img { flex: none; border-radius: .2rem; }
	h1, h2 { margin: 0; overflow: hidden; color: var(--activity-text); font-size: 1rem; line-height: 1.4; text-overflow: ellipsis; white-space: nowrap; }
	.detail-stats { display: grid; flex: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: .5rem; padding: .55rem .65rem; border-radius: .7rem; background: var(--activity-soft); }
	.detail-stats div { display: grid; gap: .1rem; }
	.detail-stats small { color: var(--activity-faint); font-size: .68rem; }
	.detail-stats strong { color: var(--activity-text); font-size: .9rem; white-space: nowrap; }
	.detail-stats strong span { font-size: .7rem; font-weight: 500; }
</style>
