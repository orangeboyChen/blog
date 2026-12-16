import assert from "node:assert/strict";
import test from "node:test";
import {
	type Activity,
	parseActivityFeed,
} from "../src/features/activities/data/activities.ts";
import { withRunningRecords } from "../src/features/activities/data/activity-records.ts";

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
		[["5k"], undefined, ["10k", "half"], ["full", "longest"], undefined],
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
