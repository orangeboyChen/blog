import type { Activity } from "./activities";
import { activityAirIcon } from "./activity-air-icon";

const temperaturePath =
	"M14 11q-.425 0-.712-.288T13 10t.288-.712T14 9h3q.425 0 .713.288T18 10t-.288.713T17 11zm0-4q-.425 0-.712-.288T13 6t.288-.712T14 5h6q.425 0 .713.288T21 6t-.288.713T20 7zM4.463 19.538Q3 18.075 3 16q0-1.2.525-2.238T5 12V6q0-1.25.875-2.125T8 3t2.125.875T11 6v6q.95.725 1.475 1.763T13 16q0 2.075-1.463 3.538T8 21t-3.537-1.463M5 16h6q0-.725-.312-1.35T9.8 13.6L9 13V6q0-.425-.288-.712T8 5t-.712.288T7 6v7l-.8.6q-.575.425-.888 1.05T5 16";
const humidityPath =
	"M6.288 19.65Q4 17.3 4 13.8q0-1.55.7-3.1t1.75-2.975T8.725 5.05T11 2.875q.2-.2.463-.287T12 2.5t.538.088t.462.287q1.05.925 2.275 2.175t2.275 2.675T19.3 10.7t.7 3.1q0 3.5-2.287 5.85T12 22t-5.712-2.35m9.275-2.087Q16 17.125 16 16.5t-.437-1.062T14.5 15t-1.062.438T13 16.5t.438 1.063T14.5 18t1.063-.437M9.45 17.55q.4 0 .7-.3l5.1-5.1q.3-.3.3-.7t-.3-.7t-.712-.3t-.713.3L8.75 15.825q-.3.3-.3.713t.3.712t.7.3m1.113-4.988Q11 12.126 11 11.5t-.437-1.062T9.5 10t-1.062.438T8 11.5t.438 1.063T9.5 13t1.063-.437";

export function activityWeather(activity: Activity) {
	const weather: { label: string; path?: string }[] = [];
	if (activity.temperatureCelsius !== undefined)
		weather.push({
			path: temperaturePath,
			label: `${activity.temperatureCelsius}°C`,
		});
	if (activity.humidityPercent !== undefined)
		weather.push({ path: humidityPath, label: `${activity.humidityPercent}%` });
	if (activity.airQualityIndex !== undefined)
		weather.push({
			path: activityAirIcon,
			label: `AQI ${activity.airQualityIndex}`,
		});
	return weather;
}
