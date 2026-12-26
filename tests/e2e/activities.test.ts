import { afterAll, beforeAll, test } from "bun:test";
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { browserSuite } from "./browser";

const { start, close, open, withPage, url } = browserSuite();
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

async function showMobileList(page: Page) {
	await page
		.getByRole("group", { name: "切换轨迹面板" })
		.getByRole("button", { name: "活动", exact: true })
		.click();
}

for (const [width, height, size, colorScheme] of [
	[375, 667, "375x667", "light"],
	[428, 926, "430x932", "dark"],
	[768, 1024, "768x1024", "light"],
	[820, 1180, "820x1180", "dark"],
	[1374, 773, "1366x768", "light"],
	[1440, 900, "1440x900", "dark"],
	[1905, 1072, "1920x1080", "light"],
] as const) {
	test(
		`The ${width}×${height} ${colorScheme} viewport picks ${size} before the live map`,
		() =>
			withPage(
				width,
				async (page) => {
					const { promise, resolve } = Promise.withResolvers<void>();
					await page.route(
						(target) =>
							target.pathname === "/styles/positron" ||
							target.pathname.endsWith("/style.json"),
						async (route) => {
							await promise;
							await route.fallback();
						},
					);
					const preview = page.locator("[data-activity-map-preview=run]");
					try {
						await open(page, "/activities/type/run/");
						await page.locator(`[data-preview-size="${size}"]`).waitFor();
						const image = await preview.evaluate(
							(element) =>
								getComputedStyle(element).backgroundImage.match(
									/^url\("(.*)"\)$/,
								)?.[1],
						);
						assert(image);
						const selected = new URL(image);
						assert.equal(
							selected.pathname,
							`/images/activity-map-previews/run/${size}-${colorScheme}.webp`,
						);
						assert.match(selected.search, /^\?v=[\da-f]{16}$/);
						assert((await page.request.get(image)).ok());
					} finally {
						resolve();
					}
					await preview.waitFor({ state: "hidden" });
					assert.equal(
						await page.locator(".activity-map[data-map-visible]").count(),
						1,
					);
				},
				{ colorScheme, height, reduced: true },
			),
		20_000,
	);
}

test("The desktop activity view stays in the viewport without document scrolling", () =>
	withPage(
		1440,
		async (page) => {
			await open(page, "/activities/");
			const layout = await page.evaluate(() => {
				const map = document
					.querySelector(".activity-map")
					?.getBoundingClientRect();
				const panel = document
					.querySelector(".activity-panel")
					?.getBoundingClientRect();
				window.scrollTo(0, 250);
				return {
					y: window.scrollY,
					documentHeight: document.documentElement.scrollHeight,
					height: innerHeight,
					mapBottom: map?.bottom ?? 0,
					panelBottom: panel?.bottom ?? 0,
				};
			});
			assert.equal(layout.y, 0);
			assert.equal(layout.documentHeight, layout.height);
			assert.equal(layout.mapBottom, layout.height);
			assert(
				layout.panelBottom <= layout.height &&
					layout.panelBottom >= layout.height - 40,
			);
		},
		{ reduced: true },
	));

for (const width of [390, 1440]) {
	test(
		`Map attribution starts collapsed and preserves both providers’ links at ${width}px`,
		() =>
			withPage(
				width,
				async (page) => {
					await open(page, "/activities/");
					await mapPainted(page);
					const credits = page.locator(".maplibregl-ctrl-attrib-inner");
					const toggle = page.locator("summary.maplibregl-ctrl-attrib-button");
					assert.equal(await credits.isVisible(), false);
					await toggle.click();
					const osm = credits.getByRole("link", {
						name: "OpenStreetMap",
						exact: true,
					});
					const carto = credits.getByRole("link", {
						name: "CARTO",
						exact: true,
					});
					await osm.waitFor();
					assert.equal(
						await osm.getAttribute("href"),
						"https://www.openstreetmap.org/copyright",
					);
					assert.equal(
						await carto.getAttribute("href"),
						"https://carto.com/about-carto/",
					);
					await toggle.click();
					await credits.waitFor({ state: "hidden" });
				},
				{ reduced: true, mapAttribution: true },
			),
		14_000,
	);
}

test(
	"Mobile zoom controls are above the short sheet and move out of the expanded sheet",
	() =>
		withPage(
			390,
			async (page) => {
				await open(page, "/activities/");
				await mapPainted(page);
				const zoomIn = page.locator(".maplibregl-ctrl-zoom-in");
				const zoomOut = page.locator(".maplibregl-ctrl-zoom-out");
				const info = await page
					.locator(".maplibregl-ctrl-attrib-button")
					.boundingBox();
				const zoom = await zoomOut.boundingBox();
				const sheet = await page.locator(".activity-panel").boundingBox();
				assert(info && zoom && sheet);
				assert(zoom.y + zoom.height <= info.y + 1);
				assert(info.y + info.height < sheet.y);
				assert(Math.abs(zoom.x + zoom.width - info.x - info.width) < 3);
				await showMobileList(page);
				await page.getByRole("button", { name: "拖动展开面板" }).click();
				await zoomIn.waitFor({ state: "hidden" });
				await page.getByRole("button", { name: "拖动缩短面板" }).click();
				await zoomIn.waitFor();
			},
			{ reduced: true, mapAttribution: true },
		),
	14_000,
);

for (const width of [390, 1440]) {
	test(`The scrollable activity list retains its trailing padding at ${width}px`, () =>
		withPage(
			width,
			async (page) => {
				await open(page, "/activities/");
				if (width < 600) await showMobileList(page);
				const scroller = page.locator(
					width < 600 ? ".activity-card" : ".activity-items",
				);
				const geometry = await scroller.evaluate((element) => {
					const entries = element.querySelectorAll(
						".activity-items > .activity-entry",
					);
					if (!entries.length)
						throw new Error("The activity fixture must contain list rows.");
					element.scrollTop = element.scrollHeight;
					const lastBottom = Math.max(
						...Array.from(
							entries,
							(entry) => entry.getBoundingClientRect().bottom,
						),
					);
					return {
						scroll: element.scrollTop,
						gap: element.getBoundingClientRect().bottom - lastBottom,
						padding: Number.parseFloat(getComputedStyle(element).paddingBottom),
						border: Number.parseFloat(
							getComputedStyle(element).borderBottomWidth,
						),
					};
				});
				assert(geometry.padding >= 10);
				if (geometry.scroll > 0)
					assert(
						Math.abs(geometry.gap - geometry.padding - geometry.border) < 2,
						JSON.stringify(geometry),
					);
				if (width < 600) {
					assert(geometry.scroll > 0);
					assert.equal(
						await page
							.locator(".activity-items")
							.evaluate((node) => getComputedStyle(node).overflowY),
						"visible",
					);
				}
			},
			{ reduced: true },
		));
}

test("A desktop mouse wheel reaches older activity years", () =>
	withPage(
		1440,
		async (page) => {
			await open(page, "/activities/");
			await mapPainted(page);
			const years = page.locator(".year-scroll");
			await years.hover();
			await page.mouse.wheel(0, 1600);
			await page.waitForFunction(
				() => (document.querySelector(".year-scroll")?.scrollLeft ?? 0) > 0,
			);
			const progress = page.locator(
				".year-scroll-progress.os-scrollbar-horizontal",
			);
			await progress.locator(".os-scrollbar-handle").waitFor();
			await page.waitForFunction(() => {
				const bar = document.querySelector(
					".year-scroll-progress.os-scrollbar-horizontal",
				);
				return bar && !bar.classList.contains("os-scrollbar-auto-hide-hidden");
			});

			await page.waitForFunction(() =>
				document
					.querySelector(".year-scroll-progress.os-scrollbar-horizontal")
					?.classList.contains("os-scrollbar-auto-hide-hidden"),
			);
			const oldest = years.getByRole("button", { name: "2012", exact: true });
			await oldest.click();
			assert.equal(await oldest.getAttribute("aria-pressed"), "true");
		},
		{ reduced: true },
	));

for (const [label, selector] of [
	["years", ".year-scroll"],
	["heatmap", ".heatmap-scroll"],
]) {
	test(`A horizontal touch gesture scrolls the ${label} without expanding the mobile sheet`, () =>
		withPage(
			390,
			async (page) => {
				await open(page, "/activities/");
				await mapPainted(page);
				await showMobileList(page);
				const scroller = page.locator(selector);
				await scroller.scrollIntoViewIfNeeded();
				const bounds = await scroller.boundingBox();
				assert(bounds);
				const client = await page.context().newCDPSession(page);
				const startX = bounds.x + bounds.width - 12;
				const y = bounds.y + bounds.height / 2;
				const touch = (x: number) => ({ x, y });
				try {
					await client.send("Input.dispatchTouchEvent", {
						type: "touchStart",
						touchPoints: [touch(startX)],
					});
					for (let step = 1; step <= 5; step++) {
						await client.send("Input.dispatchTouchEvent", {
							type: "touchMove",
							touchPoints: [touch(startX - (step * (bounds.width - 24)) / 5)],
						});
					}
					await client.send("Input.dispatchTouchEvent", {
						type: "touchEnd",
						touchPoints: [],
					});
					await page.waitForFunction(
						(target) => (document.querySelector(target)?.scrollLeft ?? 0) > 0,
						selector,
					);
					assert.equal(
						await page.locator(".activity-panel.sheet-expanded").count(),
						0,
					);
				} finally {
					await client.detach();
				}
			},
			{ reduced: true },
		));
}

test("Mobile horizontal scrollers reach their final item with an internal inset", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/");
			await showMobileList(page);
			for (const [selector, lastItem] of [
				[".toolbar-segment-content", "button:last-of-type"],
				[".year-scroll", "button:last-of-type"],
				[".heatmap-scroll", ".heatmap-calendar"],
			]) {
				const geometry = await page
					.locator(selector)
					.evaluate((scroller, itemSelector) => {
						const item = scroller.querySelector(itemSelector);
						if (!item) throw new Error("Missing scroll content");
						scroller.scrollLeft = scroller.scrollWidth;
						const style = getComputedStyle(scroller);
						return {
							leftPadding: Number.parseFloat(style.paddingLeft),
							rightPadding: Number.parseFloat(style.paddingRight),
							scroll: scroller.scrollLeft,
							gap:
								scroller.getBoundingClientRect().right -
								item.getBoundingClientRect().right,
						};
					}, lastItem);
				assert(geometry.leftPadding > 0 && geometry.rightPadding > 0, selector);
				assert(geometry.scroll > 0, selector);
				assert(
					Math.abs(geometry.gap - geometry.rightPadding) < 2,
					`${selector}: ${JSON.stringify(geometry)}`,
				);
			}
		},
		{ reduced: true },
	));

test("A 54-week leap year keeps the final heatmap column within its padding", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/");
			await showMobileList(page);
			await page
				.locator(".year-scroll")
				.getByRole("button", { name: "2012" })
				.click();
			const heatmap = page.getByRole("region", { name: "2012年活动热力图" });
			const geometry = await heatmap.evaluate((scroller) => {
				const grid = scroller.querySelector(".heatmap-days");
				const day = grid?.lastElementChild;
				if (!grid || !day) throw new Error("Missing heatmap");
				scroller.scrollLeft = scroller.scrollWidth;
				return {
					columns: getComputedStyle(grid).gridTemplateColumns.split(" ").length,
					padding:
						Number.parseFloat(getComputedStyle(scroller).paddingRight) +
						Number.parseFloat(getComputedStyle(grid).paddingRight),
					gap:
						scroller.getBoundingClientRect().right -
						day.getBoundingClientRect().right,
				};
			});
			assert.equal(geometry.columns, 54);
			assert(
				Math.abs(geometry.gap - geometry.padding) < 2,
				JSON.stringify(geometry),
			);
		},
		{ reduced: true },
	));

test("The cycling tab shows short outdoor rides with the route and average speed", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/");
			await mapPainted(page);
			await kind(page, "骑行").click();
			assert.equal(
				await kind(page, "骑行").getAttribute("aria-pressed"),
				"true",
			);
			const row = page.locator('[data-activity-id="e2e-ride"]');
			await row.getByText("滨河绿道骑行").waitFor();
			assert.equal(await page.locator(".activity-item").count(), 1);
			assert.equal(await row.locator(".route-thumbnail.ride").count(), 1);
			await row.click();
			const detail = page.getByRole("region", { name: "活动详情" });
			await detail.getByText("18.0 km/h").waitFor();
			assert.equal(new URL(page.url()).pathname, "/activities/e2e-ride/");
		},
		{ reduced: true },
	));

test("A mobile cycling deep link scrolls the selected tab into view", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/?activity=e2e-ride");
			await page.waitForURL(url("/activities/e2e-ride/"));
			const tab = kind(page, "骑行");
			await page.waitForFunction(() => {
				const viewport = document.querySelector(".toolbar-segment-content");
				return (viewport?.scrollLeft ?? 0) > 0;
			});
			assert.equal(await tab.getAttribute("aria-pressed"), "true");
			const visible = await tab.evaluate(
				(button) =>
					button.getBoundingClientRect().right <=
					(button.parentElement?.getBoundingClientRect().right ?? 0),
			);
			assert(visible);
		},
		{ reduced: true },
	));

test("Changing a tab after returning from a detail updates the tab on reload", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/e2e-ride/");
			await page.getByRole("button", { name: "返回活动" }).click();
			await page.waitForURL(url("/activities/type/ride/"));
			await kind(page, "步行").click();
			await page.waitForURL(url("/activities/type/walk/"));
			await page.reload();
			await kind(page, "步行")
				.and(page.locator('[aria-pressed="true"]'))
				.waitFor();
		},
		{ reduced: true },
	));

test("A category is rendered as selected before browser scripts run", () =>
	withPage(1440, async (page) => {
		const response = await page.request.get(url("/activities/type/run/"));
		assert(response.ok());
		const initial = await page.evaluate(
			(html) => {
				const doc = new DOMParser().parseFromString(html, "text/html");
				return {
					title: doc.title,
					category: doc.querySelector('.activity-switch [aria-pressed="true"]')
						?.textContent,
				};
			},
			await response.text(),
		);
		assert.match(initial.title, /^跑步活动 · /);
		assert.equal(initial.category?.trim(), "跑步");
	}));

test("Browser Back restores the activity category and page title", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/");
			await kind(page, "跑步").click();
			await page.waitForURL(url("/activities/type/run/"));
			await kind(page, "徒步").click();
			await page.waitForURL(url("/activities/type/hike/"));
			await page.goBack();
			await page.waitForURL(url("/activities/type/run/"));
			await kind(page, "跑步")
				.and(page.locator('[aria-pressed="true"]'))
				.waitFor();
			assert.match(await page.title(), /^跑步活动 · /);
		},
		{ reduced: true },
	));

test("The mobile sheet opens on Activities for All and Running", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/");
			const tabs = page.getByRole("group", { name: "切换轨迹面板" });
			const activities = tabs.getByRole("button", {
				name: "活动",
				exact: true,
				pressed: true,
			});
			await activities.waitFor();
			await page.getByRole("region", { name: "沿途记录" }).waitFor();

			await tabs.getByRole("button", { name: "目标", exact: true }).click();
			await kind(page, "跑步").click();
			await page.waitForURL(url("/activities/type/run/"));
			await activities.waitFor();
			await page.getByRole("region", { name: "沿途记录" }).waitFor();

			await tabs.getByRole("button", { name: "跑量", exact: true }).click();
			await page.reload();
			await activities.waitFor();
			await page.getByRole("region", { name: "沿途记录" }).waitFor();
		},
		{ reduced: true },
	));

test("The mobile sheet omits headings that would duplicate Goal, Mileage and Data tabs", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/");
			const sheet = page.getByRole("complementary", { name: "轨迹详情" });
			await sheet.getByRole("button", { name: "目标", exact: true }).click();
			await sheet.getByRole("heading", { name: /^\d{4}年$/ }).waitFor();
			assert.equal(
				await sheet.getByRole("heading", { name: "目标", exact: true }).count(),
				0,
			);
			await kind(page, "跑步").click();
			await sheet.getByRole("button", { name: "跑量", exact: true }).click();
			await sheet.getByRole("region", { name: "跑量" }).waitFor();
			assert.equal(
				await sheet.getByRole("heading", { name: "跑量", exact: true }).count(),
				0,
			);
			await sheet.getByRole("button", { name: "数据", exact: true }).click();
			await sheet.getByRole("region", { name: "跑步数据" }).waitFor();
			assert.equal(
				await sheet.getByRole("heading", { name: "数据", exact: true }).count(),
				0,
			);
		},
		{ reduced: true },
	));

test(
	"Leaving activities for About does not wait for a slow basemap",
	() =>
		withPage(1440, async (page) => {
			const requested = Promise.withResolvers<void>();
			const finish = Promise.withResolvers<void>();
			await page.route(
				(target) =>
					target.origin !== new URL(url("/")).origin &&
					(target.pathname.startsWith("/styles/") ||
						target.pathname.endsWith("/style.json")),
				async (route) => {
					requested.resolve();
					await finish.promise;
					await route.abort().catch(() => undefined);
				},
			);
			try {
				await open(page, "/activities/");
				await Promise.race([
					requested.promise,
					Bun.sleep(4000).then(() => {
						throw new Error("The map did not start loading its style.");
					}),
				]);
				await page.getByRole("button", { name: "打开博客菜单" }).click();
				await page
					.getByRole("navigation", { name: "博客页面" })
					.getByRole("link", { name: "关于", exact: true })
					.click();
				await page.waitForURL(url("/about/"));
				await page.locator(".about-nav").waitFor();
				await page.waitForFunction(
					() => !document.documentElement.classList.contains("is-changing"),
				);
				assert.equal(await page.locator(".activity-map").count(), 0);
			} finally {
				finish.resolve();
			}
		}),
	14_000,
);

test("Running record and race badges appear beside their activities", () =>
	withPage(
		1440,
		async (page) => {
			const raceUrl = "https://race.example.test/bay";
			await page.context().route(raceUrl, (route) =>
				route.fulfill({
					contentType: "text/html",
					body: "<title>Fixture race</title>",
				}),
			);
			await open(page, "/activities/type/run/");
			const list = page.locator(".activity-items");
			const fastest = list
				.locator('[data-activity-id="e2e-run"]')
				.locator("..");
			const longest = list
				.locator('[data-activity-id="e2e-run-4"]')
				.locator("..");
			const anotherRace = list
				.locator('[data-activity-id="e2e-run-2"]')
				.locator("..");
			const fastestBadge = fastest.locator(".record-badge");
			const longestBadge = longest.getByText("最长距离", { exact: true });
			await fastestBadge.waitFor();
			await longestBadge.waitFor();
			assert.equal((await fastestBadge.innerText()).trim(), "5 km 最快");
			assert.equal((await longestBadge.innerText()).trim(), "最长距离");
			await anotherRace.getByText("秋季公路赛", { exact: true }).waitFor();
			const milestoneBadge = list
				.locator('[data-activity-id="e2e-run-2025"]')
				.locator("..")
				.locator(".record-badge")
				.getByText("首次 5 km", { exact: true })
				.locator("..");
			assert.equal((await milestoneBadge.innerText()).trim(), "首次 5 km");
			assert.notEqual(
				await milestoneBadge.locator("svg path").getAttribute("d"),
				await fastestBadge.locator("svg path").getAttribute("d"),
			);
			const meta = await fastest.locator(".activity-card-meta").boundingBox();
			const badges = await fastest
				.getByRole("group", { name: "赛事与成就" })
				.boundingBox();
			assert(meta && badges);
			const gap = badges.y - meta.y - meta.height;
			assert(gap >= 0 && gap <= 6, `Activity badge gap was ${gap}px`);
			assert.equal(await anotherRace.locator(".activity-badges a").count(), 0);
			assert.equal(
				await anotherRace.getByText("5 km 最快", { exact: true }).count(),
				0,
			);
			for (const badge of await fastest.locator(".activity-badge").all()) {
				const offset = await badge.evaluate((pill) => {
					const bounds = pill.getBoundingClientRect();
					const middle = bounds.top + bounds.height / 2;
					return Math.max(
						...Array.from(pill.children, (part) => {
							const child = part.getBoundingClientRect();
							return Math.abs(child.top + child.height / 2 - middle);
						}),
					);
				});
				assert(
					offset <= 1,
					`Badge content is ${offset}px off its vertical center`,
				);
			}
			const race = fastest.getByRole("link", { name: /海湾公路赛/ });
			assert.equal(
				await race.evaluate(
					(element) => getComputedStyle(element).borderTopWidth,
				),
				"0px",
			);
			const [popup] = await Promise.all([
				page.waitForEvent("popup"),
				race.click(),
			]);
			await popup.waitForURL(raceUrl);
			await popup.close();
			assert.equal(page.url(), url("/activities/type/run/"));
		},
		{ reduced: true },
	));

for (const [width, colorScheme] of [
	[1440, "light"],
	[390, "dark"],
] as const) {
	test(`Annual awards stay with their activities after day filtering at ${width}px`, () =>
		withPage(
			width,
			async (page) => {
				await open(page, "/activities/");
				await kind(page, "跑步").click();
				await page.waitForURL(url("/activities/type/run/"));
				const entry = (id: string) =>
					page.locator(`[data-activity-id="${id}"]`).locator("..");
				const fastest = entry("e2e-run-3").locator(".annual-record-badge");
				await fastest
					.getByText("2026 年 10 km 最快", { exact: true })
					.waitFor();
				await entry("e2e-run-3")
					.getByText("半马最快", { exact: true })
					.waitFor();
				assert.equal(
					await entry("e2e-run").locator(".annual-record-badge").count(),
					0,
				);
				assert.equal(
					await entry("e2e-run-4").locator(".annual-record-badge").count(),
					0,
				);

				await page
					.getByRole("button", { name: "2026-01-03，2 次活动" })
					.click();
				assert.equal(await page.locator(".activity-entry").count(), 2);
				assert.equal(await page.locator(".annual-record-badge").count(), 1);
				assert.equal((await fastest.innerText()).trim(), "2026 年 10 km 最快");
				await fastest.scrollIntoViewIfNeeded();
				const badge = await fastest.boundingBox();
				const card = await entry("e2e-run-3").boundingBox();
				assert(badge && card);
				assert(
					badge.x >= card.x && badge.x + badge.width <= card.x + card.width,
				);

				if (width < 600) {
					await page.touchscreen.tap(
						badge.x + badge.width / 2,
						badge.y + badge.height / 2,
					);
					await page.waitForURL(url("/activities/e2e-run-3/"));
					await page
						.getByRole("region", { name: "活动详情" })
						.getByText("2026 年 10 km 最快", { exact: true })
						.waitFor();
				}
			},
			{ colorScheme, reduced: true },
		));
}

test("Hover and selection highlight the complete activity entry with badges", () =>
	withPage(
		1440,
		async (page) => {
			await open(page, "/activities/type/run/");
			await mapPainted(page);
			const row = page.locator('[data-activity-id="e2e-run"]');
			const entry = row.locator("..");
			const race = entry.getByRole("link", { name: /海湾公路赛/ });
			const transparent = "rgba(0, 0, 0, 0)";
			const background = (element: Element) =>
				getComputedStyle(element).backgroundColor;
			const handle = await entry.elementHandle();
			assert(handle);
			assert.equal(await entry.evaluate(background), transparent);

			await row.hover();
			await page.waitForFunction(
				(element) =>
					getComputedStyle(element).backgroundColor !== "rgba(0, 0, 0, 0)",
				handle,
			);
			assert.equal(await row.evaluate(background), transparent);
			await race.hover();
			assert.notEqual(await entry.evaluate(background), transparent);

			const record = entry.locator(".record-badge");
			await record.scrollIntoViewIfNeeded();
			const badge = await record.boundingBox();
			assert(badge);
			await page.mouse.click(
				badge.x + badge.width / 2,
				badge.y + badge.height / 2,
			);
			await page.mouse.move(1320, 400);
			assert.equal(await row.getAttribute("aria-current"), "page");
			assert(
				await entry.evaluate((element) =>
					element.classList.contains("selected"),
				),
			);
			assert.notEqual(await entry.evaluate(background), transparent);
			assert.equal(await row.evaluate(background), transparent);
		},
		{ reduced: true },
	));

test("Tapping the lower part of a badged activity card opens its detail", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/type/run/");
			await mapPainted(page);
			const badge = page
				.locator(".activity-entry", {
					has: page.locator('[data-activity-id="e2e-run"]'),
				})
				.locator(".record-badge");
			await badge.scrollIntoViewIfNeeded();
			const box = await badge.boundingBox();
			assert(box);
			await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
			await page.waitForURL(url("/activities/e2e-run/"));
			await page.getByRole("region", { name: "活动详情" }).waitFor();
		},
		{ reduced: true },
	));

test("A mobile activity deep link keeps its all-time badges", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/activities/e2e-run/");
			const badges = page
				.getByRole("region", { name: "活动详情" })
				.getByRole("group", { name: "赛事与成就" });
			await badges.getByRole("link", { name: /海湾公路赛/ }).waitFor();
			const recordBadge = badges.locator(".record-badge");
			await recordBadge.waitFor();
			assert.equal((await recordBadge.innerText()).trim(), "5 km 最快");
			assert.equal(
				await badges.getByText("最长距离", { exact: true }).count(),
				0,
			);
		},
		{ reduced: true },
	));
