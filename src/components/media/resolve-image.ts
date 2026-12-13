import path from "node:path";
import { url } from "@utils/url-utils";
import type { ImageMetadata } from "astro";

const imageFiles = import.meta.glob<ImageMetadata>(
	"/src/**/*.{avif,gif,jpeg,jpg,png,svg,tiff,webp,AVIF,GIF,JPEG,JPG,PNG,SVG,TIFF,WEBP}",
	{ import: "default" },
);

type ResolvedImage = { src: string } | { src: ImageMetadata; source: string };

export async function resolveImage(
	src: string,
	basePath = "/",
): Promise<ResolvedImage | undefined> {
	if (!src) return undefined;
	if (/^(?:https?:\/\/|data:|\/\/)/i.test(src)) return { src };
	if (src.startsWith("/")) return { src: url(src) };

	const source = path.posix.join("/src", basePath.replace(/\\/g, "/"), src);
	const load = imageFiles[source];
	if (!load) {
		console.error(`Image file not found: ${source.slice(1)}`);
		return undefined;
	}
	return { src: await load(), source: source.slice(1) };
}
