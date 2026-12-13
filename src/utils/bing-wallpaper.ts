import { imagePlaceholder } from "@/components/media/image-placeholder";
import { siteConfig } from "../config";

export interface BingWallpaper {
	src: string;
	credit: string;
	creditUrl: string;
	preview?: string;
}

interface BingResponse {
	images?: Array<{
		url?: string;
		copyright?: string;
		copyrightlink?: string;
	}>;
}

const fallback: BingWallpaper = {
	src: siteConfig.banner.src,
	credit: siteConfig.banner.credit.text,
	creditUrl: siteConfig.banner.credit.url ?? "https://www.bing.com/",
};

let cachedWallpaper: Promise<BingWallpaper> | undefined;

export function getBingWallpaper(): Promise<BingWallpaper> {
	cachedWallpaper ??= fetch(
		"https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=zh-CN",
		{ signal: AbortSignal.timeout(5000) },
	)
		.then(async (response) => {
			if (!response.ok) throw new Error(`Bing wallpaper: ${response.status}`);
			const payload = (await response.json()) as BingResponse;
			const image = payload.images?.[0];
			if (!image?.url?.startsWith("/th?") || !image.copyright) {
				throw new Error("Bing wallpaper response is missing image details");
			}
			const creditUrl = image.copyrightlink?.startsWith("https://www.bing.com/")
				? image.copyrightlink
				: "https://www.bing.com/";
			return {
				src: new URL(image.url, "https://www.bing.com").toString(),
				credit: image.copyright,
				creditUrl,
			};
		})
		.catch(() => fallback)
		.then(async (wallpaper) => {
			try {
				const image = await fetch(wallpaper.src, {
					signal: AbortSignal.timeout(3500),
				});
				if (!image.ok) return wallpaper;
				const preview = await imagePlaceholder(
					new Uint8Array(await image.arrayBuffer()),
				);
				return { ...wallpaper, preview };
			} catch {
				return wallpaper;
			}
		});
	return cachedWallpaper;
}
