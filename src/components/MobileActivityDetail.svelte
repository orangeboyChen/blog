<script lang="ts">
import Icon from "@iconify/svelte";
import type { Activity } from "../data/activities";

export let activity: Activity;
export let title: string;
export let dateLabel: string;
export let pace: string;
export let onBack: () => void;

$: hasWeather =
	activity.temperatureCelsius !== undefined ||
	activity.humidityPercent !== undefined ||
	activity.airQualityIndex !== undefined;
</script>

<section class="mobile-activity-detail" aria-label="活动详情">
	<div class="detail-content">
	<div class="detail-heading">
		<span>{dateLabel}</span>
		<h2>{title}</h2>
	</div>
	<div class="detail-stats">
		<div><small>距离</small><strong>{activity.distanceKm.toFixed(1)} <span>公里</span></strong></div>
		<div><small>时长</small><strong>{activity.durationMinutes} <span>分钟</span></strong></div>
		<div><small>配速</small><strong>{pace}</strong></div>
	</div>
	{#if hasWeather}
		<div class="detail-weather">
			{#if activity.temperatureCelsius !== undefined}<span><Icon icon="material-symbols:thermostat-rounded" width="16" height="16" />{activity.temperatureCelsius}°C</span>{/if}
			{#if activity.humidityPercent !== undefined}<span><Icon icon="material-symbols:humidity-percentage-rounded" width="16" height="16" />{activity.humidityPercent}%</span>{/if}
			{#if activity.airQualityIndex !== undefined}<span>AQI {activity.airQualityIndex}</span>{/if}
		</div>
	{/if}
	</div>
	<button class="detail-back" onclick={onBack}><Icon icon="material-symbols:arrow-back-rounded" width="18" height="18" />返回活动</button>
</section>

<style lang="scss">
	.mobile-activity-detail { display: flex; flex: 1; flex-direction: column; gap: .6rem; min-width: 0; min-height: 0; padding: .9rem 1rem max(1rem, calc(env(safe-area-inset-bottom) + var(--browser-bar-extent, 0px) + .7rem)); }
	.detail-content { display: flex; flex: 1; flex-direction: column; gap: .6rem; min-height: 0; overflow-y: auto; overscroll-behavior-y: contain; scrollbar-color: var(--activity-scrollbar) transparent; scrollbar-width: thin; }
	.detail-content::-webkit-scrollbar { width: 5px; }
	.detail-content::-webkit-scrollbar-thumb { border-radius: 1rem; background: var(--activity-scrollbar); }
	.detail-heading { display: grid; flex: none; gap: .16rem; }
	.detail-heading > span { color: var(--activity-faint); font-size: .7rem; }
	h2 { margin: 0; overflow: hidden; color: var(--activity-text); font-size: 1rem; line-height: 1.4; text-overflow: ellipsis; white-space: nowrap; }
	.detail-stats { display: grid; flex: none; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; padding: .55rem .65rem; border-radius: .7rem; background: var(--activity-soft); }
	.detail-stats div { display: grid; gap: .1rem; }
	.detail-stats small { color: var(--activity-faint); font-size: .68rem; }
	.detail-stats strong { color: var(--activity-text); font-size: .9rem; white-space: nowrap; }
	.detail-stats strong span { font-size: .7rem; font-weight: 500; }
	.detail-weather { display: flex; flex: none; align-items: center; gap: .8rem; color: var(--activity-muted); font-size: .75rem; }
	.detail-weather span { display: inline-flex; align-items: center; gap: .15rem; }
	.detail-back { display: flex; flex: none; align-items: center; justify-content: center; gap: .35rem; width: 100%; min-height: 2.4rem; border: 0; border-radius: .7rem; background: var(--activity-soft); color: var(--activity-text); font-size: .8rem; font-weight: 700; cursor: pointer; }
	.detail-back:focus-visible { outline: 3px solid #6553b3; outline-offset: 2px; }
</style>
