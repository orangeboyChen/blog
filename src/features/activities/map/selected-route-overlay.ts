import type { Map as MapLibreMap } from "maplibre-gl";
import type { Activity } from "../data/activities";

type Coordinate = Activity["route"][number];
type Sample = { coordinate: Coordinate; progress: number };
type ScreenSample = { x: number; y: number; progress: number };

const SVG = "http://www.w3.org/2000/svg";
const MARKER_RADIUS = 10.2;
const HEAD_RADIUS = 7;
const ROUTE_WIDTH = 3.5;
const HIT_RADIUS = 6;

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
	return {
		samples,
		marker: kilometer ? createKilometerMarker(kilometer) : undefined,
		path: document.createElementNS(SVG, "polyline"),
		pathPoints: [] as ScreenSample[],
	};
}

function hitsStroke(points: SVGPointList, point: { x: number; y: number }) {
	if (points.length < 2) return false;
	let start = points.getItem(0);
	for (let index = 1; index < points.length; index++) {
		const end = points.getItem(index);
		const dx = end.x - start.x;
		const dy = end.y - start.y;
		const x = point.x - start.x;
		const y = point.y - start.y;
		const fraction = Math.max(
			0,
			Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy || 1)),
		);
		if ((x - fraction * dx) ** 2 + (y - fraction * dy) ** 2 <= HIT_RADIUS ** 2)
			return true;
		start = end;
	}
	return false;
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

	const markers = document.createElementNS(SVG, "g");
	for (const { marker, path } of legs) {
		svg.append(path);
		if (marker) markers.append(marker);
	}
	// Paint all kilometer labels above the strokes and the moving head.
	svg.append(head, markers);
	map.getCanvasContainer().append(svg);

	let progress = 0;
	let segmentIndex = 1;
	let location = route[0];
	let visibleLeg = 0;
	let visible = false;

	const paintLeg = (index: number, progress: number) => {
		const { marker, path, pathPoints } = legs[index];
		marker?.removeAttribute("display");
		drawStroke(path, pathPoints, progress);
	};

	const paint = () => {
		if (!visible) return;
		const active = Math.min(
			legs.length - 1,
			Math.floor(activity.distanceKm * progress),
		);
		for (let index = visibleLeg; index < active; index++) paintLeg(index, 1);
		visibleLeg = active;
		paintLeg(active, progress);
		if (progress === 1) {
			head.remove();
			return;
		}
		const position = map.project(location);
		head.setAttribute("cx", position.x.toFixed(2));
		head.setAttribute("cy", position.y.toFixed(2));
	};

	const project = () => {
		visible = map.getZoom() >= minZoom;
		svg.style.display = visible ? "" : "none";
		if (!visible) return;
		for (const leg of legs) {
			leg.pathPoints = leg.samples.map(({ coordinate, progress }) => {
				const { x, y } = map.project(coordinate);
				return { x, y, progress };
			});
			leg.marker?.setAttribute(
				"transform",
				`translate(${coordinateString(leg.pathPoints[0])})`,
			);
		}
		visibleLeg = 0;
		paint();
	};

	map.on("move", project);
	map.on("resize", project);
	project();

	return {
		hits(point: { x: number; y: number }) {
			return (
				visible &&
				legs.some(
					({ path }, index) =>
						index <= visibleLeg && hitsStroke(path.points, point),
				)
			);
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
			paint();
		},
		remove() {
			map.off("move", project);
			map.off("resize", project);
			svg.remove();
		},
	};
}
