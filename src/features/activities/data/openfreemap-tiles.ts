export async function openFreeMapTileTemplate(
	fetcher: typeof fetch = fetch,
): Promise<string> {
	const response = await fetcher("https://tiles.openfreemap.org/planet", {
		signal: AbortSignal.timeout(5000),
	});
	if (!response.ok)
		throw new Error(`Map tile metadata returned HTTP ${response.status}`);
	const tileJson = await response.json();
	const template = tileJson.tiles?.[0];
	if (typeof template !== "string") throw new Error("Missing map tile URL");
	return template;
}

export function openFreeMapTileUrl(
	template: string,
	z: number,
	x: number,
	y: number,
): string {
	return template
		.replace("{z}", String(z))
		.replace("{x}", String(x))
		.replace("{y}", String(y));
}
