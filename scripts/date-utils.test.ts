import assert from "node:assert/strict";
import test from "node:test";
import type { Activity } from "../src/features/activities/data/activities";
import { formatActivityPeriod } from "../src/features/activities/data/activities";
import { shanghaiDay } from "../src/features/activities/data/activity-format";
import { createActivityHeatmap } from "../src/features/activities/data/activity-heatmap";
import { formatDateToYYYYMMDD } from "../src/utils/date-utils";

test("formats dates at the Shanghai midnight and year boundary", () => {
	const beforeMidnight = "2025-12-31T15:59:59Z";
	const midnight = "2025-12-31T16:00:00Z";
	assert.equal(formatDateToYYYYMMDD(new Date(beforeMidnight)), "2025-12-31");
	assert.equal(formatDateToYYYYMMDD(new Date(midnight)), "2026-01-01");
	assert.equal(formatDateToYYYYMMDD("2025-12-31T21:47:46+08:00"), "2025-12-31");
	assert.equal(shanghaiDay(midnight), "2026-01-01");
	assert.equal(formatActivityPeriod(beforeMidnight), "晚上");
	assert.equal(formatActivityPeriod(midnight), "凌晨");
});

test("assigns activities around midnight to the Shanghai heatmap year", () => {
	const activities: Activity[] = [
		"2025-12-31T15:59:59Z",
		"2025-12-31T16:00:00Z",
	].map((date) => ({
		id: date,
		kind: "run",
		title: "Synthetic run",
		date,
		route: [],
		distanceKm: 3,
		durationMinutes: 20,
	}));
	const started = createActivityHeatmap(activities, 2026).days.filter(
		(day) => (day?.count ?? 0) > 0,
	);
	assert.deepEqual(
		started.map((day) => day?.date),
		["2026-01-01"],
	);
});
