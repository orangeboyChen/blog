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
