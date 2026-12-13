const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

function enableDrag(
	element: HTMLElement,
	onRelease: (distance: number) => void,
	signal: AbortSignal,
	onDrag?: (distance: number) => void,
) {
	let drag:
		| { pointerId: number; x: number; y: number; horizontal: boolean }
		| undefined;
	let suppressClick = false;

	element.addEventListener(
		"pointerdown",
		(event) => {
			suppressClick = false;
			if (!event.isPrimary || event.button !== 0) return;
			if (event.pointerType !== "mouse" && onDrag) return;
			drag = {
				pointerId: event.pointerId,
				x: event.clientX,
				y: event.clientY,
				horizontal: false,
			};
		},
		{ signal },
	);
	element.addEventListener(
		"pointermove",
		(event) => {
			if (!drag || drag.pointerId !== event.pointerId) return;
			const distance = event.clientX - drag.x;
			const vertical = Math.abs(event.clientY - drag.y);
			if (!drag.horizontal) {
				if (vertical > 8 && vertical > Math.abs(distance)) drag = undefined;
				if (!drag || Math.abs(distance) < 8) return;

				drag.horizontal = true;
				suppressClick = true;
				element.setPointerCapture(event.pointerId);
				element.classList.add("is-dragging");
			}
			event.preventDefault();
			onDrag?.(distance);
		},
		{ signal },
	);
	const finish = (event: PointerEvent) => {
		if (!drag || drag.pointerId !== event.pointerId) return;
		const { x, horizontal } = drag;
		drag = undefined;
		element.classList.remove("is-dragging");
		if (horizontal) {
			onRelease(event.type === "pointerup" ? event.clientX - x : 0);
		}
	};
	element.addEventListener("pointerup", finish, { signal });
	element.addEventListener("pointercancel", finish, { signal });
	element.addEventListener("lostpointercapture", finish, { signal });
	element.addEventListener(
		"pointerleave",
		() => {
			if (!drag?.horizontal) drag = undefined;
		},
		{ signal },
	);
	element.addEventListener("dragstart", (event) => event.preventDefault(), {
		signal,
	});
	element.addEventListener(
		"click",
		(event) => {
			if (!suppressClick || event.detail === 0) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			suppressClick = false;
		},
		{ signal, capture: true },
	);
}

class ProjectTimeline extends HTMLElement {
	#events?: AbortController;
	#resize?: ResizeObserver;

	connectedCallback() {
		const rail = this.querySelector<HTMLElement>("[data-year-rail]");
		const viewport = this.querySelector<HTMLElement>("[data-year-viewport]");
		const controls = this.querySelector<HTMLElement>("[data-year-controls]");
		const previous = this.querySelector<HTMLButtonElement>(
			'[data-scroll-years="left"]',
		);
		const next = this.querySelector<HTMLButtonElement>(
			'[data-scroll-years="right"]',
		);
		const tabs = [
			...this.querySelectorAll<HTMLAnchorElement>("[data-year-tab]"),
		];
		const panels = [...this.querySelectorAll<HTMLElement>("[data-year-panel]")];
		if (!rail || !viewport || !controls || !previous || !next || !panels.length)
			return;

		this.#events = new AbortController();
		const { signal } = this.#events;
		const last = panels.length - 1;
		let active = -1;
		let destination: number | undefined;
		let width = 0;
		const clamp = (index: number) => Math.min(last, Math.max(0, index));
		const motion = (): ScrollBehavior =>
			reducedMotion.matches ? "instant" : "smooth";
		const nearestPanel = () => clamp(Math.round(viewport.scrollLeft / width));
		const fitPanel = () => {
			if (active >= 0)
				viewport.style.height = `${panels[active].offsetHeight}px`;
		};

		const select = (index: number, updateHash: boolean) => {
			if (active === index) return;
			if (panels[active]?.contains(document.activeElement)) {
				tabs[index].focus({ preventScroll: true });
			}
			active = index;
			for (const [i, tab] of tabs.entries()) {
				tab.setAttribute("aria-selected", String(i === index));
				tab.tabIndex = i === index ? 0 : -1;
				panels[i].inert = i !== index;
				panels[i].setAttribute("aria-hidden", String(i !== index));
			}
			previous.disabled = index === 0;
			next.disabled = index === last;
			fitPanel();

			const item = tabs[index].getBoundingClientRect();
			const bounds = rail.getBoundingClientRect();
			const offset =
				item.left < bounds.left
					? item.left - bounds.left
					: Math.max(0, item.right - bounds.right);
			if (offset)
				rail.scrollBy({
					left: offset,
					behavior: updateHash ? motion() : "instant",
				});

			if (updateHash) {
				const page = `${location.pathname}${location.search}${tabs[index].hash}`;
				const state = history.state;
				history.replaceState(
					state?.source === "swup" ? { ...state, url: page } : state,
					"",
					page,
				);
			}
		};

		const goTo = (index: number, updateHash = true) => {
			const target = clamp(index);
			destination = target;
			select(target, updateHash);
			const left = target * width;
			const behavior = updateHash ? motion() : "instant";
			viewport.scrollTo({ left, behavior });
			if (behavior === "instant" || Math.abs(viewport.scrollLeft - left) < 1)
				destination = undefined;
		};
		const selectFromLocation = () => {
			goTo(
				Math.max(
					0,
					tabs.findIndex((tab) => tab.hash === location.hash),
				),
				false,
			);
		};

		rail.setAttribute("role", "tablist");
		for (const [index, tab] of tabs.entries()) {
			const panel = panels[index];
			tab.setAttribute("role", "tab");
			tab.setAttribute("aria-controls", panel.id);
			panel.setAttribute("role", "tabpanel");
			panel.setAttribute("aria-labelledby", tab.id);
			panel.tabIndex = 0;
		}
		this.setAttribute("data-enhanced", "");
		width = viewport.clientWidth;
		controls.hidden = last === 0;
		selectFromLocation();

		this.#resize = new ResizeObserver(() => {
			const nextWidth = viewport.clientWidth;
			if (nextWidth && width !== nextWidth) {
				width = nextWidth;
				goTo(active, false);
			}
			fitPanel();
		});
		this.#resize.observe(viewport);
		for (const panel of panels) this.#resize.observe(panel);

		const cancelDestination = () => {
			destination = undefined;
		};
		window.addEventListener("hashchange", selectFromLocation, { signal });
		viewport.addEventListener("pointerdown", cancelDestination, {
			signal,
			passive: true,
		});
		viewport.addEventListener("wheel", cancelDestination, {
			signal,
			passive: true,
		});
		viewport.addEventListener(
			"scroll",
			() => {
				if (!width || viewport.classList.contains("is-dragging")) return;
				if (destination !== undefined) {
					if (Math.abs(viewport.scrollLeft - destination * width) < 1)
						cancelDestination();
					return;
				}
				select(nearestPanel(), true);
			},
			{ signal, passive: true },
		);
		viewport.addEventListener("scrollend", cancelDestination, { signal });

		const step = (distance: number, threshold: number) =>
			Math.abs(distance) >= threshold ? -Math.sign(distance) : 0;
		let dragOrigin: number | undefined;
		enableDrag(
			viewport,
			(distance) => {
				const origin = dragOrigin ?? active;
				dragOrigin = undefined;
				goTo(origin + step(distance, Math.min(72, width * 0.2)));
			},
			signal,
			(distance) => {
				dragOrigin ??= active;
				viewport.scrollLeft = dragOrigin * width - distance;
			},
		);
		enableDrag(rail, (distance) => goTo(active + step(distance, 36)), signal);

		previous.addEventListener("click", () => goTo(active - 1), { signal });
		next.addEventListener("click", () => goTo(active + 1), { signal });
		rail.addEventListener(
			"click",
			(event) => {
				const tab = (event.target as Element).closest<HTMLAnchorElement>(
					"[data-year-tab]",
				);
				if (
					!tab ||
					event.metaKey ||
					event.ctrlKey ||
					event.shiftKey ||
					event.altKey
				)
					return;
				event.preventDefault();
				goTo(tabs.indexOf(tab));
			},
			{ signal },
		);
		rail.addEventListener(
			"keydown",
			(event) => {
				const tab = (event.target as Element).closest<HTMLAnchorElement>(
					"[data-year-tab]",
				);
				if (!tab) return;
				const index = tabs.indexOf(tab);
				const targets: Record<string, number> = {
					ArrowLeft: index > 0 ? index - 1 : last,
					ArrowRight: index < last ? index + 1 : 0,
					Home: 0,
					End: last,
					" ": index,
				};
				if (!Object.hasOwn(targets, event.key)) return;
				event.preventDefault();
				const target = targets[event.key];
				tabs[target].focus({ preventScroll: true });
				goTo(target);
			},
			{ signal },
		);
	}

	disconnectedCallback() {
		this.#events?.abort();
		this.#resize?.disconnect();
	}
}

if (!customElements.get("project-timeline")) {
	customElements.define("project-timeline", ProjectTimeline);
}
