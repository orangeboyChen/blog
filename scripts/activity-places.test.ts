import assert from "node:assert/strict";
import test from "node:test";
import { PbfWriter } from "pbf";
import type { Activity } from "../src/features/activities/data/activities";
import { activityNames } from "../src/features/activities/data/activities-server";
import {
	addActivityPlaces,
	bestPlace,
	type Place,
	type PlaceGeometry,
	type RoutePoint,
} from "../src/features/activities/data/activity-places.ts";

function place(
	name: string,
	kind: string,
	layerName: string,
	geometry: PlaceGeometry,
	extras: Partial<Pick<Place, "rank" | "elevation">> = {},
): Place {
	const points: RoutePoint[] = [];
	function collect(coordinates: unknown) {
		if (!Array.isArray(coordinates)) return;
		if (typeof coordinates[0] === "number") {
			points.push(coordinates as RoutePoint);
			return;
		}
		for (const child of coordinates) collect(child);
	}
	collect(geometry.coordinates);
	return {
		name,
		kind,
		layerName,
		rank: null,
		elevation: null,
		geometry,
		bounds: [
			Math.min(...points.map(([longitude]) => longitude)),
			Math.min(...points.map(([, latitude]) => latitude)),
			Math.max(...points.map(([longitude]) => longitude)),
			Math.max(...points.map(([, latitude]) => latitude)),
		],
		...extras,
	};
}

const route: RoutePoint[] = [
	[0, 0],
	[0.002, 0],
	[0.004, 0],
	[0.006, 0],
];

test("names a route from the park it crosses", () => {
	const park = place("示例公园", "park", "park", {
		type: "Polygon",
		coordinates: [
			[
				[-0.001, -0.001],
				[0.007, -0.001],
				[0.007, 0.001],
				[-0.001, 0.001],
				[-0.001, -0.001],
			],
		],
	});
	assert.equal(bestPlace({ kind: "run", route }, [park]), "示例公园");
});

test("uses a prominent nearby peak for a hike", () => {
	const peak = place(
		"示例山",
		"peak",
		"mountain_peak",
		{
			type: "Point",
			coordinates: [0.006, 0.01],
		},
		{ rank: 1, elevation: 900 },
	);
	assert.equal(bestPlace({ kind: "hike", route }, [peak]), "示例山");
	assert.equal(bestPlace({ kind: "run", route }, [peak]), null);
});

test("falls back to a nearby district, but not a distant one", () => {
	const district = place("示例街区", "suburb", "place", {
		type: "Point",
		coordinates: [0.003, 0.004],
	});
	assert.equal(bestPlace({ kind: "run", route }, [district]), "示例街区");
	assert.equal(
		bestPlace({ kind: "run", route }, [
			{
				...district,
				geometry: { type: "Point", coordinates: [1, 1] },
				bounds: [1, 1, 1, 1],
			},
		]),
		null,
	);
});

test("does not invent a place without a GPS route", () => {
	assert.equal(bestPlace({ kind: "hike", route: [] }, []), null);
});

test("replaces a city-only label using a landmark from a build-time tile", async () => {
	const tile = new PbfWriter();
	tile.writeMessage(
		3,
		(_, layer) => {
			layer.writeStringField(1, "poi");
			layer.writeVarintField(5, 4096);
			layer.writeVarintField(15, 2);
			layer.writeStringField(3, "name:zh-Hans");
			layer.writeStringField(3, "class");
			layer.writeStringField(3, "name:en");
			layer.writeMessage(
				4,
				(value, writer) => writer.writeStringField(1, value),
				"深圳湾",
			);
			layer.writeMessage(
				4,
				(value, writer) => writer.writeStringField(1, value),
				"park",
			);
			layer.writeMessage(
				4,
				(value, writer) => writer.writeStringField(1, value),
				"Shenzhen Bay",
			);
			layer.writeMessage(
				2,
				(_, feature) => {
					feature.writePackedVarint(2, [0, 0, 1, 1, 2, 2]);
					feature.writeVarintField(3, 1);
					feature.writePackedVarint(4, [9, 1532, 420]);
				},
				null,
			);
		},
		null,
	);
	const bytes = new Uint8Array(tile.finish());
	const fetcher: typeof fetch = async (input) => {
		const url = String(input);
		if (url.endsWith("/planet")) {
			return Response.json({
				tiles: ["https://tiles.example.test/{z}/{x}/{y}.pbf"],
			});
		}
		if (url.endsWith("/8192/8192.pbf")) return new Response(bytes);
		throw new Error("Mock tile unavailable");
	};
	const activity: Activity = {
		id: "synthetic-bay",
		kind: "run",
		title: "Running",
		date: "2026-12-01T00:00:00Z",
		distanceKm: 3,
		durationMinutes: 15,
		city: { name: "深圳", longitude: 0, latitude: 0 },
		place: "深圳",
		route: [
			[0.0015, -0.001],
			[0.004, -0.001],
			[0.006, -0.001],
		],
	};
	const named = { ...activity, id: "synthetic-named", place: "已有地名" };
	const result = await addActivityPlaces([activity, named], fetcher);
	assert.equal(result[0].placeEn, "Shenzhen Bay");
	assert.equal(result[1].placeEn, undefined);
	assert.deepEqual(activityNames(result), {
		"synthetic-bay": "深圳湾跑步",
		"synthetic-named": "已有地名跑步",
	});
});
