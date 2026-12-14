<script lang="ts">
import { onMount } from "svelte";
import { url } from "@/utils/url-utils";
import { siteLinks } from "./site-links";

interface Props {
	currentPath: string;
	currentLabel: string;
	desktopExpanded?: boolean;
}

let { currentPath, currentLabel, desktopExpanded = false }: Props = $props();
let menuOpen = $state(false);
let isDesktop = $state(false);
let menuContainer: HTMLDivElement;
const showDesktopNav = $derived(desktopExpanded && isDesktop);

onMount(() => {
	const desktopQuery = window.matchMedia("(min-width: 1024px)");
	const updateDesktop = () => {
		isDesktop = desktopQuery.matches;
		if (isDesktop) menuOpen = false;
	};
	updateDesktop();
	desktopQuery.addEventListener("change", updateDesktop);
	const closeOutside = (event: MouseEvent) => {
		if (event.target instanceof Node && !menuContainer.contains(event.target)) {
			menuOpen = false;
		}
	};
	const closeOnEscape = (event: KeyboardEvent) => {
		if (event.key === "Escape") menuOpen = false;
	};
	document.addEventListener("click", closeOutside);
	document.addEventListener("keydown", closeOnEscape);
	return () => {
		desktopQuery.removeEventListener("change", updateDesktop);
		document.removeEventListener("click", closeOutside);
		document.removeEventListener("keydown", closeOnEscape);
	};
});
</script>

<div class:desktop-expanded={desktopExpanded} class="site-menu" bind:this={menuContainer}>
	<a class="site-logo" href={url("/")} aria-label="返回博客首页" title="返回博客首页">
		<span class="site-mark"><img src={url("/favicon/orangeboy.svg")} alt="orangeboy 标志" width="36" height="36" data-swup-persist="site-logo" /></span>
		<span class="site-name">orangeboy的小窝</span>
	</a>
	<div class="site-nav">
		<button class="menu-trigger" type="button" aria-label="打开博客菜单" aria-expanded={menuOpen} aria-controls="site-nav-panel" onclick={() => (menuOpen = !menuOpen)}>
			<svg xmlns="http://www.w3.org/2000/svg" width="23" height="23" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z" /></svg>
			<span>{currentLabel}</span>
		</button>
		<nav id="site-nav-panel" class:open={menuOpen} class="menu-panel" aria-label="博客页面" aria-hidden={!menuOpen && !showDesktopNav} inert={!menuOpen && !showDesktopNav}>
			{#each siteLinks as link}
				<a
					href={link.external ? link.url : url(link.url)}
					target={link.external ? "_blank" : undefined}
					rel={link.external ? "noopener noreferrer" : undefined}
					aria-current={link.url === currentPath ? "page" : undefined}
					data-swup-preload={currentPath === "/activities/" && !link.external && link.url !== currentPath ? "" : undefined}
					onclick={() => (menuOpen = false)}
				>{link.name}</a>
			{/each}
		</nav>
	</div>
</div>

<style lang="scss">
	.site-menu { --menu-button-height: 3.5rem; display: flex; align-items: start; gap: var(--toolbar-gap); }
	.site-logo, .menu-trigger { min-height: var(--menu-button-height); border-radius: .9rem; background: var(--nav-surface); box-shadow: 0 8px 30px var(--nav-shadow); }
	.site-logo { display: flex; align-items: center; gap: .55rem; width: max-content; flex: none; padding: 0 .85rem; color: var(--nav-text); font-weight: 700; white-space: nowrap; }
	.site-mark, .site-name { display: flex; align-items: center; flex: none; height: var(--menu-button-height); }
	.site-logo img { display: block; width: 2.25rem; height: 2.25rem; }
	.site-logo img { color-scheme: light; }
	:global(.dark) .site-logo img { color-scheme: dark; }
	.site-name { font-size: .95rem; }
	.site-nav { position: relative; flex: none; }
	.menu-trigger { display: flex; align-items: center; width: 100%; overflow: hidden; gap: .55rem; padding: 0 1.05rem; border: 0; color: var(--nav-text); font-size: 1rem; font-weight: 700; cursor: pointer; white-space: nowrap; }
	.menu-trigger:hover, .site-logo:hover { background: var(--nav-hover); }
	.menu-panel { position: absolute; top: calc(100% + .5rem); left: 0; min-width: 11rem; display: grid; gap: .15rem; padding: .45rem; border-radius: .8rem; background: var(--nav-surface); box-shadow: 0 14px 34px var(--nav-shadow); opacity: 0; visibility: hidden; pointer-events: none; transform: translateY(-10px) scale(.97); transform-origin: top left; transition: opacity 260ms ease, transform 260ms ease, visibility 0s linear 260ms; }
	.menu-panel.open { opacity: 1; visibility: visible; pointer-events: auto; transform: translateY(0) scale(1); transition: opacity 260ms ease, transform 260ms ease, visibility 0s; }
	.menu-panel a { display: block; padding: .6rem .8rem; border-radius: .5rem; color: var(--nav-text); font-size: .88rem; font-weight: 600; text-decoration: none; }
	.menu-panel a:hover { background: var(--nav-hover); }
	.menu-panel a[aria-current="page"] { background: color-mix(in srgb, var(--primary) 18%, transparent); color: var(--primary); }
	.site-logo:focus-visible, .menu-trigger:focus-visible, .menu-panel a:focus-visible { outline: 3px solid #e5793d; outline-offset: 2px; }
	@media (min-width: 1024px) {
		.desktop-expanded .menu-trigger { display: none; }
		.desktop-expanded .menu-panel { position: static; display: flex; align-items: center; min-width: 0; min-height: 3.5rem; padding: .35rem; border-radius: .9rem; overflow: clip; opacity: 1; visibility: visible; pointer-events: auto; transform: none; transition: none; }
		.desktop-expanded .menu-panel a { padding: .65rem .85rem; font-size: .95rem; white-space: nowrap; }
	}
	@media (max-width: 1023px) {
		.site-menu { display: grid; grid-template-columns: repeat(2, minmax(var(--menu-button-height), max-content)); min-width: calc(2 * var(--menu-button-height) + var(--toolbar-gap)); }
		.site-logo, .menu-trigger { justify-content: center; align-content: start; flex-wrap: wrap; height: var(--menu-button-height); overflow: hidden; }
		.site-logo { width: var(--site-logo-width, auto); padding-inline: .5rem; gap: 0 .4rem; }
		.menu-trigger { width: 100%; gap: 0 .55rem; padding-inline: .7rem; }
		.menu-trigger span { display: flex; align-items: center; flex: none; height: var(--menu-button-height); }
		.menu-trigger svg { flex: none; height: var(--menu-button-height); }
	}
	@media (max-width: 800px) {
		.site-menu { --menu-button-height: 3rem; }
		.site-logo, .menu-trigger { border-radius: .8rem; }
		.site-logo img { width: 2rem; height: 2rem; }
		.menu-trigger { gap: 0 .35rem; padding-inline: .55rem; }
		.menu-trigger span { font-size: .9rem; }
		.menu-trigger svg { width: 19px; }
	}
	@container blog-toolbar (width < 35rem) {
		:global(.activity-toolbar) .site-menu { --site-logo-width: var(--menu-button-height); }
	}
	@container blog-toolbar (width < 32rem) {
		:global(.navbar-shell:has(.articles-nav)) .site-menu { --site-logo-width: var(--menu-button-height); }
	}
	@container blog-toolbar (width < 24rem) {
		:global(.navbar-shell:has(#search-switch)) .site-menu { --site-logo-width: var(--menu-button-height); }
		:global(.navbar-shell:not(:has(#search-switch))) .menu-panel { left: auto; right: 0; }
	}
	@container blog-toolbar (width < 30rem) {
		:global(.navbar-shell:has(.about-nav)) .site-menu { --site-logo-width: var(--menu-button-height); }
	}
	@container blog-toolbar (width < 24rem) {
		:global(.navbar-shell:has(.about-nav)) .site-menu .menu-panel { left: 0; right: auto; }
	}
	@media (prefers-reduced-motion: reduce) { .menu-panel, .menu-panel.open { transition: none; } }
</style>
