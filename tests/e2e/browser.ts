import assert from "node:assert/strict";
import {
	type Browser,
	type BrowserType,
	chromium,
	type Page,
} from "playwright";

const artwork = new URL(
	"../../src/assets/images/demo-banner.png",
	import.meta.url,
);
const mapBackground = {
	id: "background",
	type: "background",
	paint: { "background-color": "#d1dbd2" },
};

export function browserSuite(engine: BrowserType = chromium) {
	let server: ReturnType<typeof Bun.serve>;
	let browser: Browser;

	async function start() {
		assert(
			await Bun.file("dist/index.html").exists(),
			"Run bun run build before the browser tests.",
		);
		server = Bun.serve({
			hostname: "127.0.0.1",
			port: 0,
			async fetch(request) {
				const { pathname } = new URL(request.url);
				const file = Bun.file(
					`dist${pathname.endsWith("/") ? `${pathname}index.html` : pathname}`,
				);
				if (!(await file.exists())) {
					return new Response(null, { status: 404 });
				}
				return new Response(file);
			},
		});
		browser = await engine.launch();
	}

	async function close() {
		await browser?.close();
		await server?.stop(true);
	}

	const url = (path: string) => new URL(path, server.url).href;
	const activityDataUrl = (path: string) => (target: URL) =>
		target.origin === server.url.origin &&
		target.pathname === path &&
		/^[0-9a-f]{16}$/.test(target.searchParams.get("v") ?? "");

	async function withPage(
		width: number,
		run: (page: Page) => Promise<void>,
		options: {
			reduced?: boolean;
			slow?: boolean;
			colorScheme?: "light" | "dark";
			height?: number;
			mapAttribution?: boolean;
			userAgent?: string;
			basemapCache?: boolean;
		} = {},
	) {
		const page = await browser.newPage({
			viewport: { width, height: options.height ?? 735 },
			isMobile: width < 600,
			hasTouch: width < 600,
			reducedMotion: options.reduced ? "reduce" : "no-preference",
			colorScheme: options.colorScheme ?? (width < 600 ? "dark" : "light"),
			serviceWorkers: options.basemapCache ? "allow" : "block",
			userAgent: options.userAgent,
		});
		page.setDefaultTimeout(8000);
		const routes = options.basemapCache ? page.context() : page;
		await routes.route("**/*", async (route) => {
			const request = route.request();
			const target = new URL(request.url());
			if (target.origin === server.url.origin) {
				if (
					options.slow &&
					["font", "script"].includes(request.resourceType())
				) {
					await Bun.sleep(180);
				}
				return route.continue();
			}
			if (
				target.pathname.startsWith("/styles/") ||
				target.pathname.endsWith("/style.json")
			) {
				const attribution =
					'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors © <a href="https://carto.com/about-carto/">CARTO</a>';
				const sources = options.mapAttribution
					? {
							credits: {
								type: "geojson",
								data: { type: "FeatureCollection", features: [] },
								attribution,
							},
						}
					: {};
				const layers = options.mapAttribution
					? [
							mapBackground,
							{ id: "credits", type: "circle", source: "credits" },
						]
					: [mapBackground];
				return route.fulfill({
					json: { version: 8, sources, layers },
					headers: { "access-control-allow-origin": "*" },
				});
			}
			if (request.resourceType() === "image")
				return route.fulfill({ path: artwork.pathname });
			return route.abort();
		});
		try {
			await run(page);
		} finally {
			await page.close();
		}
	}

	async function open(page: Page, path: string) {
		const response = await page.goto(url(path), {
			waitUntil: "domcontentloaded",
		});
		assert(response?.ok(), path);
		await page.waitForFunction(
			() =>
				window.swup?.hooks &&
				!document.querySelector("astro-island[ssr] .site-menu"),
		);
	}

	return { start, close, open, url, activityDataUrl, withPage };
}
