import sharp from "sharp";

export async function imagePlaceholder(
	input: string | Uint8Array,
): Promise<string> {
	const preview = await sharp(input)
		.rotate()
		.resize({ width: 48, withoutEnlargement: true })
		.webp({ quality: 70 })
		.toBuffer();
	return `data:image/webp;base64,${preview.toString("base64")}`;
}
