import { setTimeout as delay } from "node:timers/promises";
import { parseActivityFeed } from "./activities";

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
		await delay(attempt * 1_000);
	}
}
