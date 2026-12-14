import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseActivityFeed } from "../src/features/activities/data/activities.ts";

async function validateFeed(response: Response) {
	const data: unknown = await response.json().catch(() => null);
	if (
		!data ||
		typeof data !== "object" ||
		!("activities" in data) ||
		!Array.isArray(data.activities) ||
		!("updatedAt" in data) ||
		(data.updatedAt !== null &&
			(typeof data.updatedAt !== "string" ||
				!Number.isFinite(Date.parse(data.updatedAt))))
	) {
		throw new Error("Activity relay returned an invalid feed.");
	}

	const feed = parseActivityFeed(data);
	if (feed.activities.length !== data.activities.length) {
		throw new Error("Activity relay returned invalid activity records.");
	}
	return feed;
}

export async function fetchActivityFeed(
	endpoint: string | undefined,
	token: string | undefined,
	fetcher: typeof fetch = fetch,
) {
	if (!endpoint || !token?.trim()) {
		throw new Error(
			"Set ACTIVITY_FEED_URL and ACTIVITY_FEED_TOKEN to sync activities.",
		);
	}

	let url: URL;
	try {
		url = new URL(endpoint);
	} catch {
		throw new Error("ACTIVITY_FEED_URL must be an HTTPS URL.");
	}
	if (url.protocol !== "https:" || url.username || url.password) {
		throw new Error(
			"ACTIVITY_FEED_URL must be an HTTPS URL without embedded credentials.",
		);
	}

	for (let attempt = 1; ; attempt++) {
		const response = await fetcher(url, {
			headers: { Authorization: `Bearer ${token.trim()}` },
			redirect: "error",
			signal: AbortSignal.timeout(30_000),
		}).catch(() => null);

		if (response?.ok) return validateFeed(response);

		const retryable =
			!response || response.status === 429 || response.status >= 500;
		if (!retryable || attempt === 3) {
			throw new Error(
				response
					? `Activity relay returned HTTP ${response.status}.`
					: "Could not reach the activity relay.",
			);
		}
		await Bun.sleep(attempt * 1_000);
	}
}

async function main() {
	const feed = await fetchActivityFeed(
		process.env.ACTIVITY_FEED_URL,
		process.env.ACTIVITY_FEED_TOKEN,
	);
	const output = path.resolve("public/data/activities.json");
	const temporary = `${output}.${crypto.randomUUID()}.tmp`;
	await mkdir(path.dirname(output), { recursive: true });
	try {
		await writeFile(temporary, `${JSON.stringify(feed)}\n`);
		await rename(temporary, output);
	} finally {
		await rm(temporary, { force: true });
	}
	console.log(
		`Prepared ${feed.activities.length} activities for the site build.`,
	);
}

if (import.meta.main) {
	main().catch((error: Error) => {
		console.error(error.message);
		process.exitCode = 1;
	});
}
