import { getArticlesSection, pathsEqual, url } from "@/utils/url-utils";

export const sectionNavigation = {
	articles: {
		label: "文章浏览",
		items: [
			{ id: "posts", label: "文章列表", path: "/articles/" },
			{ id: "archive", label: "归档", path: "/articles/archive/" },
		],
	},
	about: {
		label: "关于浏览",
		items: [
			{ id: "me", label: "我", path: "/about/" },
			{ id: "friends", label: "友链", path: "/friends/" },
			{ id: "open-source", label: "开源项目", path: "/about/open-source/" },
		],
	},
} as const;

export function getSectionNavigation(pathname: string) {
	const article = getArticlesSection(pathname);
	if (article) return { group: "articles", active: article } as const;

	const about = sectionNavigation.about.items.find(({ path }) =>
		pathsEqual(pathname, url(path)),
	);
	if (about) return { group: "about", active: about.id } as const;
}
