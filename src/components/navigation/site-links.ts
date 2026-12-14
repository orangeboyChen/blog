import { navBarConfig } from "@/config";
import { LinkPresets } from "@/constants/link-presets";

export const siteLinks = navBarConfig.links.map((link) =>
	typeof link === "number" ? LinkPresets[link] : link,
);
