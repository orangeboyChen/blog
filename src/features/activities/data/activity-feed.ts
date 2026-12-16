import { createHmac } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { activityDisplayLabel, parseActivityFeed } from "./activities";

const feedTimeoutMs = 120_000;
const maxAttempts = 3;

function validateFeed(body: string, token: string) {
	let data: unknown;
	try {
		data = JSON.parse(body);
	} catch {
		throw new Error("Activity relay returned malformed JSON.");
	}
	if (
		!data ||
		typeof data !== "object" ||
		!("activities" in data) ||
		!Array.isArray(data.activities)
	) {
		throw new Error("Activity relay returned an invalid feed.");
	}

	const feed = parseActivityFeed(data);
	if (feed.activities.length !== data.activities.length) {
		throw new Error("Activity relay returned invalid activity records.");
	}
	return {
		activities: feed.activities.map((activity) => ({
			...activity,
			// Legacy Relay builds still send internal IDs and arbitrary titles.
			// Keep their URLs private while the new feed is being deployed.
			id: /^activity-[0-9a-f]{32}$/.test(activity.id)
				? activity.id
				: `activity-${createHmac("sha256", token)
						.update("blog-legacy-activity-id\0")
						.update(activity.id)
						.digest("hex")
						.slice(0, 32)}`,
			title:
				activity.source === "zepp" &&
				(activity.title === "Workout" || activity.title === "Tennis")
					? activity.title
					: activityDisplayLabel(activity),
		})),
	};
}

export async function fetchActivityFeed(
	endpoint: string | undefined,
	token: string | undefined,
	fetcher: typeof fetch = fetch,
) {
	const readToken = token?.trim();
	if (!endpoint || !readToken) {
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
		const signal = AbortSignal.timeout(feedTimeoutMs);
		const response = await fetcher(url, {
			headers: { Authorization: `Bearer ${readToken}` },
			redirect: "error",
			signal,
		}).catch(() => null);

		if (response?.ok) {
			const body = await response.text().catch(() => undefined);
			if (body !== undefined) return validateFeed(body, readToken);
			if (attempt === maxAttempts) {
				throw new Error(
					signal.aborted
						? "Timed out reading the activity relay response body."
						: "Could not read the activity relay response body.",
				);
			}
		} else if (response) {
			const retryable = response.status === 429 || response.status >= 500;
			if (!retryable || attempt === maxAttempts) {
				throw new Error(`Activity relay returned HTTP ${response.status}.`);
			}
		} else if (attempt === maxAttempts) {
			throw new Error(
				signal.aborted
					? "Timed out waiting for the activity relay response."
					: "Could not reach the activity relay.",
			);
		}
		await delay(attempt * 1_000);
	}
}
