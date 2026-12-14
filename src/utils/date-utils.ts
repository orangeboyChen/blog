export const SITE_TIME_ZONE = "Asia/Shanghai";

const siteDateFormat = new Intl.DateTimeFormat("en-US", {
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
	timeZone: SITE_TIME_ZONE,
});

export function formatDateToYYYYMMDD(value: Date | string): string {
	const parts = siteDateFormat.formatToParts(
		typeof value === "string" ? new Date(value) : value,
	);
	const year = parts.find(({ type }) => type === "year")?.value;
	const month = parts.find(({ type }) => type === "month")?.value;
	const day = parts.find(({ type }) => type === "day")?.value;
	return `${year}-${month}-${day}`;
}
