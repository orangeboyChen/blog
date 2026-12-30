import type {} from "@swup/scroll-plugin";
import {
	animateHeader,
	captureHeader,
	deferMapRendering,
	pageFadeDuration,
} from "@utils/navigation-animation";
import {
	applyMermaidDarkTheme,
	getHue,
	getStoredTheme,
	setHue,
	setTheme,
} from "@utils/setting-utils";
import { getArticlesSection, pathsEqual, url } from "@utils/url-utils";
import type { Visit } from "swup";
import { getSectionNavigation } from "@/components/navigation/section-navigation";
import {
	activityCategoryPath,
	activityTabs,
	isActivityDetailPath,
} from "@/features/activities/data/activity-links";
import { refreshPageViews } from "./busuanzi";
import "@/features/activities/map/map-preview-element";
import {
	initCustomScrollbar,
	initHomeNavbar,
	scrollFunction,
} from "./scroll-layout";
import { captureWallpaper, fadeWallpaper } from "./wallpaper-transition";

function setClickOutsideToClose(panel: string, ignores: string[]) {
	document.addEventListener("click", (event) => {
		const panelDom = document.getElementById(panel);
		const tDom = event.target;
		if (!(tDom instanceof Node)) return; // Ensure the event target is an HTML Node
		for (const ig of ignores) {
			const ie = document.getElementById(ig);
			if (ie === tDom || ie?.contains(tDom)) {
				return;
			}
		}
		panelDom?.classList.add("float-panel-closed");
	});
}

function isArticlePath(pathname: string) {
	return (
		Boolean(getArticlesSection(pathname)) || pathname.startsWith(url("/posts/"))
	);
}

function isActivitiesPath(pathname: string) {
	return (
		activityTabs.some((kind) =>
			pathsEqual(pathname, url(activityCategoryPath(kind))),
		) || isActivityDetailPath(pathname)
	);
}

setClickOutsideToClose("display-setting", [
	"display-setting",
	"display-settings-switch",
]);
setClickOutsideToClose("search-panel", [
	"search-panel",
	"search-bar",
	"search-switch",
]);

setTheme(getStoredTheme());
setHue(getHue());
initCustomScrollbar();
initHomeNavbar();
refreshPageViews();

const setup = () => {
	const swup = window.swup;
	if (!swup) return;
	const root = document.documentElement;
	const transitionImage = document.querySelector<HTMLImageElement>(
		"#transition-wallpaper img",
	);
	const articleScene = "#banner-wrapper, #main-grid";
	const activityScene = ".activity-map, .activity-panel";
	let previousHeader: ReturnType<typeof captureHeader> | undefined;
	let headerAnimations: Animation[] = [];
	const historyHeaders = new WeakMap<Visit, ReturnType<typeof captureHeader>>();
	let fadeSecondary = false;
	let slideArticleNav = false;
	let positionHeaderAfterScroll = false;
	let resetHeaderScroll = false;
	let crossfadeArticleWallpaper = false;
	let previousWallpaper: ReturnType<typeof captureWallpaper> | undefined;
	let wallpaperFade: Promise<void> | undefined;
	let heldStyles: Element[] = [];
	let resumeMapRendering: (() => void) | undefined;
	let sceneAnimations: Animation[] = [];
	let enteringSceneFade: ReturnType<typeof fadeMapScene>;
	const releaseStyles = (remove: boolean) => {
		for (const style of heldStyles) {
			if (remove) style.remove();
			else style.removeAttribute("data-transition-style");
		}
		heldStyles = [];
	};
	const clearSceneAnimations = () => {
		for (const animation of sceneAnimations) animation.cancel();
		sceneAnimations = [];
	};
	const clearWallpaperTransition = () => {
		root.classList.remove(
			"home-exit",
			"home-wallpaper-expand",
			"map-enter",
			"map-exit",
			"map-direct",
			"map-crossfade",
			"home-return",
			"article-scene-native",
		);
		transitionImage?.removeAttribute("src");
		previousWallpaper?.layer.remove();
		previousWallpaper = undefined;
		wallpaperFade = undefined;
		enteringSceneFade = undefined;
		crossfadeArticleWallpaper = false;
		clearSceneAnimations();
		fadeSecondary = false;
		slideArticleNav = false;
		positionHeaderAfterScroll = false;
		resetHeaderScroll = false;
		previousHeader = undefined;
	};
	const animatePageHeader = () => {
		if (!previousHeader) return;
		headerAnimations = animateHeader(previousHeader, {
			fadeSecondary,
			slideSecondary: slideArticleNav,
		});
	};
	function fadeMapScene(entering: boolean) {
		if (
			root.classList.contains("map-crossfade") ||
			!root.matches(".map-enter, .map-exit")
		)
			return;
		clearSceneAnimations();
		const mapScene = root.classList.contains(
			entering ? "map-enter" : "map-exit",
		);
		const duration = pageFadeDuration();
		sceneAnimations = Array.from(
			document.querySelectorAll(mapScene ? activityScene : articleScene),
			(element) =>
				element.animate([{ opacity: 0 }, { opacity: 1 }], {
					duration,
					direction: entering ? "normal" : "reverse",
					easing: "ease",
					fill: "both",
				}),
		);
		return Promise.allSettled(
			sceneAnimations.map((animation) => animation.finished),
		);
	}
	swup.hooks.before(
		"content:replace",
		(visit) => {
			if (!visit.to.document) return;
			// The old page can still paint while Swup loads the destination stylesheet.
			const selector = 'style, link[rel="stylesheet"]';
			const nextStyles = new Set(
				Array.from(
					visit.to.document.head.querySelectorAll(selector),
					(style) => style.outerHTML,
				),
			);
			heldStyles = Array.from(document.head.querySelectorAll(selector)).filter(
				(style) => !nextStyles.has(style.outerHTML),
			);
			for (const style of heldStyles)
				style.setAttribute("data-transition-style", "");
		},
		{ priority: -10 },
	);
	swup.hooks.on("content:replace", initCustomScrollbar);
	swup.hooks.on("page:view", refreshPageViews);
	swup.hooks.on("animation:out:end", (visit) => {
		// The head plugin can remove the outgoing page's styles during content replacement.
		if (crossfadeArticleWallpaper) {
			previousWallpaper = captureWallpaper(
				root.classList.contains("home-return"),
			);
		}
		if (
			visit.animation.animate &&
			!visit.animation.native &&
			!matchMedia("(prefers-reduced-motion: reduce)").matches
		) {
			previousHeader = historyHeaders.get(visit) ?? captureHeader();
		}
	});
	swup.hooks.on("content:replace", (visit) => {
		const nav = document.querySelector(".section-nav");
		const section = getSectionNavigation(location.pathname);
		if (nav && section) {
			const current = nav.querySelector('[aria-current="page"]');
			const next = nav.querySelector(`[data-nav-section="${section.active}"]`);
			if (next && next !== current) {
				// Resolve the persisted links' styles before changing the selection.
				void getComputedStyle(next).backgroundColor;
				current?.removeAttribute("aria-current");
				next.setAttribute("aria-current", "page");
			}
		}
		const activityParams = new URLSearchParams(location.search);
		root.classList.toggle(
			"activity-link-pending",
			Boolean(
				document.querySelector(".map-page-shell") &&
					(activityParams.get("activity") ||
						activityParams.get("category") === "all"),
			),
		);
		if (previousWallpaper) {
			const backdrop = previousWallpaper.includePageContent
				? document.body
				: document.getElementById("transition-backdrop");
			backdrop?.append(previousWallpaper.layer);
		}
		if (!previousWallpaper?.includePageContent && !previousHeader?.secondary)
			releaseStyles(true);
		initHomeNavbar();
		if (!positionHeaderAfterScroll) animatePageHeader();
		if (root.classList.contains("home-exit")) {
			visit.animation.selector = "#main-grid";
		}
	});
	swup.hooks.on("content:scroll", async (visit) => {
		if (resetHeaderScroll) window.scrollTo(0, 0);
		// A native view transition suspends rendering while its update callback runs.
		if (positionHeaderAfterScroll && !visit.animation.native) {
			if (!resetHeaderScroll) {
				// The scroll plugin restores stored and anchor positions on its own timeline.
				await new Promise<void>((resolve) =>
					requestAnimationFrame(() => resolve()),
				);
			}
			animatePageHeader();
		}
		enteringSceneFade = fadeMapScene(true);
		if (previousWallpaper) wallpaperFade = fadeWallpaper(previousWallpaper);
	});
	const freezeOutgoingScroll = (visit: Visit) => {
		const x = window.scrollX;
		const y = window.scrollY;
		const outgoingScroll = new AbortController();
		window.addEventListener(
			"scroll",
			() => {
				if (window.scrollX !== x || window.scrollY !== y) window.scrollTo(x, y);
			},
			{ passive: true, signal: outgoingScroll.signal },
		);
		const release = (next: Visit) => {
			if (next !== visit) return;
			outgoingScroll.abort();
			removeReplaceHook();
			removeAbortHook();
		};
		const removeReplaceHook = swup.hooks.before("content:replace", release);
		const removeAbortHook = swup.hooks.on("visit:abort", release);
	};
	swup.hooks.before("history:popstate", (visit) => {
		const hasSectionHeader = [visit.from.url, visit.to.url].some((href) => {
			const path = new URL(href, location.origin).pathname;
			return isArticlePath(path) || getSectionNavigation(path);
		});
		if (
			!hasSectionHeader ||
			matchMedia("(prefers-reduced-motion: reduce)").matches
		)
			return;

		// The browser can restore scroll while the outgoing page is still mounted.
		historyHeaders.set(visit, captureHeader());
		visit.scroll.reset = true;
		freezeOutgoingScroll(visit);
	});
	swup.hooks.on("visit:start", (visit) => {
		for (const animation of headerAnimations) animation.cancel();
		headerAnimations = [];
		const homeImage = document.querySelector<HTMLImageElement>(
			"#home-wallpaper img",
		);
		const pathname = new URL(visit.to.url, location.origin).pathname;
		const fromPath = new URL(visit.from.url, location.origin).pathname;
		const toHome = pathsEqual(pathname, url("/"));
		const fromHome = pathsEqual(fromPath, url("/"));
		const toMap = isActivitiesPath(pathname);
		if (toMap) visit.cache = { read: false, write: false };
		const fromMap = Boolean(document.querySelector(".map-page-shell"));
		const changesMap = toMap !== fromMap;
		const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
		const fromSection = getSectionNavigation(fromPath)?.group;
		const toSection = getSectionNavigation(pathname)?.group;
		const involvesArticle = isArticlePath(fromPath) || isArticlePath(pathname);
		if (
			homeImage &&
			!toHome &&
			!toMap &&
			CSS.supports("-webkit-touch-callout", "none")
		) {
			visit.scroll.animate = false;
		}
		if (
			visit.history.popstate &&
			(homeImage ||
				toHome ||
				changesMap ||
				involvesArticle ||
				fromSection ||
				toSection) &&
			!reduceMotion
		) {
			visit.animation.animate = true;
		}
		const animate = visit.animation.animate && !reduceMotion;
		fadeSecondary = animate && (fromSection !== toSection || changesMap);
		slideArticleNav =
			(fromHome && toSection === "articles") ||
			(fromSection === "articles" && toHome);
		positionHeaderAfterScroll =
			animate &&
			Boolean(
				involvesArticle ||
					fromSection ||
					toSection ||
					fromHome ||
					toHome ||
					changesMap,
			);
		if (positionHeaderAfterScroll) visit.scroll.animate = false;
		resetHeaderScroll =
			positionHeaderAfterScroll &&
			visit.scroll.reset &&
			!visit.history.popstate &&
			!visit.to.hash &&
			!visit.scroll.target;
		if (resetHeaderScroll) visit.scroll.reset = false;
		const returningHome = toHome && !fromHome && !fromMap;
		const returningFromArticle = returningHome && isArticlePath(fromPath);
		if (animate && returningFromArticle) visit.animation.selector = false;
		crossfadeArticleWallpaper =
			animate &&
			!changesMap &&
			(returningFromArticle || pathname.startsWith(url("/posts/")));
		root.classList.toggle("home-return", animate && returningFromArticle);
		if (
			animate &&
			returningHome &&
			fromPath.startsWith(url("/posts/")) &&
			!visit.history.popstate &&
			!visit.to.hash &&
			typeof document.startViewTransition === "function"
		) {
			root.classList.add("article-scene-native");
			visit.animation.native = true;
			visit.animation.wait = true;
			crossfadeArticleWallpaper = false;
		}
		if (animate) {
			if ((homeImage && toMap) || (fromMap && toHome)) {
				root.classList.add("map-direct");
			} else if (changesMap) {
				root.classList.add(toMap ? "map-enter" : "map-exit");
				visit.animation.wait = true;
				visit.animation.selector = false;
			} else if (
				transitionImage &&
				homeImage &&
				!toHome &&
				!crossfadeArticleWallpaper
			) {
				if (homeImage.naturalWidth) transitionImage.src = homeImage.src;
				root.classList.add("home-exit");
				visit.animation.selector = "#main-grid, #transition-wallpaper";
			} else if (transitionImage && returningHome && !returningFromArticle) {
				const banner = document.querySelector<HTMLImageElement>(
					"#banner-wrapper img",
				);
				if (banner?.naturalWidth) {
					transitionImage.src = banner.src;
					root.classList.add("home-wallpaper-expand");
				}
			}
		}
		if (animate && !visit.history.popstate && (changesMap || returningHome)) {
			freezeOutgoingScroll(visit);
		}
		if (animate && ((toMap && changesMap) || toHome)) {
			resumeMapRendering = deferMapRendering();
		}
		if (animate && changesMap) {
			// History exits must restore the article's position before painting.
			if (
				!(fromSection || toSection) &&
				typeof document.startViewTransition === "function" &&
				(!visit.history.popstate || toMap)
			) {
				root.classList.add("map-crossfade");
				visit.animation.native = true;
				visit.animation.selector = false;
			}
		}

		// increase the page height during page transition to prevent the scrolling animation from jumping
		document
			.getElementById("page-height-extend")
			?.classList.toggle(
				"hidden",
				Boolean(homeImage) || toHome || fromMap || toMap,
			);

		// Hide the TOC while scrolling back to top
		const toc = document.getElementById("toc-wrapper");
		if (toc) {
			toc.classList.add("toc-not-ready");
		}
	});
	swup.hooks.before("fetch:request", (_visit, { url: href, options }) => {
		if (isActivitiesPath(new URL(href, location.origin).pathname))
			Object.assign(options, { cache: "no-cache" });
	});
	swup.hooks.on("animation:out:start", () => fadeMapScene(false));
	swup.hooks.before("animation:out:await", (_visit, options) => {
		if (root.classList.contains("map-direct")) options.skip = true;
	});
	swup.hooks.on("animation:in:await", () =>
		Promise.allSettled([
			wallpaperFade,
			enteringSceneFade,
			...headerAnimations.map((animation) => animation.finished),
		]),
	);
	swup.hooks.on("visit:abort", () => {
		for (const animation of headerAnimations) animation.cancel();
		headerAnimations = [];
		resumeMapRendering?.();
		resumeMapRendering = undefined;
		releaseStyles(false);
		clearWallpaperTransition();
	});
	swup.hooks.on("visit:end", () => {
		resumeMapRendering?.();
		resumeMapRendering = undefined;
		releaseStyles(true);
		clearWallpaperTransition();
		setTimeout(() => {
			const heightExtend = document.getElementById("page-height-extend");
			if (heightExtend) {
				heightExtend.classList.add("hidden");
			}

			// Just make the transition looks better
			const toc = document.getElementById("toc-wrapper");
			if (toc) {
				toc.classList.remove("toc-not-ready");
			}
		}, 200);
	});
	swup.hooks.on("content:replace", () => {
		const mode = getStoredTheme();
		applyMermaidDarkTheme(mode);
	});
};
if (window.swup) {
	setup();
} else {
	document.addEventListener("swup:enable", setup);
}

window.onscroll = scrollFunction;
