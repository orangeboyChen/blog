import { test } from "bun:test";
import assert from "node:assert/strict";
import type { Activity } from "../src/features/activities/data/activities";
import { renderActivityShareImage } from "../src/features/activities/data/activity-share-image";

const activity: Activity = {
	id: "synthetic-ride",
	kind: "ride",
	title: "骑行",
	date: "2026-12-13T01:10:00Z",
	distanceKm: 12,
	durationMinutes: 40,
	route: [],
};

test("normalizes control characters and line breaks in share card titles", async () => {
	const withControls = await renderActivityShareImage(
		activity,
		"骑行\x00\n记录",
		false,
	);
	const normalized = await renderActivityShareImage(
		activity,
		"骑行 记录",
		false,
	);
	assert.deepEqual(withControls, normalized);
});

test("does not rasterize the full text of an oversized title", async () => {
	const image = await renderActivityShareImage(
		activity,
		"深圳湾骑行".repeat(4000),
		false,
	);
	assert.equal(image.readUInt32BE(16), 1000);
	assert.equal(image.readUInt32BE(20), 360);
});
