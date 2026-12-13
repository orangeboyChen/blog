import { pageFadeDuration } from "@utils/navigation-animation";

const wallpaperSelector = "#home-wallpaper, #banner-wrapper";

export function captureWallpaper(includePageContent = false) {
	const element = document.querySelector<HTMLElement>(wallpaperSelector);
	const image = element?.querySelector("img");
	const rect = element?.getBoundingClientRect();
	const crop = image && getComputedStyle(image).objectPosition;
	const layer = document.createElement("div");
	layer.className = "wallpaper-crossfade";
	layer.style.backgroundColor = getComputedStyle(
		document.documentElement,
	).backgroundColor;

	if (element && rect && rect.bottom > 0 && rect.top < window.innerHeight) {
		const snapshot = element.cloneNode(true) as HTMLElement;
		const style = getComputedStyle(element);
		const shade = getComputedStyle(element, "::after").opacity;
		snapshot.removeAttribute("id");
		Object.assign(snapshot.style, {
			position: "absolute",
			top: `${rect.top}px`,
			left: `${rect.left}px`,
			width: `${rect.width}px`,
			height: `${rect.height}px`,
			zIndex: "0",
			backgroundPosition: style.backgroundPosition,
		});
		snapshot.style.setProperty("--banner-shade", shade);
		const snapshotImage = snapshot.querySelector("img");
		if (snapshotImage && image?.complete && image.naturalWidth) {
			snapshotImage.removeAttribute("data-swup-persist");
			snapshotImage.style.objectPosition = crop ?? "";
		} else {
			snapshotImage?.remove();
		}
		layer.append(snapshot);
	}

	if (includePageContent) {
		layer.classList.add("outgoing-page-scene");
		layer.style.opacity = ".999";
		layer.inert = true;
		layer.setAttribute("aria-hidden", "true");
		for (const content of document.querySelectorAll<HTMLElement>(
			"#main-grid, #banner-credit",
		)) {
			const bounds = content.getBoundingClientRect();
			if (bounds.bottom <= 0 || bounds.top >= window.innerHeight) continue;
			const copy = content.cloneNode(true) as HTMLElement;
			copy.removeAttribute("id");
			copy.removeAttribute("data-swup-persist");
			copy.classList.remove("transition-swup-fade");
			for (const node of copy.querySelectorAll("[hidden], script, iframe"))
				node.remove();
			for (const node of copy.querySelectorAll("[id], [data-swup-persist]")) {
				node.removeAttribute("id");
				node.removeAttribute("data-swup-persist");
			}
			for (const node of copy.querySelectorAll(
				"article-filters, astro-island",
			)) {
				const wrapper = document.createElement("div");
				for (const { name, value } of node.attributes)
					wrapper.setAttribute(name, value);
				if (node.localName === "astro-island")
					wrapper.style.display = "contents";
				wrapper.append(...node.childNodes);
				node.replaceWith(wrapper);
			}
			copy.classList.add("outgoing-page-content");
			Object.assign(copy.style, {
				position: "absolute",
				inset: `${bounds.top}px auto auto ${bounds.left}px`,
				margin: "0",
				width: `${bounds.width}px`,
			});
			layer.append(copy);
		}
	}

	return {
		layer,
		rect,
		crop,
		src: image?.getAttribute("src"),
		includePageContent,
	};
}

export async function fadeWallpaper(
	previous: ReturnType<typeof captureWallpaper>,
) {
	const next = document.querySelector<HTMLElement>(wallpaperSelector);
	const image = next?.querySelector("img");
	const rect = next?.getBoundingClientRect();
	const { layer } = previous;
	if (
		!previous.includePageContent &&
		rect &&
		previous.rect &&
		image &&
		image.getAttribute("src") === previous.src &&
		getComputedStyle(image).objectPosition === previous.crop &&
		Math.abs(rect.top - previous.rect.top) < 1 &&
		Math.abs(rect.height - previous.rect.height) < 1 &&
		Math.abs(rect.width - previous.rect.width) < 1
	) {
		layer.remove();
		return;
	}

	if (!previous.includePageContent && image && !image.complete) {
		let timeout: number | undefined;
		await Promise.race([
			image.decode().catch(() => undefined),
			new Promise<void>((resolve) => {
				timeout = window.setTimeout(resolve, 240);
			}),
		]);
		window.clearTimeout(timeout);
	}
	if (previous.includePageContent) {
		// Composite both scenes before starting the fallback opacity animation.
		await new Promise<void>((resolve) => {
			requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
		});
	}
	if (!layer.isConnected) return;

	const fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], {
		duration: pageFadeDuration(),
		easing: "ease-in-out",
		fill: "forwards",
	});
	await fade.finished.catch(() => undefined);
	layer.remove();
}
