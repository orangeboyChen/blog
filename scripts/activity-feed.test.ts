import assert from "node:assert/strict";
import test from "node:test";
import {
	activityDisplayLabel,
	activitySourceLabel,
} from "../src/features/activities/data/activities.ts";
import { fetchActivityFeed } from "../src/features/activities/data/activity-feed.ts";

const url = "https://relay.example.test/activities.json";
const token = "example-read-token";
const route = [
	[113.9, 22.5],
	[113.91, 22.51],
];
const feed = {
	updatedAt: "2026-12-14T16:00:00Z",
	activities: [
		{
			id: "tcx-short",
			kind: "run",
			title: "Running",
			date: "2026-12-14T15:43:00Z",
			distanceKm: 1.2,
			durationMinutes: 8,
			route,
		},
	],
};

test("fetches the read-only feed and preserves short TCX activities", async () => {
	const request: typeof fetch = async (input, options) => {
		assert.equal(String(input), url);
		assert.equal(
			new Headers(options?.headers).get("Authorization"),
			`Bearer ${token}`,
		);
		assert.equal(options?.redirect, "error");
		return Response.json(feed);
	};
	assert.deepEqual(await fetchActivityFeed(url, token, request), feed);
});

test("shows Apple Health or a Zepp device when supplied by the relay", async () => {
	const workout = feed.activities[0];
	const request: typeof fetch = async () =>
		Response.json({
			...feed,
			activities: [
				{ ...workout, source: "health" },
				{ ...workout, source: "zepp", deviceName: "Example watch" },
				{ ...workout, source: "zepp" },
				{ ...workout, kind: "workout", title: "Workout", source: "zepp" },
				{ ...workout, kind: "workout", title: "Tennis", source: "zepp" },
				{ ...workout, source: "xiaomi", deviceName: "Example band" },
				{ ...workout, source: "xiaomi" },
				workout,
			],
		});
	const result = await fetchActivityFeed(url, token, request);
	assert.deepEqual(result.activities.map(activitySourceLabel), [
		"Apple健康",
		"Example watch",
		undefined,
		undefined,
		undefined,
		"Example band",
		"小米运动健康",
		undefined,
	]);
	assert.deepEqual(result.activities.slice(3, 5).map(activityDisplayLabel), [
		"锻炼",
		"网球",
	]);
});

test("accepts general workouts without distance or GPS", async () => {
	const data = {
		updatedAt: feed.updatedAt,
		activities: [
			{
				id: "workout",
				kind: "workout",
				title: "Zepp Life workout (type 16)",
				date: "2026-12-14T15:43:00Z",
				distanceKm: 0,
				durationMinutes: 8,
				route: [],
			},
		],
	};
	const request: typeof fetch = async () => Response.json(data);
	assert.deepEqual(await fetchActivityFeed(url, token, request), data);
});

test("does not fetch with missing secrets or an insecure URL", async () => {
	const request: typeof fetch = async () => {
		assert.fail("configuration should be rejected before a request");
	};
	await assert.rejects(
		fetchActivityFeed(url, undefined, request),
		/ACTIVITY_FEED_TOKEN/,
	);
	await assert.rejects(
		fetchActivityFeed(url.replace("https", "http"), token, request),
		/HTTPS/,
	);
});

test("retries a transient error and accepts an empty feed", async () => {
	let attempts = 0;
	const request: typeof fetch = async () =>
		++attempts === 1
			? new Response(null, { status: 503 })
			: Response.json({ updatedAt: null, activities: [] });
	assert.deepEqual(await fetchActivityFeed(url, token, request), {
		updatedAt: null,
		activities: [],
	});
	assert.equal(attempts, 2);
});

test("rejects unauthorized and malformed responses", async () => {
	const unauthorized: typeof fetch = async () =>
		new Response(null, { status: 401 });
	const absent: typeof fetch = async () => Response.json({ updatedAt: null });
	const invalid: typeof fetch = async () =>
		Response.json({ updatedAt: null, activities: [{ id: "incomplete" }] });
	await assert.rejects(fetchActivityFeed(url, token, unauthorized), /HTTP 401/);
	await assert.rejects(fetchActivityFeed(url, token, absent), /invalid feed/);
	await assert.rejects(
		fetchActivityFeed(url, token, invalid),
		/invalid activity records/,
	);
});
