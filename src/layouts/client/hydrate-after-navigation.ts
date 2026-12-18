import type { ClientDirective } from "astro";

const hydrateAfterNavigation: ClientDirective = async (
	load,
	_options,
	island,
) => {
	const root = document.documentElement;
	const transition = root.classList.contains("is-changing")
		? // Keep the server-rendered DOM available throughout the page transition.
			new Promise<void>((resolve) => {
				const observer = new MutationObserver(() => {
					if (root.classList.contains("is-changing")) return;
					observer.disconnect();
					resolve();
				});
				observer.observe(root, {
					attributes: true,
					attributeFilter: ["class"],
				});
			})
		: undefined;
	const [hydrate] = await Promise.all([load(), transition]);
	if (island.isConnected) await hydrate();
};

export default hydrateAfterNavigation;
