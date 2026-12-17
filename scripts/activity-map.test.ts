import { expect, test } from "bun:test";
import {
	detailRouteAtZoom,
	overviewRouteZoom,
	routeBounds,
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
		[114.0001, 22.000012],
		[114.0002, 22.0000018],
		[114.0003, 22],
	];
	const overview = detailRouteAtZoom(route, 13);
	const closer = detailRouteAtZoom(route, 15);
	expect(overview).toHaveLength(2);
	expect(closer.length).toBeGreaterThan(overview.length);
	expect(closer.length).toBeLessThan(route.length);
	expect(detailRouteAtZoom(route, 16)).toBe(route);
});

test("the fitted detail zoom controls when each route uses every measured point", () => {
	expect(overviewRouteZoom(11.74, 11.75)).toBeUndefined();
	expect(overviewRouteZoom(11.75, 11.75)).toBe(16);
	expect(overviewRouteZoom(14.75, 11.75)).toBe(16);
	expect(overviewRouteZoom(14.75, 15.25)).toBe(14.5);
	expect(overviewRouteZoom(15.24, 15.25)).toBe(15);
	expect(overviewRouteZoom(15.25, 15.25)).toBe(16);
});

test("route bounds include extrema that the overview line can omit", () => {
	const route: MapPoint[] = [
		[114, 22],
		[114.00001, 22.001],
		[114, 22.002],
	];
	expect(simplifyRoute(route, 4)).toHaveLength(2);
	expect(routeBounds(route)).toEqual([114, 22, 114.00001, 22.002]);
	expect(routeBounds([])).toBeUndefined();
});
