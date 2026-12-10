import assert from "node:assert/strict";
import test from "node:test";
import { hideRouteEnds, parseWorkouts } from "./sync-activities.mjs";

test("imports outdoor running and hiking without indoor runs or unrelated workouts", () => {
	const document = {
		data: {
			workouts: [
				{
					id: "run-1",
					name: "Outdoor Run",
					start: "2026-11-22 07:12:00 +0800",
					distance: { qty: 8.4, units: "km" },
					duration: 2880,
					route: [
						{ latitude: 22.5, longitude: 113.9 },
						{ latitude: 22.51, longitude: 113.91 },
					],
				},
				{
					id: "indoor-run-1",
					name: "Indoor Run",
					isIndoor: true,
					start: "2026-11-21 07:12:00 +0800",
					distance: { qty: 5, units: "km" },
					duration: 1800,
				},
				{
					id: "indoor-generic-run-1",
					name: "Running",
					isIndoor: true,
					start: "2026-11-20 07:12:00 +0800",
					distance: { qty: 5, units: "km" },
					duration: 1800,
				},
				{
					id: "hike-1",
					name: "Hiking",
					start: "2026-11-10 08:30:00 +0800",
					distance: { qty: 11600, units: "m" },
					duration: 14700,
					elevationUp: { qty: 760, units: "m" },
					route: [],
				},
				{
					id: "walk-1",
					name: "Outdoor Walk",
					start: "2026-11-09 08:00:00 +0800",
					distance: { qty: 4.2, units: "km" },
					duration: 3600,
					route: [
						{ latitude: 22.5, longitude: 113.9 },
						{ latitude: 22.51, longitude: 113.91 },
					],
				},
				{
					id: "swim-1",
					name: "Swimming",
					start: "2026-11-09 08:00:00 +0800",
					distance: { qty: 1, units: "km" },
					duration: 1000,
				},
			],
		},
	};
	const activities = parseWorkouts([document], 0, [
		{
			name: "深圳",
			longitude: 114.06,
			latitude: 22.55,
			bounds: [113.74, 22.43, 114.65, 22.86],
		},
	]);
	assert.deepEqual(
		activities.map(({ kind }) => kind),
		["run", "hike"],
	);
	assert.equal(activities[0].distanceKm, 8.4);
	assert.equal(activities[1].ascentMeters, 760);
	assert.equal(activities[0].route.length, 2);
	assert.equal(activities[0].city?.name, "深圳");
	assert.equal(activities[1].city, undefined);
	assert.equal(
		activities.some(({ id }) => id === "walk-1"),
		false,
	);
});

test("hides points near both route ends", () => {
	const route = [
		[0, 0],
		[0.001, 0],
		[0.005, 0],
		[0.006, 0],
		[0.009, 0],
		[0.01, 0],
	];
	assert.deepEqual(hideRouteEnds(route, 200), [
		[0.005, 0],
		[0.006, 0],
	]);
	assert.deepEqual(hideRouteEnds(route, 0), route);
});

test("keeps city totals when a short route is hidden for privacy", () => {
	const activities = parseWorkouts(
		[
			{
				workouts: [
					{
						id: "run-short",
						name: "Running",
						start: "2026-11-22 07:12:00 +0800",
						distance: { qty: 1, units: "km" },
						duration: 600,
						route: [
							{ latitude: 22.53, longitude: 113.93 },
							{ latitude: 22.531, longitude: 113.931 },
						],
					},
				],
			},
		],
		500,
		[
			{
				name: "深圳",
				longitude: 114.06,
				latitude: 22.55,
				bounds: [113.74, 22.43, 114.65, 22.86],
			},
		],
	);
	assert.deepEqual(activities[0].route, []);
	assert.equal(activities[0].city?.name, "深圳");
});
