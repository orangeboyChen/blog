import { createSign } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
	Activity,
	ActivityCity,
	ActivityKind,
} from "../src/features/activities/data/activities.ts";
import { addActivityPlaces } from "./activity-places.ts";

type Quantity = { qty: number; units: string };
type Workout = {
	id?: string;
	name?: string;
	start?: string;
	isIndoor?: boolean;
	distance?: Quantity;
	duration?: number;
	temperature?: Quantity;
	humidity?: Quantity;
	elevationUp?: Quantity;
	airQualityIndex?: unknown;
	airQuality?: unknown;
	aqi?: unknown;
	metadata?: Record<string, unknown>;
	route?: { longitude: number; latitude: number }[];
	city?: string | ActivityCity;
	splits?: {
		targetDistance?: Quantity;
		items?: { metrics?: { distance?: Quantity }; elapsedDuration?: number }[];
	}[];
};
type HealthDocument = { data?: { workouts?: Workout[] }; workouts?: Workout[] };
type CityRegion = ActivityCity & { bounds: [number, number, number, number] };
type ServiceAccount = { client_email: string; private_key: string };
type BestEffortKey = "5k" | "10k" | "half" | "full";

const RUN_NAMES = new Set(["Running", "Outdoor Run", "跑步", "户外 跑步"]);
const TREADMILL_NAMES = new Set([
	"Indoor Run",
	"Indoor Running",
	"Treadmill Run",
	"Treadmill Running",
	"室内 跑步",
	"室内跑步",
	"跑步机",
]);
const HIKE_NAMES = new Set([
	"Hiking",
	"Hike",
	"Outdoor Hike",
	"徒步",
	"户外 徒步",
	"登山",
	"健行",
]);
const WALK_NAMES = new Set(["Outdoor Walk", "户外 步行", "户外步行"]);
const INDOOR_WALK_NAMES = new Set([
	"Indoor Walk",
	"Indoor Walking",
	"室内 步行",
	"室内步行",
]);
const OTHER_NAMES = new Map<string, ActivityKind>([
	["Volleyball", "volleyball"],
	["排球", "volleyball"],
	["Swimming", "swim"],
	["Pool Swim", "swim"],
	["Open Water Swim", "swim"],
	["游泳", "swim"],
	["Traditional Strength Training", "strength"],
	["传统力量训练", "strength"],
	["Yoga", "yoga"],
	["瑜伽", "yoga"],
	["Elliptical", "elliptical"],
	["椭圆机", "elliptical"],
	["Stair Climbing", "stair"],
	["Stair Stepper", "stair"],
	["爬楼机", "stair"],
	["踏步机", "stair"],
]);
const DISTANCE_UNITS = { m: 0.001, km: 1, mi: 1.609344 };
const MIN_ACTIVITY_DISTANCE_KM = 2;
const ELEVATION_UNITS = { m: 1, ft: 0.3048 };
const outputPath = path.resolve("public/data/activities.json");
const cityRegionsPath = fileURLToPath(
	new URL("./activity-cities.json", import.meta.url),
);

function quantity(
	value: Quantity | null | undefined,
	units: Record<string, number>,
): number | null {
	if (!value || typeof value !== "object") return null;
	const factor = units[value.units];
	const result = Number(value.qty) * factor;
	return Number.isFinite(result) && result >= 0 ? result : null;
}

function temperatureCelsius(value: Quantity | undefined): number | null {
	if (!value || typeof value !== "object") return null;
	const quantity = Number(value.qty);
	if (!Number.isFinite(quantity)) return null;
	if (value.units === "degC") return quantity;
	if (value.units === "degF") return ((quantity - 32) * 5) / 9;
	return null;
}

function airQualityIndex(workout: Workout): number | null {
	for (const value of [
		workout.airQualityIndex,
		workout.airQuality,
		workout.aqi,
		workout.metadata?.HKAirQualityIndex,
	]) {
		if (value === null || value === undefined) continue;
		const index = Number(
			value && typeof value === "object"
				? (value as { qty?: unknown }).qty
				: value,
		);
		if (Number.isFinite(index) && index >= 0 && index <= 500)
			return Math.round(index);
	}
	return null;
}

function parseDate(value: string | undefined): string | null {
	if (typeof value !== "string") return null;
	const normalized = value
		.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/, "$1T$2")
		.replace(/ ([+-]\d{2})(\d{2})$/, "$1:$2");
	const date = new Date(normalized);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function runningBestEfforts(
	workout: Workout,
): Partial<Record<BestEffortKey, number>> {
	const split = workout.splits?.find(
		(item) =>
			item?.targetDistance?.units === "km" &&
			item.targetDistance.qty === 1 &&
			Array.isArray(item.items),
	);
	if (!split) return {};
	const points = [{ distanceKm: 0, seconds: 0 }];
	for (const item of split.items ?? []) {
		const distanceKm = quantity(item?.metrics?.distance, DISTANCE_UNITS);
		const seconds = Number(item?.elapsedDuration);
		if (
			distanceKm === null ||
			distanceKm <= 0 ||
			!Number.isFinite(seconds) ||
			seconds <= 0
		)
			return {};
		const previous = points[points.length - 1];
		points.push({
			distanceKm: previous.distanceKm + distanceKm,
			seconds: previous.seconds + seconds,
		});
	}
	const totalDistance = points[points.length - 1].distanceKm;
	function elapsedAt(distanceKm: number): number {
		for (let index = 1; index < points.length; index++) {
			const end = points[index];
			if (distanceKm > end.distanceKm) continue;
			const start = points[index - 1];
			const fraction =
				(distanceKm - start.distanceKm) / (end.distanceKm - start.distanceKm);
			return start.seconds + (end.seconds - start.seconds) * fraction;
		}
		return points[points.length - 1].seconds;
	}
	const efforts: Partial<Record<BestEffortKey, number>> = {};
	for (const [key, targetKm] of [
		["5k", 5],
		["10k", 10],
		["half", 21.0975],
		["full", 42.195],
	] as const) {
		if (totalDistance + 0.001 < targetKm) continue;
		const starts = new Set([0, totalDistance - targetKm]);
		for (const point of points) {
			if (point.distanceKm <= totalDistance - targetKm)
				starts.add(point.distanceKm);
			if (point.distanceKm >= targetKm) starts.add(point.distanceKm - targetKm);
		}
		efforts[key] = Math.round(
			Math.min(
				...[...starts].map(
					(start) => elapsedAt(start + targetKm) - elapsedAt(start),
				),
			),
		);
	}
	return efforts;
}

function parseRoute(value: Workout["route"]): Activity["route"] {
	if (!Array.isArray(value)) return [];
	return value
		.map((point): Activity["route"][number] => [
			Number(point.longitude),
			Number(point.latitude),
		])
		.filter(
			([lon, lat]) =>
				Number.isFinite(lon) &&
				Number.isFinite(lat) &&
				lon >= -180 &&
				lon <= 180 &&
				lat >= -90 &&
				lat <= 90,
		);
}

function findCity(
	workout: Workout,
	route: Activity["route"],
	cityRegions: CityRegion[],
): ActivityCity | null {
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

export function parseWorkouts(
	documents: HealthDocument[],
	cityRegions: CityRegion[] = [],
): Activity[] {
	const activities = new Map<string, Activity>();
	for (const document of documents) {
		const workouts = document?.data?.workouts ?? document?.workouts;
		if (!Array.isArray(workouts)) continue;
		for (const workout of workouts) {
			if (typeof workout.name !== "string") continue;
			const name = workout.name;
			const kind: ActivityKind | undefined =
				TREADMILL_NAMES.has(name) ||
				(RUN_NAMES.has(name) && workout.isIndoor === true)
					? "treadmill"
					: INDOOR_WALK_NAMES.has(name) ||
							(WALK_NAMES.has(name) && workout.isIndoor === true) ||
							(name === "Walking" && workout.isIndoor === true)
						? "indoor_walk"
						: RUN_NAMES.has(name)
							? "run"
							: HIKE_NAMES.has(name)
								? "hike"
								: WALK_NAMES.has(name)
									? "walk"
									: OTHER_NAMES.get(name);
			const isTrack = kind === "run" || kind === "hike" || kind === "walk";
			if (!kind || typeof workout.id !== "string" || !workout.id.trim())
				continue;
			const date = parseDate(workout.start);
			const distanceKm = quantity(workout.distance, DISTANCE_UNITS);
			const durationMinutes = Number(workout.duration) / 60;
			if (
				!date ||
				(isTrack &&
					(distanceKm === null || distanceKm < MIN_ACTIVITY_DISTANCE_KM)) ||
				!Number.isFinite(durationMinutes) ||
				durationMinutes <= 0
			)
				continue;
			const route = isTrack ? parseRoute(workout.route) : [];
			const city = findCity(workout, route, cityRegions);
			const ascentMeters = quantity(workout.elevationUp, ELEVATION_UNITS);
			const temperature = temperatureCelsius(workout.temperature);
			const humidity = quantity(workout.humidity, { "%": 1 });
			const aqi = airQualityIndex(workout);
			const label: string = (
				{
					run: "跑步",
					hike: "徒步",
					walk: "步行",
					indoor_walk: "室内步行",
					treadmill: "跑步机",
					volleyball: "排球",
					swim: "游泳",
					strength: "传统力量训练",
					yoga: "瑜伽",
					elliptical: "椭圆机",
					stair: "爬楼机",
				} satisfies Record<ActivityKind, string>
			)[kind];
			const title = `${label} · ${new Intl.DateTimeFormat("zh-CN", {
				year: "numeric",
				month: "long",
				day: "numeric",
				timeZone: "Asia/Shanghai",
			}).format(new Date(date))}`;
			const next: Activity = {
				id: workout.id,
				kind,
				title,
				date,
				distanceKm:
					Math.round(
						(isTrack ||
						kind === "swim" ||
						kind === "indoor_walk" ||
						kind === "treadmill"
							? (distanceKm ?? 0)
							: 0) * 10000,
					) / 10000,
				durationMinutes: Math.round(durationMinutes),
				...(kind === "run" ? { bestEfforts: runningBestEfforts(workout) } : {}),
				...(temperature === null
					? {}
					: { temperatureCelsius: Math.round(temperature) }),
				...(humidity === null ? {} : { humidityPercent: Math.round(humidity) }),
				...(aqi === null ? {} : { airQualityIndex: aqi }),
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

function base64url(value: string): string {
	return Buffer.from(value).toString("base64url");
}

async function driveAccessToken(
	serviceAccount: ServiceAccount,
): Promise<string> {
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

async function driveDocuments(
	serviceAccount: ServiceAccount,
	folderId: string,
): Promise<HealthDocument[]> {
	const token = await driveAccessToken(serviceAccount);
	const headers = { Authorization: `Bearer ${token}` };
	const files = [];
	let pageToken: string | undefined;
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
	const documents: HealthDocument[] = [];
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

async function localDocuments(directory: string): Promise<HealthDocument[]> {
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
	let documents: HealthDocument[] = [];
	if (inputDir) {
		documents = await localDocuments(inputDir);
	} else if (serviceAccountJson && folderId) {
		documents = await driveDocuments(JSON.parse(serviceAccountJson), folderId);
	} else if (process.env.REQUIRE_ACTIVITY_SYNC === "true") {
		throw new Error(
			"Set HAE_DRIVE_SERVICE_ACCOUNT_JSON and HAE_DRIVE_FOLDER_ID before scheduled sync",
		);
	}
	const cityRegions = JSON.parse(
		await readFile(cityRegionsPath, "utf8"),
	) as CityRegion[];
	const workouts = parseWorkouts(documents, cityRegions);
	const activities = await addActivityPlaces(workouts);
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
