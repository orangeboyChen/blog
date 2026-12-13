class ProjectTimeline extends HTMLElement {
	#events?: AbortController;
	#resize?: ResizeObserver;

	connectedCallback() {
		const viewport = this.querySelector<HTMLElement>("[data-year-viewport]");
		const controls = this.querySelector<HTMLElement>("[data-year-controls]");
		const previous = this.querySelector<HTMLButtonElement>(
			'[data-scroll-years="left"]',
		);
		const next = this.querySelector<HTMLButtonElement>(
			'[data-scroll-years="right"]',
		);
		if (!viewport || !controls || !previous || !next) return;

		this.#events = new AbortController();
		const { signal } = this.#events;
		const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
		const updateControls = () => {
			const maxScroll = viewport.scrollWidth - viewport.clientWidth;
			controls.hidden = maxScroll <= 1;
			previous.disabled = viewport.scrollLeft <= 1;
			next.disabled = viewport.scrollLeft >= maxScroll - 1;
		};
		const scroll = (direction: number) => {
			viewport.scrollBy({
				left: direction * viewport.clientWidth * 0.75,
				behavior: reducedMotion.matches ? "instant" : "smooth",
			});
		};
		previous.addEventListener("click", () => scroll(-1), { signal });
		next.addEventListener("click", () => scroll(1), { signal });
		viewport.addEventListener("scroll", updateControls, {
			signal,
			passive: true,
		});
		this.#resize = new ResizeObserver(updateControls);
		this.#resize.observe(viewport);
		updateControls();

		let drag: { id: number; x: number; left: number } | undefined;
		let dragged = false;
		this.setAttribute("data-drag-ready", "");
		viewport.addEventListener(
			"pointerdown",
			(event) => {
				dragged = false;
				if (
					event.pointerType !== "mouse" ||
					event.button !== 0 ||
					controls.hidden
				)
					return;
				drag = {
					id: event.pointerId,
					x: event.clientX,
					left: viewport.scrollLeft,
				};
			},
			{ signal },
		);
		viewport.addEventListener(
			"pointermove",
			(event) => {
				if (!drag || event.pointerId !== drag.id) return;
				const offset = event.clientX - drag.x;
				if (!dragged && Math.abs(offset) < 8) return;
				if (!dragged) {
					dragged = true;
					viewport.setPointerCapture(event.pointerId);
					viewport.classList.add("is-dragging");
				}
				event.preventDefault();
				viewport.scrollLeft = drag.left - offset;
			},
			{ signal },
		);

		const endDrag = () => {
			drag = undefined;
			viewport.classList.remove("is-dragging");
		};
		viewport.addEventListener("pointerup", endDrag, { signal });
		viewport.addEventListener("pointercancel", endDrag, { signal });
		viewport.addEventListener("lostpointercapture", endDrag, { signal });
		viewport.addEventListener(
			"pointerleave",
			() => {
				if (!dragged) endDrag();
			},
			{ signal },
		);
		viewport.addEventListener(
			"click",
			(event) => {
				if (dragged && event.detail > 0) {
					event.preventDefault();
					event.stopImmediatePropagation();
					dragged = false;
				}
			},
			{ signal, capture: true },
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
