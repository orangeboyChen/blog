import type { Map as MapLibreMap } from "maplibre-gl";
import type { Activity } from "../data/activities";

type Coordinate = Activity["route"][number];
type Sample = { coordinate: Coordinate; progress: number };
type ScreenSample = { x: number; y: number; progress: number };

const SVG = "http://www.w3.org/2000/svg";
const MARKER_RADIUS = 10.2;
const HEAD_RADIUS = 7;
const ROUTE_WIDTH = 3.5;
// Keep a marker above the line and head while the route is still leaving it.
const DEPARTURE_RADIUS = MARKER_RADIUS + 1 + HEAD_RADIUS + 1.5;

function measure(route: Activity["route"]): Sample[] {
	let distance = 0;
	const measured = route.map((coordinate, index) => {
		if (index > 0) {
			const previous = route[index - 1];
			const latitude = ((previous[1] + coordinate[1]) * Math.PI) / 360;
			distance += Math.hypot(
				(coordinate[0] - previous[0]) * Math.cos(latitude),
				coordinate[1] - previous[1],
			);
		}
		return { coordinate, distance };
	});
	return measured.map(({ coordinate, distance: traveled }, index) => ({
		coordinate,
		progress: distance ? traveled / distance : index / (route.length - 1),
	}));
}

function fraction(start: number, end: number, target: number): number {
	return end === start ? 0 : (target - start) / (end - start);
}

function interpolate(start: number, end: number, portion: number): number {
	return start + (end - start) * portion;
}

function sampleBetween(start: Sample, end: Sample, progress: number): Sample {
	const portion = fraction(start.progress, end.progress, progress);
	return {
		coordinate: [
			interpolate(start.coordinate[0], end.coordinate[0], portion),
			interpolate(start.coordinate[1], end.coordinate[1], portion),
		],
		progress,
	};
}

function kilometerLegs(samples: Sample[], distanceKm: number): Sample[][] {
	const legs = [[samples[0]]];
	let leg = legs[0];
	let kilometer = 1;
	for (let index = 1; index < samples.length; index++) {
		const end = samples[index];
		while (
			kilometer <= Math.floor(distanceKm) &&
			kilometer / distanceKm <= end.progress
		) {
			const marker = sampleBetween(
				samples[index - 1],
				end,
				kilometer / distanceKm,
			);
			leg.push(marker);
			leg = [marker];
			legs.push(leg);
			kilometer++;
		}
		leg.push(end);
	}
	return legs;
}

function departureBoundary(samples: ScreenSample[]): number {
	const marker = samples[0];
	const radiusSquared = DEPARTURE_RADIUS ** 2;
	return samples.findIndex(
		({ x, y }) => (x - marker.x) ** 2 + (y - marker.y) ** 2 > radiusSquared,
	);
}

function boundaryPoint(
	marker: ScreenSample,
	inside: ScreenSample,
	outside: ScreenSample,
): ScreenSample {
	const dx = outside.x - inside.x;
	const dy = outside.y - inside.y;
	const x = inside.x - marker.x;
	const y = inside.y - marker.y;
	const deltaSquared = dx * dx + dy * dy;
	const dot = x * dx + y * dy;
	const portion =
		(Math.sqrt(
			dot * dot + deltaSquared * (DEPARTURE_RADIUS ** 2 - x * x - y * y),
		) -
			dot) /
		deltaSquared;
	return {
		x: inside.x + dx * portion,
		y: inside.y + dy * portion,
		progress: interpolate(inside.progress, outside.progress, portion),
	};
}

function coordinateString({ x, y }: { x: number; y: number }): string {
	return `${x.toFixed(2)},${y.toFixed(2)}`;
}

function drawStroke(
	element: SVGPolylineElement,
	samples: ScreenSample[],
	progress: number,
) {
	const next = samples.findIndex((sample) => sample.progress > progress);
	if (samples.length < 2 || next === 0) {
		element.removeAttribute("points");
		return;
	}
	const points = (next < 0 ? samples : samples.slice(0, next)).map(
		coordinateString,
	);
	if (next > 0) {
		const start = samples[next - 1];
		const end = samples[next];
		const portion = fraction(start.progress, end.progress, progress);
		points.push(
			coordinateString({
				x: interpolate(start.x, end.x, portion),
				y: interpolate(start.y, end.y, portion),
			}),
		);
	}
	element.setAttribute("points", points.join(" "));
}

function createKilometerMarker(kilometer: number) {
	const marker = document.createElementNS(SVG, "g");
	marker.classList.add("activity-km-marker");
	marker.setAttribute("role", "img");
	marker.setAttribute("aria-label", `第 ${kilometer} 公里`);
	marker.setAttribute("display", "none");

	const circle = document.createElementNS(SVG, "circle");
	circle.setAttribute("r", String(MARKER_RADIUS));
	const label = document.createElementNS(SVG, "text");
	label.textContent = String(kilometer);
	marker.append(circle, label);
	return marker;
}

function createLeg(samples: Sample[], kilometer: number) {
	const marker = kilometer ? createKilometerMarker(kilometer) : undefined;
	const departure = marker
		? document.createElementNS(SVG, "polyline")
		: undefined;
	const path = document.createElementNS(SVG, "polyline");
	return {
		samples,
		marker,
		departure,
		path,
		departurePoints: [] as ScreenSample[],
		pathPoints: [] as ScreenSample[],
	};
}

export function createSelectedRouteOverlay(
	map: MapLibreMap,
	activity: Activity,
	minZoom: number,
) {
	const route = activity.route;
	const samples = measure(route);
	const legs = kilometerLegs(samples, activity.distanceKm).map(createLeg);
	const svg = document.createElementNS(SVG, "svg");
	svg.classList.add("activity-selected-route", activity.kind);
	svg.style.setProperty("--activity-route-width", String(ROUTE_WIDTH));
	const head = document.createElementNS(SVG, "circle");
	head.classList.add("activity-progress-marker");
	head.setAttribute("r", String(HEAD_RADIUS));
	head.setAttribute("aria-hidden", "true");

	// The departure stroke is below its own kilometer marker. Strokes after
	// it are painted later, so they cover that marker if the route returns.
	for (const { departure, marker, path } of legs) {
		if (departure && marker) svg.append(departure, marker);
		svg.append(path);
	}
	map.getCanvasContainer().append(svg);

	let progress = 0;
	let segmentIndex = 1;
	let location = route[0];
	let visibleLeg = 0;
	let visible = false;
	let coordinates: Activity["route"] = [location, location];

	const paintLeg = (index: number, progress: number) => {
		const { departure, departurePoints, marker, path, pathPoints } =
			legs[index];
		if (departure) drawStroke(departure, departurePoints, progress);
		if (marker) marker.removeAttribute("display");
		drawStroke(path, pathPoints, progress);
		return departure &&
			progress < (pathPoints[0]?.progress ?? Number.POSITIVE_INFINITY)
			? departure
			: path;
	};

	const paint = () => {
		if (!visible) return;
		const active = Math.min(
			legs.length - 1,
			Math.floor(activity.distanceKm * progress),
		);
		for (let index = visibleLeg; index < active; index++) paintLeg(index, 1);
		visibleLeg = active;
		const stroke = paintLeg(active, progress);
		if (progress === 1) {
			head.remove();
			return;
		}
		if (head.previousElementSibling !== stroke) stroke.after(head);
		const position = map.project(location);
		head.setAttribute("cx", position.x.toFixed(2));
		head.setAttribute("cy", position.y.toFixed(2));
	};

	const project = () => {
		visible = map.getZoom() >= minZoom;
		svg.style.display = visible ? "" : "none";
		if (!visible) return;
		for (const leg of legs) {
			const points = leg.samples.map(({ coordinate, progress }) => {
				const { x, y } = map.project(coordinate);
				return { x, y, progress };
			});
			leg.pathPoints = points;
			if (!leg.marker) continue;
			const origin = points[0];
			leg.marker.setAttribute(
				"transform",
				`translate(${coordinateString(origin)})`,
			);
			const boundary = departureBoundary(points);
			if (boundary < 0) {
				leg.departurePoints = points;
				leg.pathPoints = [];
				continue;
			}
			const edge = boundaryPoint(
				origin,
				points[boundary - 1],
				points[boundary],
			);
			leg.departurePoints = [...points.slice(0, boundary), edge];
			leg.pathPoints = [edge, ...points.slice(boundary)];
		}
		visibleLeg = 0;
		paint();
	};

	map.on("move", project);
	map.on("resize", project);
	project();

	return {
		get coordinates() {
			return coordinates;
		},
		draw(nextProgress: number) {
			progress = nextProgress;
			while (
				segmentIndex < samples.length - 1 &&
				samples[segmentIndex].progress < progress
			)
				segmentIndex++;
			location = sampleBetween(
				samples[segmentIndex - 1],
				samples[segmentIndex],
				progress,
			).coordinate;
			coordinates = [...route.slice(0, segmentIndex), location];
			paint();
		},
		remove() {
			map.off("move", project);
			map.off("resize", project);
			svg.remove();
		},
	};
}
