import { afterAll, beforeAll, test } from "bun:test";
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { browserSuite } from "./browser";

const { start, close, open, withPage } = browserSuite();
beforeAll(start);
afterAll(close);

const first = "/posts/hello-blog/";
const second = "/posts/android-boot-launcher-introduction/";
const endpoint = "https://cdn.busuanzi.cc/api.php";

function counter(key: string) {
	return `[data-busuanzi-counter="${key}"]`;
}

async function navigate(page: Page, path: string) {
	await page.evaluate((destination) => {
		void window.swup?.navigate(destination);
	}, path);
	await page.waitForURL((target) => target.pathname === path);
}

test("Busuanzi counts each actual article navigation without displaying footer statistics", () =>
	withPage(390, async (page) => {
		const visits: string[] = [];
		await page.route(endpoint, async (route) => {
			const body = route.request().postDataJSON() as { url: string };
			visits.push(new URL(body.url).pathname);
			await route.fulfill({
				json: {
					busuanzi_page_pv: visits.length * 10,
					busuanzi_site_pv: 1200 + visits.length,
					busuanzi_site_uv: "456",
				},
				headers: { "access-control-allow-origin": "*" },
			});
		});
		await open(page, first);
		await page
			.locator(counter("page_pv"))
			.filter({ hasText: "10 次浏览" })
			.waitFor();
		assert.equal(await page.locator(counter("site_pv")).count(), 0);
		assert.equal(await page.locator(counter("site_uv")).count(), 0);

		await navigate(page, second);
		await page
			.locator(counter("page_pv"))
			.filter({ hasText: "20 次浏览" })
			.waitFor();
		assert.equal(await page.locator(counter("site_pv")).count(), 0);
		assert.equal(await page.locator(counter("site_uv")).count(), 0);
		assert.deepEqual(visits, [first, second]);

		await navigate(page, first);
		await page
			.locator(counter("page_pv"))
			.filter({ hasText: "30 次浏览" })
			.waitFor();
		assert.deepEqual(visits, [first, second, first]);

		// A change in query or fragment must not inflate the article's count.
		await page.evaluate((destination) => {
			void window.swup?.navigate(destination);
		}, `${first}?source=test`);
		await page.waitForURL((target) => target.search === "?source=test");
		await page
			.locator(counter("page_pv"))
			.filter({ hasText: "30 次浏览" })
			.waitFor();
		await page.evaluate(() => {
			location.hash = "post-container";
		});
		await page.waitForURL((target) => target.hash === "#post-container");
		assert.deepEqual(visits, [first, second, first]);
	}));

test("Busuanzi does not render stale responses or fake zero on failure", () =>
	withPage(1440, async (page) => {
		let releaseFirst!: () => void;
		const firstResponse = new Promise<void>((resolve) => {
			releaseFirst = resolve;
		});
		const visits: string[] = [];
		await page.route(endpoint, async (route) => {
			const body = route.request().postDataJSON() as { url: string };
			const path = new URL(body.url).pathname;
			visits.push(path);
			if (path === first) {
				await firstResponse;
				await route.fulfill({
					json: { busuanzi_page_pv: 999, busuanzi_site_pv: 999 },
					headers: { "access-control-allow-origin": "*" },
				});
			} else {
				await route.fulfill({
					status: 503,
					headers: { "access-control-allow-origin": "*" },
				});
			}
		});
		await open(page, first);
		await page.waitForFunction(
			(selector) => document.querySelector<HTMLElement>(selector)?.hidden,
			counter("page_pv"),
		);
		const failedResponse = page.waitForResponse(
			(response) => response.url() === endpoint && response.status() === 503,
		);
		await navigate(page, second);
		await failedResponse;
		const staleResponse = page.waitForResponse(
			(response) => response.url() === endpoint && response.status() === 200,
		);
		releaseFirst();
		await staleResponse;
		await page.waitForTimeout(100);
		assert.deepEqual(visits, [first, second]);
		assert(await page.locator(counter("page_pv")).isHidden());
		assert.equal(await page.locator(counter("site_pv")).count(), 0);
		assert.equal(await page.locator(counter("site_uv")).count(), 0);
	}));
