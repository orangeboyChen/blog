import { afterAll, beforeAll, test } from "bun:test";
import assert from "node:assert/strict";
import symbols from "@iconify-json/material-symbols/icons.json";
import type { Locator } from "playwright";
import { browserSuite } from "./browser";

const { start, close, open, withPage, url } = browserSuite();
beforeAll(start);
afterAll(close);
const arrow =
	symbols.icons["arrow-forward-rounded"].body.match(/ d="([^"]+)"/)?.[1];

async function surface(locator: Locator) {
	return locator.evaluate((element) => {
		const css = getComputedStyle(element);
		const canvas = document.createElement("canvas");
		const context = canvas.getContext("2d");
		if (!context)
			throw new Error("2D canvas is required to inspect the rendered alpha.");
		context.fillStyle = css.backgroundColor;
		context.fillRect(0, 0, 1, 1);
		return {
			color: css.backgroundColor,
			alpha: context.getImageData(0, 0, 1, 1).data[3] / 255,
		};
	});
}

async function hoveredSurface(locator: Locator) {
	await locator.hover();
	await locator.evaluate(async (element) => {
		await Promise.allSettled(
			element.getAnimations().map((animation) => animation.finished),
		);
	});
	return surface(locator);
}

test("Homepage activity metadata uses outline icons and the same color as its text", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/");
			const metadata = page
				.locator(".recent-activities .activity-card-meta")
				.first();
			const icons = metadata.locator("svg path");
			assert.equal(await icons.count(), 3);
			for (const [index, name] of [
				[0, "schedule-outline-rounded"],
				[2, "speed-outline-rounded"],
			] as const) {
				const path =
					symbols.icons[name as keyof typeof symbols.icons].body.match(
						/ d="([^"]+)"/,
					)?.[1];
				assert(path);
				assert.equal(await icons.nth(index).getAttribute("d"), path);
			}
			assert(
				await metadata
					.locator("svg")
					.evaluateAll((nodes) =>
						nodes.every(
							(svg) =>
								svg.parentElement &&
								getComputedStyle(svg).color ===
									getComputedStyle(svg.parentElement).color,
						),
					),
			);
		},
		{ reduced: true },
	));

test("Homepage and detail thumbnails share the full GPS route revision", () =>
	withPage(1440, async (page) => {
		const [home, detail] = await Promise.all([
			page.request.get(url("/")),
			page.request.get(url("/activities/e2e-run-4/")),
		]);
		assert(home.ok() && detail.ok());
		const thumbnail =
			/\/data\/activity-thumbnails\/e2e-run-4\.png\?v=([0-9a-f]{16})/;
		const homeRevision = (await home.text()).match(thumbnail)?.[1];
		const detailHtml = await detail.text();
		const detailRevision = detailHtml.match(thumbnail)?.[1];
		const fullRouteRevision = detailHtml.match(
			/\/data\/activity-routes\/e2e-run-4\.json\?v=([0-9a-f]{16})/,
		)?.[1];
		assert(fullRouteRevision);
		assert.equal(homeRevision, fullRouteRevision);
		assert.equal(detailRevision, fullRouteRevision);
	}));

for (const [width, colorScheme, recordBackground] of [
	[1440, "light", "rgb(250, 241, 223)"],
	[320, "dark", "rgb(73, 59, 40)"],
] as const) {
	test(`Homepage activity awards fit at ${width}px in ${colorScheme} mode`, () =>
		withPage(
			width,
			async (page) => {
				const raceUrl = "https://race.example.test/bay";
				await page
					.context()
					.route(raceUrl, (route) =>
						route.fulfill({
							contentType: "text/html",
							body: "<title>Fixture race</title>",
						}),
					);
				await open(page, "/");
				const activities = page.getByRole("region", {
					name: "活动",
					exact: true,
				});
				const activityLink = (id: string) =>
					activities.locator(`.activity-card-row[href="/activities/${id}/"]`);
				const entry = (id: string) => activityLink(id).locator("..");
				assert.equal(await activities.locator(".activity-card-row").count(), 4);
				assert.equal(await activityLink("e2e-run-2").count(), 0);
				assert.equal(await activityLink("e2e-run-5").count(), 0);
				assert.equal(
					await entry("e2e-hike").locator(".activity-badges").count(),
					0,
				);

				const annualEntry = entry("e2e-run-3");
				const annual = annualEntry.locator(".annual-record-badge");
				assert.equal((await annual.innerText()).trim(), "2026 年 10 km 最快");
				assert.deepEqual(
					(await annualEntry.locator(".record-badge").allInnerTexts()).map(
						(label) => label.trim(),
					),
					["半马最快", "首次半马"],
				);
				assert.equal((await surface(annual)).color, recordBackground);
				assert.equal(
					await entry("e2e-run").locator(".annual-record-badge").count(),
					0,
				);
				assert.equal(
					(await entry("e2e-run").locator(".record-badge").innerText()).trim(),
					"5 km 最快",
				);

				const race = entry("e2e-run").getByRole("link", { name: /海湾公路赛/ });
				assert.equal(await race.count(), 1);
				assert.equal(await activityLink("e2e-run").locator("a").count(), 0);
				const [popup] = await Promise.all([
					page.waitForEvent("popup"),
					race.click(),
				]);
				await popup.waitForURL(raceUrl);
				await popup.close();
				assert.equal(page.url(), url("/"));

				await annual.scrollIntoViewIfNeeded();
				const bounds = await annualEntry.boundingBox();
				assert(bounds);
				for (const badge of await annualEntry
					.locator(".activity-badge")
					.all()) {
					const pill = await badge.boundingBox();
					assert(pill);
					assert(
						pill.x >= bounds.x &&
							pill.x + pill.width <= bounds.x + bounds.width,
					);
				}
				const annualBounds = await annual.boundingBox();
				assert(annualBounds);
				const pointer =
					width < 600
						? page.touchscreen.tap.bind(page.touchscreen)
						: page.mouse.click.bind(page.mouse);
				await pointer(
					annualBounds.x + annualBounds.width / 2,
					annualBounds.y + annualBounds.height / 2,
				);
				await page.waitForURL(url("/activities/e2e-run-3/"));
			},
			{ reduced: true, colorScheme },
		));
}

test("Homepage article rows display decoded covers and the article metadata", () =>
	withPage(
		1440,
		async (page) => {
			await open(page, "/");
			const articles = page.locator(".home-posts .activity-card-row");
			assert.equal(await articles.count(), 4);
			const covers = articles.locator(".activity-card-thumbnail img");
			assert((await covers.count()) >= 3);
			assert(
				await covers.evaluateAll(async (images) => {
					const covers = images as HTMLImageElement[];
					await Promise.all(covers.map((image) => image.decode()));
					return covers.every((image) => image.naturalWidth > 0);
				}),
			);
			const latest = articles.first();
			const metadata = latest.locator(".compact-post-meta");
			const date = await metadata
				.locator("time")
				.first()
				.getAttribute("datetime");
			const href = await latest.getAttribute("href");
			assert(date && href);
			assert((await metadata.locator("svg").count()) >= 3);
			const tags = await metadata
				.locator(".compact-post-tags")
				.getAttribute("title");
			const category = (
				await metadata
					.locator(".activity-card-meta-piece")
					.nth(-2)
					.textContent()
			)?.trim();
			assert(tags && category);
			const title = (
				await latest.locator(".activity-card-title").textContent()
			)?.trim();
			await latest.click();
			await page.waitForURL(url(href));
			const detail = page.locator("#post-container");
			assert((await detail.textContent())?.includes(title ?? ""));
			assert.equal(
				(
					await detail.locator(".meta-icon").first().locator("..").textContent()
				)?.trim(),
				date,
			);
			assert.equal(
				(
					await detail
						.locator('a[aria-label$=" category"]')
						.first()
						.textContent()
				)?.trim(),
				category,
			);
			assert.equal(
				(await detail.locator('a[aria-label$=" tag"]').allTextContents())
					.map((text) => text.trim())
					.join(" / "),
				tags,
			);
		},
		{ reduced: true },
	));

for (const colorScheme of ["light", "dark"] as const) {
	test(
		`Home rows share the activity list’s translucent hover surface in ${colorScheme} mode`,
		() =>
			withPage(
				1440,
				async (page) => {
					await open(page, "/");
					const activity = page
						.locator(".recent-activities .recent-activity")
						.first();
					const post = page.locator(".home-posts .activity-card-row").first();
					const activityThumb = await activity
						.locator(".activity-card-thumbnail")
						.boundingBox();
					const postThumb = await post
						.locator(".activity-card-thumbnail")
						.boundingBox();
					assert(activityThumb && postThumb);
					assert.equal(activityThumb.width, postThumb.width);
					assert.equal(activityThumb.height, postThumb.height);
					const idle = await surface(activity);
					const hover = await hoveredSurface(activity);
					assert(
						hover.alpha > idle.alpha && hover.alpha < 0.15,
						JSON.stringify(hover),
					);
					assert.deepEqual(await hoveredSurface(post), hover);
					await open(page, "/activities/");
					const listEntry = page
						.locator(".activity-items .activity-entry")
						.first();
					assert.deepEqual(await hoveredSurface(listEntry), hover);
				},
				{ reduced: true, colorScheme },
			),
		13_000,
	);
}

test("Both More actions use the Material arrow and a translucent surface", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/");
			const moreActivities = page.getByRole("link", { name: "更多活动" });
			const moreArticles = page.getByRole("link", { name: "更多文章" });
			const first = await surface(moreActivities);
			assert(first.alpha > 0 && first.alpha < 0.15);
			assert(arrow);
			for (const [button, href] of [
				[moreActivities, "/activities/"],
				[moreArticles, "/articles/"],
			] as const) {
				assert.equal((await button.textContent())?.trim(), "更多");
				assert.equal(await button.getAttribute("href"), href);
				const glyph = await button.locator("svg").evaluate((svg) => {
					const reference =
						svg.querySelector("use")?.getAttribute("href") ??
						svg.querySelector("use")?.getAttribute("xlink:href");
					const symbol = reference?.startsWith("#")
						? document.getElementById(reference.slice(1))
						: svg;
					return symbol?.querySelector("path")?.getAttribute("d");
				});
				assert.equal(glyph, arrow);
				assert.deepEqual(await surface(button), first);
			}
			await moreArticles.click();
			await page.waitForURL(url("/articles/"));
			await page.locator("article-filters[data-filter-ready]").waitFor();
		},
		{ reduced: true },
	));

test("The site logo responds to theme changes and survives Swup navigation", () =>
	withPage(
		390,
		async (page) => {
			await page.addInitScript(() => localStorage.setItem("theme", "light"));
			await open(page, "/articles/");
			const image = page.locator(".site-logo img");
			const original = await image.elementHandle();
			assert(original);
			await image.evaluate((img) => (img as HTMLImageElement).decode());
			assert.equal(
				await image.evaluate((img) => getComputedStyle(img).colorScheme),
				"light",
			);
			await page.locator("#scheme-switch").click();
			assert.equal(
				await image.evaluate((img) => getComputedStyle(img).colorScheme),
				"dark",
			);
			await page.locator(".site-logo").click();
			await page.waitForURL(url("/"));
			await page.locator("#home-wallpaper").waitFor();
			assert(
				await original.evaluate(
					(img) =>
						img === document.querySelector(".site-logo img") &&
						(img as HTMLImageElement).complete,
				),
			);
			assert.equal(
				await image.evaluate((img) => getComputedStyle(img).colorScheme),
				"dark",
			);
		},
		{ reduced: true, colorScheme: "light" },
	));

for (const width of [320, 390, 820]) {
	test(
		`The menu adapts while the theme control stays at the right edge at ${width}px`,
		() =>
			withPage(
				width,
				async (page) => {
					for (const path of ["/", "/articles/", "/about/", "/activities/"]) {
						await open(page, path);
						const geometry = await page.evaluate(() => {
							const required = (selector: string) => {
								const element = document.querySelector(selector);
								if (!element)
									throw new Error(`Missing toolbar element ${selector}`);
								return element.getBoundingClientRect();
							};
							const toolbar = required(".toolbar-start");
							const theme = required(".theme-control");
							const shell = document.querySelector(
								".navbar-shell,.activity-toolbar",
							);
							const outer = required(".navbar-shell,.activity-toolbar");
							const menu = required(".menu-trigger");
							const label = required(".menu-trigger span");
							const site = required(".site-logo");
							const name = required(".site-name");
							return {
								gutter: innerWidth - document.documentElement.scrollWidth,
								rowRight: toolbar.right,
								themeLeft: theme.left,
								rightOffset: outer.right - theme.right,
								padding: shell
									? Number.parseFloat(getComputedStyle(shell).paddingRight)
									: 0,
								labelFits: label.bottom <= menu.bottom + 1,
								nameFits:
									name.bottom <= site.bottom + 1 &&
									name.right <= site.right + 1,
							};
						});
						assert.equal(geometry.gutter, 0, path);
						assert(geometry.rowRight <= geometry.themeLeft + 1, path);
						assert(Math.abs(geometry.rightOffset - geometry.padding) < 1, path);
						if (width === 820)
							assert(geometry.labelFits && geometry.nameFits, path);
						if (width === 390 && path === "/") assert(geometry.nameFits);
					}
				},
				{ reduced: true },
			),
		16_000,
	);
}

test(
	"The desktop scrollbar overlays Home before and after an internal return",
	() =>
		withPage(
			1440,
			async (page) => {
				const read = async () => {
					const bar = page.locator(
						"body > .os-scrollbar-vertical.scrollbar-auto",
					);
					await bar.waitFor({ state: "attached" });
					return bar.evaluate((element) => {
						const cards = document
							.querySelector(".home-updates")
							?.getBoundingClientRect();
						const track = document.querySelector(".home-top-row");
						return {
							count: document.querySelectorAll(
								"body > .os-scrollbar-vertical.scrollbar-auto",
							).length,
							gutter: innerWidth - document.documentElement.clientWidth,
							offset: innerWidth - element.getBoundingClientRect().right,
							cardsWidth: cards?.width,
							travel:
								track instanceof HTMLElement
									? track.style.getPropertyValue("--home-navbar-travel")
									: "",
						};
					});
				};
				await open(page, "/");
				const direct = await read();
				assert.equal(direct.count, 1);
				assert.equal(direct.gutter, 0);
				assert(Math.abs(direct.offset) < 1);
				await page.getByRole("link", { name: "关于", exact: true }).click();
				await page.waitForURL(url("/about/"));
				await page.locator(".about-nav").waitFor();
				await page.locator(".site-logo").click();
				await page.waitForURL(url("/"));
				await page.locator(".home-updates").waitFor();
				const returning = await read();
				assert.equal(returning.count, 1);
				assert.equal(returning.gutter, 0);
				assert(Math.abs(returning.offset) < 1);
				assert.equal(returning.cardsWidth, direct.cardsWidth);
				assert.equal(returning.travel, direct.travel);
			},
			{ reduced: true, height: 550 },
		),
	12_000,
);
