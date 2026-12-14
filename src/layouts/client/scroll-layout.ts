import { OverlayScrollbars } from "overlayscrollbars";
import { BANNER_HEIGHT } from "@/constants/constants";

export function initCustomScrollbar() {
	const bodyElement = document.querySelector("body");
	if (!bodyElement) return;
	OverlayScrollbars(bodyElement, {
		scrollbars: {
			theme: "scrollbar-base scrollbar-auto py-1",
			autoHide: "move",
			autoHideDelay: 500,
			autoHideSuspend: false,
		},
	});

	const katexElements = document.querySelectorAll(
		".katex-display",
	) as NodeListOf<HTMLElement>;

	const katexObserverOptions = {
		root: null,
		rootMargin: "100px",
		threshold: 0.1,
	};

	const processKatexElement = (element: HTMLElement) => {
		if (!element.parentNode) return;
		if (element.hasAttribute("data-scrollbar-initialized")) return;

		const container = document.createElement("div");
		container.className = "katex-display-container";
		container.setAttribute("aria-label", "scrollable container for formulas");

		element.parentNode.insertBefore(container, element);
		container.appendChild(element);

		OverlayScrollbars(container, {
			scrollbars: {
				theme: "scrollbar-base scrollbar-auto",
				autoHide: "leave",
				autoHideDelay: 500,
				autoHideSuspend: false,
			},
		});

		element.setAttribute("data-scrollbar-initialized", "true");
	};

	const katexObserver = new IntersectionObserver((entries, observer) => {
		entries.forEach((entry) => {
			if (entry.isIntersecting) {
				processKatexElement(entry.target as HTMLElement);
				observer.unobserve(entry.target);
			}
		});
	}, katexObserverOptions);

	katexElements.forEach((element) => {
		katexObserver.observe(element);
	});
}

let homeNavbarObserver: ResizeObserver | undefined;

export function initHomeNavbar() {
	homeNavbarObserver?.disconnect();
	const track = document.querySelector<HTMLElement>(".home-top-row");
	const wrapper = track?.querySelector<HTMLElement>("#navbar-wrapper");
	const menu = wrapper?.querySelector<HTMLElement>(".site-menu");
	const stack = document.querySelector<HTMLElement>(".home-stack");
	const grid = stack?.closest<HTMLElement>("#main-grid");
	if (!track || !wrapper || !menu || !stack || !grid) return;

	const updateTravel = () => {
		const menuBottom =
			menu.getBoundingClientRect().bottom - wrapper.getBoundingClientRect().top;
		const introTop =
			stack.getBoundingClientRect().top - track.getBoundingClientRect().top;
		const gap = 0.75 * Number.parseFloat(getComputedStyle(track).fontSize);
		// Bound the sticky header so it scrolls away once the intro reaches this gap.
		track.style.setProperty(
			"--home-navbar-travel",
			`${Math.max(0, introTop - menuBottom - gap)}px`,
		);
	};
	updateTravel();
	homeNavbarObserver = new ResizeObserver(updateTravel);
	for (const element of [wrapper, menu, stack, grid])
		homeNavbarObserver.observe(element);
}

export function scrollFunction() {
	const backToTopBtn = document.getElementById("back-to-top-btn");
	const toc = document.getElementById("toc-wrapper");
	const bannerHeight = window.innerHeight * (BANNER_HEIGHT / 100);

	if (backToTopBtn) {
		if (
			document.body.scrollTop > bannerHeight ||
			document.documentElement.scrollTop > bannerHeight
		) {
			backToTopBtn.classList.remove("hide");
		} else {
			backToTopBtn.classList.add("hide");
		}
	}

	if (document.body.classList.contains("enable-banner") && toc) {
		if (
			document.body.scrollTop > bannerHeight ||
			document.documentElement.scrollTop > bannerHeight
		) {
			toc.classList.remove("toc-hide");
		} else {
			toc.classList.add("toc-hide");
		}
	}
}
