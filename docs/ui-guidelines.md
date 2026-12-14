# Blog UI and Component Guidelines

## Source Layout

| Directory | Responsibility |
| --- | --- |
| `src/pages/` | Astro routes, static path generation, and page composition |
| `src/features/home/`, `src/features/about/` | Homepage introduction and recent posts, plus the project timeline on the About page |
| `src/features/articles/` | Article detail, listing, filters, and archive, along with post queries and cover paths |
| `src/features/activities/` | Activity cards, the map, and the mobile sheet. Activity data and formatting live in `data/`. Map styles and route processing live in `map/`. |
| `src/components/` | Shared navigation, buttons, images, and Markdown components |
| `src/layouts/` | Page shells, banners, and the footer. Browser code for navigation and scrolling lives in `client/`. |
| `src/styles/`, `src/plugins/` | Site-wide styles, theme variables, and Markdown build plugins |
| `src/content/` | Posts, associated images, and site content |

Use Astro to render the initial view and content lists. Use the existing Svelte components for stateful interactions such as maps and menus. Keep feature-specific code in the corresponding `features/` directory. Use existing aliases such as `@/` for imports across directories and relative paths within a feature. The activity page renders summary data at build time and fetches the full route when an activity is selected.

## Reusing Components

| UI pattern | Shared implementation |
| --- | --- |
| Top bar, site menu, search, and theme control | Reuse `SiteMenu`, `LightDarkSwitch`, and the shared navigation links in `components/navigation/`. |
| Article list and archive, About, Friends and Open Source, activity type switcher | Use `styles/_nav-segment.scss` for segmented control styling, including selected and interaction states. |
| Section cards and headings | Use `.card-base` with the `shell` and `heading` mixins from `styles/_activity-card.scss`. Use the same heading size for peer cards. |
| Standalone actions and icon controls | Use `.btn-regular` for filled actions and `.btn-plain` for low-emphasis icon buttons on cards. Use the existing 2.5rem square size and rounded corners for icon buttons. |
| Homepage update cards and the activity list | Use the mixins in `styles/_activity-card.scss` and the `.activity-card-*` classes in `styles/main.scss` for list rows, metadata, hover colors, and actions. |
| Article dates, categories, and tags | Use `features/articles/components/PostMeta.astro`. The homepage uses the compact variant. The article list and detail page use the standard layout. |
| Thumbnails, covers, and article content | Use `components/media/` to resolve local assets, public paths, and external images. Use `components/markdown/` for rendered Markdown and the table of contents. |

Reuse the same component for the same interaction. If both Astro and Svelte need the same visual treatment, share a CSS class or Sass mixin. Set internal padding on the card and spacing between cards on the parent layout. Put bottom and right padding inside the scrollable content. Keep the About project timeline on one horizontal track, with years side by side and the existing GitHub cards stacked vertically under each year.

## Themes, Icons, and Motion

- Use the CSS variables in `styles/variables.scss` for colors, surfaces, and corner radii. Examples include `--card-bg`, `--nav-text`, `--nav-hover`, and `--radius-large`. Use the root `.dark` class for dark mode and a low-opacity background tint for list hover states.
- Use the existing Material Symbols for common actions. Prefer outline icons within each group of metadata and set them to `currentColor` so they follow the text color. Hide decorative icons from assistive technology, give icon-only controls accessible labels, and preserve `:focus-visible` styles for keyboard navigation.
- Keep the theme control at the right edge of the top bar. On the activity page, align the desktop toolbar to the map edges and the left side of the activity panel. Show the site name and menu labels when space permits. Account for safe-area insets on mobile. The article body card can extend to the left and right edges of the viewport.
- Render the initial view in its final position on direct loads and refreshes. Keep the outgoing view visible while the destination styles load. Respect `prefers-reduced-motion`.
- Lay out the site identity, primary menu, and secondary navigation with the same gap. Move them as one row based on the outgoing and incoming scroll positions. Start any width, position, and opacity changes together. Slide the article subnav content between the homepage and article listing. Between articles and activities, resize the secondary surface as its old and new content crossfade in place. Keep the theme control on the right.
- Animate the wallpaper between full-screen and banner geometry in opposite directions between Home and About. Crossfade article pages into the homepage while holding each background at its original crop and size. Fade the map and activity panel in the same phase between activities and other inner pages. Keep the homepage and activities handoff free of an outgoing card-animation wait. Leave image credit controls in place when their positions match.
- Use the article cover for the detail banner, with the Bing wallpaper as a fallback. Align the image to the top, apply a black overlay, and crossfade backgrounds when they change on entry. Keep images authored in Markdown in the article body. Code blocks follow the site theme, including syntax colors, backgrounds, line number gutters, and the copy button. Long lines scroll horizontally within the code block while line numbers stay on the left.

When changing these patterns, use a production preview to check both light and dark themes, narrow and desktop layouts, and direct page loads and in-site navigation. See [CONTRIBUTING.md](../CONTRIBUTING.md) for code checks.
