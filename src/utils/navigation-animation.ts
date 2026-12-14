const headerMotion = {
	duration: 360,
	easing: "ease-in-out",
};

export function pageFadeDuration() {
	const value = getComputedStyle(document.documentElement)
		.getPropertyValue("--page-fade-duration")
		.trim();
	const duration = Number.parseFloat(value);
	return value.endsWith("ms") ? duration : duration * 1000;
}

const headerSegmentFrames = [{ opacity: 0 }, { opacity: 1 }];

function animateHeaderSegment(
	element: Element | null,
	{
		direction = "normal",
		slide = false,
	}: { direction?: "normal" | "reverse"; slide?: boolean } = {},
) {
	if (!element) return;
	const leaving = direction === "reverse";
	const shell = element.animate(
		leaving ? [...headerSegmentFrames].reverse() : headerSegmentFrames,
		{
			...headerMotion,
			fill: leaving ? "forwards" : "backwards",
		},
	);
	const content = slide && element.querySelector(".toolbar-segment-content");
	if (content) {
		const frames = [
			{ transform: "translateX(var(--article-nav-travel))" },
			{ transform: "none" },
		];
		const animation = content.animate(
			leaving ? frames.reverse() : frames,
			headerMotion,
		);
		void shell.finished.catch(() => animation.cancel());
	}
	return shell;
}

let pendingMap: Promise<void> | undefined;

export function deferMapRendering() {
	let resume: (() => void) | undefined;
	const entry = new Promise<void>((resolve) => {
		resume = resolve;
	});
	pendingMap = entry;
	return () => {
		if (pendingMap === entry) pendingMap = undefined;
		resume?.();
	};
}

export function pendingMapRendering() {
	return pendingMap;
}

const toolbarSelector = ".toolbar-start";
const toolbarSegments = [".site-logo", ".site-nav", ".toolbar-secondary"];

function visibleSearch() {
	const selector = matchMedia("(min-width: 1024px)").matches
		? "#search-bar"
		: "#search-switch";
	return document.querySelector(selector);
}

export function captureHeader() {
	const toolbar = document.querySelector(toolbarSelector);
	const secondary = toolbar?.querySelector(".toolbar-secondary");
	return {
		toolbarBox: toolbar?.getBoundingClientRect(),
		secondary: secondary?.cloneNode(true) as HTMLElement | undefined,
		widths: toolbarSegments.map(
			(selector) =>
				toolbar?.querySelector(selector)?.getBoundingClientRect().width,
		),
		themeBox: document.querySelector(".theme-control")?.getBoundingClientRect(),
		searchBox: visibleSearch()?.getBoundingClientRect(),
	};
}

function moveFrom(element: Element | null, previous?: DOMRect) {
	if (!element || !previous) return;
	const current = element.getBoundingClientRect();
	if (previous.bottom <= 0 && current.bottom <= 0) return;
	const x = previous.left - current.left;
	// Keep a scrolled-off header at the viewport edge during the handoff.
	const previousY =
		(previous.bottom <= 0 ? -current.height : previous.top) - current.top;
	const currentY = Math.max(current.top, -current.height) - current.top;
	if (Math.abs(x) < 1 && Math.abs(previousY - currentY) < 1) return;
	return element.animate(
		[
			{ transform: `translate(${x}px, ${previousY}px)` },
			{ transform: `translateY(${currentY}px)` },
		],
		{ ...headerMotion, fill: "backwards" },
	);
}

function resizeHeader(
	toolbar: Element,
	previous: ReturnType<typeof captureHeader>,
) {
	const controls = toolbar.nextElementSibling;
	if (!controls) return [];
	// Search can fade in underneath the moving strip. Keep the theme button clear.
	const theme = controls.matches(".theme-control")
		? controls
		: (controls.querySelector(".theme-control") ?? controls);

	const segments = toolbarSegments.flatMap((selector, index) => {
		const element = toolbar.querySelector(selector);
		if (!element) return [];
		const width = element.getBoundingClientRect().width;
		return [{ element, width, from: previous.widths[index] ?? width }];
	});
	const gap = Number.parseFloat(getComputedStyle(toolbar).columnGap);
	const outerGap = Number.parseFloat(
		getComputedStyle(toolbar.parentElement ?? toolbar).columnGap,
	);
	const available =
		theme.getBoundingClientRect().left -
		toolbar.getBoundingClientRect().left -
		outerGap;
	const startingWidth =
		segments.reduce((sum, { from }) => sum + from, 0) +
		gap * (segments.length - 1);
	if (startingWidth > available + 0.5) {
		const secondary = segments.find(({ element }) =>
			element.matches(".toolbar-secondary"),
		);
		if (!secondary) return [];
		secondary.from -= startingWidth - available;
		if (
			secondary.from <
			Math.min(secondary.width, previous.widths[2] ?? secondary.width)
		)
			return [];
	}

	// Width changes flow through the layout, so both gaps retain the shared CSS value.
	if (!segments.some(({ width, from }) => Math.abs(width - from) >= 0.5))
		return [];
	toolbar.classList.add("toolbar-resizing");
	const animations = segments.map(({ element, width, from }) =>
		element.animate([{ width: `${from}px` }, { width: `${width}px` }], {
			...headerMotion,
			fill: "backwards",
		}),
	);
	void Promise.allSettled(
		animations.map((animation) => animation.finished),
	).then(() => toolbar.classList.remove("toolbar-resizing"));
	return animations;
}

export function animateHeader(
	previous: ReturnType<typeof captureHeader>,
	{
		fadeSecondary,
		slideSecondary,
	}: { fadeSecondary: boolean; slideSecondary: boolean },
) {
	const toolbar = document.querySelector(toolbarSelector);
	if (!toolbar) return [];

	const secondary = toolbar.querySelector(".toolbar-secondary");
	const outgoing = fadeSecondary ? previous.secondary : undefined;
	const leaving = !secondary ? outgoing : undefined;
	if (leaving) {
		leaving.classList.add("toolbar-leaving");
		leaving.removeAttribute("data-swup-persist");
		leaving.setAttribute("aria-hidden", "true");
		leaving.inert = true;
		toolbar.append(leaving);
	}

	const animations = resizeHeader(toolbar, previous);
	const switching = secondary && outgoing;
	if (switching) {
		switching.classList.add("toolbar-content-leaving");
		switching.removeAttribute("data-swup-persist");
		switching.setAttribute("aria-hidden", "true");
		switching.inert = true;
		secondary.append(switching);
	}
	const fade =
		fadeSecondary &&
		animateHeaderSegment(
			(switching
				? secondary.querySelector(".toolbar-segment-content")
				: secondary) ??
				leaving ??
				null,
			{
				direction: leaving ? "reverse" : "normal",
				slide: slideSecondary,
			},
		);
	const fadeOut =
		switching && animateHeaderSegment(switching, { direction: "reverse" });
	const transient = switching || leaving;
	const exit = fadeOut || (leaving && fade);
	if (transient && exit) {
		const remove = () => transient.remove();
		void exit.finished.then(remove, remove);
	}

	for (const animation of [
		fade,
		fadeOut,
		moveFrom(toolbar, previous.toolbarBox),
		moveFrom(document.querySelector(".theme-control"), previous.themeBox),
		moveFrom(visibleSearch(), previous.searchBox),
	]) {
		if (animation) animations.push(animation);
	}
	return animations;
}
