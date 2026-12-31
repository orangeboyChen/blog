import { unified } from "@astrojs/markdown-remark";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import svelte, { vitePreprocess } from "@astrojs/svelte";
import { pluginCollapsibleSections } from "@expressive-code/plugin-collapsible-sections";
import { pluginLineNumbers } from "@expressive-code/plugin-line-numbers";
import swup from "@swup/astro";
import yeskunallumami from "@yeskunall/astro-umami";
import { defineConfig } from "astro/config";
import expressiveCode from "astro-expressive-code";
import icon from "astro-icon";
import postcssImport from "postcss-import";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeComponents from "rehype-components"; /* Render the custom directive content */
import rehypeKatex from "rehype-katex";
import rehypeMermaid from "rehype-mermaid";
import rehypeSlug from "rehype-slug";
import remarkDirective from "remark-directive"; /* Handle directives */
import remarkGithubAdmonitionsToDirectives, {
	DEFAULT_MAPPING,
} from "remark-github-admonitions-to-directives";
import remarkMath from "remark-math";
import tailwindcss from "tailwindcss";
import postcssNesting from "tailwindcss/nesting/index.js";
import { expressiveCodeConfig } from "./src/config.ts";
import { isActivityDetailPath } from "./src/features/activities/data/activity-links.ts";
import { activityMapPreviews } from "./src/plugins/activity-map-previews.ts";
import { pluginCustomCopyButton } from "./src/plugins/expressive-code/custom-copy-button.ts";
import { pluginLanguageBadge } from "./src/plugins/expressive-code/language-badge.ts";
import { AdmonitionComponent } from "./src/plugins/rehype-component-admonition.ts";
import { EmailCardComponent } from "./src/plugins/rehype-component-email-card.ts";
import {
	GithubCardComponent,
	GithubPrCardComponent,
} from "./src/plugins/rehype-component-github-card.ts";
import { rehypeUrlCard } from "./src/plugins/rehype-url-card.ts";
import { parseDirectiveNode } from "./src/plugins/remark-directive-rehype.ts";
import { remarkExcerpt } from "./src/plugins/remark-excerpt.ts";
import { remarkReadingTime } from "./src/plugins/remark-reading-time.ts";

// https://astro.build/config
export default defineConfig({
	site: "https://blog.nowcent.cn/",
	base: "/",
	trailingSlash: "always",
	devToolbar: { enabled: false },
	integrations: [
		activityMapPreviews(),
		{
			name: "after-navigation",
			hooks: {
				"astro:config:setup": ({ addClientDirective }) => {
					addClientDirective({
						name: "after-navigation",
						entrypoint: "./src/layouts/client/hydrate-after-navigation.ts",
					});
				},
			},
		},
		swup({
			theme: false,
			loadOnIdle: false,
			animationClass: "transition-swup-", // see https://swup.js.org/options/#animationselector
			// the default value `transition-` cause transition delay
			// when the Tailwind class `transition-all` is used
			containers: ["#page-shell"],
			smoothScrolling: true,
			cache: true,
			preload: true,
			accessibility: true,
			updateHead: { persistTags: "[data-transition-style]" },
			updateBodyClass: true,
			globalInstance: true,
			ignore: (href, { event }) => {
				// Some activity links update the current map without navigating.
				if (event?.defaultPrevented) return true;
				// A fresh Safari document restores painting behind the address bar.
				if (
					!CSS.supports("-webkit-touch-callout", "none") ||
					!/\bVersion\/[\d.]+.*\bSafari\//.test(navigator.userAgent)
				) {
					return false;
				}
				const { pathname } = new URL(href, location.href);
				// Safari Reader should see the destination article in a fresh document.
				if (pathname !== location.pathname && /^\/posts\/[^/]+/.test(pathname))
					return true;
				if (!document.getElementById("home-wallpaper")) return false;
				return (
					/^\/(?:activities|articles)\/?$/.test(pathname) ||
					isActivityDetailPath(pathname)
				);
			},
		}),
		icon({
			include: {
				"fa6-brands": ["*"],
				"fa6-regular": ["*"],
				"fa6-solid": ["*"],
				devicon: ["*"],
				"material-symbols": ["*"],
				"simple-icons": ["*"],
			},
		}),
		expressiveCode({
			themes: [expressiveCodeConfig.lightTheme, expressiveCodeConfig.darkTheme],
			useDarkModeMediaQuery: false,
			themeCssSelector: (theme) => (theme.type === "dark" ? ".dark" : false),
			plugins: [
				pluginCollapsibleSections(),
				pluginLineNumbers(),
				pluginLanguageBadge(),
				pluginCustomCopyButton(),
			],
			defaultProps: {
				wrap: false,
				overridesByLang: {
					shellsession: {
						showLineNumbers: false,
					},
				},
			},
			styleOverrides: {
				codeBackground: "var(--codeblock-bg)",
				borderRadius: "0.75rem",
				borderColor: "none",
				codeFontSize: "0.875rem",
				codeFontFamily:
					"'JetBrains Mono Variable', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
				codeLineHeight: "1.5rem",
				frames: {
					editorBackground: "var(--codeblock-bg)",
					terminalBackground: "var(--codeblock-bg)",
					terminalTitlebarBackground: "var(--codeblock-topbar-bg)",
					editorTabBarBackground: "var(--codeblock-topbar-bg)",
					editorActiveTabBackground: "none",
					editorActiveTabIndicatorBottomColor: "var(--primary)",
					editorActiveTabIndicatorTopColor: "none",
					editorTabBarBorderBottomColor: "var(--codeblock-topbar-bg)",
					terminalTitlebarBorderBottomColor: "none",
				},
				textMarkers: {
					delHue: 0,
					insHue: 180,
					markHue: 250,
				},
			},
			frames: {
				showCopyToClipboardButton: false,
			},
		}),
		svelte({ preprocess: [vitePreprocess({ script: true })] }),
		sitemap({
			filter: (page) => !isActivityDetailPath(new URL(page).pathname),
		}),
		react(),
		yeskunallumami({
			id: "def16e6c-7bca-4f71-b536-00d4a88c6d61",
		}),
	],
	markdown: {
		processor: unified({
			remarkPlugins: [
				remarkMath,
				remarkReadingTime,
				remarkExcerpt,
				[
					remarkGithubAdmonitionsToDirectives,
					{
						mapping: {
							...DEFAULT_MAPPING,
							IMPORTANT: "important",
							CAUTION: "caution",
						},
					},
				],
				remarkDirective,
				parseDirectiveNode,
			],
			rehypePlugins: [
				rehypeKatex,
				rehypeSlug,
				[
					rehypeMermaid,
					{
						strategy: "img-svg",
						dark: true,
					},
				],
				rehypeUrlCard,
				[
					rehypeComponents,
					{
						components: {
							github: GithubCardComponent,
							"github-pr": GithubPrCardComponent,
							email: EmailCardComponent,
							note: (x, y) => AdmonitionComponent(x, y, "note"),
							tip: (x, y) => AdmonitionComponent(x, y, "tip"),
							important: (x, y) => AdmonitionComponent(x, y, "important"),
							caution: (x, y) => AdmonitionComponent(x, y, "caution"),
							warning: (x, y) => AdmonitionComponent(x, y, "warning"),
						},
					},
				],
				[
					rehypeAutolinkHeadings,
					{
						behavior: "append",
						properties: {
							className: ["anchor"],
							"aria-label": "Link to this heading",
							"data-pagefind-ignore": true,
						},
						content: {
							type: "element",
							tagName: "span",
							properties: {
								className: ["anchor-icon"],
								"data-pagefind-ignore": true,
							},
							children: [],
						},
					},
				],
			],
		}),
		syntaxHighlight: {
			type: "shiki",
			excludeLangs: ["mermaid", "math"],
		},
	},
	vite: {
		css: {
			postcss: {
				plugins: [
					postcssImport(),
					postcssNesting(),
					tailwindcss(),
					{
						postcssPlugin: "stable-font-display",
						Declaration: {
							"font-display": (declaration) => {
								if (
									declaration.value === "swap" &&
									declaration.source?.input.file?.includes("/@fontsource")
								) {
									declaration.value = "optional";
								}
							},
						},
					},
				],
			},
		},
		build: {
			rollupOptions: {
				onwarn(warning, warn) {
					// temporarily suppress this warning
					if (
						warning.message.includes("is dynamically imported by") &&
						warning.message.includes("but also statically imported by")
					) {
						return;
					}
					warn(warning);
				},
			},
		},
	},
});
