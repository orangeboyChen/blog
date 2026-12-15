<script lang="ts">
import Icon from "@iconify/svelte";
import appleHealthIcon from "../assets/apple-health.jpg?url";
import { type Activity, activitySourceLabel } from "../data/activities";
import { activityAirIcon } from "../data/activity-air-icon";
import { formatActivityMotion } from "../data/activity-format";

export let activity: Activity;
export let title: string;
export let dateLabel: string;
export let standalone = false;
export let onBack: () => void;

$: sourceLabel = activitySourceLabel(activity);
$: hasWeather =
	activity.temperatureCelsius !== undefined ||
	activity.humidityPercent !== undefined ||
	activity.airQualityIndex !== undefined;
</script>

<section class="mobile-activity-detail" aria-label="活动详情">
	<div class="detail-content">
	<div class="detail-heading">
		<span>{dateLabel}</span>
		<svelte:element this={standalone ? "h1" : "h2"}>{title}</svelte:element>
	</div>
	<div class="detail-stats">
		<div><small>距离</small><strong>{activity.distanceKm.toFixed(1)} <span>公里</span></strong></div>
		<div><small>时长</small><strong>{Math.round(activity.durationMinutes)} <span>分钟</span></strong></div>
		<div><small>{activity.kind === "ride" ? "均速" : "配速"}</small><strong>{formatActivityMotion(activity)}</strong></div>
	</div>
	<div class="detail-metadata">
		{#if hasWeather}
			<div class="detail-weather">
				{#if activity.temperatureCelsius !== undefined}<span><Icon icon="material-symbols:thermostat-rounded" width="16" height="16" />{activity.temperatureCelsius}°C</span>{/if}
				{#if activity.humidityPercent !== undefined}<span><Icon icon="material-symbols:humidity-percentage-rounded" width="16" height="16" />{activity.humidityPercent}%</span>{/if}
				{#if activity.airQualityIndex !== undefined}<span><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d={activityAirIcon} /></svg>AQI {activity.airQualityIndex}</span>{/if}
			</div>
		{/if}
		{#if sourceLabel}
			<span class="detail-source">
				{#if activity.source === "health"}<img src={appleHealthIcon} width="14" height="14" alt="" />{/if}
				<span>{sourceLabel}</span>
			</span>
		{/if}
	</div>
	</div>
	<button class="activity-card-action" onclick={onBack}><Icon icon="material-symbols:arrow-back-rounded" width="18" height="18" />返回活动</button>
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
	.detail-stats { display: grid; flex: none; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; padding: .55rem .65rem; border-radius: .7rem; background: var(--activity-soft); }
	.detail-stats div { display: grid; gap: .1rem; }
	.detail-stats small { color: var(--activity-faint); font-size: .68rem; }
	.detail-stats strong { color: var(--activity-text); font-size: .9rem; white-space: nowrap; }
	.detail-stats strong span { font-size: .7rem; font-weight: 500; }
	.detail-weather { display: flex; flex: none; align-items: center; gap: .8rem; color: var(--activity-muted); font-size: .75rem; }
	.detail-weather span { display: inline-flex; align-items: center; gap: .15rem; }
</style>
