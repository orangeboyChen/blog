import { afterAll, beforeAll, test } from "bun:test";
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { browserSuite } from "./browser";

const { start, close, open, withPage, url } = browserSuite();
beforeAll(start);
afterAll(close);
const launcher = "/posts/android-boot-launcher-introduction/";
const noCover = "/posts/hello-blog/";
const suffix = " · orangeboy的小窝";

test("A Markdown article renders diagrams, math, code and its GitHub discussion", () =>
	withPage(1440, async (page) => {
		await open(page, "/posts/passkey-theory-and-development-intro/");
		const article = page.locator(".markdown-content");
		await article.locator(".katex-display .katex-html").first().waitFor();
		await article.locator(".expressive-code pre").first().waitFor();
		await article.locator("picture source[id^=mermaid-dark-]").first().waitFor({
			state: "attached",
		});
		await article.locator(".card-github").first().waitFor();
		const widget = page.locator("giscus-widget iframe");
		await widget.waitFor({ state: "attached" });
		const src = await widget.getAttribute("src");
		assert(src);
		const discussion = new URL(src);
		assert.equal(discussion.origin, "https://giscus.app");
		assert.equal(discussion.searchParams.get("repo"), "orangeboyChen/blog");
		assert.equal(discussion.searchParams.get("category"), "Comments");
		assert.equal(discussion.searchParams.get("term"), await page.title());
	}));

const ready = (page: Page) =>
	page.locator("article-filters[data-filter-ready]").waitFor();
const chip = (page: Page, name: "category" | "tag", value: string) =>
	page.locator("article-filters label").filter({
		has: page.locator(`input[name="${name}"][value="${value}"]`),
	});
const selectedTags = (page: Page) =>
	page
		.locator('article-filters input[name="tag"]:checked')
		.evaluateAll((inputs) =>
			inputs.map((node) => (node as HTMLInputElement).value).sort(),
		);
const rows = (page: Page) =>
	page.locator("[data-article-post]").evaluateAll((elements) =>
		elements.map((node) => {
			const row = node as HTMLElement;
			return {
				url: row.querySelector("a")?.getAttribute("href"),
				tag: JSON.parse(row.dataset.tags ?? "[]") as string[],
				category: row.dataset.category,
				visible: !row.hidden,
				currentPage: row.hasAttribute("data-current-page"),
			};
		}),
	);

test("The category chips show count pills and select one category", () =>
	withPage(
		1440,
		async (page) => {
			await open(page, "/articles/");
			await ready(page);
			const filter = page.getByRole("region", { name: "筛选文章" });
			assert.deepEqual(await filter.locator("legend").allTextContents(), [
				"分类",
				"标签",
			]);
			const posts = await rows(page);
			const counts = await filter
				.locator('label:has([name="category"])')
				.evaluateAll((labels) =>
					labels.map((label) => ({
						category: label.querySelector("input")?.value ?? "",
						count: Number(label.querySelector("small")?.textContent),
						radius: Number.parseFloat(
							getComputedStyle(label.querySelector("small") as HTMLElement)
								.borderRadius,
						),
					})),
				);
			for (const { category, count, radius } of counts) {
				assert.equal(
					count,
					category
						? posts.filter((post) => post.category === category).length
						: posts.length,
				);
				assert(radius > 0);
			}
			await chip(page, "category", "开发").click();
			await chip(page, "category", "生活").click();
			assert.equal(
				await filter.locator('input[name="category"]:checked').inputValue(),
				"生活",
			);
			assert.deepEqual(
				(await rows(page))
					.filter(({ visible }) => visible)
					.map(({ url }) => url),
				posts
					.filter(({ category }) => category === "生活")
					.map(({ url }) => url),
			);
			assert.equal(
				await page.locator("[data-article-pagination]").isVisible(),
				false,
			);
			assert.equal(
				await filter.getByText("清除筛选", { exact: true }).count(),
				0,
			);
		},
		{ reduced: true },
	));

test("Only tags from the chosen category appear and incompatible selections clear", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/articles/?category=开发&tag=Go");
			await ready(page);
			assert.deepEqual(await selectedTags(page), ["Go"]);
			await chip(page, "category", "生活").click();
			const visibleTags = await page
				.locator("[data-article-tags] label:visible input")
				.evaluateAll((inputs) =>
					inputs.map((input) => (input as HTMLInputElement).value).sort(),
				);
			const expected = new Set(
				(await rows(page))
					.filter(({ category }) => category === "生活")
					.flatMap(({ tag }) => tag),
			);
			assert.deepEqual(visibleTags, [...expected].sort());
			assert.equal(new URL(page.url()).searchParams.has("tag"), false);
			await chip(page, "tag", "年度总结").click();
			await chip(page, "category", "").click();
			assert.deepEqual(await selectedTags(page), ["年度总结"]);
			assert.equal(
				await page.evaluate(() => document.documentElement.scrollWidth),
				390,
			);
		},
		{ reduced: true },
	));

test(
	"Multiple tags match across pages and survive archive navigation and browser Back",
	() =>
		withPage(
			1440,
			async (page) => {
				await open(page, "/articles/");
				await ready(page);
				await chip(page, "tag", "Go").click();
				await chip(page, "tag", "年度总结").click();
				const tags = ["Go", "年度总结"];
				const verify = async () => {
					assert.deepEqual(await selectedTags(page), tags);
					assert.deepEqual(
						new URL(page.url()).searchParams.getAll("tag").sort(),
						tags,
					);
					const posts = await rows(page);
					assert.deepEqual(
						posts.filter(({ visible }) => visible).map(({ url }) => url),
						posts
							.filter(({ tag }) =>
								tags.some((selected) => tag.includes(selected)),
							)
							.map(({ url }) => url),
					);
					assert(
						posts.some(({ visible, currentPage }) => visible && !currentPage),
					);
					assert.equal(
						await page.locator("[data-article-pagination]").isVisible(),
						false,
					);
				};
				await verify();
				await page
					.getByRole("navigation", { name: "文章浏览" })
					.getByRole("link", { name: "归档" })
					.click();
				await page.waitForURL(url("/articles/archive/"));
				await page.locator("#main-grid a[href^='/posts/']").first().waitFor();
				await page.goBack();
				await ready(page);
				await verify();
				await chip(page, "tag", "Go").click();
				await chip(page, "tag", "年度总结").click();
				assert(await page.locator("[data-article-pagination]").isVisible());
				assert.equal(new URL(page.url()).search, "");
			},
			{ reduced: true },
		),
	14_000,
);

test("A filtered deep link hides unfiltered results before scripts settle", () =>
	withPage(
		390,
		async (page) => {
			await page.addInitScript(() => {
				const unfiltered = () => {
					const results = document.querySelector(".article-filter-results");
					if (results && getComputedStyle(results).visibility === "visible") {
						const visible = [
							...results.querySelectorAll<HTMLElement>(
								"[data-article-post]:not([hidden])",
							),
						];
						if (
							visible.some(
								(post) =>
									!(JSON.parse(post.dataset.tags ?? "[]") as string[]).includes(
										"Go",
									),
							)
						) {
							document.documentElement.dataset.unfilteredFlash = "true";
						}
					}
					requestAnimationFrame(unfiltered);
				};
				requestAnimationFrame(unfiltered);
			});
			await open(page, "/articles/?tag=Go");
			await ready(page);
			assert.deepEqual(await selectedTags(page), ["Go"]);
			assert.equal(
				await page.locator("html").getAttribute("data-unfiltered-flash"),
				null,
			);
			assert((await rows(page)).some(({ visible }) => visible));
		},
		{ reduced: true, slow: true },
	));

test(
	"Article detail places its back link above the article body and metadata links open filtered posts",
	() =>
		withPage(
			390,
			async (page) => {
				await open(page, launcher);
				const back = page.getByRole("link", {
					name: "返回文章列表",
					exact: true,
				});
				const card = page.locator("#post-container");
				const backBox = await back.boundingBox();
				const cardBox = await card.boundingBox();
				assert(backBox && cardBox);
				assert(backBox.y + backBox.height <= cardBox.y);
				assert.equal(await page.locator("#navbar .article-back").count(), 0);
				assert(Math.abs(cardBox.x) < 1 && Math.abs(cardBox.width - 390) < 1);
				await card.locator('a[href="/articles/?tag=Android"]').first().click();
				await ready(page);
				assert.deepEqual(await selectedTags(page), ["Android"]);
				await page.goBack();
				await back.click();
				await page.waitForURL(url("/articles/"));
				await ready(page);
				assert.deepEqual(await selectedTags(page), []);
			},
			{ reduced: true },
		),
	14_000,
);

test(
	"Browser titles use the site suffix except on the homepage",
	() =>
		withPage(
			1440,
			async (page) => {
				for (const [path, title] of [
					["/", "orangeboy的小窝"],
					["/articles/", `文章${suffix}`],
					["/articles/archive/", `归档${suffix}`],
					["/activities/", `活动${suffix}`],
					["/about/", `关于${suffix}`],
					["/friends/", `友链${suffix}`],
				]) {
					await open(page, path);
					assert.equal(await page.title(), title);
				}
				await open(page, launcher);
				assert((await page.title()).endsWith(suffix));
			},
			{ reduced: true },
		),
	18_000,
);

test("Article covers appear before the body and replace the banner while uncovered articles reuse the homepage wallpaper", () =>
	withPage(
		390,
		async (page) => {
			await open(page, "/");
			const homeSource = await page
				.locator("#home-wallpaper img")
				.getAttribute("src");
			await open(page, launcher);
			const banner = page.locator("#banner-wrapper.article-banner");
			const image = banner.locator("img");
			const coverSource = await image.getAttribute("src");
			assert(coverSource && coverSource !== homeSource);
			assert.equal(
				await page.locator('head link[as="image"]').getAttribute("href"),
				coverSource,
			);
			assert.equal(
				await image.evaluate((node) => getComputedStyle(node).objectPosition),
				"50% 0%",
			);
			assert(
				Number(
					await banner.evaluate(
						(node) => getComputedStyle(node, "::after").opacity,
					),
				) >= 0.3,
			);
			const cover = page.locator("article#post-container #post-cover img");
			await cover.waitFor();
			const coverBounds = await cover.boundingBox();
			const bodyBounds = await page.locator(".markdown-content").boundingBox();
			assert(coverBounds && bodyBounds && coverBounds.height > 0);
			assert(coverBounds.y + coverBounds.height <= bodyBounds.y);
			assert.equal(await page.locator("#banner-credit").count(), 0);
			await open(page, noCover);
			assert.equal(await banner.locator("img").getAttribute("src"), homeSource);
			assert.equal(await page.locator("#post-cover").count(), 0);
			assert.equal(await page.locator("#banner-credit").count(), 1);
		},
		{ reduced: true },
	));

for (const width of [390, 1440]) {
	test(`Long code lines scroll horizontally while line numbers remain pinned at ${width}px`, () =>
		withPage(
			width,
			async (page) => {
				await open(
					page,
					width < 600
						? launcher
						: "/posts/kotlin-native-compiler-02-objective-c-runtime-1/",
				);
				const blocks = page.locator(".expressive-code pre:has(.gutter > .ln)");
				const index = await blocks.evaluateAll((nodes) =>
					nodes.findIndex((pre) => pre.scrollWidth - pre.clientWidth > 80),
				);
				assert(
					index >= 0,
					"The fixture article must contain an overflowing line.",
				);
				const block = blocks.nth(index);
				await block.scrollIntoViewIfNeeded();
				const bounds = await block.boundingBox();
				assert(bounds);
				const gutter = block.locator(".gutter").first();
				const firstX = (await gutter.boundingBox())?.x ?? 0;
				assert.equal(
					await block
						.locator(".ec-line > .code")
						.first()
						.evaluate((code) => getComputedStyle(code).whiteSpace),
					"pre",
				);
				if (width < 600) {
					const session = await page.context().newCDPSession(page);
					const y = bounds.y + Math.min(bounds.height / 2, 26);
					await session.send("Input.dispatchTouchEvent", {
						type: "touchStart",
						touchPoints: [{ x: 285, y }],
					});
					for (const x of [270, 255, 240, 220, 200, 180, 160]) {
						await session.send("Input.dispatchTouchEvent", {
							type: "touchMove",
							touchPoints: [{ x, y }],
						});
					}
					await session.send("Input.dispatchTouchEvent", {
						type: "touchEnd",
						touchPoints: [],
					});
				} else {
					const point = await block.evaluate((pre) => {
						const rect = pre.getBoundingClientRect();
						const x = rect.left + rect.width / 2;
						for (
							let y = Math.max(1, rect.top + 8);
							y < Math.min(innerHeight, rect.bottom - 8);
							y += 12
						) {
							if (document.elementFromPoint(x, y)?.closest("pre") === pre)
								return { x, y };
						}
						return null;
					});
					assert(
						point,
						"A code block must receive the desktop wheel event rather than another overlay.",
					);
					await page.mouse.move(point.x, point.y);
					await page.mouse.wheel(210, 0);
				}
				await page.waitForFunction(
					(i) =>
						(document.querySelectorAll(
							".expressive-code pre:has(.gutter > .ln)",
						)[i]?.scrollLeft ?? 0) > 20,
					index,
				);
				assert(Math.abs(((await gutter.boundingBox())?.x ?? 0) - firstX) < 1);
				assert.equal(await page.evaluate(() => window.scrollX), 0);
			},
			{ reduced: true, height: 850 },
		));
}

test(
	"The copy control copies the code and the entire code palette follows the site theme",
	() =>
		withPage(
			390,
			async (page) => {
				await page
					.context()
					.grantPermissions(["clipboard-read", "clipboard-write"], {
						origin: new URL(url("/")).origin,
					});
				await open(page, launcher);
				const block = page
					.locator(".expressive-code pre:has(.gutter > .ln)")
					.first();
				const button = block.getByRole("button", { name: "Copy code" });
				const colors = () =>
					block.evaluate((pre) => {
						const style = (selector: string) => {
							const element = pre.querySelector(selector);
							if (!element) throw new Error(`Missing code element ${selector}`);
							return getComputedStyle(element);
						};
						return {
							background: getComputedStyle(pre).backgroundColor,
							gutter: style(".gutter").backgroundColor,
							token: style('.code span[style*="--0"]').color,
							copy: style(".copy-btn").color,
							button: style(".copy-btn").backgroundColor,
						};
					});
				const dark = await colors();
				await page.locator("#scheme-switch").click();
				await page.waitForFunction(
					() => !document.documentElement.classList.contains("dark"),
				);
				const light = await colors();
				for (const key of ["background", "token", "copy", "button"] as const)
					assert.notEqual(dark[key], light[key], key);
				assert.equal(light.gutter, light.background);
				assert.equal(dark.gutter, dark.background);
				await button.click();
				const expected = await block
					.locator(".ec-line .code")
					.allTextContents();
				const clipboard = await page.evaluate(() =>
					navigator.clipboard.readText(),
				);
				assert.equal(clipboard.trim(), expected.join("\n").trim());
				assert(await button.locator(".success-icon").isVisible());
			},
			{ reduced: true, colorScheme: "dark" },
		),
	12_000,
);

test("A flattened article body still tracks the active heading in its table of contents", () =>
	withPage(
		1440,
		async (page) => {
			await open(page, "/posts/return-to-running/");
			await page.locator('h2[id="4"]').evaluate((heading) => {
				window.scrollTo(0, heading.getBoundingClientRect().top + scrollY);
			});
			const entry = page.locator('#toc a[href="#4"]');
			await page.waitForFunction(() =>
				document
					.querySelector('#toc a[href="#4"]')
					?.classList.contains("visible"),
			);
			assert.equal(await entry.getAttribute("href"), "#4");
		},
		{ reduced: true },
	));

test("The constrained table of contents follows an off-screen active heading", () =>
	withPage(
		1440,
		async (page) => {
			await open(page, "/posts/return-to-running/");
			const toc = page.locator("#toc-inner-wrapper");
			await toc.evaluate((element) => {
				element.style.height = "80px";
			});
			await page.locator('h2[id="5"]').evaluate((heading) => {
				window.scrollTo(0, heading.getBoundingClientRect().top + scrollY);
			});
			await page.waitForFunction(() => {
				const wrapper = document.getElementById("toc-inner-wrapper");
				const active = document.querySelector('#toc a[href="#5"].visible');
				return Boolean(
					wrapper &&
						active &&
						wrapper.scrollTop > 0 &&
						active.getBoundingClientRect().bottom <=
							wrapper.getBoundingClientRect().bottom + 1,
				);
			});
		},
		{ reduced: true },
	));
