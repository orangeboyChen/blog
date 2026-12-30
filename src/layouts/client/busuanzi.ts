// Matches the public Busuanzi v3 client: a simple JSON body without a CORS
// preflight. We own the rendering so late replies cannot update another page.
const endpoint = "https://cdn.busuanzi.cc/api.php";
const counterKeys = ["page_pv", "site_pv", "site_uv"] as const;
type CounterKey = (typeof counterKeys)[number];
type Counters = Partial<Record<CounterKey, number>>;

let lastPage: string | undefined;
let lastCounters: Counters = {};
let generation = 0;

function currentPage() {
	const { origin, pathname } = window.location;
	return origin + pathname.replace(/\/?$/, "/");
}

function render(counters: Counters) {
	for (const key of counterKeys) {
		for (const container of document.querySelectorAll<HTMLElement>(
			`[data-busuanzi-counter="${key}"]`,
		)) {
			const value = counters[key];
			const output = container.querySelector("[data-busuanzi-value]");
			if (output && value !== undefined) {
				output.textContent = value.toLocaleString("zh-CN");
				container.hidden = false;
			} else {
				container.hidden = true;
			}
		}
	}
}

function parseCounters(data: unknown): Counters {
	if (!data || typeof data !== "object") return {};
	const record = data as Record<string, unknown>;
	const counters: Counters = {};
	for (const key of counterKeys) {
		const raw = record[`busuanzi_${key}`];
		const value =
			typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : raw;
		if (
			typeof value === "number" &&
			Number.isSafeInteger(value) &&
			value >= 0
		) {
			counters[key] = value;
		}
	}
	return counters;
}

export function refreshPageViews() {
	if (import.meta.env.DEV) return;
	const page = currentPage();
	if (page === lastPage) {
		render(lastCounters);
		return;
	}
	const referrer = lastPage ?? document.referrer;
	lastPage = page;
	lastCounters = {};
	render(lastCounters);
	const request = ++generation;
	void fetch(endpoint, {
		method: "POST",
		body: JSON.stringify({ url: page, referrer }),
		credentials: "omit",
	})
		.then((response) => {
			if (!response.ok) throw new Error("Busuanzi is unavailable");
			return response.json();
		})
		.then((data: unknown) => {
			if (request !== generation || page !== currentPage()) return;
			lastCounters = parseCounters(data);
			render(lastCounters);
		})
		.catch(() => {
			// A failed counter must not delay navigation or display a fake zero.
		});
}
