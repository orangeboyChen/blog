import {
	type Activity,
	type AnnualRunningRecords,
	type RunningBest,
	type RunningEffort,
	type RunningRecord,
	runningEfforts,
} from "./activities";

export { runningEfforts };

export function activityRecord(
	activities: Activity[],
	kind: "hike" | "ride",
	metric: "distanceKm" | "ascentMeters",
): Activity | undefined {
	let best: { activity: Activity; value: number } | undefined;
	for (const activity of activities) {
		if (activity.kind !== kind) continue;
		const value = activity[metric];
		if (
			value !== undefined &&
			Number.isFinite(value) &&
			value >= 0 &&
			(metric !== "distanceKm" || value > 0) &&
			(!best || value > best.value)
		)
			best = { activity, value };
	}
	return best?.activity;
}

export const runningEffortLabels = {
	"5k": "5 km 最快",
	"10k": "10 km 最快",
	half: "半马最快",
	full: "全马最快",
} satisfies Record<RunningEffort, string>;

export const runningRecordLabels = {
	...runningEffortLabels,
	longest: "最长距离",
	"first-5k": "首次 5 km",
	"first-10k": "首次 10 km",
	"first-half": "首次半马",
	"first-full": "首次全马",
} satisfies Record<RunningRecord, string>;

const runningEffortDistances = {
	"5k": 5,
	"10k": 10,
	half: 21.0975,
	full: 42.195,
} satisfies Record<RunningEffort, number>;

export function formatBestEffort(seconds: number | undefined): string {
	if (seconds === undefined) return "暂无记录";
	const rounded = Math.round(seconds);
	const hours = Math.floor(rounded / 3600);
	const minutes = Math.floor((rounded % 3600) / 60);
	const remainder = String(rounded % 60).padStart(2, "0");
	return hours
		? `${hours}:${String(minutes).padStart(2, "0")}:${remainder}`
		: `${minutes}:${remainder}`;
}

type ReadEffort = (
	activity: Activity,
	key: RunningEffort,
) => number | undefined;

export function runningBests(
	activities: Activity[],
	readEffort: ReadEffort = (activity, key) => activity.bestEfforts?.[key],
) {
	const efforts: Partial<
		Record<RunningEffort, { activity: Activity; seconds: number }>
	> = {};
	let longest: Activity | undefined;
	for (const activity of activities) {
		if (activity.kind !== "run") continue;
		if (activity.distanceKm > (longest?.distanceKm ?? 0)) longest = activity;
		for (const key of runningEfforts) {
			const seconds = readEffort(activity, key);
			const best = efforts[key];
			if (
				seconds !== undefined &&
				Number.isFinite(seconds) &&
				seconds > 0 &&
				(!best || seconds < best.seconds)
			) {
				efforts[key] = { activity, seconds };
			}
		}
	}
	return { efforts, longest };
}

function bestRunningRecords(activities: Activity[], readEffort?: ReadEffort) {
	const { efforts, longest } = runningBests(activities, readEffort);
	const records = new Map<string, RunningBest[]>();
	const add = (id: string, record: RunningBest) => {
		const existing = records.get(id) ?? [];
		existing.push(record);
		records.set(id, existing);
	};
	for (const key of runningEfforts) {
		const best = efforts[key];
		if (best) add(best.activity.id, key);
	}
	if (longest) add(longest.id, "longest");
	return records;
}

function annualRunningBests(
	activities: Activity[],
	allTime: ReadonlyMap<string, RunningBest[]>,
) {
	const runsByYear = new Map<string, Activity[]>();
	for (const activity of activities) {
		if (
			activity.kind !== "run" ||
			!Number.isFinite(activity.distanceKm) ||
			activity.distanceKm <= 0 ||
			!Number.isFinite(activity.durationMinutes) ||
			activity.durationMinutes <= 0
		)
			continue;
		// Feed dates are already normalized to Asia/Shanghai calendar days.
		const year = activity.date.slice(0, 4);
		const runs = runsByYear.get(year) ?? [];
		runs.push(activity);
		runsByYear.set(year, runs);
	}

	const winners = new Map<string, AnnualRunningRecords>();
	for (const [year, runs] of runsByYear) {
		if (runs.length < 5) continue;
		// Allow the same 1 m rounding tolerance as the published split calculation.
		const records = bestRunningRecords(runs, (activity, key) =>
			activity.distanceKm + 0.001 >= runningEffortDistances[key]
				? activity.bestEfforts?.[key]
				: undefined,
		);
		// Strict comparisons keep the newest activity on ties, as for all-time bests.
		for (const [id, awards] of records) {
			const lifetimeAwards = allTime.get(id);
			const annualAwards = awards.filter(
				(award) => !lifetimeAwards?.includes(award),
			);
			if (annualAwards.length) winners.set(id, { year, records: annualAwards });
		}
	}
	return winners;
}

export function withRunningRecords(newestFirst: Activity[]): Activity[] {
	const seen = new Set<string>();
	const activities = newestFirst.filter(({ id }) => {
		if (seen.has(id)) return false;
		seen.add(id);
		return true;
	});
	const allTime = bestRunningRecords(activities);
	const annual = annualRunningBests(activities, allTime);
	const records = new Map<string, RunningRecord[]>(allTime);

	// The normalized feed already orders activities within each day.
	for (const key of runningEfforts) {
		const first = activities.findLast(
			(activity) =>
				activity.kind === "run" &&
				activity.distanceKm >= runningEffortDistances[key],
		);
		if (first)
			records.set(first.id, [...(records.get(first.id) ?? []), `first-${key}`]);
	}
	return activities.map((activity) => {
		const runningRecords = records.get(activity.id);
		const annualRunningRecords = annual.get(activity.id);
		return runningRecords || annualRunningRecords
			? { ...activity, runningRecords, annualRunningRecords }
			: activity;
	});
}
