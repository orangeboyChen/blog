<script lang="ts">
import { onMount } from "svelte";
import { navBarConfig } from "../config";
import { LinkPresets } from "../constants/link-presets";
import { type LinkPreset, type NavBarLink } from "../types/config";
import { url } from "../utils/url-utils";

interface Props {
	currentPath: string;
	currentLabel: string;
}

let { currentPath, currentLabel }: Props = $props();
let menuOpen = $state(false);
let menuContainer: HTMLDivElement;
const navLinks: NavBarLink[] = navBarConfig.links.map((item) =>
	typeof item === "number" ? LinkPresets[item as LinkPreset] : item,
);

onMount(() => {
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
		document.removeEventListener("click", closeOutside);
		document.removeEventListener("keydown", closeOnEscape);
	};
});
</script>

<div class="site-menu" bind:this={menuContainer}>
	<a class="site-logo" href={url("/")} aria-label="返回博客首页" title="返回博客首页">
		<img src={url("/favicon/orangeboy.svg")} alt="orangeboy 标志" width="36" height="36" />
	</a>
	<div class="site-nav">
		<button class="menu-trigger" type="button" aria-label="打开博客菜单" aria-expanded={menuOpen} aria-controls="site-nav-panel" onclick={() => (menuOpen = !menuOpen)}>
			<svg xmlns="http://www.w3.org/2000/svg" width="23" height="23" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z" /></svg>
			<span>{currentLabel}</span>
		</button>
		<nav id="site-nav-panel" class:open={menuOpen} class="menu-panel" aria-label="博客页面" aria-hidden={!menuOpen} inert={!menuOpen}>
			{#each navLinks as link}
				<a href={link.external ? link.url : url(link.url)} target={link.external ? "_blank" : undefined} rel={link.external ? "noopener noreferrer" : undefined} aria-current={link.url === currentPath ? "page" : undefined} onclick={() => (menuOpen = false)}>{link.name}</a>
			{/each}
		</nav>
	</div>
</div>

<style lang="scss">
	.site-menu { display: flex; align-items: start; gap: .75rem; }
	.site-logo, .menu-trigger { min-height: 3.5rem; border-radius: .9rem; background: rgba(255, 255, 255, .96); box-shadow: 0 8px 30px #26303620; }
	.site-logo { display: grid; place-items: center; width: 3.5rem; flex: none; }
	.site-logo img { display: block; width: 2.25rem; height: 2.25rem; }
	.site-nav { position: relative; }
	.menu-trigger { display: flex; align-items: center; gap: .55rem; padding: 0 1.05rem; border: 0; color: #263238; font-size: 1rem; font-weight: 700; cursor: pointer; white-space: nowrap; }
	.menu-trigger:hover, .site-logo:hover { background: #fff; }
	.menu-panel { position: absolute; top: calc(100% + .5rem); left: 0; min-width: 11rem; display: grid; gap: .15rem; padding: .45rem; border-radius: .8rem; background: rgba(255, 255, 255, .98); box-shadow: 0 14px 34px #26303630; opacity: 0; visibility: hidden; pointer-events: none; transform: translateY(-10px) scale(.97); transform-origin: top left; transition: opacity 260ms ease, transform 260ms ease, visibility 0s linear 260ms; }
	.menu-panel.open { opacity: 1; visibility: visible; pointer-events: auto; transform: translateY(0) scale(1); transition: opacity 260ms ease, transform 260ms ease, visibility 0s; }
	.menu-panel a { display: block; padding: .6rem .8rem; border-radius: .5rem; color: #344347; font-size: .88rem; font-weight: 600; text-decoration: none; }
	.menu-panel a:hover, .menu-panel a[aria-current="page"] { background: #edf0ee; }
	.site-logo:focus-visible, .menu-trigger:focus-visible, .menu-panel a:focus-visible { outline: 3px solid #e5793d; outline-offset: 2px; }
	@media (max-width: 800px) {
		.site-menu { gap: .4rem; }
		.site-logo, .menu-trigger { min-height: 3rem; border-radius: .8rem; }
		.site-logo { width: 3rem; }
		.site-logo img { width: 2rem; height: 2rem; }
		.menu-trigger { justify-content: center; min-width: 3rem; padding: 0 .6rem; }
		.menu-trigger span { display: none; }
		.menu-trigger svg { width: 19px; height: 19px; }
	}
	@media (prefers-reduced-motion: reduce) { .menu-panel, .menu-panel.open { transition: none; } }
</style>
