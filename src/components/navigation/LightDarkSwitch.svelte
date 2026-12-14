<script lang="ts">
import { AUTO_MODE, DARK_MODE, LIGHT_MODE } from "@constants/constants.ts";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import {
	applyThemeToDocument,
	getStoredTheme,
	setTheme,
} from "@utils/setting-utils.ts";
import { onMount } from "svelte";
import type { LIGHT_DARK_MODE } from "@/types/config.ts";
import NavbarIcon from "./NavbarIcon.svelte";

const seq: LIGHT_DARK_MODE[] = [LIGHT_MODE, DARK_MODE, AUTO_MODE];
let mode: LIGHT_DARK_MODE = $state(AUTO_MODE);

onMount(() => {
	mode = getStoredTheme();
	const darkModePreference = window.matchMedia("(prefers-color-scheme: dark)");
	const changeThemeWhenSchemeChanged: Parameters<
		typeof darkModePreference.addEventListener<"change">
	>[1] = (_e) => {
		applyThemeToDocument(mode);
	};
	darkModePreference.addEventListener("change", changeThemeWhenSchemeChanged);
	return () => {
		darkModePreference.removeEventListener(
			"change",
			changeThemeWhenSchemeChanged,
		);
	};
});

function switchScheme(newMode: LIGHT_DARK_MODE) {
	mode = newMode;
	setTheme(newMode);
}

function toggleScheme() {
	let i = 0;
	for (; i < seq.length; i++) {
		if (seq[i] === mode) {
			break;
		}
	}
	switchScheme(seq[(i + 1) % seq.length]);
}

function showPanel() {
	const panel = document.querySelector("#light-dark-panel");
	panel.classList.remove("float-panel-closed");
}

function hidePanel() {
	const panel = document.querySelector("#light-dark-panel");
	panel.classList.add("float-panel-closed");
}
</script>

<!-- z-50 make the panel higher than other float panels -->
<div class="theme-control" role="menu" tabindex="-1" onmouseleave={hidePanel}>
    <button aria-label="Light/Dark Mode" role="menuitem" class="theme-trigger" id="scheme-switch" onclick={toggleScheme} onmouseenter={showPanel}>
        <div data-mode="light">
            <NavbarIcon name="light" class="text-[1.25rem]" />
        </div>
        <div data-mode="dark">
            <NavbarIcon name="dark" class="text-[1.25rem]" />
        </div>
        <div data-mode="auto">
            <NavbarIcon name="system" class="text-[1.25rem]" />
        </div>
    </button>

    <div id="light-dark-panel" class="theme-panel hidden lg:block transition float-panel-closed" >
        <div class="card-base float-panel p-2">
            <button class="flex transition whitespace-nowrap items-center !justify-start w-full btn-plain scale-animation rounded-lg h-9 px-3 font-medium active:scale-95 mb-0.5"
                    class:current-theme-btn={mode === LIGHT_MODE}
                    onclick={() => switchScheme(LIGHT_MODE)}
            >
                <NavbarIcon name="light" class="text-[1.25rem] mr-3" />
                {i18n(I18nKey.lightMode)}
            </button>
            <button class="flex transition whitespace-nowrap items-center !justify-start w-full btn-plain scale-animation rounded-lg h-9 px-3 font-medium active:scale-95 mb-0.5"
                    class:current-theme-btn={mode === DARK_MODE}
                    onclick={() => switchScheme(DARK_MODE)}
            >
                <NavbarIcon name="dark" class="text-[1.25rem] mr-3" />
                {i18n(I18nKey.darkMode)}
            </button>
            <button class="flex transition whitespace-nowrap items-center !justify-start w-full btn-plain scale-animation rounded-lg h-9 px-3 font-medium active:scale-95"
                    class:current-theme-btn={mode === AUTO_MODE}
                    onclick={() => switchScheme(AUTO_MODE)}
            >
                <NavbarIcon name="system" class="text-[1.25rem] mr-3" />
                {i18n(I18nKey.systemMode)}
            </button>
        </div>
    </div>
</div>

<style lang="scss">
    .theme-control { position: relative; z-index: 50; }
    .theme-trigger { position: relative; display: flex; align-items: center; justify-content: center; width: 3.5rem; height: 3.5rem; border: 0; border-radius: .9rem; background: var(--nav-surface); box-shadow: 0 8px 30px var(--nav-shadow); color: var(--nav-text); cursor: pointer; }
    .theme-trigger:hover { background: var(--nav-hover); }
    .theme-trigger:focus-visible { outline: 3px solid var(--primary); outline-offset: 2px; }
    .theme-trigger [data-mode] { display: none; }
    :global(html[data-theme-mode="light"]) .theme-trigger [data-mode="light"],
    :global(html[data-theme-mode="dark"]) .theme-trigger [data-mode="dark"],
    :global(html:not([data-theme-mode="light"], [data-theme-mode="dark"])) .theme-trigger [data-mode="auto"] { display: block; }
    .theme-panel { position: absolute; top: 100%; right: 0; padding-top: .5rem; }
    @media (max-width: 800px) { .theme-trigger { width: 3rem; height: 3rem; border-radius: .8rem; } }
</style>
