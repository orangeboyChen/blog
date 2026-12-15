<script lang="ts">
import type { Activity } from "../data/activities";
import { formatHikingAscent, shanghaiDay } from "../data/activity-format";

export let activities: Activity[];
export let kind: "all" | "run" | "hike" | "ride";
export let mobileSection: "goals" | "data" = "goals";
export let onSelectActivity: (activity: Activity) => void;

const RUN_GOALS = { year: 200, month: 120, week: 30 };
const WEEKLY_MINUTES_GOAL = 150;
const HALF_MARATHON_KM = 21.0975;
const today = shanghaiDay(new Date());
const currentYear = today.slice(0, 4);
const currentMonth = today.slice(0, 7);
const currentWeekStart = weekStart(today);

function activityRecord(
	items: Activity[],
	kind: "hike" | "ride",
	metric: (activity: Activity) => number | undefined,
) {
	let best: { activity: Activity; value: number } | undefined;
	for (const activity of items) {
		if (activity.kind !== kind) continue;
		const value = metric(activity);
		if (
			value !== undefined &&
			Number.isFinite(value) &&
			value >= 0 &&
			(!best || value > best.value)
		)
			best = { activity, value };
	}
	return best?.activity;
}

$: longestHike = activityRecord(
	activities,
	"hike",
	(activity) => activity.distanceKm,
);
$: mostAscent = activityRecord(
	activities,
	"hike",
	(activity) => activity.ascentMeters,
);
$: longestRide = activityRecord(
	activities,
	"ride",
	(activity) => activity.distanceKm,
);

function weekStart(day: string): string {
	const date = new Date(`${day}T00:00:00Z`);
	date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
	return date.toISOString().slice(0, 10);
}

const yearNumber = Number(currentYear);
const yearWeekCount = Math.ceil(
	((Date.UTC(yearNumber + 1, 0, 1) - Date.UTC(yearNumber, 0, 1)) / 86400000 +
		((new Date(Date.UTC(yearNumber, 0, 1)).getUTCDay() + 6) % 7)) /
		7,
);

function percent(value: number, target: number): number {
	return Math.min(100, Math.max(0, (value / target) * 100));
}

function formatEffort(seconds: number | undefined): string {
	if (seconds === undefined) return "暂无记录";
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	const remainder = String(seconds % 60).padStart(2, "0");
	return hours
		? `${hours}:${String(minutes).padStart(2, "0")}:${remainder}`
		: `${minutes}:${remainder}`;
}

$: weekTotals = activities.reduce((totals, activity) => {
	const day = shanghaiDay(activity.date);
	if (!day.startsWith(currentYear) || day > today) return totals;
	const week = weekStart(day);
	totals.set(week, (totals.get(week) ?? 0) + activity.durationMinutes);
	return totals;
}, new Map<string, number>());
$: completedWeeks = [...weekTotals.values()].filter(
	(minutes) => minutes >= WEEKLY_MINUTES_GOAL,
).length;
$: longestRunKm = activities.reduce(
	(longest, activity) =>
		activity.kind === "run" &&
		shanghaiDay(activity.date).startsWith(currentYear)
			? Math.max(longest, activity.distanceKm)
			: longest,
	0,
);
$: runDistances = activities.reduce(
	(totals, activity) => {
		if (activity.kind !== "run") return totals;
		const day = shanghaiDay(activity.date);
		if (day.startsWith(currentYear)) totals.year += activity.distanceKm;
		if (day.startsWith(currentMonth)) totals.month += activity.distanceKm;
		if (day >= currentWeekStart && day <= today)
			totals.week += activity.distanceKm;
		return totals;
	},
	{ year: 0, month: 0, week: 0 },
);
$: bestEfforts = activities.reduce(
	(best, activity) => {
		if (activity.kind !== "run") return best;
		for (const key of ["5k", "10k", "half", "full"] as const) {
			const seconds = activity.bestEfforts?.[key];
			if (seconds && (best[key] === undefined || seconds < best[key].seconds))
				best[key] = { seconds, activity };
		}
		return best;
	},
	{} as Partial<
		Record<
			"5k" | "10k" | "half" | "full",
			{ seconds: number; activity: Activity }
		>
	>,
);
</script>

<div class="goal-stack">
	{#if kind === "all"}
		<section class="goal-card" aria-label="运动目标">
			<div class="card-heading"><h1 class="desktop-heading">目标</h1><span class="desktop-heading">{currentYear} 年</span><h1 class="mobile-heading">{currentYear}年</h1></div>
			<div class="goal-metrics">
				<div class="goal-metric"><div><span>每周运动 ≥{WEEKLY_MINUTES_GOAL} 分钟</span><strong>{completedWeeks} <small>/ {yearWeekCount} 周</small></strong></div><div class="goal-progress" role="progressbar" aria-label="本年度每周运动达标次数" aria-valuemin="0" aria-valuemax={yearWeekCount} aria-valuenow={completedWeeks}><span style={`width: ${percent(completedWeeks, yearWeekCount)}%`}></span></div></div>
				<div class="goal-metric"><div><span>跑半马</span><strong>{longestRunKm.toFixed(1)} <small>/ {HALF_MARATHON_KM.toFixed(1)} 公里</small></strong></div><div class="goal-progress" role="progressbar" aria-label="本年度最长跑步距离与半马距离" aria-valuemin="0" aria-valuemax={HALF_MARATHON_KM} aria-valuenow={Math.min(longestRunKm, HALF_MARATHON_KM)}><span style={`width: ${percent(longestRunKm, HALF_MARATHON_KM)}%`}></span></div></div>
			</div>
		</section>
	{:else if kind === "hike"}
		<section class="data-card" class:mobile-hidden={mobileSection !== "data"} aria-label="徒步数据">
			<div class="card-heading desktop-heading"><h1>数据</h1></div>
			<div class="effort-metrics hiking-records">
				{#each [{ label: "最远距离", activity: longestHike, value: longestHike ? `${longestHike.distanceKm.toFixed(1)} 公里` : undefined }, { label: "最多累计爬升", activity: mostAscent, value: mostAscent && formatHikingAscent(mostAscent) }] as record}
					<div><span>{record.label}</span>{#if record.activity && record.activity.route.length > 1}<button class="effort-link" aria-label={`查看${record.label}的活动轨迹，${record.value}`} onclick={() => record.activity && onSelectActivity(record.activity)}>{record.value}</button>{:else}<strong>{record.value ?? "暂无记录"}</strong>{/if}</div>
				{/each}
			</div>
		</section>
	{:else if kind === "ride"}
		<section class="data-card" class:mobile-hidden={mobileSection !== "data"} aria-label="骑行数据">
			<div class="card-heading desktop-heading"><h1>数据</h1></div>
			<div class="effort-metrics">
				<div><span>最长骑行距离</span>
					{#if longestRide}
						{#if longestRide.route.length > 1}
							<button class="effort-link" aria-label={`查看最长骑行的活动轨迹，${longestRide.distanceKm.toFixed(1)} 公里`} onclick={() => longestRide && onSelectActivity(longestRide)}>{longestRide.distanceKm.toFixed(1)} 公里</button>
						{:else}
							<strong>{longestRide.distanceKm.toFixed(1)} 公里</strong>
						{/if}
					{:else}
						<strong>暂无记录</strong>
					{/if}
				</div>
			</div>
		</section>
	{:else}
		<section class="goal-card" class:mobile-hidden={mobileSection !== "goals"} aria-label="跑量">
			<div class="card-heading desktop-heading"><h1>跑量</h1></div>
			<div class="run-metrics">
				{#each [{ label: "本月", value: runDistances.month, goal: RUN_GOALS.month }, { label: "本周", value: runDistances.week, goal: RUN_GOALS.week }, { label: "全年", value: runDistances.year, goal: RUN_GOALS.year }] as metric}
					<div class="run-metric"><span>{metric.label}</span><strong>{metric.value.toFixed(1)} <small>/ {metric.goal} 公里</small></strong><div class="goal-progress" role="progressbar" aria-label={`${metric.label}跑量目标`} aria-valuemin="0" aria-valuemax={metric.goal} aria-valuenow={Math.min(metric.value, metric.goal)}><span style={`width: ${percent(metric.value, metric.goal)}%`}></span></div></div>
				{/each}
			</div>
		</section>
		<section class="data-card" class:mobile-hidden={mobileSection !== "data"} aria-label="跑步数据">
			<div class="card-heading desktop-heading"><h1>数据</h1></div>
			<div class="effort-metrics">
				{#each [{ label: "5 km 最快", value: bestEfforts["5k"] }, { label: "10 km 最快", value: bestEfforts["10k"] }, { label: "半马最快", value: bestEfforts.half }, { label: "全马最快", value: bestEfforts.full }] as effort}
					<div><span>{effort.label}</span>{#if effort.value?.activity.route.length && effort.value.activity.route.length > 1}<button class="effort-link" aria-label={`查看${effort.label}的活动轨迹，成绩${formatEffort(effort.value.seconds)}`} onclick={() => onSelectActivity(effort.value.activity)}>{formatEffort(effort.value.seconds)}</button>{:else}<strong>{formatEffort(effort.value?.seconds)}</strong>{/if}</div>
				{/each}
			</div>
		</section>
	{/if}
</div>

<style lang="scss">
	.goal-stack { display: grid; gap: .75rem; flex: none; }
	.goal-card, .data-card { border-radius: 1rem; background: var(--activity-surface); padding: 1rem 1.1rem; }
	.card-heading { display: flex; align-items: baseline; gap: .6rem; }
	.card-heading h1 { margin: 0; font-size: 1.18rem; letter-spacing: -.03em; line-height: 1.4; }
	.mobile-heading { display: none; }
	.card-heading > span { color: var(--activity-faint); font-size: .75rem; }
	.goal-metrics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; margin-top: .75rem; }
	.goal-metric > div:first-child { display: flex; align-items: baseline; justify-content: space-between; gap: .3rem; }
	.goal-metric > div:first-child > span, .run-metric > span, .effort-metrics span { color: var(--activity-muted); font-size: .76rem; white-space: nowrap; }
	.goal-metric strong, .run-metric strong { color: var(--activity-text); font-size: .88rem; white-space: nowrap; }
	.goal-metric small, .run-metric small { color: var(--activity-faint); font-size: .72rem; font-weight: 500; }
	.goal-progress { height: .38rem; margin-top: .45rem; overflow: hidden; border-radius: 1rem; background: var(--activity-empty); }
	.goal-progress > span { display: block; height: 100%; border-radius: inherit; background: #c96643; }
	.run-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .8rem; margin-top: .75rem; }
	.run-metric { display: grid; gap: .1rem; }
	.effort-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .5rem; margin-top: .65rem; }
	.effort-metrics > div { display: grid; gap: .15rem; }
	.effort-metrics strong { color: var(--activity-text); font-size: .9rem; white-space: nowrap; }
	.effort-link { justify-self: start; border: 0; background: transparent; padding: 0; color: #c96643; font: inherit; font-size: .9rem; font-weight: 700; text-decoration: underline; text-underline-offset: .15em; cursor: pointer; }
	.effort-link:hover { color: #a8492c; }
	.effort-link:focus-visible { outline: 2px solid #c96643; outline-offset: 3px; }
	.hiking-records { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	.hiking-records .effort-link { color: #34527e; }
	:global(.dark) .hiking-records .effort-link { color: #abc3ea; }
	@media (max-width: 800px) {
		.mobile-hidden, .desktop-heading { display: none; }
		.mobile-heading { display: block; }
		.goal-stack { gap: 0; }
		.goal-card, .data-card { border-radius: 0; background: transparent; padding: .65rem .8rem .8rem; }
		.card-heading h1 { font-size: 1rem; }
		.goal-metrics { grid-template-columns: 1fr; gap: .9rem; margin-top: .65rem; }
		.goal-metric > div:first-child { display: grid; gap: .1rem; }
		.run-metrics { grid-template-columns: 1fr; gap: .85rem; margin-top: 0; }
		.run-metric strong { font-size: .8rem; }
		.run-metric small { font-size: .65rem; }
		.effort-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .55rem; margin-top: 0; }
	}
</style>
