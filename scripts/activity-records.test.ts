import assert from "node:assert/strict";
import test from "node:test";
import {
	type Activity,
	parseActivityFeed,
} from "../src/features/activities/data/activities.ts";
import {
	activityRecord,
	withRunningRecords,
} from "../src/features/activities/data/activity-records.ts";

function activity(id: string, values: Partial<Activity> = {}): Activity {
	return {
		id,
		kind: "run",
		title: "Fixture run",
		date: "2026-01-01",
		distanceKm: 5,
		durationMinutes: 35,
		route: [],
		...values,
	};
}

test("assigns all-time records to the matching runs and keeps one winner for a tie", () => {
	const activities = [
		activity("short", { bestEfforts: { "5k": 1200 } }),
		activity("tie", { bestEfforts: { "5k": 1200 } }),
		activity("half", {
			distanceKm: 22,
			bestEfforts: { "5k": 1250, "10k": 2450, half: 6001 },
		}),
		activity("full", {
			distanceKm: 43,
			bestEfforts: { "10k": 2650, half: 6300, full: 12600 },
		}),
		activity("treadmill", {
			kind: "treadmill",
			distanceKm: 46,
			bestEfforts: { "5k": 1000, full: 9000 },
		}),
	];
	assert.deepEqual(
		withRunningRecords(activities).map(({ runningRecords }) => runningRecords),
		[
			["5k"],
			undefined,
			["10k", "half"],
			["full", "longest", "first-5k", "first-10k", "first-half", "first-full"],
			undefined,
		],
	);
});

test("awards first distances by the published run order even without splits", () => {
	const { activities } = parseActivityFeed({
		activities: [
			activity("half", { date: "2026-01-05", distanceKm: 21.0975 }),
			activity("below-full", { date: "2026-01-08", distanceKm: 42.19 }),
			activity("full", { date: "2026-01-09", distanceKm: 42.195 }),
			activity("indoor", {
				kind: "treadmill",
				date: "2025-12-01",
				distanceKm: 50,
			}),
			activity("later-same-day", { dayOrder: 2, distanceKm: 5 }),
			activity("earliest", { dayOrder: 1, distanceKm: 5 }),
			activity("ten", { date: "2026-01-02", distanceKm: 10 }),
		],
	});
	const badges = Object.fromEntries(
		withRunningRecords(activities).map(({ id, runningRecords }) => [
			id,
			runningRecords,
		]),
	);
	assert.deepEqual(badges.earliest, ["first-5k"]);
	assert.equal(badges["later-same-day"], undefined);
	assert.deepEqual(badges.ten, ["first-10k"]);
	assert.deepEqual(badges.half, ["first-half"]);
	assert.deepEqual(badges.full, ["longest", "first-full"]);
	assert.equal(badges["below-full"], undefined);
	assert.equal(badges.indoor, undefined);
});

test("annual records require five distinct, measured outdoor runs", () => {
	const fourRuns = [
		activity("longest", { distanceKm: 12, bestEfforts: { "10k": 3000 } }),
		activity("fastest", { bestEfforts: { "5k": 1250 } }),
		activity("short", { distanceKm: 1, bestEfforts: { "10k": 1000 } }),
		activity("unmeasured-splits", { distanceKm: 10, durationMinutes: 18 }),
	];
	const feed = [
		...fourRuns,
		{ ...fourRuns[0] },
		activity("no-distance", { distanceKm: 0 }),
		activity("no-duration", { durationMinutes: 0, distanceKm: 200 }),
		activity("ride", { kind: "ride", bestEfforts: { "5k": 600 } }),
		activity("walk", { kind: "walk", distanceKm: 20 }),
		activity("treadmill", { kind: "treadmill", distanceKm: 25 }),
		activity("previous-year", {
			date: "2025-01-01",
			distanceKm: 15,
			bestEfforts: { "5k": 1200, "10k": 2900 },
		}),
	];
	const belowThreshold = withRunningRecords(feed);
	assert.equal(belowThreshold.length, feed.length - 1);
	assert(
		belowThreshold.every(({ annualRunningRecords }) => !annualRunningRecords),
	);

	const eligible = withRunningRecords([...feed, activity("fifth")]);
	assert.deepEqual(
		eligible
			.filter(({ annualRunningRecords }) => annualRunningRecords)
			.map(({ id, annualRunningRecords }) => [id, annualRunningRecords]),
		[
			["longest", { year: "2026", records: ["10k", "longest"] }],
			["fastest", { year: "2026", records: ["5k"] }],
		],
	);
});

test("annual records use Shanghai years and the newest activity for ties", () => {
	const { activities } = parseActivityFeed({
		activities: [
			activity("newest", {
				date: "2026-01-02",
				distanceKm: 43,
				bestEfforts: { "5k": 1400, half: 6500, full: 14000 },
			}),
			activity("tied", {
				date: "2026-01-01T09:00:00+08:00",
				distanceKm: 43,
				bestEfforts: { "5k": 1400 },
			}),
			activity("midnight", { date: "2025-12-31T16:00:00Z", distanceKm: 2 }),
			activity("short", { distanceKm: 4.9 }),
			{
				...activity("partial-splits"),
				bestEfforts: { "5k": 1550, "10k": null },
			},
			activity("before-midnight", {
				date: "2025-12-31T15:59:59Z",
				distanceKm: 21.0975,
				bestEfforts: { "5k": 1300, half: 6200 },
			}),
			...Array.from({ length: 4 }, (_, i) => ({
				...activity(`older-${i}`, { date: "2025-12-30", distanceKm: 2 }),
				bestEfforts: null,
			})),
		],
	});
	assert.equal(activities.length, 10);
	assert.deepEqual(
		activities.find(({ id }) => id === "partial-splits")?.bestEfforts,
		{
			"5k": 1550,
		},
	);
	assert.deepEqual(
		withRunningRecords(activities)
			.filter(({ annualRunningRecords }) => annualRunningRecords)
			.map(({ id, annualRunningRecords }) => [id, annualRunningRecords]),
		[
			["newest", { year: "2026", records: ["5k", "half"] }],
			["before-midnight", { year: "2025", records: ["longest"] }],
		],
	);
});

test("all-time wins hide only the corresponding annual titles without promoting runners-up", () => {
	const activities = withRunningRecords([
		activity("winner", {
			distanceKm: 20,
			bestEfforts: { "5k": 1400, "10k": 2900 },
		}),
		activity("runner-up", { distanceKm: 15, bestEfforts: { "5k": 1450 } }),
		activity("third"),
		activity("fourth"),
		activity("fifth"),
		activity("previous-year", {
			date: "2025-01-01",
			distanceKm: 25,
			bestEfforts: { "10k": 2800 },
		}),
	]);
	assert(activities[0].runningRecords?.includes("5k"));
	assert.deepEqual(activities[0].annualRunningRecords, {
		year: "2026",
		records: ["10k", "longest"],
	});
	assert(
		activities
			.slice(1)
			.every(({ annualRunningRecords }) => !annualRunningRecords),
	);
});

test("accepts optional race metadata and drops unsupported race links without dropping activities", () => {
	const races = [
		{ name: "海湾公路赛", url: "https://race.example.test/bay" },
		{ name: " 秋季公路赛 " },
		{ name: "冬季公路赛", url: "javascript:alert(1)" },
		{ name: "季度公路赛", url: "https://user:password@race.example.test/" },
		{ name: " ", url: "https://race.example.test/spring" },
		undefined,
	];
	const feed = parseActivityFeed({
		activities: races.map((race, index) => ({
			...activity(String(index)),
			race,
		})),
	});
	assert.deepEqual(
		feed.activities.map(({ race }) => race),
		[
			races[0],
			{ name: "秋季公路赛" },
			{ name: "冬季公路赛" },
			{ name: "季度公路赛" },
			undefined,
			undefined,
		],
	);
});

test("missing distances cannot set a record and zero hiking ascent is valid", () => {
	const unmeasuredRide = activity("no-distance", {
		kind: "ride",
		distanceKm: 0,
	});
	const ride = activity("ride", { kind: "ride", distanceKm: 2 });
	const hike = activity("hike", { kind: "hike", ascentMeters: 0 });
	assert.equal(
		activityRecord([unmeasuredRide], "ride", "distanceKm"),
		undefined,
	);
	assert.equal(
		activityRecord([unmeasuredRide, ride], "ride", "distanceKm"),
		ride,
	);
	assert.equal(activityRecord([hike], "hike", "ascentMeters"), hike);
});
