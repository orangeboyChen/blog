import assert from "node:assert/strict";
import test from "node:test";
import { parseWorkouts } from "./sync-activities.ts";

test("imports outdoor routes and keeps indoor runs as non-track workouts", () => {
	const document = {
		data: {
			workouts: [
				{
					id: "run-1",
					name: "Outdoor Run",
					start: "2026-11-22 07:12:00 +0800",
					distance: { qty: 8.4, units: "km" },
					duration: 2880,
					temperature: { qty: 20.6, units: "degC" },
					humidity: { qty: 82, units: "%" },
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
	const activities = parseWorkouts(
		[document],
		[
			{
				name: "深圳",
				longitude: 114.06,
				latitude: 22.55,
				bounds: [113.74, 22.43, 114.65, 22.86],
			},
		],
	);
	assert.deepEqual(
		activities.map(({ kind }) => kind),
		["run", "treadmill", "treadmill", "hike", "walk", "swim"],
	);
	assert.equal(activities[0].distanceKm, 8.4);
	assert.equal(activities[0].temperatureCelsius, 21);
	assert.equal(activities[0].humidityPercent, 82);
	assert.equal(activities[1].distanceKm, 5);
	assert.deepEqual(activities[1].route, []);
	assert.equal(activities[3].ascentMeters, 760);
	assert.equal(activities[0].route.length, 2);
	assert.equal(activities[0].city?.name, "深圳");
	assert.equal(activities[3].city, undefined);
	assert.equal(activities[4].distanceKm, 4.2);
	assert.equal(activities[5].distanceKm, 1);
	assert.deepEqual(activities[5].route, []);
});

test("classifies indoor walking and treadmill sessions outside map tracks", () => {
	const activities = parseWorkouts([
		{
			workouts: [
				{
					id: "indoor-walk",
					name: "Indoor Walk",
					isIndoor: true,
					start: "2026-11-22 08:00:00 +0800",
					distance: { qty: 1.5, units: "km" },
					duration: 1200,
				},
				{
					id: "treadmill-run",
					name: "Treadmill Running",
					isIndoor: true,
					start: "2026-11-22 07:00:00 +0800",
					distance: { qty: 5, units: "km" },
					duration: 1800,
				},
			],
		},
	]);
	assert.deepEqual(
		activities.map(({ kind }) => kind),
		["indoor_walk", "treadmill"],
	);
	assert.deepEqual(
		activities.map(({ distanceKm, route }) => [distanceKm, route.length]),
		[
			[1.5, 0],
			[5, 0],
		],
	);
	assert.equal(activities[1].bestEfforts, undefined);
});

test("excludes activities below 2 km and keeps a 2 km route", () => {
	const activities = parseWorkouts(
		[
			{
				workouts: [
					{
						id: "run-short",
						name: "Running",
						start: "2026-11-22 07:12:00 +0800",
						distance: { qty: 1999, units: "m" },
						duration: 600,
						route: [
							{ latitude: 22.53, longitude: 113.93 },
							{ latitude: 22.531, longitude: 113.931 },
						],
					},
					{
						id: "walk-short",
						name: "Outdoor Walk",
						start: "2026-11-22 08:12:00 +0800",
						distance: { qty: 1.99, units: "km" },
						duration: 900,
					},
					{
						id: "run-minimum",
						name: "Running",
						start: "2026-11-23 07:12:00 +0800",
						distance: { qty: 2, units: "km" },
						duration: 1200,
						route: [
							{ latitude: 22.53, longitude: 113.93 },
							{ latitude: 22.531, longitude: 113.931 },
						],
					},
				],
			},
		],
		[
			{
				name: "深圳",
				longitude: 114.06,
				latitude: 22.55,
				bounds: [113.74, 22.43, 114.65, 22.86],
			},
		],
	);
	assert.deepEqual(
		activities.map(({ id }) => id),
		["run-minimum"],
	);
	assert.equal(activities[0].distanceKm, 2);
	assert.equal(activities[0].route.length, 2);
	assert.equal(activities[0].city?.name, "深圳");
});

test("imports other sports by duration and reads optional air quality", () => {
	const names = [
		["Volleyball", "volleyball"],
		["Pool Swim", "swim"],
		["Traditional Strength Training", "strength"],
		["Yoga", "yoga"],
		["Elliptical", "elliptical"],
		["Stair Climbing", "stair"],
	];
	const activities = parseWorkouts([
		{
			workouts: names.map(([name], index) => ({
				id: `other-${index}`,
				name,
				start: `2026-11-${String(index + 10).padStart(2, "0")} 08:00:00 +0800`,
				duration: 1800,
				...(index === 0 ? { airQualityIndex: { qty: 52 } } : {}),
			})),
		},
	]);
	assert.deepEqual(
		activities.map(({ kind }) => kind),
		names.map(([, kind]) => kind).reverse(),
	);
	assert.ok(
		activities.every(
			({ distanceKm, route }) => distanceKm === 0 && route.length === 0,
		),
	);
	assert.equal(activities.at(-1)?.airQualityIndex, 52);
});

test("calculates fastest 5 km and 10 km from kilometre splits", () => {
	const activity = parseWorkouts([
		{
			workouts: [
				{
					id: "split-run",
					name: "Outdoor Run",
					start: "2026-11-22 07:00:00 +0800",
					duration: 3300,
					distance: { qty: 11, units: "km" },
					splits: [
						{
							targetDistance: { qty: 1, units: "km" },
							items: Array.from({ length: 11 }, (_, index) => ({
								metrics: { distance: { qty: 1000, units: "m" } },
								elapsedDuration: index < 5 ? 360 : 300,
							})),
						},
					],
				},
			],
		},
	])[0];
	assert.equal(activity.bestEfforts?.["5k"], 1500);
	assert.equal(activity.bestEfforts?.["10k"], 3240);
	assert.equal(activity.bestEfforts?.half, undefined);
});
