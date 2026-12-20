export const activityMapPreviewViewports = [
	{ width: 360, height: 800 },
	{ width: 375, height: 667 },
	{ width: 390, height: 844 },
	{ width: 412, height: 915 },
	{ width: 430, height: 932 },
	{ width: 600, height: 960 },
	{ width: 768, height: 1024 },
	{ width: 820, height: 1180 },
	{ width: 1024, height: 768 },
	{ width: 1280, height: 720 },
	{ width: 1366, height: 768 },
	{ width: 1440, height: 900 },
	{ width: 1536, height: 864 },
	{ width: 1920, height: 1080 },
	{ width: 2560, height: 1440 },
	{ width: 3440, height: 1440 },
] as const;

type Viewport = { width: number; height: number };

export function activityMapPreviewSize({ width, height }: Viewport) {
	return `${width}x${height}`;
}

export function closestActivityMapPreview(width: number, height: number) {
	let closest: Viewport | undefined;
	let bestScore = Number.POSITIVE_INFINITY;
	for (const viewport of activityMapPreviewViewports) {
		// The short mobile sheet and the desktop sidebar position the camera differently.
		if (viewport.width <= 800 !== width <= 800) continue;
		const widthDifference = Math.log(viewport.width / width);
		const heightDifference = Math.log(viewport.height / height);
		const score =
			Math.abs(widthDifference) +
			Math.abs(heightDifference) +
			Math.abs(widthDifference - heightDifference);
		if (score < bestScore) {
			bestScore = score;
			closest = viewport;
		}
	}
	return closest;
}
