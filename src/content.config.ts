import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const postsCollection = defineCollection({
	loader: glob({
		base: "./src/content/posts",
		pattern: "**/index.md",
	}),
	schema: () =>
		z.object({
			title: z.string(),
			published: z.date(),
			updated: z.date().optional(),
			draft: z.boolean().optional().default(false),
			description: z.string().optional().default(""),
			image: z.string().optional().default(""),
			tags: z.array(z.string()).optional().default([]),
			category: z.string().optional().nullable().default(""),
			lang: z.string().optional().default(""),
			id: z.string(),

			/* For internal use */
			prevTitle: z.string().default(""),
			prevId: z.string().default(""),
			nextTitle: z.string().default(""),
			nextId: z.string().default(""),
		}),
});
const specCollection = defineCollection({
	loader: glob({ base: "./src/content/spec", pattern: "**/*.md" }),
	schema: z.object({}),
});
export const collections = {
	posts: postsCollection,
	spec: specCollection,
};
