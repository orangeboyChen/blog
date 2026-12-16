import type { Activity, RunningEffort, RunningRecord } from "./activities";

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

export const runningEfforts = ["5k", "10k", "half", "full"] as const;

export const runningRecordLabels = {
	...runningEffortLabels,
	longest: "最长距离",
	"first-5k": "首次 5 km",
	"first-10k": "首次 10 km",
	"first-half": "首次半马",
	"first-full": "首次全马",
} satisfies Record<RunningRecord, string>;

const firstRunDistances = [
	["first-5k", 5],
	["first-10k", 10],
	["first-half", 21.0975],
	["first-full", 42.195],
] as const;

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

export function runningBests(activities: Activity[]) {
	const efforts: Partial<
		Record<RunningEffort, { activity: Activity; seconds: number }>
	> = {};
	let longest: Activity | undefined;
	for (const activity of activities) {
		if (activity.kind !== "run") continue;
		if (activity.distanceKm > (longest?.distanceKm ?? 0)) longest = activity;
		for (const key of runningEfforts) {
			const seconds = activity.bestEfforts?.[key];
			const best = efforts[key];
			if (seconds && (!best || seconds < best.seconds)) {
				efforts[key] = { activity, seconds };
			}
		}
	}
	return { efforts, longest };
}

export function withRunningRecords(newestFirst: Activity[]): Activity[] {
	const { efforts, longest } = runningBests(newestFirst);
	const records = new Map<string, RunningRecord[]>();
	const add = (id: string, record: RunningRecord) => {
		const existing = records.get(id) ?? [];
		existing.push(record);
		records.set(id, existing);
	};
	for (const key of runningEfforts) {
		const best = efforts[key];
		if (best) add(best.activity.id, key);
	}
	if (longest) add(longest.id, "longest");

	// The normalized feed already orders activities within each day.
	for (const [record, distanceKm] of firstRunDistances) {
		const first = newestFirst.findLast(
			(activity) =>
				activity.kind === "run" && activity.distanceKm >= distanceKm,
		);
		if (first) add(first.id, record);
	}
	return newestFirst.map((activity) => {
		const runningRecords = records.get(activity.id);
		return runningRecords ? { ...activity, runningRecords } : activity;
	});
}
