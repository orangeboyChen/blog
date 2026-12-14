
# Contributing to orangeboyChen/blog

Thank you for your interest in contributing to this personal blog, maintained by [orangeboyChen](https://github.com/orangeboyChen).

## Before You Start

If you plan to make major changes (especially new features or design changes), please open an issue or discussion before starting work. This helps ensure your effort aligns with the project's direction.

## Submitting Code

See the [UI and component guidelines](docs/ui-guidelines.md) for source layout, shared components, and interaction conventions.

Please keep each pull request focused on a single purpose. Avoid mixing unrelated changes in one PR, as this can make reviewing and merging code more difficult.

Please use English [Conventional Commits](https://www.conventionalcommits.org/) messages. This keeps the history clear and consistent.

Do not commit or push directly to `main`. Create a feature branch and open a pull request instead.

Before committing, run the following checks and fix all reported issues.

```bash
bunx biome ci ./src
bun run check
```

Run the browser regression tests against the production build.

```bash
bunx playwright install chromium webkit
test -f public/data/activities.json || cp tests/e2e/activities.fixture.json public/data/activities.json
bun run build
bun run test:e2e
```

The Browser E2E workflow builds the site with a synthetic activity feed and runs Chromium and WebKit independently of the Build and Check workflow. Use that feed for the full activity suite because it includes both single-activity and multi-activity heatmap dates and enough years for the horizontal scroll test. The browser tests stub basemap tiles and external images. WebKit uses an emulated iPhone viewport for layout checks.

| Suite | Regression coverage |
| --- | --- |
| Navigation | Per-frame toolbar gaps, secondary navigation widths and fades, wallpaper directions and crossfades, refresh, browser history, reduced motion, and sheet drag and rebound |
| Home | Card images and metadata, shared hover surfaces, More actions, themes, logo persistence, responsive menus, and the overlay scrollbar |
| Articles | Category counts, tag filtering and history, detail links, banner covers, horizontal code scrolling, pinned line numbers, and clipboard behavior |
| Activities | Desktop map bounds, attribution and zoom controls, route drawing and clicks after theme changes, deep links, heatmap selection, mobile sheet tabs, and scroll padding |
| WebKit | iPhone viewport backgrounds, navigation, sheet bounds, and code line numbers |
