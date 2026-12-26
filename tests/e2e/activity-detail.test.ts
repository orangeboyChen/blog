import { afterAll, beforeAll, test } from "bun:test";
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { browserSuite } from "./browser";

const { start, close, open, withPage, url, activityDataUrl } = browserSuite();
beforeAll(start);
afterAll(close);
const mapPainted = (page: Page) =>
	page
		.locator(".activity-map[data-map-painted]")
		.waitFor({ state: "attached" });
const kind = (page: Page, name: string) =>
	page
		.getByRole("group", { name: "筛选活动类型" })
		.getByRole("button", { name, exact: true });

for (const width of [390, 1440]) {
	test(
		`An activity deep link opens its category without first showing All at ${width}px`,
		() =>
			withPage(
				width,
				async (page) => {
					await open(page, "/");
					const first = page
						.locator(".recent-activities .activity-card-row")
						.first();
					const link = await first.getAttribute("href");
					assert(link);
					const id = new URL(link, page.url()).pathname.split("/").at(-2);
					assert(id);
					await page.addInitScript(() => {
						const sample = () => {
							const active = document.querySelector(
								'.activity-switch button[aria-pressed="true"]',
							);
							if (active && getComputedStyle(active).visibility === "visible") {
								const root = document.documentElement;
								const text = active.textContent?.trim() ?? "";
								const shown = (root.dataset.visibleActivityTabs ?? "")
									.split("|")
									.filter(Boolean);
								if (shown.at(-1) !== text)
									root.dataset.visibleActivityTabs = [...shown, text].join("|");
							}
							requestAnimationFrame(sample);
						};
						requestAnimationFrame(sample);
					});
					const routePath = `/data/activity-routes/${encodeURIComponent(id)}.json`;
					const routeResponses: { status: number; pathname: string }[] = [];
					let requestedOverview = false;
					page.on("request", (request) => {
						if (
							activityDataUrl("/data/activity-overview.json")(
								new URL(request.url()),
							)
						)
							requestedOverview = true;
					});
					page.on("response", (response) => {
						const pathname = new URL(response.url()).pathname;
						if (pathname.startsWith("/data/activity-routes/"))
							routeResponses.push({ status: response.status(), pathname });
					});
					await open(page, link);
					await mapPainted(page);
					await page
						.locator(
							width < 600
								? ".activity-endpoint-marker.finish"
								: ".selected-route-popup",
						)
						.waitFor({ state: "attached" });
					assert(
						routeResponses.some(
							({ status, pathname }) =>
								status === 200 && pathname === routePath,
						),
						JSON.stringify(routeResponses),
					);
					await page.waitForFunction(() =>
						Boolean(document.documentElement.dataset.visibleActivityTabs),
					);
					const visibleTabs = await page
						.locator("html")
						.getAttribute("data-visible-activity-tabs");
					assert.match(visibleTabs ?? "", /^(跑步|徒步|步行|骑行)$/);
					if (width < 600) {
						await page.getByRole("region", { name: "活动详情" }).waitFor();
						assert.equal(requestedOverview, false);
						await page.getByRole("button", { name: "返回活动" }).click();
						await page
							.getByRole("region", { name: "活动详情" })
							.waitFor({ state: "hidden" });
						await page.waitForURL((target) =>
							/^\/activities\/type\/[^/]+\/$/.test(target.pathname),
						);
						await page
							.locator('.mobile-sheet-top button[aria-pressed="true"]')
							.filter({ hasText: /^活动$/ })
							.waitFor();
						await page.locator(".activity-card").waitFor();
					}
					assert.equal(
						(await page.request.get(url("/data/activities.json"))).status(),
						404,
					);
				},
				{ reduced: true, slow: true },
			),
		18_000,
	);
}

for (const width of [390, 1440]) {
	test(`All stays selected when opening a run, reloading, and using history at ${width}px`, () =>
		withPage(
			width,
			async (page) => {
				await open(page, "/activities/");
				await mapPainted(page);
				if (width < 600)
					await page
						.getByRole("group", { name: "切换轨迹面板" })
						.getByRole("button", { name: "活动", exact: true })
						.click();
				const run = page.locator('[data-activity-id="e2e-run"]');
				const allActive = kind(page, "全部").and(
					page.locator('[aria-pressed="true"]'),
				);
				await run.click();
				const detailPath = "/activities/e2e-run/?category=all";
				await page.waitForURL(url(detailPath));
				await page.reload();
				await allActive.waitFor();
				const detail =
					width < 600
						? page.getByRole("region", { name: "活动详情" })
						: page.locator(".selected-route-popup");
				await detail.waitFor();

				await page.goBack();
				await page.waitForURL(url("/activities/"));
				await allActive.waitFor();
				await detail.waitFor({ state: "hidden" });

				await page.goForward();
				await page.waitForURL(url(detailPath));
				await allActive.waitFor();
				await detail.waitFor();
				if (width < 600) {
					await detail.getByRole("button", { name: "返回活动" }).click();
					const returnURL = url("/activities/");
					await page.waitForURL(returnURL);
					await allActive.waitFor();
					await page
						.getByRole("group", { name: "筛选年份" })
						.getByRole("button", { name: "2026", exact: true })
						.click();
					assert.equal(page.url(), returnURL);
					await page.reload();
					await page
						.getByRole("group", { name: "切换轨迹面板" })
						.getByRole("button", { name: "活动", exact: true, pressed: true })
						.waitFor();
				}
			},
			{ reduced: true },
		));
}

test("Desktop selection works while the basemap style is pending", () =>
	withPage(1440, async (page) => {
		const release = Promise.withResolvers<void>();
		await page.route("**/styles/positron", async (route) => {
			await release.promise;
			await route.fallback();
		});
		try {
			await Promise.all([
				page.waitForRequest(url("/data/china-provinces.geojson")),
				open(page, "/activities/"),
			]);
			await page.locator('[data-activity-id="e2e-run"]').click();
			await page.locator(".activity-progress-marker").waitFor();
			assert.equal(await page.locator("[data-map-painted]").count(), 0);
			release.resolve();
			await mapPainted(page);
			await page.locator(".activity-endpoint-marker.finish").waitFor();
			assert.equal(await page.locator(".activity-selected-route").count(), 1);
		} finally {
			release.resolve();
		}
	}));

test("Desktop playback starts before GPS arrives and keeps its progress on refinement", () =>
	withPage(1440, async (page) => {
		const release = Promise.withResolvers<void>();
		const target = activityDataUrl("/data/activity-routes/e2e-run.json");
		await page.route(target, async (route) => {
			await release.promise;
			await route.fulfill({
				json: Array.from({ length: 101 }, (_, index) => {
					const value = 0.01 + index * 0.0002;
					return [value, value];
				}),
			});
		});
		try {
			await open(page, "/activities/");
			await mapPainted(page);
			await page.locator('[data-activity-id="e2e-run"]').click();
			const overlay = page.locator(".activity-selected-route");
			// The initial overview is below the zoom threshold for these markers.
			const kilometer = overlay.locator('[aria-label="第 1 公里"]');
			await kilometer.waitFor({ timeout: 2500 });
			await overlay.locator(".activity-progress-marker").waitFor();
			assert.equal(
				await page.locator(".activity-endpoint-marker.finish").count(),
				0,
			);
			release.resolve();
			await page.waitForFunction(() => {
				const leg = document.querySelector<SVGPolylineElement>(
					".activity-selected-route polyline",
				);
				return leg && leg.points.length > 10;
			});
			assert(await kilometer.isVisible());
			assert.equal(await overlay.count(), 1);
			await page.locator(".activity-endpoint-marker.finish").waitFor();
			assert.equal(await page.locator(".activity-endpoint-marker").count(), 2);
		} finally {
			release.resolve();
		}
	}));

test("Kilometer markers stay above overlapping route strokes", () =>
	withPage(1440, async (page) => {
		await page.route(
			activityDataUrl("/data/activity-routes/e2e-run.json"),
			(route) =>
				route.fulfill({
					json: [
						[0.01, 0.01],
						[0.03, 0.01],
						[0.01, 0.01],
						[0.03, 0.02],
					],
				}),
		);
		await open(page, "/activities/type/run/");
		await mapPainted(page);
		await page.locator('[data-activity-id="e2e-run"]').click();

		const overlay = page.locator(".activity-selected-route");
		await overlay.locator(".activity-progress-marker").waitFor();
		await overlay.locator('[aria-label="第 1 公里"]').waitFor();
		const headBehindMarker = await overlay.evaluate((svg) => {
			const head = svg.querySelector(".activity-progress-marker");
			const marker = svg.querySelector(".activity-km-marker");
			return Boolean(
				head &&
					marker &&
					head.compareDocumentPosition(marker) &
						Node.DOCUMENT_POSITION_FOLLOWING,
			);
		});
		await page.locator(".activity-endpoint-marker.finish").waitFor();

		assert.equal(await overlay.locator(".activity-progress-marker").count(), 0);
		assert.equal(await overlay.locator(".activity-km-marker").count(), 5);
		assert.equal(
			await overlay.evaluate((svg) => getComputedStyle(svg).pointerEvents),
			"none",
		);
		const coverage = () =>
			overlay.evaluate((element) => {
				const svg = element as SVGSVGElement;
				svg.style.pointerEvents = "auto";
				try {
					return [1, 2].map((kilometer) => {
						const marker = svg.querySelector(
							`[aria-label="第 ${kilometer} 公里"]`,
						);
						const circle = marker
							?.querySelector("circle")
							?.getBoundingClientRect();
						if (!marker || !circle) return null;
						const hits = document.elementsFromPoint(
							circle.x + circle.width / 2,
							circle.y + circle.height / 2,
						);
						const top = hits.find(
							(hit) =>
								hit.matches(".activity-km-marker *") ||
								hit.matches(".activity-selected-route polyline"),
						);
						return top?.closest(".activity-km-marker") === marker;
					});
				} finally {
					svg.style.removeProperty("pointer-events");
				}
			});
		assert.deepEqual(await coverage(), [true, true]);
		assert.equal(headBehindMarker, true);
		const oldPosition = await overlay
			.locator('[aria-label="第 1 公里"]')
			.getAttribute("transform");
		// Keep both markers in view and sample the completed camera change.
		await page.emulateMedia({ reducedMotion: "reduce" });
		await page.locator(".maplibregl-ctrl-zoom-out").click();
		await page.waitForFunction((position) => {
			const marker = document.querySelector('[aria-label="第 1 公里"]');
			return marker && marker.getAttribute("transform") !== position;
		}, oldPosition);
		assert.deepEqual(await coverage(), [true, true]);
	}));

test("A link to a workout without GPS preserves the All category", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/");
			await page
				.getByRole("group", { name: "切换轨迹面板" })
				.getByRole("button", { name: "活动", exact: true })
				.click();
			await page.getByRole("button", { name: /2026-01-06，/ }).click();
			const workout = page.locator(".activity-items a").first();
			assert.equal(
				await workout.getAttribute("href"),
				"/activities/e2e-swim-2026/?category=all",
			);
			await workout.click();
			await page.waitForURL(url("/activities/e2e-swim-2026/?category=all"));
			const detail = page.getByRole("region", { name: "活动详情" });
			const heading = detail.getByRole("heading", {
				name: "游泳",
				exact: true,
			});
			await heading.waitFor();
			assert.deepEqual(
				await detail.locator(".detail-stats small").allTextContents(),
				["时长"],
			);
			assert.equal(
				await detail.locator(".detail-stats strong").textContent(),
				"30 分钟",
			);
			await page.reload();
			assert.equal(
				await kind(page, "全部").getAttribute("aria-pressed"),
				"true",
			);
			await heading.waitFor();
		},
		{ reduced: true },
	));

for (const width of [390, 1440]) {
	test(`Swimming shows pace per 100 metres at ${width}px`, () =>
		withPage(
			width,
			async (page) => {
				await open(page, "/activities/e2e-swim-2012/");
				const detail = page.getByRole("region", { name: "活动详情" });
				await detail.getByText("2'00'' / 100 米", { exact: true }).waitFor();
			},
			{ reduced: true },
		));
}

test("Desktop workout links open details without replacing the activity list", () =>
	withPage(1440, async (page) => {
		await open(page, "/activities/type/other/");
		await mapPainted(page);
		const list = page.locator(".activity-items");
		const originalList = await list.elementHandle();
		const rows = list.locator(".activity-item");
		const count = await rows.count();
		assert(count > 1);
		const workout = rows.first();
		const href = await workout.getAttribute("href");
		assert(href);
		await page.evaluate(() => {
			window.swup.hooks.on("visit:start", () => {
				document.documentElement.dataset.testWorkoutNavigation = "true";
			});
		});

		await workout.click();
		await page.waitForURL(url(href));
		await page.locator(".workout-popup").waitFor();
		assert.equal(await workout.getAttribute("aria-current"), "page");
		assert.equal(await rows.count(), count);
		assert(await originalList.evaluate((element) => element.isConnected));
		assert.equal(
			await page.locator("html").getAttribute("data-test-workout-navigation"),
			null,
		);
	}));

async function zoomMapToLimit(page: Page) {
	const zoomIn = page.locator(".activity-map .maplibregl-ctrl-zoom-in");
	for (let step = 0; step < 16 && (await zoomIn.isEnabled()); step++)
		await zoomIn.click();
	assert(await zoomIn.isDisabled());
	return zoomIn;
}

test("Opening and closing a GPS-free workout keeps the mobile map at its zoom", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/type/other/");
			await mapPainted(page);
			const canvas = await page
				.locator(".activity-map .maplibregl-canvas")
				.elementHandle();
			const zoomIn = await zoomMapToLimit(page);
			const workout = page.locator(".activity-items a").first();
			await workout.click();
			const detail = page.getByRole("region", { name: "活动详情" });
			await detail.waitFor();
			assert(await canvas.evaluate((element) => element.isConnected));
			assert(await zoomIn.isDisabled());

			await detail.getByRole("button", { name: "返回活动" }).click();
			await page.waitForURL(url("/activities/type/other/"));
			await detail.waitFor({ state: "hidden" });
			assert(await canvas.evaluate((element) => element.isConnected));
			assert(await zoomIn.isDisabled());
		},
		{ reduced: true },
	));

test("Loading overview data behind a GPS-free workout keeps the desktop zoom", () =>
	withPage(
		1440,
		async (page) => {
			const releaseOverview = Promise.withResolvers<void>();
			await page.route(
				activityDataUrl("/data/activity-overview.json"),
				async (route) => {
					await releaseOverview.promise;
					await route.continue();
				},
			);
			const overview = page.locator(".activity-card .heatmap-section");
			try {
				await open(page, "/activities/e2e-swim-2026/?category=all");
				await mapPainted(page);
				await page.locator(".workout-popup").waitFor();
				await overview.waitFor();
				const zoomIn = await zoomMapToLimit(page);
				const loaded = page.waitForResponse((response) =>
					activityDataUrl("/data/activity-overview.json")(
						new URL(response.url()),
					),
				);
				releaseOverview.resolve();
				await (await loaded).finished();
				await page.evaluate(
					() => new Promise((resolve) => requestAnimationFrame(resolve)),
				);
				assert(await zoomIn.isDisabled());
			} finally {
				releaseOverview.resolve();
			}
		},
		{ reduced: true },
	));

test("The desktop detail keeps the same cards and rows from static HTML through overview loading", () =>
	withPage(
		1440,
		async (page) => {
			const releaseOverview = Promise.withResolvers<void>();
			await page.route(
				activityDataUrl("/data/activity-overview.json"),
				async (route) => {
					await releaseOverview.promise;
					await route.continue();
				},
			);
			try {
				const response = await page.request.get(url("/activities/e2e-run/"));
				assert(response.ok());
				const rendered = await page.evaluate(
					(html) => {
						const doc = new DOMParser().parseFromString(html, "text/html");
						return {
							rows: Array.from(
								doc.querySelectorAll(".activity-items [data-activity-id]"),
								(row) => row.getAttribute("data-activity-id"),
							),
							links: Array.from(
								doc.querySelectorAll(".activity-items a[href]"),
								(row) => row.getAttribute("href"),
							),
							heatmap: !!doc.querySelector(".activity-card .heatmap-section"),
							goals: !!doc.querySelector(".goal-content .goal-card"),
						};
					},
					await response.text(),
				);
				assert.equal(rendered.rows.length, 6);
				assert(rendered.rows.includes("e2e-run-4"));
				assert(rendered.links.includes("/activities/e2e-run-4/"));
				assert(rendered.heatmap && rendered.goals);

				await open(page, "/activities/e2e-run/");
				await page.locator(".activity-card .heatmap-section").waitFor();
				const card = await page
					.locator(".activity-panel > .activity-card")
					.elementHandle();
				const list = await page.locator(".activity-items").elementHandle();
				const goals = await page
					.locator(".activity-panel > .goal-content")
					.elementHandle();
				const row = await page
					.locator('[data-activity-id="e2e-run"]')
					.elementHandle();
				assert(card && list && goals && row);
				assert.equal(
					await page.locator(".activity-items [data-activity-id]").count(),
					6,
				);
				await page.locator(".selected-route-popup").waitFor();
				assert.equal(
					await kind(page, "跑步").getAttribute("aria-pressed"),
					"true",
				);
				const loaded = page.waitForResponse((response) =>
					activityDataUrl("/data/activity-overview.json")(
						new URL(response.url()),
					),
				);
				releaseOverview.resolve();
				await (await loaded).finished();
				await page.evaluate(
					() => new Promise((resolve) => requestAnimationFrame(resolve)),
				);
				assert(
					await card.evaluate(
						(node) =>
							node ===
							document.querySelector(".activity-panel > .activity-card"),
					),
				);
				assert(
					await goals.evaluate(
						(node) =>
							node ===
							document.querySelector(".activity-panel > .goal-content"),
					),
				);
				assert(
					await list.evaluate(
						(node) => node === document.querySelector(".activity-items"),
					),
				);
				assert(
					await row.evaluate(
						(node) =>
							node === document.querySelector('[data-activity-id="e2e-run"]'),
					),
				);
			} finally {
				releaseOverview.resolve();
			}
		},
		{ reduced: true },
	));

test("A desktop deep link keeps the selected activity when retrying its overview", () =>
	withPage(
		1440,
		async (page) => {
			let overviewAvailable = false;
			await page.route(
				activityDataUrl("/data/activity-overview.json"),
				async (route) => {
					if (overviewAvailable) await route.continue();
					else await route.fulfill({ status: 503 });
				},
			);
			await open(page, "/activities/e2e-run/");
			const popup = page.locator(".selected-route-popup");
			await popup.waitFor();
			const error = page.getByText("完整活动轨迹加载失败。");
			await error.waitFor();
			await page
				.locator('.activity-items [data-activity-id="e2e-run-4"]')
				.waitFor();
			overviewAvailable = true;
			await page.getByRole("button", { name: "重试" }).click();
			await error.waitFor({ state: "hidden" });
			assert(await popup.isVisible());
		},
		{ reduced: true },
	));

test("A visible detail thumbnail draws the complete track while the overview is pending", () =>
	withPage(
		1440,
		async (page) => {
			const fullRoute = Array.from({ length: 97 }, (_, index) => [
				0.42 + 0.006 * Math.cos((index * Math.PI) / 12),
				0.42 + 0.006 * Math.sin((index * Math.PI) / 12),
			]);
			const releaseOverview = Promise.withResolvers<void>();
			await page.route(
				activityDataUrl("/data/activity-overview.json"),
				async (route) => {
					await releaseOverview.promise;
					await route.continue();
				},
			);
			await page.route(
				activityDataUrl("/data/activity-routes/e2e-run-4.json"),
				(route) => route.fulfill({ json: fullRoute }),
			);
			await page.addInitScript((expected) => {
				const postMessage = Worker.prototype.postMessage;
				Worker.prototype.postMessage = function (...args) {
					const data = args[0]?.data;
					if (
						data?.source === "thumbnail-route" &&
						JSON.stringify(data.data?.geometry?.coordinates) === expected
					) {
						document.documentElement.dataset.exactThumbnail = String(
							data.geojsonVtOptions.tolerance,
						);
					}
					return Reflect.apply(postMessage, this, args);
				};
			}, JSON.stringify(fullRoute));
			try {
				const html = await page.request.get(url("/activities/e2e-run/"));
				assert.match(
					await html.text(),
					/src="\/data\/activity-thumbnails\/e2e-run-4\.png\?v=[0-9a-f]{16}"/,
				);
				await open(page, "/activities/e2e-run/");
				await page.waitForFunction(
					() => document.documentElement.dataset.exactThumbnail === "0",
				);
			} finally {
				releaseOverview.resolve();
			}
		},
		{ reduced: true },
	));

test("Reloading a mobile detail preloads the map without showing a fixed track", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/e2e-run/?category=all");
			await mapPainted(page);
			const releaseMap = Promise.withResolvers<void>();
			const releaseLogo = Promise.withResolvers<void>();
			const releaseRoute = Promise.withResolvers<void>();
			await page.addInitScript(() => {
				const postMessage = Worker.prototype.postMessage;
				Worker.prototype.postMessage = function (...args) {
					const data = args[0]?.data;
					if (data?.source === "activities" && data.data?.features?.length) {
						document.documentElement.dataset.overviewLinePainted = "true";
					}
					return Reflect.apply(postMessage, this, args);
				};
			});
			await page.route(/\/_astro\/ActivityMap\.[^/]+\.js$/, async (route) => {
				await releaseMap.promise;
				await route.continue();
			});
			await page.route(url("/favicon/orangeboy.svg"), async (route) => {
				await releaseLogo.promise;
				await route.continue();
			});
			const style = page.waitForRequest(
				"https://tiles.openfreemap.org/styles/positron",
			);
			const tileMetadata = page.waitForRequest(
				"https://tiles.openfreemap.org/planet",
			);
			const routeUrl = activityDataUrl("/data/activity-routes/e2e-run.json");
			await page.route(routeUrl, async (route) => {
				await releaseRoute.promise;
				await route.continue();
			});
			const geometry = page.waitForRequest((request) =>
				routeUrl(new URL(request.url())),
			);
			try {
				await page.reload({ waitUntil: "commit" });
				await Promise.all([style, tileMetadata, geometry]);
				await page.locator(".activity-stage").waitFor({ state: "attached" });
				assert.equal(await page.locator(".activity-stage polyline").count(), 0);
				assert.equal(await page.locator(".activity-route-preview").count(), 0);
				assert.equal(await page.locator(".maplibregl-canvas").count(), 0);
				releaseMap.resolve();
				await mapPainted(page);
				assert.equal(await page.locator(".activity-selected-route").count(), 0);
				assert.equal(
					await page
						.locator(".activity-toolbar .site-logo img")
						.evaluate((logo: HTMLImageElement) => logo.complete),
					false,
				);
				releaseRoute.resolve();
				await page.locator(".activity-endpoint-marker.finish").waitFor();
				assert.equal(await page.locator(".activity-selected-route").count(), 1);
				assert.equal(
					await page.locator("html").getAttribute("data-overview-line-painted"),
					null,
				);
				assert.equal(
					await kind(page, "全部").getAttribute("aria-pressed"),
					"true",
				);
			} finally {
				releaseMap.resolve();
				releaseLogo.resolve();
				releaseRoute.resolve();
			}
		},
		{ colorScheme: "light", reduced: true },
	));

test("The basemap reuses versioned tiles on reload and fetches a new tile version", () =>
	withPage(
		390,
		async (page) => {
			const light = "https://tiles.openfreemap.org/planet/fixture-a/13/1/2.pbf";
			const dark =
				"https://tiles.basemaps.cartocdn.com/v/fixture-a/vectortiles/carto.streets/v2/13/1/2.mvt";
			const next = light.replace("fixture-a", "fixture-b");
			const requests: string[] = [];
			await page.context().route(
				(target) => [light, dark, next].includes(target.href),
				(route) => {
					const uri = route.request().url();
					requests.push(uri);
					return route.fulfill({
						body: uri,
						headers: {
							"Access-Control-Allow-Origin": "*",
							"Cache-Control": "public, max-age=3600",
						},
					});
				},
			);
			const waitForCache = () =>
				page.waitForFunction(() =>
					navigator.serviceWorker.controller?.scriptURL.endsWith(
						"/activity-basemap-cache.js",
					),
				);
			const loadTile = (uri: string) =>
				page.evaluate(async (tile) => {
					const response = await fetch(tile);
					if (!response.ok) throw new Error(`Tile status ${response.status}`);
					return response.text();
				}, uri);
			await open(page, "/activities/e2e-run/");
			await waitForCache();
			assert.equal(await loadTile(light), light);
			assert.equal(await loadTile(dark), dark);
			await page.waitForFunction(
				async ([lightTile, darkTile]) =>
					Boolean(await caches.match(lightTile)) &&
					Boolean(await caches.match(darkTile)),
				[light, dark],
			);
			await page.reload({ waitUntil: "domcontentloaded" });
			await waitForCache();
			assert.equal(await loadTile(light), light);
			assert.equal(await loadTile(dark), dark);
			assert.equal(await loadTile(next), next);
			assert.deepEqual(requests, [light, dark, next]);
		},
		{ basemapCache: true, reduced: true },
	));

test("Revisiting an activity through Swup revalidates its HTML", () =>
	withPage(
		390,
		async (page) => {
			const path = "/activities/e2e-run/";
			await page.addInitScript((activityPath) => {
				const fetchPage = window.fetch;
				window.fetch = (input, options) => {
					if (
						typeof input === "string" &&
						new URL(input, location.href).pathname === activityPath
					) {
						const root = document.documentElement;
						const modes = root.dataset.activityCacheModes ?? "";
						root.dataset.activityCacheModes =
							`${modes} ${options?.cache ?? "default"}`.trim();
					}
					return fetchPage(input, options);
				};
			}, path);
			await open(page, "/about/");
			const visit = (destination: string) =>
				page.evaluate((target) => {
					const swup = window.swup;
					if (!swup) throw new Error("Swup is unavailable");
					return new Promise<void>((resolve) => {
						swup.hooks.once("visit:end", () => resolve());
						void swup.navigate(target);
					});
				}, destination);
			await visit(path);
			await page.getByRole("region", { name: "活动详情" }).waitFor();
			await visit("/about/");
			await visit(path);
			await page.getByRole("region", { name: "活动详情" }).waitFor();
			assert.equal(
				await page.locator("html").getAttribute("data-activity-cache-modes"),
				"no-cache no-cache",
			);
		},
		{ reduced: true },
	));

test("An unknown activity link falls back to the All tab", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/?activity=missing-e2e-activity");
			assert.equal(
				await kind(page, "全部").getAttribute("aria-pressed"),
				"true",
			);
			assert.equal(
				await page.getByRole("region", { name: "活动详情" }).count(),
				0,
			);
		},
		{ reduced: true },
	));

test(
	"Desktop heatmap opens a single GPS activity directly",
	() =>
		withPage(
			1440,
			async (page) => {
				await open(page, "/activities/");
				await mapPainted(page);
				await kind(page, "跑步").click();
				const day = page.getByRole("button", { name: "2026-01-02，1 次活动" });
				const label = await day.getAttribute("aria-label");
				assert(label);
				await day.click();
				await page.waitForFunction(() =>
					/^\/activities\/[^/]+\/$/.test(location.pathname),
				);
				await page.locator(".selected-route-popup").waitFor();
				assert.equal(
					await page.locator(".activity-items .activity-item").count(),
					1,
				);
				assert.equal(
					await page
						.locator('.activity-items .activity-item[aria-current="page"]')
						.count(),
					1,
				);

				const detailURL = page.url();
				await page.reload();
				assert.equal(page.url(), detailURL);
				await page.locator(".selected-route-popup").waitFor();
				await page
					.locator(".activity-panel.standalone")
					.waitFor({ state: "visible" });
				await page
					.locator(".activity-card")
					.getByRole("heading", { name: "活动热力图" })
					.waitFor();
				await page
					.locator(".goal-content")
					.getByText("跑量", { exact: true })
					.waitFor();
				await page
					.locator(".goal-content")
					.getByText("数据", { exact: true })
					.waitFor();
				await page.waitForFunction(
					() =>
						document.querySelectorAll(".activity-items .activity-item")
							.length === 4,
				);
				assert.equal(
					await page
						.locator('.activity-items .activity-item[aria-current="page"]')
						.count(),
					1,
				);
				await kind(page, "跑步").click();
				await page.waitForURL(url("/activities/type/run/"));
			},
			{ reduced: true },
		),
	16_000,
);

test("Desktop heatmap keeps the list for days with several activities", () =>
	withPage(
		1440,
		async (page) => {
			await open(page, "/activities/");
			await kind(page, "跑步").click();
			const day = page
				.getByRole("button", { name: /，(?:[2-9]|[1-9]\d+) 次活动$/ })
				.first();
			const count = Number(
				(await day.getAttribute("aria-label"))?.match(/，(\d+) 次/)?.[1],
			);
			assert(count >= 2);
			await day.click();
			assert.equal(new URL(page.url()).pathname, "/activities/type/run/");
			assert.equal(
				await page.locator(".activity-items .activity-item").count(),
				count,
			);
			assert.equal(
				await page
					.locator('.activity-items .activity-item[aria-current="page"]')
					.count(),
				0,
			);
		},
		{ reduced: true },
	));

test("Switching two single-route heatmap days moves the camera only once", () =>
	withPage(
		1440,
		async (page) => {
			await open(page, "/activities/type/run/");
			await mapPainted(page);
			await page.getByRole("button", { name: "2026-01-02，1 次活动" }).click();
			await page.waitForURL(url("/activities/e2e-run-2/"));
			await page.locator(".selected-route-popup").waitFor();
			await page.evaluate(async () => {
				const library = performance
					.getEntriesByType("resource")
					.find(({ name }) => /\/_astro\/maplibre-gl\.[^/]+\.js$/.test(name));
				if (!library) throw new Error("MapLibre module is unavailable");
				const map = Object.values(await import(library.name)).find(
					(value) =>
						typeof value === "function" &&
						typeof value.prototype?.fitBounds === "function",
				);
				if (!map) throw new Error("MapLibre camera is unavailable");
				const fitBounds = map.prototype.fitBounds;
				document.documentElement.dataset.routeFits = "";
				map.prototype.fitBounds = function (
					...args: [unknown, { linear?: boolean }?]
				) {
					if (this.getContainer().classList.contains("activity-map")) {
						const kind = args[1]?.linear ? "direct" : "overview";
						document.documentElement.dataset.routeFits += `${kind} `;
					}
					return Reflect.apply(fitBounds, this, args);
				};
			});
			await page.getByRole("button", { name: "2026-01-04，1 次活动" }).click();
			await page.waitForURL(url("/activities/e2e-run-4/"));
			await page.locator(".selected-route-popup").waitFor();
			assert.equal(
				await page.locator("html").getAttribute("data-route-fits"),
				"direct ",
			);
		},
		{ reduced: true },
	));

test("A desktop heatmap selection keeps a single GPS-free activity in the list", () =>
	withPage(
		1440,
		async (page) => {
			await open(page, "/activities/");
			await page.getByRole("button", { name: /2026-01-06，1 次活动$/ }).click();
			await page.waitForURL(url("/activities/e2e-swim-2026/?category=all"));

			const popup = page.locator(".workout-popup");
			await popup.getByText("游泳", { exact: true }).waitFor();
			const stats = popup.locator(".popup-detail-stats");
			assert.deepEqual(await stats.locator("dt").allTextContents(), ["时长"]);
			assert.equal(await stats.locator("dd").textContent(), "30 分钟");
			const rows = page.locator(".activity-items .activity-item:visible");
			assert.equal(await rows.count(), 1);
			const swim = rows.and(page.locator('[data-activity-id="e2e-swim-2026"]'));
			assert.equal(await swim.getAttribute("aria-current"), "page");
			const panel = await page.locator(".activity-panel").boundingBox();
			const detail = await popup.boundingBox();
			assert(panel && detail && detail.x >= panel.x + panel.width);
			assert.equal(
				await page.getByRole("button", { name: "返回活动" }).count(),
				0,
			);
			assert.equal(await page.locator(".activity-endpoint-marker").count(), 0);

			await mapPainted(page);
			await page.mouse.click(1050, 480);
			await popup.waitFor({ state: "hidden" });
			assert.equal(await swim.getAttribute("aria-current"), "page");
			assert.equal(page.url(), url("/activities/e2e-swim-2026/?category=all"));
			await page.mouse.click(1050, 480);
			await popup.waitFor();

			await page.reload();
			await popup.waitFor();
			await swim.waitFor();
			assert.equal(await swim.getAttribute("aria-current"), "page");
			assert.equal(
				await kind(page, "全部").getAttribute("aria-pressed"),
				"true",
			);

			await swim.click();
			await page.waitForURL(url("/activities/"));
			await popup.waitFor({ state: "hidden" });
		},
		{ reduced: true },
	));

test("The mobile activity return arrow is present in the initial HTML", () =>
	withPage(1440, async (page) => {
		const response = await page.request.get(url("/activities/e2e-ride/"));
		assert(response.ok());
		const arrows = await page.evaluate(
			(html) => {
				const initial = new DOMParser().parseFromString(html, "text/html");
				return Array.from(initial.querySelectorAll(".activity-card-action"))
					.filter(
						(action) =>
							action.textContent?.trim() === "返回活动" &&
							action.querySelector('svg[aria-hidden="true"] > path'),
					)
					.map((action) => action.localName)
					.sort();
			},
			await response.text(),
		);
		assert.deepEqual(arrows, ["button"]);
	}));

test("Hiking records keep their all-time values while the activity year changes", () =>
	withPage(
		1440,
		async (page) => {
			await open(page, "/activities/type/hike/");
			const records = page.getByRole("region", { name: "徒步数据" });
			const distance = records.getByRole("button", {
				name: /最远距离.*6\.0 公里/,
			});
			await distance.waitFor();
			await page
				.getByRole("group", { name: "筛选年份" })
				.getByRole("button", { name: "2025", exact: true })
				.click();
			await distance.waitFor();
			await records
				.getByRole("button", { name: /最多累计爬升.*345 米/ })
				.waitFor();
			assert.equal(
				await page
					.locator(".activity-item[data-activity-id='e2e-hike']")
					.count(),
				0,
			);

			await distance.click();
			await page.waitForURL(url("/activities/e2e-hike/"));
			const stats = page.locator(".selected-route-popup .popup-detail-stats");
			await stats.getByText("6.0 公里", { exact: true }).waitFor();
			await stats.getByText("80 分钟", { exact: true }).waitFor();
			assert.equal(
				await page
					.getByRole("group", { name: "筛选年份" })
					.getByRole("button", { name: "全部", exact: true })
					.getAttribute("aria-pressed"),
				"true",
			);
		},
		{ reduced: true },
	));

for (const [colorScheme, expected] of [
	["light", "rgb(39, 122, 97)"],
	["dark", "rgb(135, 200, 171)"],
] as const) {
	test(`The longest cycling distance uses the cycling accent in ${colorScheme} mode`, () =>
		withPage(
			1440,
			async (page) => {
				await open(page, "/activities/type/ride/");
				const link = page
					.getByRole("region", { name: "骑行数据" })
					.getByRole("button", { name: /查看最长骑行/ });
				await link.waitFor();
				const color = (element: Element) => getComputedStyle(element).color;
				assert.equal(await link.evaluate(color), expected);
				await link.hover();
				assert.equal(await link.evaluate(color), expected);
			},
			{ colorScheme, reduced: true },
		));
}

test("Mobile cycling data shows the longest ride", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/type/ride/");
			await page
				.getByRole("group", { name: "筛选年份" })
				.getByRole("button", { name: "2025", exact: true })
				.click();
			await page.getByRole("button", { name: "数据", exact: true }).click();
			const records = page.getByRole("region", { name: "骑行数据" });
			await records.getByText("最长骑行距离").waitFor();
			await records
				.getByRole("button", { name: /最长骑行.*1\.5 公里/ })
				.click();
			await page.waitForURL(url("/activities/e2e-ride/"));
			await page.getByRole("region", { name: "活动详情" }).waitFor();
		},
		{ reduced: true },
	));

for (const width of [390, 1440]) {
	test(`All and scrollable year buttons share the same vertical position at ${width}px`, () =>
		withPage(width, async (page) => {
			await open(page, "/activities/type/other/");
			const years = page.getByRole("group", { name: "筛选年份" });
			const all = await years
				.getByRole("button", { name: "全部", exact: true })
				.boundingBox();
			const year = await years
				.getByRole("button", { name: "2026", exact: true })
				.boundingBox();
			assert(all && year);
			assert(Math.abs(all.y - year.y) < 0.5);
			assert(Math.abs(all.height - year.height) < 0.5);
			assert(year.x > all.x + all.width);
		}));
}

test("Running goals are 30 km per week and 120 km per month", () =>
	withPage(1440, async (page) => {
		await open(page, "/activities/type/run/");
		const goals = page.getByRole("region", { name: "跑量" });
		assert.equal(
			await goals
				.getByRole("progressbar", { name: "本周跑量目标" })
				.getAttribute("aria-valuemax"),
			"30",
		);
		assert.equal(
			await goals
				.getByRole("progressbar", { name: "本月跑量目标" })
				.getAttribute("aria-valuemax"),
			"120",
		);
	}));

test("Desktop hiking data opens the route and shows its accumulated ascent", () =>
	withPage(
		1440,
		async (page) => {
			await open(page, "/activities/type/hike/");
			const records = page.getByRole("region", { name: "徒步数据" });
			await records
				.getByRole("button", { name: /最远距离.*6\.0 公里/ })
				.waitFor();
			await records
				.getByRole("button", { name: /最多累计爬升.*345 米/ })
				.click();
			const popup = page.locator(".selected-route-popup");
			const stats = popup.locator(".popup-detail-stats");
			await stats.getByText("345 米", { exact: true }).waitFor();
			assert.deepEqual(await stats.locator("dt").allTextContents(), [
				"距离",
				"时长",
				"配速",
				"累计爬升",
			]);
			const footer = popup.locator(".popup-activity-metadata");
			for (const metric of ["18°C", "70%", "AQI 42"]) {
				await footer.getByText(metric, { exact: true }).waitFor();
			}
			await page.reload();
			await stats.getByText("345 米", { exact: true }).waitFor();
			await footer.getByText("AQI 42", { exact: true }).waitFor();
			await page
				.locator(".activity-panel.standalone")
				.waitFor({ state: "visible" });
		},
		{ reduced: true },
	));

test("Mobile hiking data and detail show accumulated ascent", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/type/hike/");
			const tabs = page.getByRole("group", { name: "切换轨迹面板" });
			assert.equal(await tabs.getByRole("button").first().innerText(), "活动");
			await page.getByRole("button", { name: "数据", exact: true }).click();
			const records = page.getByRole("region", { name: "徒步数据" });
			await records.getByRole("button", { name: /最多累计爬升/ }).click();
			const detail = page.getByRole("region", { name: "活动详情" });
			await detail.getByText("累计爬升", { exact: true }).waitFor();
			await detail.getByText("345 米", { exact: true }).waitFor();
			await detail.getByText("AQI 42").waitFor();
			assert.equal(await detail.locator(".activity-weather svg").count(), 2);
		},
		{ reduced: true },
	));

test("Clicking a selected map finishes route playback, then toggles the AQI popup", () =>
	withPage(1440, async (page) => {
		const routeResponse = Promise.withResolvers<void>();
		await page.route(
			activityDataUrl("/data/activity-routes/e2e-hike.json"),
			async (route) => {
				await routeResponse.promise;
				await route.continue();
			},
		);
		await open(page, "/activities/e2e-hike/");
		await mapPainted(page);
		routeResponse.resolve();
		const end = page.locator(".activity-endpoint-marker.finish");
		const popup = page.locator(".selected-route-popup");
		await page
			.locator(".activity-endpoint-marker.start")
			.waitFor({ state: "attached" });
		assert.equal(await end.count(), 0);
		assert.equal(await popup.count(), 0);

		await page.mouse.click(1050, 480);
		await end.waitFor({ state: "attached", timeout: 1000 });
		const aqi = popup.getByText("AQI 42", { exact: true });
		await aqi.waitFor({ state: "visible", timeout: 1000 });
		assert.equal(await aqi.locator("svg").count(), 0);

		await page.mouse.click(1050, 480);
		await popup.waitFor({ state: "hidden" });
		assert.equal(await end.count(), 1);
		assert.match(page.url(), /\/activities\/e2e-hike\/$/);

		await page.mouse.click(1050, 480);
		await aqi.waitFor({ state: "visible", timeout: 1000 });
	}));

test("The activity map paints before route playback finishes", () =>
	withPage(390, async (page) => {
		await open(page, "/activities/e2e-run/?category=all");
		await mapPainted(page);
		await page
			.locator(".activity-progress-marker")
			.waitFor({ state: "attached" });
		assert.equal(
			await page.locator(".activity-endpoint-marker.finish").count(),
			0,
		);
		await page
			.locator(".activity-endpoint-marker.finish")
			.waitFor({ state: "attached" });
	}));

for (const width of [390, 1440]) {
	test(`Clicking the selected route closes its details in place at ${width}px`, () =>
		withPage(
			width,
			async (page) => {
				const detailRoute = [
					[0.61, 0.61],
					[0.615, 0.62],
					[0.62, 0.63],
					[0.625, 0.635],
					[0.63, 0.64],
				];
				await page.route(
					activityDataUrl("/data/activity-routes/e2e-hike.json"),
					(route) => route.fulfill({ json: detailRoute }),
				);
				await page.addInitScript(() => {
					Worker.prototype.postMessage = new Proxy(
						Worker.prototype.postMessage,
						{
							apply(target, worker, args) {
								const body = args[0]?.data;
								if (body?.source === "activities") {
									const hike = body.data?.features?.find(
										(feature: { properties: { id: string } }) =>
											feature.properties.id === "e2e-hike",
									);
									if (hike)
										document.documentElement.dataset.overviewHikeRoute =
											JSON.stringify(hike.geometry.coordinates);
								}
								return Reflect.apply(target, worker, args);
							},
						},
					);
				});
				await open(page, "/activities/e2e-hike/?category=all");
				await mapPainted(page);
				const canvas = page.locator(".activity-map .maplibregl-canvas");
				const originalCanvas = await canvas.elementHandle();
				const start = page.locator(".activity-endpoint-marker.start");
				await start.waitFor();
				const bounds = await start.boundingBox();
				assert(bounds);
				const point = {
					x: Math.round(bounds.x + bounds.width / 2),
					y: Math.round(bounds.y + bounds.height / 2),
				};
				const waitForRouteAtPoint = () =>
					page.waitForFunction(({ x, y }) => {
						const element = document.querySelector<HTMLCanvasElement>(
							".activity-map .maplibregl-canvas",
						);
						element?.dispatchEvent(
							new MouseEvent("mousemove", {
								bubbles: true,
								clientX: x,
								clientY: y,
							}),
						);
						return element?.style.cursor === "pointer";
					}, point);
				await waitForRouteAtPoint();

				if (width < 600) await page.touchscreen.tap(point.x, point.y);
				else await page.mouse.click(point.x, point.y);
				await page.waitForURL(url("/activities/"));
				await start.waitFor({ state: "detached" });
				await page
					.locator(".selected-route-popup")
					.waitFor({ state: "hidden" });
				assert(await originalCanvas.evaluate((element) => element.isConnected));
				await page.waitForFunction(
					(route) =>
						document.documentElement.dataset.overviewHikeRoute === route,
					JSON.stringify(detailRoute),
				);

				// The overview route must still be under the same pixel after dismissal.
				await canvas.evaluate((element) => {
					element.style.cursor = "";
				});
				await page.mouse.move(1, 200);
				await waitForRouteAtPoint();
			},
			{ reduced: true },
		));
}

test("Tapping the map keeps the mobile activity selected at the same zoom", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/type/hike/");
			await mapPainted(page);
			await page.locator('[data-activity-id="e2e-hike"]').click();
			const detail = page.getByRole("region", { name: "活动详情" });
			await detail.waitFor();
			const end = page.locator(".activity-endpoint-marker.finish");
			await end.waitFor();
			const marker = await end.getAttribute("style");

			await page.touchscreen.tap(300, 150);
			await detail.waitFor();
			await end.waitFor();
			assert.equal(page.url(), url("/activities/e2e-hike/"));
			assert.equal(await end.getAttribute("style"), marker);
		},
		{ reduced: true },
	));

for (const width of [390, 1440]) {
	test(`Mi Fitness activities show their source icon at ${width}px`, () =>
		withPage(
			width,
			async (page) => {
				await open(page, "/activities/e2e-ride/");
				const source = page.locator(
					width < 600
						? ".focused-activity .detail-source"
						: ".selected-route-popup .popup-activity-source",
				);
				await source.waitFor();
				assert.equal((await source.innerText()).trim(), "小米运动健康");
				const icon = source.locator("img");
				assert(
					await icon.evaluate(async (image: HTMLImageElement) => {
						await image.decode();
						return image.naturalWidth > 0;
					}),
				);
			},
			{ reduced: true },
		));
}

test("Desktop cycling deep links show ride metrics in the map popup", () =>
	withPage(
		1440,
		async (page) => {
			await open(page, "/activities/e2e-ride/");
			const popup = page.locator(".selected-route-popup");
			const stats = popup.locator(".popup-detail-stats");
			await stats.getByText("18.0 km/h", { exact: true }).waitFor();
			assert.deepEqual(await stats.locator("dt").allTextContents(), [
				"距离",
				"时长",
				"均速",
			]);
			assert.deepEqual(await stats.locator("dd").allTextContents(), [
				"1.5 公里",
				"5 分钟",
				"18.0 km/h",
			]);
			await popup
				.locator(".popup-activity-metadata")
				.getByText("小米运动健康", { exact: true })
				.waitFor();
			await page
				.locator(".activity-panel.standalone")
				.waitFor({ state: "visible" });
		},
		{ reduced: true },
	));

test("Each activity has static link metadata and an independent share image outside the sitemap", () =>
	withPage(
		390,
		async (page) => {
			const rideURL = url("/activities/e2e-ride/");
			const html = await (await page.request.get(rideURL)).text();
			assert.match(html, /<title>滨河绿道骑行 · /);
			assert.match(html, /content="noindex, noimageindex"/);
			assert.match(html, /property="og:description" content="2026-01-01/);
			assert.doesNotMatch(html, /property="og:description" content="[^"]*分钟/);
			assert.match(
				html,
				/property="og:description" content="[^"]*1.5 公里[^"]*18.0 km\/h"/,
			);
			assert.match(
				html,
				/property="og:image" content="https:\/\/blog.nowcent.cn\/activities\/e2e-ride\/preview.png"/,
			);
			await open(page, rideURL);
			await page
				.getByRole("heading", { name: "滨河绿道骑行", exact: true })
				.waitFor();
			const image = await page.request.get(
				url("/activities/e2e-ride/preview.png"),
			);
			const hike = await page.request.get(
				url("/activities/e2e-hike/preview.png"),
			);
			const other = await page.request.get(
				url("/activities/e2e-swim-2026/preview.png"),
			);
			assert(image.ok() && hike.ok() && other.ok());
			assert.equal(image.headers()["content-type"], "image/png");
			const bytes = await image.body();
			assert.equal(bytes.readUInt32BE(16), 1000);
			assert.equal(bytes.readUInt32BE(20), 360);
			assert(!bytes.equals(await hike.body()));
			assert.equal(
				await page.getByRole("button", { name: "分享", exact: true }).count(),
				0,
			);
			const sitemap = await (
				await page.request.get(url("/sitemap-0.xml"))
			).text();
			assert(sitemap.includes("https://blog.nowcent.cn/activities/"));
			assert(!sitemap.includes("/activities/e2e-ride/"));
		},
		{ reduced: true },
	));

test("Overview routes reach detail precision when zoomed in and simplify when zoomed out", () =>
	withPage(
		1440,
		async (page) => {
			await page.addInitScript(() => {
				const observe = IntersectionObserver.prototype.observe;
				IntersectionObserver.prototype.observe = function (element) {
					// Count the overview's requests without starting thumbnail renders.
					if (!element.matches(".route-thumbnail")) observe.call(this, element);
				};
				Worker.prototype.postMessage = new Proxy(Worker.prototype.postMessage, {
					apply(target, worker, args) {
						const body = args[0]?.data;
						if (body?.source === "activities") {
							const ride = body.data?.features?.find(
								(feature: { properties: { id: string } }) =>
									feature.properties.id === "e2e-ride",
							);
							if (ride) {
								document.documentElement.dataset.rideCoordinates =
									JSON.stringify(ride.geometry.coordinates);
								document.documentElement.dataset.routeTileTolerance = String(
									body.geojsonVtOptions.tolerance,
								);
							}
						}
						return Reflect.apply(target, worker, args);
					},
				});
			});
			const preview = [
				[0.71, 0.71],
				[0.73, 0.73],
			];
			const detail = [
				preview[0],
				[0.715, 0.715],
				[0.7199, 0.7199],
				[0.72, 0.72002],
				[0.7201, 0.7201],
				preview[1],
			];
			let requests = 0;
			await page.route(
				activityDataUrl("/data/activity-routes/e2e-ride.json"),
				(route) => {
					requests++;
					return route.fulfill({ json: detail });
				},
			);
			const expectRoute = (coordinates: number[][]) =>
				page.waitForFunction(
					(route) => document.documentElement.dataset.rideCoordinates === route,
					JSON.stringify(coordinates),
				);
			await open(page, "/activities/");
			await mapPainted(page);
			await expectRoute(preview);
			assert.equal(requests, 0);
			const loaded = page.waitForResponse(
				(response) =>
					activityDataUrl("/data/activity-routes/e2e-ride.json")(
						new URL(response.url()),
					) && response.ok(),
			);
			await open(page, "/activities/type/ride/");
			await loaded;

			const zoomIn = page.locator(".maplibregl-ctrl-zoom-in");
			const zoomOut = page.locator(".maplibregl-ctrl-zoom-out");
			for (let step = 0; step < 2; step++) await zoomIn.click();
			await expectRoute(detail);
			assert.equal(
				await page.locator("html").getAttribute("data-route-tile-tolerance"),
				"0",
			);
			assert.equal(requests, 1);
			assert.equal(await page.locator(".selected-route-popup").count(), 0);

			for (let step = 0; step < 5; step++) await zoomOut.click();
			await expectRoute(preview);
			for (let step = 0; step < 5; step++) await zoomIn.click();
			await expectRoute(detail);
			assert.equal(requests, 1);
		},
		{ reduced: true },
	));
