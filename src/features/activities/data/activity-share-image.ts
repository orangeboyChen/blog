import { readFile } from "node:fs/promises";
import symbols from "@iconify-json/material-symbols/icons.json";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import sharp from "sharp";
import { routeSamples } from "../map/activity-route";
import type { Activity, ActivityKind } from "./activities";
import { activityShareDetails } from "./activity-sharing";
import {
	openFreeMapTileTemplate,
	openFreeMapTileUrl,
} from "./openfreemap-tiles";

export const shareImageWidth = 1000;
export const shareImageHeight = 360;
const centerY = shareImageHeight / 2;
const rowInset = 75;
const textStart = 224;
const titleWidth = shareImageWidth - rowInset - textStart;
const palettes: Record<
	ActivityKind,
	{ icon: string; accent: string; background?: string }
> = {
	run: {
		icon: "directions-run-rounded",
		accent: "#edaa87",
		background: "#49352f",
	},
	hike: { icon: "hiking-rounded", accent: "#d4ac88", background: "#47392c" },
	walk: {
		icon: "directions-walk-rounded",
		accent: "#bbaae8",
		background: "#39334b",
	},
	ride: {
		icon: "directions-bike-rounded",
		accent: "#88c9ae",
		background: "#29453c",
	},
	indoor_walk: { icon: "directions-walk-rounded", accent: "#c7b6f1" },
	treadmill: { icon: "directions-run-rounded", accent: "#f1a17b" },
	volleyball: { icon: "sports-volleyball-rounded", accent: "#b3d8ed" },
	swim: { icon: "pool-rounded", accent: "#a1d8f5" },
	strength: { icon: "fitness-center-rounded", accent: "#b3d8ed" },
	workout: { icon: "fitness-center-rounded", accent: "#b3d8ed" },
	yoga: { icon: "self-improvement-rounded", accent: "#c7b6f1" },
	elliptical: { icon: "fitness-center-rounded", accent: "#b3d8ed" },
	stair: { icon: "stairs-rounded", accent: "#d9b18b" },
};

const tileCache = new Map<string, Promise<string>>();
let tileTemplate: Promise<string | null> | undefined;
let consecutiveTileFailures = 0;
let logoImage: Promise<string> | undefined;

function drawTile(bytes: Uint8Array): string {
	const layers = new VectorTile(new PbfReader(bytes)).layers;
	const styles = [
		{ name: "landuse", fill: "#c7c9b4" },
		{ name: "landcover", fill: "#b3c6a1" },
		{ name: "park", fill: "#becfa6" },
		{ name: "water", fill: "#8ebac7" },
		{ name: "waterway", stroke: "#8ebac7", width: 19 },
		{ name: "transportation", stroke: "#f5eee0", width: 21 },
	] as const;
	let parts = '<rect width="4096" height="4096" fill="#d0d1bd"/>';
	for (const style of styles) {
		const layer = layers[style.name];
		if (!layer) continue;
		for (let index = 0; index < layer.length; index++) {
			const feature = layer.feature(index);
			if ("fill" in style ? feature.type !== 3 : feature.type !== 2) continue;
			const d = feature
				.loadGeometry()
				.map(
					(ring) =>
						ring.map(({ x, y }, i) => `${i ? "L" : "M"}${x} ${y}`).join("") +
						("fill" in style ? "Z" : ""),
				)
				.join("");
			const paint =
				"fill" in style
					? `fill="${style.fill}" fill-rule="evenodd"`
					: `fill="none" stroke="${style.stroke}" stroke-width="${style.width}"`;
			parts += `<path d="${d}" ${paint}/>`;
		}
	}
	return parts;
}

function vectorTile(z: number, x: number, y: number): Promise<string> {
	const key = `${z}/${x}/${y}`;
	let tile = tileCache.get(key);
	if (!tile) {
		if (consecutiveTileFailures >= 10) return Promise.resolve("");
		tileTemplate ??= openFreeMapTileTemplate().catch(() => null);
		tile = tileTemplate
			.then(async (template) => {
				if (!template) return "";
				const response = await fetch(openFreeMapTileUrl(template, z, x, y), {
					signal: AbortSignal.timeout(4000),
				});
				if (!response.ok)
					throw new Error(`Map tile returned HTTP ${response.status}`);
				const drawing = drawTile(new Uint8Array(await response.arrayBuffer()));
				consecutiveTileFailures = 0;
				return drawing;
			})
			.catch(() => {
				consecutiveTileFailures++;
				return "";
			});
		tileCache.set(key, tile);
	}
	return tile;
}

function project([longitude, latitude]: [number, number]): [number, number] {
	const radians = (Math.max(-85, Math.min(85, latitude)) * Math.PI) / 180;
	return [
		(longitude + 180) / 360,
		(1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2,
	];
}

async function mapArtwork(route: Activity["route"], basemap: boolean) {
	const coordinates = routeSamples(route, 4000).map(project);
	if (coordinates.length < 2) return { tiles: "", trace: "" };
	const first = coordinates[0][0];
	for (const point of coordinates) point[0] += Math.round(first - point[0]);

	const xs = coordinates.map(([x]) => x);
	const ys = coordinates.map(([, y]) => y);
	const minX = Math.min(...xs);
	const maxX = Math.max(...xs);
	const minY = Math.min(...ys);
	const maxY = Math.max(...ys);
	const scale = Math.min(
		(shareImageWidth - 160) / Math.max(maxX - minX, 0.00002),
		(shareImageHeight - 64) / Math.max(maxY - minY, 0.00002),
	);
	const left = (minX + maxX - shareImageWidth / scale) / 2;
	const top = (minY + maxY - shareImageHeight / scale) / 2;
	const trace = coordinates
		.map(
			([x, y]) =>
				`${((x - left) * scale).toFixed(1)},${((y - top) * scale).toFixed(1)}`,
		)
		.join(" ");
	if (!basemap) return { tiles: "", trace };

	const zoom = Math.min(14, Math.max(0, Math.round(Math.log2(scale / 256))));
	const dimension = 2 ** zoom;
	const size = scale / dimension;
	const tiles: Promise<string>[] = [];
	for (
		let y = Math.max(0, Math.floor(top * dimension));
		y <
		Math.min(
			dimension,
			Math.ceil((top + shareImageHeight / scale) * dimension),
		);
		y++
	) {
		for (
			let x = Math.floor(left * dimension);
			x < Math.ceil((left + shareImageWidth / scale) * dimension);
			x++
		) {
			const wrappedX = ((x % dimension) + dimension) % dimension;
			tiles.push(
				vectorTile(zoom, wrappedX, y).then((drawing) =>
					drawing
						? `<svg viewBox="0 0 4096 4096" overflow="hidden" x="${x * size - left * scale}" y="${y * size - top * scale}" width="${size + 0.4}" height="${size + 0.4}">${drawing}</svg>`
						: "",
				),
			);
		}
	}
	return { tiles: (await Promise.all(tiles)).join(""), trace };
}

function escapeXml(text: string): string {
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");
}

function shareIcon(
	name: string,
	x: number,
	y: number,
	size: number,
	color: string,
): string {
	const icon =
		(symbols.icons as Record<string, { body: string }>)[name]?.body ?? "";
	return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24" color="${color}">${icon}</svg>`;
}

function shareMetadata(activity: Activity) {
	const [date, ...metrics] = activityShareDetails(activity);
	let x = textStart;
	const subtitle = metrics
		.map(({ icon, text }) => {
			const piece = `${shareIcon(icon, x, centerY + 37, 24, "#bdbdbd")}<text x="${x + 34}" y="${centerY + 58}" fill="#b4c1c1" font-size="24">${escapeXml(text)}</text>`;
			x +=
				55 +
				Array.from(text).reduce(
					(width, char) => width + (/^[\x20-\x7e]$/.test(char) ? 14 : 25),
					0,
				);
			return piece;
		})
		.join("");
	return `${shareIcon(date.icon, textStart, centerY + 3, 22, "#bdbdbd")}
		<text x="${textStart + 32}" y="${centerY + 21}" fill="#cad5d2" font-size="21">${escapeXml(date.text)}</text>
		${subtitle}`;
}

function titleRaster(text: string, spacing = 0) {
	return sharp({
		text: {
			text: `<span foreground="#edf2f0" letter_spacing="${spacing}">${escapeXml(text)}</span>`,
			font: "Roboto, Noto Sans CJK SC, Hiragino Sans GB, sans-serif Bold 48",
			dpi: 72,
			rgba: true,
		},
	});
}

async function renderTitle(title: string) {
	const trimmed = title.trim();
	const singleLine = trimmed
		.slice(0, 512)
		.replace(/[\s\p{Cc}\p{Cs}\uFFFE\uFFFF]+/gu, " ")
		.trim();
	const displayTitle =
		(singleLine || "活动") + (trimmed.length > 512 ? "…" : "");
	const full = titleRaster(displayTitle);
	const natural = await full.metadata();
	if ((natural.width ?? 0) <= titleWidth)
		return full.png().toBuffer({ resolveWithObject: true });

	const characters = Array.from(
		new Intl.Segmenter().segment(displayTitle),
		({ segment }) => segment,
	);
	let low = 0;
	let high = characters.length;
	while (low < high) {
		const length = Math.ceil((low + high) / 2);
		const { width } = await titleRaster(
			`${characters.slice(0, length).join("")}…`,
		).metadata();
		if ((width ?? 0) <= titleWidth) low = length;
		else high = length - 1;
	}
	const shortened = `${characters.slice(0, low).join("")}…`;
	const { width } = await titleRaster(shortened).metadata();
	const spacing = Math.floor(
		((titleWidth - (width ?? titleWidth)) * 1024) / Math.max(1, low),
	);
	const spaced = titleRaster(shortened, spacing);
	const { height } = await spaced.metadata();
	return spaced
		.resize({ width: titleWidth, height, fit: "fill" })
		.png()
		.toBuffer({ resolveWithObject: true });
}

export async function renderActivityShareImage(
	activity: Activity,
	title: string,
	basemap = true,
): Promise<Buffer> {
	const { accent, icon, background = "#293236" } = palettes[activity.kind];
	logoImage ??= readFile("public/favicon/orangeboy.svg").then((logo) =>
		logo.toString("base64"),
	);
	const [{ tiles, trace }, logo, heading] = await Promise.all([
		mapArtwork(activity.route, basemap),
		logoImage,
		renderTitle(title),
	]);
	const footerText = "活动";
	const footerTextWidth = 40;
	const footerRight = shareImageWidth - 40;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${shareImageWidth}" height="${shareImageHeight}" viewBox="0 0 ${shareImageWidth} ${shareImageHeight}">
		<defs>
			<linearGradient id="shade" x2="1" y2="0" gradientUnits="objectBoundingBox">
				<stop stop-color="#101718" stop-opacity=".80"/>
				<stop offset="1" stop-color="#101718" stop-opacity=".89"/>
			</linearGradient>
		</defs>
		<rect width="${shareImageWidth}" height="${shareImageHeight}" fill="#40524e"/>
		${tiles}
		<rect width="${shareImageWidth}" height="${shareImageHeight}" fill="url(#shade)"/>
		${
			trace
				? `<polyline points="${trace}" fill="none" stroke="#1b2423" stroke-opacity=".63" stroke-width="11" stroke-linejoin="round" stroke-linecap="round"/>
		<polyline points="${trace}" fill="none" stroke="${accent}" stroke-opacity=".53" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>`
				: ""
		}
		<rect x="${rowInset}" y="${centerY - 56}" width="112" height="112" rx="24" fill="${background}"/>
		${shareIcon(icon, 100, centerY - 31, 62, accent)}
		<g font-family="Roboto, Noto Sans CJK SC, Hiragino Sans GB, sans-serif">
			<image x="${textStart}" y="${centerY - 15 - heading.info.height}" width="${heading.info.width}" height="${heading.info.height}" href="data:image/png;base64,${heading.data.toString("base64")}"/>
			${shareMetadata(activity)}
		</g>
		${tiles ? `<text x="40" y="${shareImageHeight - 28}" fill="#e7ece9" fill-opacity=".74" font-family="sans-serif" font-size="11">© OpenStreetMap · OpenMapTiles</text>` : ""}
		<text x="${footerRight}" y="${shareImageHeight - 46}" dominant-baseline="middle" text-anchor="end" font-family="Roboto, Noto Sans CJK SC, Hiragino Sans GB, sans-serif" font-size="20" font-weight="700" fill="#edf2f0">${footerText}</text>
		<image x="${footerRight - footerTextWidth - 12 - 48}" y="${shareImageHeight - 72}" width="48" height="48" href="data:image/svg+xml;base64,${logo}"/>
	</svg>`;
	return sharp(Buffer.from(svg)).png().toBuffer();
}
