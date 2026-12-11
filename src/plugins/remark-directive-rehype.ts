import type { Element } from "hast";
import { h } from "hastscript";
import type { Root } from "mdast";
import type {} from "mdast-util-directive";
import { visit } from "unist-util-visit";

export function parseDirectiveNode() {
	return (tree: Root) => {
		visit(tree, (node) => {
			if (
				node.type === "containerDirective" ||
				node.type === "leafDirective" ||
				node.type === "textDirective"
			) {
				// biome-ignore lint/suspicious/noAssignInExpressions: <check later>
				const data = (node.data || (node.data = {})) as Record<string, unknown>;
				node.attributes = node.attributes || {};
				if (
					node.children.length > 0 &&
					(node.children[0].data as { directiveLabel?: boolean } | undefined)
						?.directiveLabel
				) {
					// Add a flag to the node to indicate that it has a directive label
					(
						node.attributes as Record<
							string,
							string | boolean | null | undefined
						>
					)["has-directive-label"] = true;
				}
				const hast = h(node.name, node.attributes ?? {}) as unknown as Element;

				data.hName = hast.tagName;
				data.hProperties = hast.properties;
			}
		});
	};
}
