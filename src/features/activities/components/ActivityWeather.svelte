<script lang="ts">
import type { Activity } from "../data/activities";
import { activityWeather } from "../data/activity-weather";

export let activity: Activity;
$: metrics = activityWeather(activity);
</script>

{#if metrics.length}
	<div class="activity-weather" aria-label="天气与空气质量">
		{#each metrics as metric}
			<span>
				{#if metric.path}<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d={metric.path} /></svg>{/if}
				{metric.label}
			</span>
		{/each}
	</div>
{/if}

<style>
	.activity-weather { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem .8rem; color: var(--activity-muted); font-size: .75rem; }
	.activity-weather span { display: inline-flex; align-items: center; gap: .15rem; white-space: nowrap; }
</style>
