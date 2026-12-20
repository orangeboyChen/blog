import {
	activityMapPreviewSize,
	closestActivityMapPreview,
} from "./map-preview-sizes";

class ActivityMapPreview extends HTMLElement {
	private readonly observer = new ResizeObserver(() => this.updatePreview());

	connectedCallback() {
		this.updatePreview();
		this.observer.observe(this);
	}

	disconnectedCallback() {
		this.observer.disconnect();
	}

	private updatePreview() {
		const { clientWidth, clientHeight, dataset } = this;
		const { previewDirectory, previewRevision } = dataset;
		if (!clientWidth || !clientHeight || !previewDirectory || !previewRevision)
			return;
		const viewport = closestActivityMapPreview(clientWidth, clientHeight);
		if (!viewport) return;
		const size = activityMapPreviewSize(viewport);
		if (dataset.previewSize === size) return;
		for (const theme of ["light", "dark"]) {
			this.style.setProperty(
				`--map-preview-${theme}`,
				`url("${previewDirectory}/${size}-${theme}.webp?v=${previewRevision}")`,
			);
		}
		dataset.previewSize = size;
	}
}

if (!customElements.get("activity-map-preview")) {
	customElements.define("activity-map-preview", ActivityMapPreview);
}
