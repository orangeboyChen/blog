import { afterAll, beforeAll, test } from "bun:test";
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { browserSuite } from "./browser";

const { start, close, open, withPage, url } = browserSuite();
beforeAll(start);
afterAll(close);

async function expectYear(page: Page, year: string, repository: string) {
	const tab = page.getByRole("tab", { name: year, exact: true });
	const panel = page.getByRole("tabpanel", { name: year, exact: true });
	await panel
		.locator(".project-card")
		.filter({ hasText: repository })
		.first()
		.waitFor();
	await page.waitForFunction((id) => {
		const item = document.getElementById(id);
		const viewport = item?.parentElement;
		return (
			item &&
			viewport &&
			Math.abs(
				item.getBoundingClientRect().left -
					viewport.getBoundingClientRect().left,
			) < 2
		);
	}, `year-${year}`);
	assert.equal(await tab.getAttribute("aria-selected"), "true");
	assert.equal(await page.getByRole("tabpanel").count(), 1);
	return panel;
}

test("About uses one column and preserves the original GitHub project cards when dragging between years", () =>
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
			await profile.getByText("全栈开发", { exact: true }).waitFor();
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

			const panel = await expectYear(page, "2026", "CodeBuddy2API");
			const cards = panel.locator(".project-card");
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
			assert(firstBounds.y < secondBounds.y);

			await first.scrollIntoViewIfNeeded();
			const bounds = await first.boundingBox();
			assert(bounds);
			const x = bounds.x + bounds.width * 0.7;
			const y = bounds.y + bounds.height / 2;
			await page.mouse.move(x, y);
			await page.mouse.down();
			await page.mouse.move(x - 125, y, { steps: 10 });
			const displacement = await panel.evaluate(
				(element) => element.parentElement?.scrollLeft ?? 0,
			);
			assert(displacement > 100, "drag moves the cards before release");
			await page.mouse.up();
			const older = await expectYear(page, "2025", "Ham Web");
			const ham = older.locator(".project-card").first();
			assert.equal(
				await ham.getAttribute("href"),
				"https://github.com/whu-ham/ham-web",
			);
			assert.equal(await ham.locator(".project-owner").innerText(), "whu-ham");
			assert.equal(
				page.context().pages().length,
				1,
				"dragging a GitHub card does not open its link",
			);

			await page.getByRole("tab", { name: "2025", exact: true }).focus();
			await page.keyboard.press("ArrowLeft");
			await expectYear(page, "2026", "CodeBuddy2API");
		},
		{ height: 850 },
	));

test("A native mobile swipe changes the year and its cards, with reload preserving the selection", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/about/");
			const panel = await expectYear(page, "2026", "CodeBuddy2API");
			const first = panel.locator(".project-card").first();
			await first.scrollIntoViewIfNeeded();
			const bounds = await first.boundingBox();
			assert(bounds);
			const x = bounds.x + bounds.width - 20;
			const y = bounds.y + bounds.height / 2;
			const session = await page.context().newCDPSession(page);
			await session.send("Input.dispatchTouchEvent", {
				type: "touchStart",
				touchPoints: [{ x, y }],
			});
			for (const distance of [20, 50, 90, 135, 180, 225]) {
				await session.send("Input.dispatchTouchEvent", {
					type: "touchMove",
					touchPoints: [{ x: x - distance, y }],
				});
			}
			await session.send("Input.dispatchTouchEvent", {
				type: "touchEnd",
				touchPoints: [],
			});
			await expectYear(page, "2025", "Ham Web");
			assert.equal(new URL(page.url()).hash, "#year-2025");

			await page.reload();
			await expectYear(page, "2025", "Ham Web");
			await open(page, "/about/?preview=timeline#year-2022");
			await expectYear(page, "2022", "厨方 iOS");
		},
		{ reduced: true, height: 850 },
	));

test("Open Source credits link to Astro, Fuwari and the source of the blog", () =>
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
			assert.equal(
				await main
					.getByRole("link", { name: "Astro", exact: true })
					.getAttribute("href"),
				"https://astro.build/",
			);
			assert.equal(
				await main
					.getByRole("link", { name: "Fuwari", exact: true })
					.getAttribute("href"),
				"https://github.com/saicaca/fuwari",
			);
			assert.equal(
				await main
					.getByRole("link", { name: "本站源码", exact: true })
					.getAttribute("href"),
				"https://github.com/orangeboyChen/blog",
			);
			assert.equal(
				await main
					.getByRole("link", { name: /MapLibre GL JS/ })
					.getAttribute("href"),
				"https://maplibre.org/maplibre-gl-js/docs/",
			);
			await nav.getByRole("link", { name: "我", exact: true }).click();
			await page.waitForURL(url("/about/"));
			await page.getByRole("tablist", { name: "项目年份" }).waitFor();
		},
		{ reduced: true },
	));
