import type { Root } from "mdast";
import { toString as mdastToString } from "mdast-util-to-string";

type MarkdownFile = {
	data: { astro: { frontmatter: Record<string, unknown> } };
};

/* Use the post's first paragraph as the excerpt */
export function remarkExcerpt() {
	return (tree: Root, { data }: MarkdownFile) => {
		let excerpt = "";
		for (const node of tree.children) {
			if (node.type !== "paragraph") {
				continue;
			}
			excerpt = mdastToString(node);
			break;
		}
		data.astro.frontmatter.excerpt = excerpt;
	};
}
