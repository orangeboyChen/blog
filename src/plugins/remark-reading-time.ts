import type { Root } from "mdast";
import { toString as mdastToString } from "mdast-util-to-string";
import getReadingTime from "reading-time";

type MarkdownFile = {
	data: { astro: { frontmatter: Record<string, unknown> } };
};

export function remarkReadingTime() {
	return (tree: Root, { data }: MarkdownFile) => {
		const textOnPage = mdastToString(tree);
		const readingTime = getReadingTime(textOnPage);
		data.astro.frontmatter.minutes = Math.max(
			1,
			Math.round(readingTime.minutes),
		);
		data.astro.frontmatter.words = readingTime.words;
	};
}
