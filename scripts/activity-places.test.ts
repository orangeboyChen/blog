import assert from "node:assert/strict";
import test from "node:test";
import {
	bestPlace,
	type Place,
	type PlaceGeometry,
	type RoutePoint,
} from "./activity-places.ts";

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
