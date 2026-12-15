import { expect, test } from "bun:test";
import {
	detailRouteAtZoom,
	simplifyRoute,
} from "../src/features/activities/map/activity-route";
import {
	highlightVisitedRegions,
	type MapPoint,
	type RegionCollection,
} from "../src/features/activities/map/region-highlights";

test("overview routes retain sharp turns and omit points along a straight segment", () => {
	const route: MapPoint[] = [
		[114, 22],
		[114.001, 22],
		[114.002, 22],
		[114.002, 22.001],
		[114.002, 22.002],
	];
	expect(simplifyRoute(route, 4)).toEqual([route[0], route[2], route[4]]);
});

test("a region count retains the exact points it represents", () => {
	const boundaries: RegionCollection = {
		type: "FeatureCollection",
		features: [
			{
				type: "Feature",
				properties: { shapeID: "region", shapeName: "Fixture" },
				geometry: {
					type: "Polygon",
					coordinates: [
						[
							[0, 0],
							[1, 0],
							[1, 1],
							[0, 1],
							[0, 0],
						],
					],
				},
			},
		],
	};
	const first: MapPoint = [0.1, 0.2];
	const second: MapPoint = [0.8, 0.9];
	const [region] = highlightVisitedRegions(boundaries, [
		first,
		second,
		[1.5, 0.5],
	]).features;
	expect(region.properties.cityCount).toBe(2);
	expect(region.properties.cityPoints).toEqual([first, second]);
});

test("route refinement keeps more measured points as the map zoom increases", () => {
	const route: MapPoint[] = [
		[114, 22],
		[114.0001, 22.000009],
		[114.0002, 22.0000018],
		[114.0003, 22],
	];
	const overview = detailRouteAtZoom(route, 14);
	const closer = detailRouteAtZoom(route, 17);
	expect(overview).toHaveLength(2);
	expect(closer.length).toBeGreaterThan(overview.length);
	expect(closer.length).toBeLessThan(route.length);
	expect(detailRouteAtZoom(route, 19)).toEqual(route);
});
