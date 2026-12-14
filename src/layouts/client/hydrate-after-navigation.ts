import type { ClientDirective } from "astro";

const hydrateAfterNavigation: ClientDirective = async (
	load,
	_options,
	island,
) => {
	const root = document.documentElement;
	if (root.classList.contains("is-changing")) {
		// Keep the server-rendered DOM available throughout the page transition.
		await new Promise<void>((resolve) => {
			const observer = new MutationObserver(() => {
				if (root.classList.contains("is-changing")) return;
				observer.disconnect();
				resolve();
			});
			observer.observe(root, { attributes: true, attributeFilter: ["class"] });
		});
	}
	if (island.isConnected) await (await load())();
};

export default hydrateAfterNavigation;
