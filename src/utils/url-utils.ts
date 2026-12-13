import type { InferEntrySchema } from "astro:content";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";

export function pathsEqual(path1: string, path2: string) {
	const normalizedPath1 = path1.replace(/^\/|\/$/g, "").toLowerCase();
	const normalizedPath2 = path2.replace(/^\/|\/$/g, "").toLowerCase();
	return normalizedPath1 === normalizedPath2;
}

export function getArticlesSection(pathname: string) {
	if (
		pathsEqual(pathname, url("/articles/archive/")) ||
		pathsEqual(pathname, url("/archive/"))
	) {
		return "archive";
	}
	if (
		pathsEqual(pathname, url("/articles/")) ||
		pathname.startsWith(url("/articles/"))
	) {
		return "posts";
	}
}

function joinUrl(...parts: string[]): string {
	const joined = parts.join("/");
	return joined.replace(/\/+/g, "/");
}

export function getPostUrlByEntry(entry: InferEntrySchema<"posts">): string {
	return url(`/posts/${entry.id}/`);
}

export function getPostUrlById(id: string): string {
	return url(`/posts/${id}/`);
}

export function getTagUrl(tag: string): string {
	const name = tag.trim();
	return name
		? url(`/articles/?tag=${encodeURIComponent(name)}`)
		: url("/articles/");
}

export function getCategoryUrl(category: string | null): string {
	if (
		!category ||
		category.trim() === "" ||
		category.trim().toLowerCase() === i18n(I18nKey.uncategorized).toLowerCase()
	)
		return url("/articles/?uncategorized=true");
	return url(`/articles/?category=${encodeURIComponent(category.trim())}`);
}

export function getDir(path: string): string {
	const lastSlashIndex = path.lastIndexOf("/");
	if (lastSlashIndex < 0) {
		return "/";
	}
	return path.substring(0, lastSlashIndex + 1);
}

export function url(path: string) {
	return joinUrl("", import.meta.env.BASE_URL, path);
}
