import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { type Browser, chromium } from "playwright";
import sharp from "sharp";
import {
	activityCategoryPath,
	activityMapPreviewDirectory,
	activityTabs,
} from "../features/activities/data/activity-links";
import {
	activityMapPreviewSize,
	activityMapPreviewViewports,
} from "../features/activities/map/map-preview-sizes";

const variants = activityMapPreviewViewports.flatMap((viewport) =>
	(["light", "dark"] as const).map((theme) => ({ ...viewport, theme })),
);
const concurrentCaptures = 4;
const origin = "http://activity-map-preview.test";

function isMapProvider(hostname: string) {
	return (
		hostname === "tiles.openfreemap.org" || hostname.endsWith(".cartocdn.com")
	);
}

async function captureMap(
	browser: Browser,
	root: string,
	pageUrl: URL,
	base: string,
	variant: (typeof variants)[number],
) {
	const { theme, width, height } = variant;
	const mobile = width <= 800;
	const page = await browser.newPage({
		viewport: { width, height },
		deviceScaleFactor: mobile ? 2 : 1,
		isMobile: mobile,
		hasTouch: mobile,
		colorScheme: theme,
		locale: "zh-CN",
		reducedMotion: "reduce",
		serviceWorkers: "block",
	});
	try {
		await page.route("**/*", async (route) => {
			const target = new URL(route.request().url());
			if (target.origin !== origin) {
				return isMapProvider(target.hostname)
					? route.continue()
					: route.abort();
			}
			const pathname = decodeURIComponent(target.pathname.slice(base.length));
			const asset = resolve(
				root,
				pathname || ".",
				target.pathname.endsWith("/") ? "index.html" : "",
			);
			if (
				!target.pathname.startsWith(base) ||
				!asset.startsWith(`${root}${sep}`)
			)
				return route.abort();
			try {
				await route.fulfill({ path: asset });
			} catch {
				await route.fulfill({ status: 404, body: "" });
			}
		});
		let hasTiles = false;
		page.on("response", (response) => {
			const target = new URL(response.url());
			if (
				response.ok() &&
				isMapProvider(target.hostname) &&
				/\/\d+\/\d+\/\d+\.(?:pbf|mvt)$/.test(target.pathname)
			) {
				hasTiles = true;
			}
		});
		const response = await page.goto(pageUrl.href, {
			waitUntil: "domcontentloaded",
			timeout: 15_000,
		});
		if (!response?.ok()) throw new Error(`Could not open ${pageUrl.pathname}`);
		const map = page.locator(".activity-map[data-map-visible]");
		await map.waitFor({ timeout: 15_000 });
		if (!hasTiles) throw new Error("No basemap tiles loaded");
		const screenshot = await map.screenshot({
			timeout: 5000,
			style:
				".activity-toolbar, .activity-panel, .maplibregl-control-container { visibility: hidden !important; }",
		});
		return await sharp(screenshot).webp({ quality: 76 }).toBuffer();
	} finally {
		await page.close();
	}
}

export function activityMapPreviews(): AstroIntegration {
	let base = "/";
	return {
		name: "activity-map-previews",
		hooks: {
			"astro:config:done": ({ config }) => {
				base = `${config.base.replace(/\/$/, "")}/`;
			},
			"astro:build:done": async ({ dir, logger }) => {
				const root = resolve(fileURLToPath(dir));
				const categories = await Promise.all(
					activityTabs
						.filter((kind) => kind !== "other")
						.map(async (kind) => {
							const category = activityCategoryPath(kind);
							const html = await readFile(
								join(root, category, "index.html"),
								"utf8",
							);
							return {
								kind,
								category,
								hasPreview: html.includes(
									`data-activity-map-preview="${kind}"`,
								),
							};
						}),
				);
				const previews = categories.filter(({ hasPreview }) => hasPreview);
				if (!previews.length) return;
				const browser = await chromium
					.launch({
						args: ["--enable-unsafe-swiftshader"],
					})
					.catch((error: unknown) => {
						logger.warn(
							`Could not start the browser for map previews: ${error}`,
						);
					});
				const blank = await sharp({
					create: {
						width: 1,
						height: 1,
						channels: 4,
						background: "transparent",
					},
				})
					.webp()
					.toBuffer();
				try {
					for (const { kind, category } of previews) {
						const directory = join(root, activityMapPreviewDirectory(kind));
						const pageUrl = new URL(`${base}${category.slice(1)}`, origin);
						await mkdir(directory, { recursive: true });
						for (
							let start = 0;
							start < variants.length;
							start += concurrentCaptures
						) {
							await Promise.all(
								variants
									.slice(start, start + concurrentCaptures)
									.map(async (variant) => {
										const name = `${activityMapPreviewSize(variant)}-${variant.theme}`;
										const image = browser
											? await captureMap(
													browser,
													root,
													pageUrl,
													base,
													variant,
												).catch((error: unknown) => {
													logger.warn(
														`Could not capture ${kind}/${name}: ${error}`,
													);
													return blank;
												})
											: blank;
										await writeFile(join(directory, `${name}.webp`), image);
									}),
							);
						}
					}
				} finally {
					await browser?.close();
				}
			},
		},
	};
}
