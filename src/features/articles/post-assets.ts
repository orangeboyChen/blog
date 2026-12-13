import type { CollectionEntry } from "astro:content";
import path from "node:path";

export function postAssetDirectory({
	filePath,
	id,
}: Pick<CollectionEntry<"posts">, "filePath" | "id">): string {
	return filePath
		? path.posix.dirname(filePath.replace(/\\/g, "/")).replace(/^src\//, "")
		: path.posix.join("content/posts", id);
}
