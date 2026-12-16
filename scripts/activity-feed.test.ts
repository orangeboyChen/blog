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
	const result = await fetchActivityFeed(url, token, request);
	assert.equal(result.activities[0]?.distanceKm, 1.2);
	assert.equal(result.activities[0]?.date, "2026-12-14");
	assert.match(result.activities[0]?.id ?? "", /^activity-[0-9a-f]{32}$/);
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
				{ ...workout, source: "zepp", deviceName: " a1609 " },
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
		"Amazfit 运动手表 2",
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
	const result = await fetchActivityFeed(url, token, request);
	assert.equal(result.activities[0]?.kind, "workout");
	assert.equal(result.activities[0]?.distanceKm, 0);
	assert.deepEqual(result.activities[0]?.route, []);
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
		activities: [],
	});
	assert.equal(attempts, 2);
});

test("retries when a successful response body is interrupted", async () => {
	let attempts = 0;
	const request: typeof fetch = async () =>
		++attempts === 1
			? new Response(
					new ReadableStream({
						pull(controller) {
							controller.error(
								new DOMException("Download aborted", "AbortError"),
							);
						},
					}),
				)
			: Response.json(feed);

	const result = await fetchActivityFeed(url, token, request);
	assert.equal(result.activities.length, 1);
	assert.equal(attempts, 2);
});

test("reports malformed JSON immediately without retrying the response", async () => {
	let attempts = 0;
	const request: typeof fetch = async () => {
		attempts++;
		return new Response("<html>Bad response</html>");
	};

	await assert.rejects(
		fetchActivityFeed(url, token, request),
		/malformed JSON/,
	);
	assert.equal(attempts, 1);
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

test("accepts date-only Xiaomi records in day order and only projects fields the blog needs", async () => {
	const [original] = feed.activities;
	const first = "activity-0123456789abcdef0123456789abcdef";
	const later = "activity-0123456789abcdef1123456789abcdef";
	const request: typeof fetch = async () =>
		Response.json({
			activities: [
				{
					...original,
					id: first,
					date: "2026-12-15",
					dayOrder: 1,
					title: undefined,
					source: "xiaomi",
				},
				{
					...original,
					id: later,
					date: "2026-12-15",
					dayOrder: 2,
					title: undefined,
					source: "xiaomi",
					deviceName: "Example band",
					city: { name: "深圳" },
					place: "深圳湾",
					heartRate: [141],
					rawID: "private",
					airQualityIndex: 0,
				},
				{
					...original,
					id: "zepp-20261214T150000Z-run",
					title: "private: 23:00",
					city: {
						name: "深圳",
						nameEn: "Shenzhen",
						latitude: 22.5,
						longitude: 113.9,
					},
					placeEn: "Shenzhen Bay",
				},
			],
		});
	const result = await fetchActivityFeed(url, token, request);
	const [recent, earlier, legacy] = result.activities;
	assert.equal(recent.id, later);
	assert.equal(recent.airQualityIndex, 0);
	assert.deepEqual(recent.city, { name: "深圳" });
	assert.equal(recent.place, "深圳湾");
	assert.equal(earlier.id, first);
	assert.deepEqual([recent.dayOrder, earlier.dayOrder], [2, 1]);
	assert.deepEqual([recent, earlier].map(activitySourceLabel), [
		"Example band",
		"小米运动健康",
	]);
	assert.equal(legacy.date, "2026-12-14");
	assert.deepEqual(legacy.city, { name: "深圳" });
	assert.match(legacy.id, /^activity-[0-9a-f]{32}$/);
	for (const value of [
		"heartRate",
		"nameEn",
		"placeEn",
		"latitude",
		"rawID",
		"T150000Z",
		"T15:43:00Z",
		"private",
		"updatedAt",
	]) {
		assert.equal(JSON.stringify(result).includes(value), false, value);
	}
});
