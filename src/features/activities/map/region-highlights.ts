export type MapPoint = [longitude: number, latitude: number];

type RegionGeometry =
	| { type: "Polygon"; coordinates: number[][][] }
	| { type: "MultiPolygon"; coordinates: number[][][][] };

export type RegionFeature = {
	type: "Feature";
	properties: {
		shapeID: string;
		shapeName: string;
		cityCount?: number;
		labelPoint?: MapPoint;
		cityPoints?: MapPoint[];
	};
	geometry: RegionGeometry;
};

export type RegionCollection = {
	type: "FeatureCollection";
	features: RegionFeature[];
};

function ringContainsPoint([longitude, latitude]: MapPoint, ring: number[][]) {
	let inside = false;
	for (
		let index = 0, previous = ring.length - 1;
		index < ring.length;
		previous = index++
	) {
		const [x1, y1] = ring[index];
		const [x2, y2] = ring[previous];
		if (
			y1 > latitude !== y2 > latitude &&
			longitude < ((x2 - x1) * (latitude - y1)) / (y2 - y1) + x1
		) {
			inside = !inside;
		}
	}
	return inside;
}

function polygonContainsPoint(point: MapPoint, rings: number[][][]) {
	return (
		rings.length > 0 &&
		ringContainsPoint(point, rings[0]) &&
		!rings.slice(1).some((hole) => ringContainsPoint(point, hole))
	);
}

function regionContainsPoint(region: RegionFeature, point: MapPoint) {
	const geometry = region.geometry;
	return geometry.type === "Polygon"
		? polygonContainsPoint(point, geometry.coordinates)
		: geometry.coordinates.some((polygon) =>
				polygonContainsPoint(point, polygon),
			);
}

export function highlightVisitedRegions(
	boundaries: RegionCollection,
	cities: MapPoint[],
): RegionCollection {
	return {
		type: "FeatureCollection",
		features: boundaries.features.flatMap((feature) => {
			const points = cities.filter((point) =>
				regionContainsPoint(feature, point),
			);
			const cityCount = points.length;
			if (!cityCount) return [];
			const labelPoint: MapPoint = [
				points.reduce((sum, point) => sum + point[0], 0) / cityCount,
				points.reduce((sum, point) => sum + point[1], 0) / cityCount,
			];
			return [
				{
					...feature,
					properties: {
						...feature.properties,
						cityCount,
						labelPoint,
						cityPoints: points,
					},
				},
			];
		}),
	};
}
