import { OverlayScrollbars } from "overlayscrollbars";

class ProjectTimeline extends HTMLElement {
	#events?: AbortController;
	#scrollbars?: OverlayScrollbars;

	connectedCallback() {
		const viewport = this.querySelector<HTMLElement>("[data-year-viewport]");
		if (!viewport) return;

		this.#events = new AbortController();
		const { signal } = this.#events;
		this.#scrollbars = OverlayScrollbars(
			{
				target: viewport,
				elements: { viewport },
				scrollbars: { slot: this },
			},
			{
				overflow: { x: "scroll", y: "hidden" },
				scrollbars: {
					theme: "scrollbar-base scrollbar-auto",
					autoHide: "scroll",
					autoHideDelay: 500,
				},
			},
		);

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
					viewport.scrollWidth <= viewport.clientWidth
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
		this.#scrollbars?.destroy();
	}
}

if (!customElements.get("project-timeline")) {
	customElements.define("project-timeline", ProjectTimeline);
}
