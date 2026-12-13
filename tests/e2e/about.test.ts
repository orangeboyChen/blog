import { afterAll, beforeAll, test } from "bun:test";
import assert from "node:assert/strict";
import { browserSuite } from "./browser";

const { start, close, open, withPage, url } = browserSuite();
beforeAll(start);
afterAll(close);

test("About stacks its section cards and keeps multiple project years on the same horizontal track", () =>
	withPage(
		1440,
		async (page) => {
			await open(page, "/about/");
			const profile = page.getByRole("region", {
				name: "orangeboy",
				exact: true,
			});
			const contact = page.getByRole("region", { name: "联系方式" });
			const timeline = page.locator("project-timeline");
			const viewport = page.getByRole("region", { name: "项目时间线" });
			await profile
				.getByRole("heading", { name: "orangeboy", exact: true })
				.waitFor();
			assert.equal(
				await profile.getByText("全栈开发", { exact: true }).count(),
				0,
			);
			assert(
				await profile
					.getByRole("img", { name: "orangeboy 的头像" })
					.isVisible(),
			);
			assert.equal(
				await contact
					.getByRole("link", { name: "orangeboyChen" })
					.getAttribute("href"),
				"https://github.com/orangeboyChen",
			);
			const profileBounds = await profile.boundingBox();
			const contactBounds = await contact.boundingBox();
			const timelineBounds = await timeline.boundingBox();
			assert(profileBounds && contactBounds && timelineBounds);
			assert.equal(profileBounds.x, contactBounds.x);
			assert.equal(contactBounds.x, timelineBounds.x);
			assert.equal(profileBounds.width, timelineBounds.width);
			assert(
				profileBounds.y < contactBounds.y && contactBounds.y < timelineBounds.y,
			);
			const titleSizes = await page
				.locator(".contact-card h2, #project-timeline-heading")
				.evaluateAll((titles) =>
					titles.map((title) => getComputedStyle(title).fontSize),
				);
			assert.equal(titleSizes.length, 2);
			assert.equal(
				new Set(titleSizes).size,
				1,
				"peer cards use the same heading size",
			);

			const current = viewport.locator("#year-2026");
			const older = viewport.locator("#year-2025");
			const currentBounds = await current.boundingBox();
			const olderBounds = await older.boundingBox();
			assert(currentBounds && olderBounds);
			assert.equal(currentBounds.y, olderBounds.y);
			assert(currentBounds.x + currentBounds.width < olderBounds.x);
			assert(
				olderBounds.x + olderBounds.width <
					timelineBounds.x + timelineBounds.width,
			);
			assert.equal(await viewport.locator(".project-card").count(), 45);

			const cards = current.locator(".project-card");
			const first = cards.first();
			assert.equal(
				await first.getAttribute("href"),
				"https://github.com/orangeboyChen/codebuddy2api",
			);
			assert(await first.locator(".project-description").isVisible());
			assert((await first.locator(".project-tech [title]").count()) > 0);
			assert(await first.locator("svg.project-github").isVisible());
			const firstBounds = await first.boundingBox();
			const secondBounds = await cards.nth(1).boundingBox();
			assert(firstBounds && secondBounds);
			assert.equal(firstBounds.x, secondBounds.x);
			assert(firstBounds.y + firstBounds.height < secondBounds.y);
			const ham = older.locator(".project-card").first();
			assert.equal(
				await ham.getAttribute("href"),
				"https://github.com/whu-ham/ham-web",
			);
			assert.equal(await ham.locator(".project-owner").innerText(), "whu-ham");

			const scrollbar = timeline.locator(".os-scrollbar-horizontal");
			await scrollbar
				.and(timeline.locator(".os-scrollbar-auto-hide-hidden"))
				.waitFor({ state: "attached" });
			await first.scrollIntoViewIfNeeded();
			const bounds = await first.boundingBox();
			assert(bounds);
			const x = bounds.x + bounds.width * 0.7;
			const y = bounds.y + bounds.height / 2;
			await page.mouse.move(x, y);
			await page.mouse.down();
			await page.mouse.move(x - 125, y, { steps: 10 });
			await scrollbar
				.and(timeline.locator(":not(.os-scrollbar-auto-hide-hidden)"))
				.waitFor({ state: "attached" });
			await page.mouse.up();
			const displacement = await viewport.evaluate(
				(element) => element.scrollLeft,
			);
			assert(
				Math.abs(displacement - 125) < 3,
				"the track stays where the drag stops",
			);
			assert.equal(
				page.context().pages().length,
				1,
				"dragging a GitHub card does not open its link",
			);
			assert.equal(new URL(page.url()).hash, "");

			assert.equal(await timeline.getByRole("button").count(), 0);
			await scrollbar
				.and(timeline.locator(".os-scrollbar-auto-hide-hidden"))
				.waitFor({ state: "attached" });
		},
		{ reduced: true, height: 850 },
	));

test("Mobile swipes scroll the project columns continuously and year anchors still work", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/about/");
			const viewport = page.getByRole("region", { name: "项目时间线" });
			assert.equal(
				await viewport.evaluate(
					(element) => getComputedStyle(element).scrollSnapType,
				),
				"none",
			);
			const first = viewport.locator("#year-2026 .project-card").first();
			await first.scrollIntoViewIfNeeded();
			const bounds = await first.boundingBox();
			assert(bounds);
			const x = bounds.x + bounds.width - 15;
			const y = bounds.y + bounds.height / 2;
			const session = await page.context().newCDPSession(page);
			await session.send("Input.dispatchTouchEvent", {
				type: "touchStart",
				touchPoints: [{ x, y }],
			});
			for (const distance of [20, 50, 90, 135, 175]) {
				await session.send("Input.dispatchTouchEvent", {
					type: "touchMove",
					touchPoints: [{ x: x - distance, y }],
				});
			}
			await session.send("Input.dispatchTouchEvent", {
				type: "touchEnd",
				touchPoints: [],
			});
			await page.waitForFunction(
				() => (document.getElementById("project-years")?.scrollLeft ?? 0) > 100,
			);
			assert.equal(new URL(page.url()).hash, "");

			await open(page, "/about/?preview=timeline#year-2022");
			await page.waitForFunction(() => {
				const track = document
					.getElementById("project-years")
					?.getBoundingClientRect();
				const year = document
					.getElementById("year-2022")
					?.getBoundingClientRect();
				return (
					track &&
					year &&
					year.left >= track.left &&
					year.right <= track.right + 2
				);
			});
			await viewport
				.locator("#year-2022 .project-card")
				.filter({ hasText: "厨方 iOS" })
				.waitFor();
		},
		{ reduced: true, height: 850 },
	));

test("Open Source shows one responsive project card with six upstream logos", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/about/open-source/");
			const nav = page.getByRole("navigation", { name: "关于浏览" });
			assert.equal(
				await nav
					.getByRole("link", { name: "开源项目", exact: true })
					.getAttribute("aria-current"),
				"page",
			);
			const main = page.getByRole("main");
			await main
				.getByRole("heading", { name: "开源项目", exact: true })
				.waitFor();
			const projects = main.getByRole("region", { name: "站点使用的开源项目" });
			assert.equal(await main.locator(".card-base").count(), 1);
			assert.equal(
				await main.getByRole("link", { name: "GitHub", exact: true }).count(),
				0,
			);
			const rows = projects.getByRole("listitem");
			assert.equal(await rows.count(), 6);
			const columns = () =>
				projects
					.getByRole("list")
					.evaluate(
						(list) =>
							getComputedStyle(list).gridTemplateColumns.split(" ").length,
					);
			assert.equal(await columns(), 1);
			const logos = rows.locator("img");
			assert.deepEqual(
				await logos.evaluateAll((images) =>
					images.map((image) => image.getAttribute("src")),
				),
				[
					"/project-logos/astro.svg",
					"/project-logos/fuwari.png",
					"/project-logos/maplibre.png",
					"/project-logos/expressive-code.svg",
					"/project-logos/pagefind.png",
					"/project-logos/photoswipe.png",
				],
			);
			await logos.evaluateAll((images) =>
				Promise.all(
					images.map((image) => (image as HTMLImageElement).decode()),
				),
			);
			assert.equal(
				await rows
					.nth(0)
					.getByRole("link", { name: /^Astro/ })
					.getAttribute("href"),
				"https://astro.build/",
			);
			assert.equal(
				await rows
					.nth(1)
					.getByRole("link", { name: /^Fuwari/ })
					.getAttribute("href"),
				"https://github.com/saicaca/fuwari",
			);
			assert.equal(
				await projects
					.getByRole("link", { name: /MapLibre GL JS/ })
					.getAttribute("href"),
				"https://maplibre.org/maplibre-gl-js/docs/",
			);
			await page.setViewportSize({ width: 1440, height: 850 });
			assert.equal(await columns(), 3);
			await nav.getByRole("link", { name: "我", exact: true }).click();
			await page.waitForURL(url("/about/"));
			await page.getByRole("region", { name: "项目时间线" }).waitFor();
		},
		{ reduced: true },
	));

test("Home and About share the greeting, and Home removes the job-title sentence", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/");
			const home = page.getByRole("region", { name: "orangeboy", exact: true });
			await home.getByText("你好，我是", { exact: true }).waitFor();
			assert.equal(await home.getByText(/一名全栈开发者。/).count(), 0);
			await home
				.getByText("这里收着写过的代码、走过的路，还有一些正在发生的生活。", {
					exact: true,
				})
				.waitFor();
			await home.getByRole("link", { name: "关于我", exact: true }).click();
			await page.waitForURL(url("/about/"));
			const about = page.getByRole("region", {
				name: "orangeboy",
				exact: true,
			});
			await about.getByText("你好，我是", { exact: true }).waitFor();
			assert.equal(
				await about.getByText("全栈开发", { exact: true }).count(),
				0,
			);
		},
		{ reduced: true, height: 850 },
	));

test("Friends uses a single list of themed external links", () =>
	withPage(320, async (page) => {
		await open(page, "/friends/");
		const friends = page.getByRole("region", { name: "友链", exact: true });
		const first = friends.getByRole("link", { name: /^清北博客/ });
		const second = friends.getByRole("link", { name: /^SaltroPing/ });
		await first.waitFor();
		assert.equal(await first.getAttribute("href"), "https://blog.tsinbei.com");
		assert.equal(
			await second.getAttribute("href"),
			"https://www.saltroping.com",
		);
		assert.match(
			(await first.getAttribute("class")) ?? "",
			/\bactivity-card-row\b/,
		);
		assert.match(
			(await second.getAttribute("class")) ?? "",
			/\bactivity-card-row\b/,
		);
		const firstBounds = await first.boundingBox();
		const secondBounds = await second.boundingBox();
		assert(firstBounds && secondBounds);
		assert.equal(firstBounds.x, secondBounds.x);
		assert(firstBounds.y + firstBounds.height <= secondBounds.y);
	}));
