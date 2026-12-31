import { afterAll, beforeAll, test } from "bun:test";
import assert from "node:assert/strict";
import { devices, webkit } from "playwright";
import { browserSuite } from "./browser";

const { start, close, open, withPage, url, activityDataUrl } =
	browserSuite(webkit);
beforeAll(start);
afterAll(close);
const phone = devices["iPhone 15"];
const options = { userAgent: phone.userAgent, height: phone.viewport.height };
const width = phone.viewport.width;

for (const [target, link, content] of [
	["/articles/", "更多文章", "#banner-wrapper"],
	["/activities/", "更多活动", ".activity-map"],
] as const) {
	test(
		`iPhone WebKit opens ${target} from Home with the destination background covering the viewport`,
		() =>
			withPage(
				width,
				async (page) => {
					// Playwright's iPhone profile does not expose this iOS-only capability on all hosts.
					await page.addInitScript(() => {
						const supports = CSS.supports.bind(CSS);
						CSS.supports = (property: string, value?: string) =>
							(property === "-webkit-touch-callout" && value === "none") ||
							(value === undefined
								? supports(property)
								: supports(property, value));
					});
					await open(page, "/");
					await page.evaluate(() => {
						document.documentElement.dataset.e2eHome = "";
					});
					await page.getByRole("link", { name: link }).click();
					await page.waitForURL(url(target));
					await page.locator(content).waitFor();
					const first = await page.locator(content).evaluate((node) => {
						const bounds = node.getBoundingClientRect();
						return {
							top: bounds.top,
							width: bounds.width,
							pageWidth: innerWidth,
							viewport: window.visualViewport?.height ?? innerHeight,
							bottom: bounds.bottom,
							replaced: !document.documentElement.hasAttribute("data-e2e-home"),
						};
					});
					assert(
						first.replaced,
						"Safari should load a fresh document on this handoff.",
					);
					assert(first.top <= 1 && Math.abs(first.width - first.pageWidth) < 1);
					if (target === "/activities/")
						assert(first.bottom >= first.viewport - 1);
					await page.reload();
					await page.locator(content).waitFor();
					const after = await page.locator(content).boundingBox();
					assert(after);
					assert(Math.abs(first.top - after.y) < 1);
					assert(Math.abs(first.width - after.width) < 1);
				},
				options,
			),
		15_000,
	);
}

test("iPhone WebKit keeps the wallpaper fixed during scroll after navigating back home", () =>
	withPage(
		width,
		async (page) => {
			await open(page, "/about/");
			await page.locator(".site-logo").click();
			await page.waitForURL(url("/"));
			const wallpaper = page.locator("#home-wallpaper");
			await wallpaper.waitFor();
			await page.waitForFunction(
				() => !document.documentElement.classList.contains("is-changing"),
			);
			const before = await wallpaper.boundingBox();
			assert(before);
			await page.evaluate(() => window.scrollTo(0, 180));
			await page.waitForFunction(() => window.scrollY > 50);
			const after = await wallpaper.boundingBox();
			assert(after);
			assert.equal(after.y, before.y);
			assert.equal(after.height, before.height);
			assert.equal(
				await page.evaluate(
					() => innerWidth - document.documentElement.clientWidth,
				),
				0,
			);
		},
		{ ...options, reduced: true },
	));

test("iPhone WebKit opens a direct activity link without the desktop overview", () =>
	withPage(
		width,
		async (page) => {
			let overviewRequests = 0;
			await page.route(
				activityDataUrl("/data/activity-overview.json"),
				(route) => {
					overviewRequests += 1;
					return route.abort();
				},
			);
			await open(page, "/activities/e2e-run/");
			const detail = page.getByRole("region", { name: "活动详情" });
			await detail.waitFor();
			await page
				.locator(".activity-endpoint-marker.finish")
				.waitFor({ state: "attached" });
			assert.equal(
				await page.getByText("正在加载活动列表…").isVisible(),
				false,
			);

			await detail.getByRole("button", { name: "返回活动" }).click();
			await page.waitForURL(url("/activities/type/run/"));
			await detail.waitFor({ state: "hidden" });
			const rows = page.locator(".activity-items .activity-item");
			await rows.first().waitFor();
			assert.equal(await rows.count(), 6);
			assert.equal(overviewRequests, 0);
		},
		{ ...options, reduced: true },
	));

test("The iPhone WebKit short sheet covers the lower edge and has one list scroller", () =>
	withPage(
		width,
		async (page) => {
			await open(page, "/activities/");
			const panel = page.locator(".activity-panel");
			await panel.getByRole("button", { name: "活动", exact: true }).click();
			const measurements = await panel.evaluate((element) => {
				const viewport = window.visualViewport?.height ?? innerHeight;
				const card = element.querySelector(".activity-card");
				const list = element.querySelector(".activity-items");
				return {
					bottom: element.getBoundingClientRect().bottom,
					viewport,
					coversEdge: Boolean(
						document
							.elementFromPoint(innerWidth / 2, viewport - 2)
							?.closest(".activity-panel"),
					),
					overflow: card ? getComputedStyle(card).overflowY : null,
					nestedOverflow: list ? getComputedStyle(list).overflowY : null,
				};
			});
			assert(
				measurements.bottom >= measurements.viewport - 1 &&
					measurements.coversEdge,
			);
			assert.equal(measurements.overflow, "auto");
			assert.equal(measurements.nestedOverflow, "visible");
		},
		{ ...options, reduced: true },
	));

for (const path of ["/activities/", "/activities/type/run/"]) {
	test(`iPhone WebKit prioritizes the main map over route thumbnails on ${path}`, () =>
		withPage(
			width,
			async (page) => {
				const releaseStyle = Promise.withResolvers<void>();
				await page.route(
					(target) =>
						target.pathname.startsWith("/styles/") ||
						target.pathname.endsWith("/style.json"),
					async (route) => {
						await releaseStyle.promise;
						await route.fallback();
					},
				);
				const routes: string[] = [];
				page.on("request", (request) => {
					const { pathname } = new URL(request.url());
					if (pathname.startsWith("/data/activity-routes/"))
						routes.push(pathname);
				});
				const first = page.locator(".activity-items .activity-item").first();
				try {
					await open(page, path);
					await page.locator(".activity-map canvas").first().waitFor();
					await first.scrollIntoViewIfNeeded();
					await first
						.locator(".route-fallback")
						.evaluate((image: HTMLImageElement) => image.decode());
					// Hold the style past the scroll debounce with a visible, settled row.
					await Bun.sleep(500);
					assert.deepEqual(routes, []);
					assert.equal(await page.locator(".render-target canvas").count(), 0);
				} finally {
					releaseStyle.resolve();
				}
				await page.locator(".activity-map[data-map-painted]").waitFor();
				await first.locator(".route-snapshot").waitFor();
				assert(routes.length > 0);
			},
			{ ...options, reduced: true },
		));
}

test("iPhone WebKit only renders full route thumbnails for visible activity rows", () =>
	withPage(
		width,
		async (page) => {
			const requested = new Set<string>();
			page.on("request", (request) => {
				const { pathname } = new URL(request.url());
				if (pathname.startsWith("/data/activity-routes/"))
					requested.add(pathname);
			});
			await open(page, "/activities/");
			const card = page.locator(".activity-card");
			const rows = card.locator(".activity-item").filter({
				has: page.locator(".route-thumbnail .render-target"),
			});
			await rows.first().scrollIntoViewIfNeeded();
			await rows.first().locator(".route-snapshot").waitFor();
			const last = rows.last();
			const id = await last.getAttribute("data-activity-id");
			const path = `/data/activity-routes/${id}.json`;
			await last.locator(".route-fallback").waitFor();
			// Keep the last row in view while the card is still moving.
			await card.evaluate(async (element) => {
				const bottom = element.scrollHeight - element.clientHeight;
				const start = performance.now();
				let offset = 0;
				while (performance.now() - start < 500) {
					element.scrollTop = bottom - offset;
					offset = 4 - offset;
					await new Promise(requestAnimationFrame);
				}
			});
			assert(!requested.has(path));
			await last.locator(".route-snapshot").waitFor();
			assert(requested.has(path));
		},
		{ ...options, reduced: true },
	));

test("iPhone WebKit scrolls the code block while the line-number column stays fixed", () =>
	withPage(
		width,
		async (page) => {
			await open(page, "/posts/android-boot-launcher-introduction/");
			const geometry = await page
				.locator(".expressive-code pre:has(.gutter > .ln)")
				.evaluateAll((blocks) => {
					const pre = blocks.find(
						(block) => block.scrollWidth - block.clientWidth > 80,
					);
					const gutter = pre?.querySelector(".gutter");
					const code = pre?.querySelector(".ec-line > .code");
					if (!pre || !gutter || !code) return null;
					const lineStart = code.getBoundingClientRect().x;
					const gutterStart = gutter.getBoundingClientRect().x;
					pre.scrollLeft = 70;
					return {
						scroll: pre.scrollLeft,
						displacement: lineStart - code.getBoundingClientRect().x,
						gutterShift: gutterStart - gutter.getBoundingClientRect().x,
					};
				});
			assert(geometry);
			assert(geometry.scroll > 60);
			assert(Math.abs(geometry.displacement - geometry.scroll) < 1);
			assert(Math.abs(geometry.gutterShift) < 1);
		},
		{ ...options, reduced: true },
	));

test("iPhone WebKit has a semantic heading, published date, cover and readable article body", () =>
	withPage(
		width,
		async (page) => {
			await page.addInitScript(() => {
				const supports = CSS.supports.bind(CSS);
				CSS.supports = (property: string, value?: string) =>
					(property === "-webkit-touch-callout" && value === "none") ||
					(value === undefined
						? supports(property)
						: supports(property, value));
			});
			await open(page, "/");
			await page.evaluate(() => {
				document.documentElement.dataset.e2eHome = "";
			});
			const link = page.locator('main a[href^="/posts/"]').first();
			await link.click();
			await page.waitForURL((target) => target.pathname.startsWith("/posts/"));
			assert.equal(
				await page.locator("html").getAttribute("data-e2e-home"),
				null,
			);
			await open(page, "/posts/android-boot-launcher-introduction/");
			const container = page.locator(
				"main > #content-wrapper article#post-container",
			);
			await container.waitFor();
			const title = container.locator("header h1#post-title");
			assert((await title.textContent())?.trim());
			assert.equal(
				await container.getAttribute("aria-labelledby"),
				"post-title",
			);
			assert.equal(
				(await container.locator("header time[datetime]").count()) >= 1,
				true,
			);
			const cover = container.locator("#post-cover img");
			await cover.evaluate((img: HTMLImageElement) => img.decode());
			assert(await cover.isVisible());
			assert((await container.locator(".markdown-content p").count()) > 0);
			assert.equal(
				await container.locator(".article-back, giscus-widget").count(),
				0,
			);
			assert.equal(
				await page.evaluate(() => document.documentElement.scrollWidth),
				width,
			);
		},
		{ ...options, reduced: true },
	));

test("The running article has all five consecutive reader headings and the full ending", () =>
	withPage(
		width,
		async (page) => {
			await open(page, "/posts/return-to-running/");
			const content = page.locator("article#post-container .markdown-content");
			assert.deepEqual(await content.locator(":scope > h2").allTextContents(), [
				"1",
				"2",
				"3",
				"4",
				"5",
			]);
			assert.equal(await content.locator(":scope > section").count(), 0);
			const paragraphs = await content.locator(":scope > p").allTextContents();
			assert(
				paragraphs.some((text) => text.includes("上一次是在 2023 年 4 月")),
			);
			assert(paragraphs.some((text) => text.includes("武汉“航城”健康跑")));
			assert(
				paragraphs.some((text) => text.includes("第一次跑过了半马的距离")),
			);
			assert(
				paragraphs
					.at(-1)
					?.includes("这个距离，你难道不是应该在大一的时候就跑完了吗？"),
			);
			for (const id of ["1", "2", "3", "4", "5"]) {
				const anchor = content.locator(`h2[id="${id}"] a.anchor`);
				assert.equal(await anchor.getAttribute("href"), `#${id}`);
				assert.equal(await anchor.textContent(), "");
			}
		},
		{ ...options, reduced: true },
	));
