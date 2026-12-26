<script lang="ts">
import type { Activity } from "../data/activities";
import { runningRecordLabels } from "../data/activity-records";

interface Props {
	activity: Activity;
}

const { activity } = $props<Props>();

// Material Symbols paths are bundled so badges can render with the initial activity list.
const icons = {
	flag: "M7 14v6q0 .425-.288.713T6 21t-.712-.288T5 20V5q0-.425.288-.712T6 4h7.175q.35 0 .625.225t.35.575L14.4 6H19q.425 0 .713.288T20 7v8q0 .425-.288.713T19 16h-5.175q-.35 0-.625-.225t-.35-.575L12.6 14zm7.65 0H18V8h-4.425q-.35 0-.625-.225T12.6 7.2L12.35 6H7v6h6.425q.35 0 .625.225t.35.575zm-2.15-4",
	external:
		"M5 21q-.825 0-1.412-.587T3 19V5q0-.825.588-1.412T5 3h6q.425 0 .713.288T12 4t-.288.713T11 5H5v14h14v-6q0-.425.288-.712T20 12t.713.288T21 13v6q0 .825-.587 1.413T19 21zM19 6.4L10.4 15q-.275.275-.7.275T9 15t-.275-.7t.275-.7L17.6 5H15q-.425 0-.712-.288T14 4t.288-.712T15 3h5q.425 0 .713.288T21 4v5q0 .425-.288.713T20 10t-.712-.288T19 9z",
	route:
		"M6.175 19.825Q5 18.65 5 17V8.825Q4.125 8.5 3.563 7.738T3 6q0-1.25.875-2.125T6 3t2.125.875T9 6q0 .975-.562 1.738T7 8.825V17q0 .825.588 1.413T9 19t1.413-.587T11 17V7q0-1.65 1.175-2.825T15 3t2.825 1.175T19 7v8.175q.875.325 1.438 1.088T21 18q0 1.25-.875 2.125T18 21t-2.125-.875T15 18q0-.975.563-1.75T17 15.175V7q0-.825-.587-1.412T15 5t-1.412.588T13 7v10q0 1.65-1.175 2.825T9 21t-2.825-1.175M6 7q.425 0 .713-.288T7 6t-.288-.712T6 5t-.712.288T5 6t.288.713T6 7m12 12q.425 0 .713-.288T19 18t-.288-.712T18 17t-.712.288T17 18t.288.713T18 19m0-1",
	star: "m8.85 16.825l3.15-1.9l3.15 1.925l-.825-3.6l2.775-2.4l-3.65-.325l-1.45-3.4l-1.45 3.375l-3.65.325l2.775 2.425zm3.15.45l-4.15 2.5q-.275.175-.575.15t-.525-.2t-.35-.437t-.05-.588l1.1-4.725L3.775 10.8q-.25-.225-.312-.513t.037-.562t.3-.45t.55-.225l4.85-.425l1.875-4.45q.125-.3.388-.45t.537-.15t.537.15t.388.45l1.875 4.45l4.85.425q.35.05.55.225t.3.45t.038.563t-.313.512l-3.675 3.175l1.1 4.725q.075.325-.05.588t-.35.437t-.525.2t-.575-.15zm0-5.025",
	trophy:
		"M11 19v-3.1q-1.225-.275-2.187-1.037T7.4 12.95q-1.875-.225-3.137-1.637T3 8V7q0-.825.588-1.412T5 5h2q0-.825.588-1.412T9 3h6q.825 0 1.413.588T17 5h2q.825 0 1.413.588T21 7v1q0 1.9-1.263 3.313T16.6 12.95q-.45 1.15-1.412 1.913T13 15.9V19h3q.425 0 .713.288T17 20t-.288.713T16 21H8q-.425 0-.712-.288T7 20t.288-.712T8 19zm-4-8.2V7H5v1q0 .95.55 1.713T7 10.8m7.125 2.325Q15 12.25 15 11V5H9v6q0 1.25.875 2.125T12 14t2.125-.875M17 10.8q.9-.325 1.45-1.088T19 8V7h-2zm-5-1.3",
};
</script>

{#snippet icon(name: keyof typeof icons)}
	<svg class:external-icon={name === "external"} width="14" height="14" viewBox={name === "trophy" || name === "star" ? "0 -.5 24 24" : "0 0 24 24"} fill="currentColor" aria-hidden="true"><path d={icons[name]} /></svg>
{/snippet}

{#if activity.race || activity.runningRecords?.length || activity.annualRunningRecords}
	<div class="activity-badges" role="group" aria-label="赛事与成就">
		{#if activity.race?.url}
			<a class="activity-badge race-badge" href={activity.race.url} target="_blank" rel="noopener noreferrer" aria-label={`${activity.race.name}（在新标签页打开）`}>
				{@render icon("flag")}
				<span>{activity.race.name}</span>
				{@render icon("external")}
			</a>
		{:else if activity.race}
			<span class="activity-badge race-badge">
				{@render icon("flag")}
				<span>{activity.race.name}</span>
			</span>
		{/if}
		{#each activity.runningRecords ?? [] as record (record)}
			{@const recordIcon = record === "longest" ? "route" : record.startsWith("first-") ? "star" : "trophy"}
			<span class="activity-badge record-badge">
				{@render icon(recordIcon)}
				<span>{runningRecordLabels[record]}</span>
			</span>
		{/each}
		{#if activity.annualRunningRecords}
			{@const { year, records } = activity.annualRunningRecords}
			<span class="activity-badge annual-record-badge">
				{@render icon(records.length === 1 && records[0] === "longest" ? "route" : "trophy")}
				<span>{year} 年 {records.map((record) => runningRecordLabels[record]).join(" · ")}</span>
			</span>
		{/if}
	</div>
{/if}

<style>
	.activity-badges { display: flex; flex-wrap: wrap; align-items: center; gap: .3rem; min-width: 0; }
	.activity-badge { display: inline-flex; align-items: center; gap: .25rem; max-width: 100%; min-height: 1.25rem; padding: .125rem .4rem; border-radius: .35rem; font-size: .685rem; font-weight: 600; line-height: 1; }
	.activity-badge svg {
		display: block;
		flex: none;
		inline-size: 1.25em;
		block-size: 1.25em;
	}
	.activity-badge .external-icon { inline-size: 1em; block-size: 1em; }
	/* The compact label glyphs sit slightly above the middle of their line box. */
	.activity-badge > span { overflow-wrap: anywhere; transform: translateY(.075em); }
	.race-badge { background: #eef4fc; color: #315881; }
	.record-badge, .annual-record-badge { background: #faf1df; color: #744919; }
	.annual-record-badge { line-height: 1.3; }
	a.race-badge { text-decoration: none; }
	a.race-badge:hover { background: #e0ebf9; text-decoration: underline; }
	a.race-badge:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
	:global(.dark) .race-badge { background: #293d50; color: #c6e0f8; }
	:global(.dark) a.race-badge:hover { background: #364d65; }
	:global(.dark) :is(.record-badge, .annual-record-badge) { background: #493b28; color: #f2d8a9; }
</style>
