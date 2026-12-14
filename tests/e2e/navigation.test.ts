import { afterAll, beforeAll, test } from "bun:test";
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { browserSuite } from "./browser";

const post = "/posts/android-boot-launcher-introduction/";
const browser = browserSuite();
beforeAll(browser.start);
afterAll(browser.close);

type Box = { x: number; y: number; w: number; h: number; opacity: number };
type Frame = {
	mapReplaced: boolean;
	path: string;
	mode: string;
	gap: number;
	logo: Box | null;
	primary: Box | null;
	secondary: Box | null;
	secondaryContent: Box | null;
	leavingContent: Box | null;
	homeTitlesRunning: boolean;
	theme: Box | null;
	search: Box | null;
	credit: Box | null;
	banner: Box | null;
	home: Box | null;
	wallpaper: Box | null;
	wallpaperSource: string | null;
	scene: Box | null;
	sceneCrop: string;
	sceneBanner: Box | null;
	cards: Box | null;
	map: Box | null;
	panel: Box | null;
	rowCount: number;
	innerSlide: string;
	selectionMotion: boolean;
	toolbarTransform: string;
	native: null | {
		toolbarWidth: number;
		oldToolbarOpacity: string;
		separate: string[];
		sceneAnimation: string;
		rootGeometryAnimation: string;
	};
};

declare global {
	interface Window {
		animationFrames: Frame[];
		visitFinished: boolean;
	}
}

async function withPage(
	width: number,
	run: (page: Page) => Promise<void>,
	options: { native?: boolean; reduced?: boolean; slow?: boolean } = {},
) {
	return browser.withPage(
		width,
		async (page) => {
			await page.addInitScript((native) => {
				if (!native)
					Object.defineProperty(document, "startViewTransition", {
						value: undefined,
					});
				window.animationFrames = [];
				let previousMap: Element | null = null;
				const frame = () => {
					const root = document.documentElement;
					const pick = (selector: string) => document.querySelector(selector);
					const css = (selector: string) => {
						const element = pick(selector);
						return element ? getComputedStyle(element) : null;
					};
					const box = (selector: string): Box | null => {
						const element = pick(selector);
						if (!element) return null;
						const style = getComputedStyle(element);
						const {
							x,
							y,
							width: w,
							height: h,
						} = element.getBoundingClientRect();
						return w && h && style.visibility === "visible"
							? { x, y, w, h, opacity: Number(style.opacity) }
							: null;
					};
					const mode = root.className;
					const currentMap = pick(".activity-map");
					const mapReplaced = Boolean(
						previousMap && currentMap && previousMap !== currentMap,
					);
					previousMap = currentMap;
					const group = getComputedStyle(
						root,
						"::view-transition-group(blog-toolbar)",
					);
					const hasSnapshot = group.animationName !== "none";
					if (window.animationFrames.length === 400)
						window.animationFrames.shift();
					window.animationFrames.push({
						path: location.pathname,
						mapReplaced,
						mode,
						gap: Number.parseFloat(css(".toolbar-start")?.columnGap ?? ""),
						logo: box(".site-logo"),
						primary: box(".site-nav"),
						secondary: box(".toolbar-secondary"),
						secondaryContent: box(
							".toolbar-secondary > .toolbar-segment-content",
						),
						leavingContent: box(".toolbar-content-leaving"),
						homeTitlesRunning: [
							...document.querySelectorAll(
								".home-updates .activity-card-title",
							),
						].some((element) =>
							element
								.getAnimations()
								.some((animation) => animation.playState === "running"),
						),
						theme: box(".theme-control"),
						search: box("#search-bar") ?? box("#search-switch"),
						credit: box("#banner-credit"),
						banner: box("#banner-wrapper"),
						home: box("#home-wallpaper"),
						wallpaper: box("#transition-wallpaper"),
						wallpaperSource:
							pick("#transition-wallpaper img")?.getAttribute("src") ?? null,
						scene: box(".wallpaper-crossfade"),
						sceneCrop: css(".wallpaper-crossfade img")?.objectPosition ?? "",
						sceneBanner: box(".wallpaper-crossfade .site-wallpaper"),
						cards: box("#main-grid"),
						map: box(".activity-map"),
						panel: box(".activity-panel"),
						rowCount: document.querySelectorAll(
							".activity-panel [data-activity-id]",
						).length,
						innerSlide: css(".toolbar-segment-content")?.transform ?? "none",
						selectionMotion:
							pick('.section-nav [aria-current="page"]')
								?.getAnimations()
								.some(
									(animation) =>
										"transitionProperty" in animation &&
										animation.transitionProperty === "background-color",
								) ?? false,
						toolbarTransform: css(".toolbar-start")?.transform ?? "none",
						native: hasSnapshot
							? {
									toolbarWidth: Number.parseFloat(
										getComputedStyle(
											root,
											"::view-transition-new(blog-toolbar)",
										).width,
									),
									oldToolbarOpacity: getComputedStyle(
										root,
										"::view-transition-old(blog-toolbar)",
									).opacity,
									separate: [
										"blog-logo",
										"blog-menu-trigger",
										"blog-menu-links",
										"articles-nav",
										"activity-filters",
										"blog-wallpaper",
									].filter(
										(name) =>
											getComputedStyle(root, `::view-transition-group(${name})`)
												.animationName !== "none",
									),
									sceneAnimation: getComputedStyle(
										root,
										"::view-transition-new(root)",
									).animationName,
									rootGeometryAnimation: getComputedStyle(
										root,
										"::view-transition-group(root)",
									).animationName,
								}
							: null,
					});
					requestAnimationFrame(frame);
				};
				requestAnimationFrame(frame);
			}, options.native ?? true);
			await run(page);
		},
		options,
	);
}

async function open(page: Page, path: string) {
	await browser.open(page, path);
	await waitForPage(page);
}

async function waitForPage(page: Page) {
	await page.waitForFunction(
		() =>
			window.swup?.hooks &&
			!document.querySelector("astro-island[ssr] .site-menu"),
	);
	await page.evaluate(async () => {
		await document.fonts.ready;
		await document
			.querySelector<HTMLImageElement>(".site-wallpaper img")
			?.decode()
			.catch(() => undefined);
		window.visitFinished = false;
		window.swup?.hooks.on("visit:end", () => {
			window.visitFinished = true;
		});
	});
}

async function frames(page: Page) {
	await page.evaluate(
		() =>
			new Promise<void>((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
			),
	);
	return page.evaluate(() => window.animationFrames);
}

async function visit(
	page: Page,
	path: string,
	trigger?: () => Promise<unknown>,
) {
	await page.evaluate(() => {
		window.animationFrames = window.animationFrames.slice(-1);
		window.visitFinished = false;
	});
	if (trigger) await trigger();
	else
		await page.evaluate((destination) => {
			void window.swup?.navigate(destination);
		}, path);
	await page.waitForFunction(
		(destination) => location.pathname === destination && window.visitFinished,
		path,
	);
	return frames(page);
}

function near(actual: number, expected: number, context = "") {
	assert(
		Math.abs(actual - expected) < 0.85,
		`${context}: expected ${expected}, got ${actual}`,
	);
}

function assertGaps(recording: Frame[]) {
	const toolbarFrames = recording.filter(
		({ logo, primary, gap }) => logo && primary && Number.isFinite(gap),
	);
	assert(toolbarFrames.length > 2, "Toolbar should be present while sampling.");
	for (const { path, logo, primary, secondary, gap } of toolbarFrames) {
		if (!logo || !primary) continue;
		near(primary.x - logo.x - logo.w, gap, `${path} logo ↔ primary`);
		if (secondary)
			near(
				secondary.x - primary.x - primary.w,
				gap,
				`${path} primary ↔ secondary`,
			);
	}
}

function assertReverseWallpaper(
	recording: Frame[],
	direction: "expand" | "shrink",
) {
	const moving = recording.filter(
		({ wallpaper, wallpaperSource }) => wallpaper && wallpaperSource,
	);
	assert(moving.length > 2, `Missing wallpaper animation (${direction})`);
	const heights = moving.map(({ wallpaper }) => wallpaper?.h ?? 0);
	const expectedDirection = direction === "expand" ? 1 : -1;
	assert(
		((heights.at(-1) ?? 0) - heights[0]) * expectedDirection > 70,
		JSON.stringify(heights),
	);
	assert(
		heights.every(
			(height, index) =>
				index === 0 ||
				(height - heights[index - 1]) * expectedDirection >= -0.85,
		),
		JSON.stringify(heights),
	);
	assert(moving.every(({ logo }) => logo?.opacity === 1));
}

function assertOpacityReturn(recording: Frame[]) {
	assert(
		recording.every(
			({ wallpaper, mode }) =>
				!wallpaper && !mode.includes("home-wallpaper-expand"),
		),
	);
	const outgoing = recording.filter(({ scene }) => scene);
	if (outgoing.length) {
		assert(
			outgoing.some(
				({ scene, home }) =>
					home && scene && scene.opacity > 0.1 && scene.opacity < 0.9,
			),
			`Homepage wallpaper and article scene should overlap during the opacity transition. ${JSON.stringify(outgoing.map(({ scene, home, mode }) => [scene?.opacity, Boolean(home), mode]).slice(-8))}`,
		);
		const first = outgoing[0];
		for (const { sceneBanner, sceneCrop } of outgoing) {
			assert.deepEqual(
				sceneBanner,
				first.sceneBanner,
				"The outgoing wallpaper must keep its bounds.",
			);
			assert.equal(
				sceneCrop,
				first.sceneCrop,
				"The outgoing wallpaper must keep its crop.",
			);
		}
		return;
	}
	const native = recording.flatMap(({ native }) => (native ? [native] : []));
	assert(
		native.length > 1,
		"Article return should have a native or fallback crossfade.",
	);
	assert(
		native.every(
			({ sceneAnimation, rootGeometryAnimation, separate }) =>
				sceneAnimation === "backdrop-appear" &&
				rootGeometryAnimation === "none" &&
				!separate.length,
		),
	);
}

for (const width of [390, 1440]) {
	test(
		`toolbar gaps and synchronized navigation at ${width}px`,
		() =>
			withPage(
				width,
				async (page) => {
					await open(page, "/");
					const list = await visit(page, "/articles/");
					assertGaps(list);
					assert(
						list.some(
							({ path, innerSlide, secondary }) =>
								path === "/articles/" &&
								innerSlide !== "none" &&
								secondary &&
								secondary.opacity > 0 &&
								secondary.opacity < 1,
						),
						"The article subnav content should slide and fade as one animation.",
					);
					const scroll = await page.evaluate(() => {
						const track = document.getElementById("top-row");
						const navbar = document.getElementById("navbar-wrapper");
						window.scrollTo(
							0,
							(track?.offsetHeight ?? 0) - (navbar?.offsetHeight ?? 0) + 32,
						);
						return {
							y: window.scrollY,
							top: document
								.querySelector(".toolbar-start")
								?.getBoundingClientRect().top,
							height: document.documentElement.scrollHeight,
							viewport: innerHeight,
						};
					});
					assert((scroll.top ?? 0) < -5, JSON.stringify(scroll));
					const home = await visit(page, "/", () =>
						page
							.locator(".site-logo")
							.evaluate((element: HTMLAnchorElement) => element.click()),
					);
					assertGaps(home);
					assertOpacityReturn(home);
					const incoming = home.filter(
						({ path, home }) => path === "/" && home,
					);
					const widthKey = width < 600 ? "logo" : "primary";
					const finalWidth = incoming.at(-1)?.[widthKey]?.w;
					assert(
						incoming.some(
							(frame) =>
								frame[widthKey] &&
								finalWidth &&
								Math.abs(frame[widthKey].w - finalWidth) > 2 &&
								frame.toolbarTransform !== "none" &&
								frame.secondary &&
								frame.secondary.opacity > 0.1 &&
								frame.secondary.opacity < 0.9 &&
								frame.innerSlide !== "none",
						),
						`Width, row movement and secondary fade/slide should overlap on the same frames. ${JSON.stringify(incoming.slice(0, 12).map((frame) => [frame[widthKey]?.w, frame.toolbarTransform, frame.secondary?.opacity, frame.innerSlide]))}`,
					);

					await visit(page, "/articles/");
					const archive = await visit(page, "/articles/archive/", () =>
						page.getByRole("link", { name: "归档", exact: true }).click(),
					);
					assertGaps(archive);
					assert(
						archive.some(({ selectionMotion }) => selectionMotion),
						"Archive selection should animate.",
					);
					assert(
						archive.every(({ innerSlide }) => innerSlide === "none"),
						"Switching article tabs should leave their strip in place.",
					);
				},
				{ native: false },
			),
		20_000,
	);

	test(
		`About and home play opposite wallpaper and menu motions at ${width}px`,
		() =>
			withPage(width, async (page) => {
				await open(page, "/");
				const about = await visit(page, "/about/");
				assertGaps(about);
				assertReverseWallpaper(about, "shrink");
				const home = await visit(page, "/");
				assertGaps(home);
				assertReverseWallpaper(home, "expand");
				const widthKey = width < 600 ? "logo" : "primary";
				if (width >= 600) {
					const first =
						about.find(({ path }) => path === "/")?.[widthKey]?.w ?? 0;
					const last = about.at(-1)?.[widthKey]?.w ?? 0;
					assert(
						first - last > 80,
						`Desktop primary navigation should collapse on the way to About: ${first} → ${last}.`,
					);
					assert(
						home.some(
							({ path, primary }) =>
								path === "/" &&
								primary &&
								primary.w > last + 2 &&
								primary.w < first - 2,
						),
						"Desktop primary navigation should expand on its return to the homepage.",
					);
				}
			}),
		20_000,
	);

	test(
		`article detail → home and browser Back crossfade at ${width}px`,
		() =>
			withPage(width, async (page) => {
				await open(page, "/");
				const detail = await visit(page, post);
				assert(
					detail.some(({ scene, sceneCrop }) => scene && sceneCrop !== ""),
					"The outgoing wallpaper should fade on article entry.",
				);
				assert.equal(
					await page
						.locator("#banner-wrapper img")
						.evaluate((image) => getComputedStyle(image).objectPosition),
					"50% 0%",
				);
				const homeBack = await visit(page, "/", () =>
					page.evaluate(() => history.back()),
				);
				assertOpacityReturn(homeBack);
				await visit(page, post);
				const homeLink = await visit(page, "/", () =>
					page.locator(".site-logo").click(),
				);
				assertOpacityReturn(homeLink);
				assertGaps(homeLink);
				assertNativeToolbar(homeLink);
			}),
		20_000,
	);
}

function assertNativeToolbar(recording: Frame[]) {
	const active = recording.filter(({ native }) => native);
	assert(
		active.length > 1,
		"The native toolbar snapshot should span multiple frames.",
	);
	const last = recording.at(-1);
	assert(last?.logo && last.primary);
	const lastSegment = last.secondary ?? last.primary;
	const width = lastSegment.x + lastSegment.w - last.logo.x;
	for (const { native } of active) {
		assert(native);
		assert.deepEqual(native.separate, []);
		assert.equal(native.oldToolbarOpacity, "0");
		near(native.toolbarWidth, width, "Native toolbar snapshot width");
	}
}

for (const width of [320, 390, 820, 1440]) {
	test(
		`article ↔ activity subnav resizes while its contents crossfade at ${width}px`,
		() =>
			withPage(width, async (page) => {
				await open(page, "/articles/");
				// Leave enough frames to sample both ends of the interpolation on shared runners.
				const animation = await page.context().newCDPSession(page);
				await animation.send("Animation.enable");
				await animation.send("Animation.setPlaybackRate", {
					playbackRate: 0.35,
				});
				for (const destination of ["/activities/", "/articles/"]) {
					await page.getByRole("button", { name: "打开博客菜单" }).click();
					const link = page.locator(`#site-nav-panel a[href="${destination}"]`);
					const start = await page.locator(".toolbar-secondary").boundingBox();
					const recording = await visit(page, destination, () => link.click());
					assertGaps(recording);
					const arrived = recording.filter(({ map, banner }) =>
						destination === "/activities/" ? map : banner,
					);
					const end = await page.locator(".toolbar-secondary").boundingBox();
					assert(start && end);
					const change = end.width - start.width;
					assert(
						Math.abs(change) > 12,
						"The route controls should have different widths.",
					);
					const sizes = arrived.flatMap(({ secondary }) =>
						secondary ? [secondary.w] : [],
					);
					const progress = sizes.map((size) => (size - start.width) / change);
					const message = `${destination}, ${width}px: ${start.width} → ${end.width}; frames ${JSON.stringify(sizes)}`;
					assert(
						Math.abs(progress[0]) < 0.15,
						`The first new frame jumped in width. ${message}`,
					);
					assert(
						progress.some((value) => value > 0.15 && value < 0.4) &&
							progress.some((value) => value > 0.6 && value < 0.85),
						`The secondary shell must stretch through intermediate widths. ${message}`,
					);
					assert(
						progress.every(
							(value, index) =>
								index === 0 || value >= progress[index - 1] - 0.03,
						),
						`The secondary shell changed width out of order. ${message}`,
					);
					assert(
						arrived.some(
							({ secondary, secondaryContent, leavingContent }) =>
								secondary &&
								Math.abs(secondary.w - end.width) > 4 &&
								secondary.opacity === 1 &&
								secondaryContent &&
								secondaryContent.opacity > 0.15 &&
								secondaryContent.opacity < 0.85 &&
								leavingContent &&
								Math.abs(
									secondaryContent.opacity + leavingContent.opacity - 1,
								) < 0.03,
						),
						"The surface should remain opaque while its old and new content crossfade during the resize.",
					);
					assert(
						arrived.every(({ innerSlide }) => innerSlide === "none"),
						"Article and activity labels should crossfade in place.",
					);
					const mapFrames = recording.filter(({ map, panel }) => map && panel);
					assert(mapFrames.some(({ map }) => map && map.opacity < 0.01));
					assert(mapFrames.some(({ map }) => map && map.opacity > 0.99));
					for (const { map, panel } of mapFrames)
						assert(
							Math.abs((map?.opacity ?? 0) - (panel?.opacity ?? 0)) < 0.02,
							"Map and cards fade together on every frame.",
						);

					if (destination === "/activities/") {
						assert(
							arrived.some(
								({ map }) => map && map.opacity > 0.1 && map.opacity < 0.9,
							),
						);
						assert(
							arrived.every(
								({ map, mapReplaced }) => !mapReplaced || map?.opacity === 1,
							),
							"Hydration must preserve the map while its scene is fading in.",
						);
						const expected = await page
							.locator(".activity-panel [data-activity-id]")
							.count();
						assert(
							arrived.every(({ rowCount }) => rowCount === expected),
							"Activity rows must be present on the first destination frame.",
						);
						if (process.env.CI)
							assert(
								expected > 0,
								"CI should build with the synthetic activity feed.",
							);
						await page
							.locator(".activity-map[data-map-painted]")
							.waitFor({ state: "attached" });
					}
				}
			}),
		30_000,
	);
}

for (const width of [390, 1440]) {
	test(
		`homepage and activities switch without waiting for outgoing cards at ${width}px`,
		() =>
			withPage(width, async (page) => {
				await open(page, "/");
				const activities = await visit(page, "/activities/");
				assertGaps(activities);
				assertNativeToolbar(activities);
				assert(
					activities
						.filter(({ home }) => home)
						.every(({ cards }) => cards?.opacity === 1),
				);
				const home = await visit(page, "/");
				assertGaps(home);
				assertNativeToolbar(home);
				assert(
					home
						.filter(({ map }) => map)
						.every(({ panel }) => panel?.opacity === 1),
				);
			}),
		20_000,
	);
}

test(
	"A stable banner and photo credit stay put across inner pages",
	() =>
		withPage(1440, async (page) => {
			await open(page, "/articles/");
			const recording = await visit(page, "/about/");
			const first = recording[0];
			assert(first?.banner);
			assert(recording.length > 3);
			for (const frame of recording) {
				assert.deepEqual(frame.banner, first.banner);
				if (first.credit && frame.credit) {
					near(frame.credit.y, first.credit.y, "Photo credit top");
					near(
						frame.credit.x + frame.credit.w,
						first.credit.x + first.credit.w,
						"Photo credit right edge",
					);
					assert.equal(frame.credit.opacity, 1);
				}
				assert.equal(frame.wallpaper, null);
				assert.equal(frame.scene, null);
			}
		}),
	12_000,
);

for (const width of [390, 1440]) {
	test(
		`direct loads and refresh do not replay entrance animation at ${width}px`,
		() =>
			withPage(
				width,
				async (page) => {
					for (const path of ["/", "/articles/", post]) {
						await open(page, path);
						await page.reload();
						const recording = (await frames(page)).filter(
							({ logo, cards }) => logo && cards,
						);
						assert(recording.length > 2, path);
						const first = recording[0];
						for (const frame of recording) {
							assert.deepEqual(frame.logo, first.logo, path);
							assert.deepEqual(frame.theme, first.theme, path);
							assert.deepEqual(frame.search, first.search, path);
							assert.equal(frame.cards?.opacity, 1, path);
							assert.equal(frame.wallpaper, null, path);
							assert.equal(frame.scene, null, path);
							assert.equal(frame.native, null, path);
						}
					}

					await open(page, "/");
					await page.evaluate(() => {
						window.animationFrames.length = 0;
					});
					await page.locator("#scheme-switch").click();
					await page.waitForFunction(() => window.animationFrames.length >= 5);
					assert(
						(await frames(page)).every(
							({ homeTitlesRunning }) => !homeTitlesRunning,
						),
						"Recent activity and article titles should change theme without an entrance animation.",
					);
				},
				{ slow: true },
			),
		25_000,
	);
}

test(
	"Reduced motion skips page geometry and opacity animations",
	() =>
		withPage(
			390,
			async (page) => {
				await open(page, "/");
				for (const destination of [
					"/about/",
					"/",
					"/articles/",
					"/activities/",
					"/",
				]) {
					const recording = await visit(page, destination);
					assertGaps(recording);
					assert(
						recording.every(
							(frame) =>
								!frame.wallpaper &&
								!frame.scene &&
								!frame.native &&
								frame.innerSlide === "none" &&
								frame.toolbarTransform === "none",
						),
					);
				}
			},
			{ reduced: true },
		),
	15_000,
);

test(
	"The homepage header follows its scroll threshold after a client-side return",
	() =>
		withPage(390, async (page) => {
			await open(page, "/about/");
			await visit(page, "/");
			const scroll = () =>
				page.evaluate(() => {
					const toolbar = document
						.querySelector(".toolbar-start")
						?.getBoundingClientRect();
					const wallpaper = document
						.getElementById("home-wallpaper")
						?.getBoundingClientRect();
					const track = document.getElementById("top-row");
					const wrapper = document.getElementById("navbar-wrapper");
					return {
						y: toolbar?.y ?? 0,
						travel: (track?.offsetHeight ?? 0) - (wrapper?.offsetHeight ?? 0),
						wallpaper: wallpaper?.y,
						gutter: innerWidth - document.documentElement.clientWidth,
					};
				});
			const initial = await scroll();
			assert(
				initial.travel > 4,
				`The homepage should reserve a sticky interval above the cards. ${JSON.stringify(initial)}`,
			);
			await page.evaluate(
				(travel) => window.scrollTo(0, travel / 2),
				initial.travel,
			);
			const beforeThreshold = await scroll();
			near(
				beforeThreshold.y,
				initial.y,
				"Home header stays pinned before the cards reach it",
			);
			await page.evaluate(
				(travel) => window.scrollTo(0, travel + 25),
				initial.travel,
			);
			const afterThreshold = await scroll();
			assert(
				afterThreshold.y < initial.y - 15,
				"After the threshold the header moves with the cards.",
			);
			assert.equal(
				afterThreshold.wallpaper,
				initial.wallpaper,
				"Scrolling keeps the wallpaper fixed.",
			);
			assert.equal(
				afterThreshold.gutter,
				0,
				"The scroll indicator overlays the page.",
			);
		}),
	12_000,
);

test(
	"On mobile the activity sheet follows a pull past the top and resets scroll on tab changes",
	() =>
		withPage(390, async (page) => {
			await open(page, "/activities/");
			const panel = page.locator(".activity-panel");
			const card = panel.locator(".activity-card");
			await page.getByRole("button", { name: "活动", exact: true }).click();
			const short = (await panel.boundingBox())?.height ?? 0;
			await page.getByRole("button", { name: "拖动展开面板" }).click();
			await page.waitForFunction(() => {
				const panel = document.querySelector(".activity-panel.sheet-expanded");
				return panel
					?.getAnimations()
					.every((animation) => animation.playState !== "running");
			});
			const expanded = (await panel.boundingBox())?.height ?? 0;
			assert(expanded - short > 80);
			await card.evaluate((element) => {
				element.scrollTop = 0;
			});
			const start = await card.evaluate(
				(element) => element.getBoundingClientRect().top + 45,
			);
			const session = await page.context().newCDPSession(page);
			await session.send("Input.dispatchTouchEvent", {
				type: "touchStart",
				touchPoints: [{ x: 170, y: start }],
			});
			for (const offset of [15, 30, 55, 80, 110]) {
				await session.send("Input.dispatchTouchEvent", {
					type: "touchMove",
					touchPoints: [{ x: 170, y: start + offset }],
				});
			}
			await session.send("Input.dispatchTouchEvent", {
				type: "touchEnd",
				touchPoints: [],
			});
			await page.waitForFunction(
				() => !document.querySelector(".activity-panel.sheet-expanded"),
			);
			await page.waitForFunction((target) => {
				const panel = document.querySelector(".activity-panel");
				return (
					panel && Math.abs(panel.getBoundingClientRect().height - target) < 1
				);
			}, short);
			const handle = await page
				.getByRole("button", { name: "拖动展开面板" })
				.boundingBox();
			assert(handle);
			const x = handle.x + handle.width / 2;
			const y = handle.y + handle.height / 2;
			await page.mouse.move(x, y);
			await page.mouse.down();
			await page.mouse.move(x, y + 28, { steps: 4 });
			await page.waitForFunction(
				(height) =>
					(document.querySelector(".activity-panel")?.getBoundingClientRect()
						.height ?? height) <
					height - 3,
				short,
			);
			await page.mouse.up();
			await page.waitForFunction(
				(height) =>
					Math.abs(
						(document.querySelector(".activity-panel")?.getBoundingClientRect()
							.height ?? 0) - height,
					) < 1,
				short,
			);
			await card.evaluate((element) => {
				element.scrollTop = 80;
			});
			assert(await card.evaluate((element) => element.scrollTop > 0));
			await page.getByRole("button", { name: "目标", exact: true }).click();
			await page.getByRole("button", { name: "活动", exact: true }).click();
			assert.equal(await card.evaluate((element) => element.scrollTop), 0);
		}),
	12_000,
);

test(
	"About groups Me, Friends and Open Source under the same primary menu item",
	() =>
		withPage(320, async (page) => {
			await open(page, "/about/");
			const subnav = page.getByRole("navigation", { name: "关于浏览" });
			const items = subnav.getByRole("link");
			assert.deepEqual(
				await items
					.allTextContents()
					.then((labels) => labels.map((label) => label.trim())),
				["我", "友链", "开源项目"],
			);
			assert.equal(
				await subnav
					.getByRole("link", { name: "我", exact: true })
					.getAttribute("aria-current"),
				"page",
			);
			const primary = page.locator("#site-nav-panel");
			assert.equal(await primary.locator('a[href="/friends/"]').count(), 0);
			const friends = subnav.getByRole("link", { name: "友链", exact: true });
			const toFriends = await visit(page, "/friends/", () => friends.click());
			assertGaps(toFriends);
			assert(
				toFriends.some(({ selectionMotion }) => selectionMotion),
				"The Friends tab should animate its selection.",
			);
			assert.equal(await friends.getAttribute("aria-current"), "page");
			assert.equal(
				await primary.locator('[aria-current="page"]').getAttribute("href"),
				"/about/",
			);
			await page.reload();
			assert.equal(await friends.getAttribute("aria-current"), "page");
			await waitForPage(page);
			const openSource = subnav.getByRole("link", {
				name: "开源项目",
				exact: true,
			});
			const toOpenSource = await visit(page, "/about/open-source/", () =>
				openSource.click(),
			);
			assertGaps(toOpenSource);
			assert.equal(await openSource.getAttribute("aria-current"), "page");
			assert.equal(
				await primary.locator('[aria-current="page"]').getAttribute("href"),
				"/about/",
			);
			const toMe = await visit(page, "/about/", () =>
				subnav.getByRole("link", { name: "我", exact: true }).click(),
			);
			assertGaps(toMe);
			assert.equal(
				await subnav
					.getByRole("link", { name: "我", exact: true })
					.getAttribute("aria-current"),
				"page",
			);
		}),
	15_000,
);

test(
	"Archive starts with its year groups and has no visible card title",
	() =>
		withPage(1440, async (page) => {
			await open(page, "/articles/archive/");
			await page.locator('#main-grid a[href^="/posts/"]').first().waitFor();
			const title = page.getByRole("heading", { name: "归档", exact: true });
			assert.equal(await title.getAttribute("class"), "sr-only");
			assert.equal(
				await page
					.locator('.articles-nav [aria-current="page"]')
					.textContent()
					.then((value) => value?.trim()),
				"归档",
			);
			assert.equal(await page.locator("#main-grid .archive-clear").count(), 0);
		}),
	12_000,
);
