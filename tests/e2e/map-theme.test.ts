import { afterAll, beforeAll, test } from "bun:test";
import assert from "node:assert/strict";
import type { Page, Route } from "playwright";
import { browserSuite } from "./browser";

const { start, close, open, activityDataUrl, withPage } = browserSuite();
beforeAll(start);
afterAll(close);

const light = [226, 241, 234] as const;
const dark = [27, 41, 53] as const;
const selectedRun = [201, 102, 67] as const;
const activityId = "e2e-run";
const darkStyle =
	"https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
const lightStyle = "https://tiles.openfreemap.org/styles/positron";

function paintStyle(route: Route, color: readonly number[]) {
	const hex = `#${color.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
	return route.fulfill({
		json: {
			version: 8,
			sources: {},
			layers: [
				{
					id: "background",
					type: "background",
					paint: { "background-color": hex },
				},
			],
		},
		headers: { "Access-Control-Allow-Origin": "*" },
	});
}

async function prepare(page: Page) {
	await page.addInitScript(() => localStorage.setItem("theme", "light"));
	await page.route(lightStyle, (route) => paintStyle(route, light));
	await page.route(darkStyle, (route) => paintStyle(route, dark));
}

async function selectRunFilter(page: Page) {
	await page
		.getByRole("group", { name: "筛选活动类型" })
		.getByRole("button", { name: "跑步", exact: true })
		.click();
}

async function mapClip(page: Page) {
	const panel = await page.locator(".activity-panel").boundingBox();
	const viewport = page.viewportSize();
	assert(panel && viewport);
	const left = Math.ceil(panel.x + panel.width + 30);
	return {
		x: left,
		y: 150,
		width: viewport.width - left - 65,
		height: viewport.height - 235,
	};
}

async function waitForInk(
	page: Page,
	clip: { x: number; y: number; width: number; height: number },
	target: readonly number[],
	tolerance = 6,
) {
	// A rendered pixel also tells us when the new style and its GeoJSON layers have painted.
	const deadline = performance.now() + 6000;
	while (performance.now() < deadline) {
		const png = await page.screenshot({ clip, scale: "css" });
		const pixel = await page.evaluate(
			async ({ png, target, tolerance }) => {
				const data = await fetch(`data:image/png;base64,${png}`);
				const image = await createImageBitmap(await data.blob());
				const canvas = new OffscreenCanvas(image.width, image.height);
				const context = canvas.getContext("2d");
				if (!context) throw new Error("Could not inspect the map screenshot.");
				context.drawImage(image, 0, 0);
				const pixels = context.getImageData(
					0,
					0,
					image.width,
					image.height,
				).data;
				for (let i = 0; i < pixels.length; i += 4) {
					if (
						target.every(
							(channel, index) =>
								Math.abs(channel - pixels[i + index]) <= tolerance,
						)
					) {
						return {
							x: (i / 4) % image.width,
							y: Math.floor(i / 4 / image.width),
						};
					}
				}
				return null;
			},
			{ png: png.toString("base64"), target, tolerance },
		);
		if (pixel) return { x: clip.x + pixel.x, y: clip.y + pixel.y };
	}
	throw new Error(`The map never painted RGB ${target.join(", ")}.`);
}

async function toggleTheme(page: Page, next: readonly number[]) {
	const response = page.waitForResponse(next === dark ? darkStyle : lightStyle);
	await page.locator("#scheme-switch").click();
	assert((await response).ok());
	await waitForInk(page, await mapClip(page), next);
}

test(
	"Changing light and dark map styles keeps the selected route drawn and its details open",
	() =>
		withPage(
			1440,
			async (page) => {
				await prepare(page);
				await open(page, "/activities/");
				await selectRunFilter(page);
				const row = page.locator(`[data-activity-id="${activityId}"]`);
				await row.click();
				await page.locator(".selected-route-popup").waitFor();
				const clip = await mapClip(page);
				await waitForInk(page, clip, selectedRun);
				for (const color of [dark, light]) {
					await toggleTheme(page, color);
					await waitForInk(page, clip, selectedRun);
					assert.equal(await row.getAttribute("aria-current"), "page");
					assert.equal(
						new URL(page.url()).pathname,
						`/activities/${activityId}/`,
					);
					assert(await page.locator(".selected-route-popup").isVisible());
				}
			},
			{ reduced: true, colorScheme: "light" },
		),
	18_000,
);

test(
	"Clicking an unselected map route after two theme swaps selects it exactly once",
	() =>
		withPage(
			1440,
			async (page) => {
				await prepare(page);
				await open(page, "/activities/");
				await selectRunFilter(page);
				await toggleTheme(page, dark);
				await toggleTheme(page, light);
				const clip = await mapClip(page);
				// The regular run layer uses #cb7454 at .88 opacity over the test basemap.
				const hit = await waitForInk(page, clip, [206, 131, 102], 5);
				await page.mouse.click(hit.x, hit.y);
				await page.locator('.activity-item[aria-current="page"]').waitFor();
				await page.locator(".selected-route-popup").waitFor();
				const id = await page
					.locator('.activity-item[aria-current="page"]')
					.getAttribute("data-activity-id");
				assert(id);
				assert.equal(new URL(page.url()).pathname, `/activities/${id}/`);
			},
			{ reduced: true, colorScheme: "light" },
		),
	18_000,
);

test(
	"A detailed track received while the new map style is loading is drawn after it loads",
	() =>
		withPage(
			1440,
			async (page) => {
				await prepare(page);
				const routeUrl = activityDataUrl(
					`/data/activity-routes/${activityId}.json`,
				);
				const requestedRoute = Promise.withResolvers<void>();
				const requestedStyle = Promise.withResolvers<void>();
				const releaseRoute = Promise.withResolvers<void>();
				const releaseStyle = Promise.withResolvers<void>();
				await page.route(routeUrl, async (route) => {
					const response = await route.fetch();
					requestedRoute.resolve();
					await releaseRoute.promise;
					await route.fulfill({ response });
				});
				await page.route(darkStyle, async (route) => {
					requestedStyle.resolve();
					await releaseStyle.promise;
					await paintStyle(route, dark);
				});
				try {
					await open(page, "/activities/");
					await selectRunFilter(page);
					await page.locator(`[data-activity-id="${activityId}"]`).click();
					await requestedRoute.promise;
					await page.locator("#scheme-switch").click();
					await requestedStyle.promise;
					const response = page.waitForResponse((result) =>
						routeUrl(new URL(result.url())),
					);
					releaseRoute.resolve();
					assert((await response).ok());
					await page.evaluate(
						() =>
							new Promise<void>((resolve) =>
								requestAnimationFrame(() =>
									requestAnimationFrame(() => resolve()),
								),
							),
					);
					assert.equal(
						await page.locator(".activity-endpoint-marker.finish").count(),
						0,
					);
					releaseStyle.resolve();
					await page
						.locator(".activity-endpoint-marker.finish")
						.waitFor({ state: "attached" });
					await waitForInk(page, await mapClip(page), selectedRun);
					assert.equal(
						new URL(page.url()).pathname,
						`/activities/${activityId}/`,
					);
				} finally {
					releaseRoute.resolve();
					releaseStyle.resolve();
				}
			},
			{ reduced: true, colorScheme: "light" },
		),
	18_000,
);
