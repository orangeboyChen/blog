import { createSign } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RUN_NAMES = new Set(["Running", "Outdoor Run", "跑步", "户外 跑步"]);
const HIKE_NAMES = new Set([
	"Hiking",
	"Hike",
	"Outdoor Hike",
	"徒步",
	"户外 徒步",
	"登山",
	"健行",
]);
const DISTANCE_UNITS = { m: 0.001, km: 1, mi: 1.609344 };
const ELEVATION_UNITS = { m: 1, ft: 0.3048 };
const outputPath = path.resolve("public/data/activities.json");
const cityRegionsPath = fileURLToPath(
	new URL("./activity-cities.json", import.meta.url),
);

function quantity(value, units) {
	if (!value || typeof value !== "object") return null;
	const factor = units[value.units];
	const result = Number(value.qty) * factor;
	return Number.isFinite(result) && result >= 0 ? result : null;
}

function parseDate(value) {
	if (typeof value !== "string") return null;
	const normalized = value
		.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/, "$1T$2")
		.replace(/ ([+-]\d{2})(\d{2})$/, "$1:$2");
	const date = new Date(normalized);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function haversineMeters(a, b) {
	const radians = Math.PI / 180;
	const dLat = (b[1] - a[1]) * radians;
	const dLon = (b[0] - a[0]) * radians;
	const x =
		Math.sin(dLat / 2) ** 2 +
		Math.cos(a[1] * radians) *
			Math.cos(b[1] * radians) *
			Math.sin(dLon / 2) ** 2;
	return 12742000 * Math.asin(Math.min(1, Math.sqrt(x)));
}

export function hideRouteEnds(route, radiusMeters = 500) {
	if (route.length < 2 || radiusMeters <= 0) return route;
	const first = route[0];
	const last = route.at(-1);
	const visible = route.filter(
		(point) =>
			haversineMeters(first, point) >= radiusMeters &&
			haversineMeters(last, point) >= radiusMeters,
	);
	return visible.length >= 2 ? visible : [];
}

function parseRoute(value, radiusMeters) {
	if (!Array.isArray(value)) return [];
	const route = value
		.map((point) => [Number(point.longitude), Number(point.latitude)])
		.filter(
			([lon, lat]) =>
				Number.isFinite(lon) &&
				Number.isFinite(lat) &&
				lon >= -180 &&
				lon <= 180 &&
				lat >= -90 &&
				lat <= 90,
		);
	return hideRouteEnds(route, radiusMeters);
}

function findCity(workout, route, cityRegions) {
	const location = route[Math.floor(route.length / 2)];
	const source = workout.city;
	if (source && typeof source === "object") {
		const name = typeof source.name === "string" ? source.name.trim() : "";
		const { longitude, latitude } = source;
		if (
			name &&
			Number.isFinite(longitude) &&
			Number.isFinite(latitude) &&
			longitude >= -180 &&
			longitude <= 180 &&
			latitude >= -90 &&
			latitude <= 90
		) {
			return { name, longitude, latitude };
		}
	}
	if (!location) return null;
	if (typeof source === "string" && source.trim()) {
		return {
			name: source.trim(),
			longitude: location[0],
			latitude: location[1],
		};
	}
	const region = cityRegions.find(
		({ bounds }) =>
			Array.isArray(bounds) &&
			bounds.length === 4 &&
			location[0] >= bounds[0] &&
			location[0] <= bounds[2] &&
			location[1] >= bounds[1] &&
			location[1] <= bounds[3],
	);
	return region
		? {
				name: region.name,
				longitude: region.longitude,
				latitude: region.latitude,
			}
		: null;
}

export function parseWorkouts(documents, radiusMeters = 500, cityRegions = []) {
	const activities = new Map();
	for (const document of documents) {
		const workouts = document?.data?.workouts ?? document?.workouts;
		if (!Array.isArray(workouts)) continue;
		for (const workout of workouts) {
			const kind = RUN_NAMES.has(workout.name)
				? "run"
				: HIKE_NAMES.has(workout.name)
					? "hike"
					: null;
			if (
				!kind ||
				(kind === "run" && workout.isIndoor === true) ||
				typeof workout.id !== "string" ||
				!workout.id.trim()
			)
				continue;
			const date = parseDate(workout.start);
			const distanceKm = quantity(workout.distance, DISTANCE_UNITS);
			const durationMinutes = Number(workout.duration) / 60;
			if (
				!date ||
				!distanceKm ||
				!Number.isFinite(durationMinutes) ||
				durationMinutes <= 0
			)
				continue;
			const rawRoute = parseRoute(workout.route, 0);
			const route = hideRouteEnds(rawRoute, radiusMeters);
			const city = findCity(workout, rawRoute, cityRegions);
			const ascentMeters = quantity(workout.elevationUp, ELEVATION_UNITS);
			const title = `${kind === "run" ? "跑步" : "徒步"} · ${new Intl.DateTimeFormat(
				"zh-CN",
				{
					year: "numeric",
					month: "long",
					day: "numeric",
					timeZone: "Asia/Shanghai",
				},
			).format(new Date(date))}`;
			const next = {
				id: workout.id,
				kind,
				title,
				date,
				distanceKm: Math.round(distanceKm * 100) / 100,
				durationMinutes: Math.round(durationMinutes),
				...(ascentMeters === null
					? {}
					: { ascentMeters: Math.round(ascentMeters) }),
				...(city ? { city } : {}),
				route,
			};
			const previous = activities.get(workout.id);
			activities.set(
				workout.id,
				previous && previous.route.length > route.length
					? { ...next, route: previous.route }
					: next,
			);
		}
	}
	return [...activities.values()].sort((a, b) => b.date.localeCompare(a.date));
}

function base64url(value) {
	return Buffer.from(value).toString("base64url");
}

async function driveAccessToken(serviceAccount) {
	const now = Math.floor(Date.now() / 1000);
	const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
	const claims = base64url(
		JSON.stringify({
			iss: serviceAccount.client_email,
			scope: "https://www.googleapis.com/auth/drive.readonly",
			aud: "https://oauth2.googleapis.com/token",
			iat: now,
			exp: now + 3600,
		}),
	);
	const unsigned = `${header}.${claims}`;
	const signature = createSign("RSA-SHA256")
		.update(unsigned)
		.sign(serviceAccount.private_key, "base64url");
	const response = await fetch("https://oauth2.googleapis.com/token", {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
			assertion: `${unsigned}.${signature}`,
		}),
	});
	if (!response.ok)
		throw new Error(`Google OAuth returned HTTP ${response.status}`);
	const token = await response.json();
	if (typeof token.access_token !== "string")
		throw new Error("Google OAuth did not return an access token");
	return token.access_token;
}

async function driveDocuments(serviceAccount, folderId) {
	const token = await driveAccessToken(serviceAccount);
	const headers = { Authorization: `Bearer ${token}` };
	const files = [];
	let pageToken;
	do {
		const query = new URLSearchParams({
			q: `'${folderId.replaceAll("'", "\\'")}' in parents and mimeType = 'application/json' and trashed = false`,
			fields: "nextPageToken,files(id,name)",
			pageSize: "1000",
		});
		if (pageToken) query.set("pageToken", pageToken);
		const response = await fetch(
			`https://www.googleapis.com/drive/v3/files?${query}`,
			{ headers },
		);
		if (!response.ok)
			throw new Error(`Google Drive list returned HTTP ${response.status}`);
		const page = await response.json();
		files.push(...(page.files ?? []));
		pageToken = page.nextPageToken;
	} while (pageToken);
	const documents = [];
	for (const file of files) {
		const response = await fetch(
			`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`,
			{ headers },
		);
		if (!response.ok)
			throw new Error(
				`Google Drive download returned HTTP ${response.status} for ${file.name}`,
			);
		documents.push(await response.json());
	}
	return documents;
}

async function localDocuments(directory) {
	const names = (await readdir(directory)).filter((name) =>
		name.endsWith(".json"),
	);
	return Promise.all(
		names.map(async (name) =>
			JSON.parse(await readFile(path.join(directory, name), "utf8")),
		),
	);
}

async function main() {
	const inputDir = process.env.HAE_INPUT_DIR;
	const serviceAccountJson = process.env.HAE_DRIVE_SERVICE_ACCOUNT_JSON;
	const folderId = process.env.HAE_DRIVE_FOLDER_ID;
	let documents = [];
	if (inputDir) {
		documents = await localDocuments(inputDir);
	} else if (serviceAccountJson && folderId) {
		documents = await driveDocuments(JSON.parse(serviceAccountJson), folderId);
	} else if (process.env.REQUIRE_ACTIVITY_SYNC === "true") {
		throw new Error(
			"Set HAE_DRIVE_SERVICE_ACCOUNT_JSON and HAE_DRIVE_FOLDER_ID before scheduled sync",
		);
	}
	const radiusMeters = Number(
		process.env.ACTIVITY_ROUTE_PRIVACY_RADIUS_METERS || 500,
	);
	if (!Number.isFinite(radiusMeters) || radiusMeters < 0)
		throw new Error("Invalid route privacy radius");
	const cityRegions = JSON.parse(await readFile(cityRegionsPath, "utf8"));
	const activities = parseWorkouts(documents, radiusMeters, cityRegions);
	await mkdir(path.dirname(outputPath), { recursive: true });
	await writeFile(
		outputPath,
		`${JSON.stringify({ updatedAt: new Date().toISOString(), activities })}\n`,
	);
	console.log(
		`Prepared ${activities.length} activities from ${documents.length} Health Auto Export files.`,
	);
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	main().catch((error) => {
		console.error(error.message);
		process.exitCode = 1;
	});
}
