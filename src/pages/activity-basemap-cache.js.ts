import type { APIRoute } from "astro";
import ts from "typescript";
import source from "@/features/activities/map/activity-basemap-cache.worker.ts?raw";

export const GET: APIRoute = () => {
	const { outputText } = ts.transpileModule(source, {
		compilerOptions: {
			module: ts.ModuleKind.None,
			target: ts.ScriptTarget.ES2022,
		},
	});
	return new Response(outputText, {
		headers: { "Content-Type": "text/javascript; charset=utf-8" },
	});
};
