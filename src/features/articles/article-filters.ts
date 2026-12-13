class ArticleFilters extends HTMLElement {
	#events?: AbortController;
	#pathname = "";
	#categories: HTMLInputElement[] = [];
	#tags: HTMLInputElement[] = [];
	#posts: { element: HTMLElement; tags: string[] }[] = [];

	connectedCallback() {
		this.#pathname = location.pathname;
		this.#categories = [
			...this.querySelectorAll<HTMLInputElement>("[name=category]"),
		];
		this.#tags = [...this.querySelectorAll<HTMLInputElement>("[name=tag]")];
		this.#posts = [
			...this.querySelectorAll<HTMLElement>("[data-article-post]"),
		].map((element) => ({
			element,
			tags: JSON.parse(element.dataset.tags ?? "[]"),
		}));
		this.#events = new AbortController();
		const { signal } = this.#events;
		window.addEventListener("popstate", this.#restore, { signal });
		this.addEventListener("change", this.#update, { signal });
		this.#restore();
		this.setAttribute("data-filter-ready", "");
		this.removeAttribute("data-filter-pending");
	}

	disconnectedCallback() {
		this.#events?.abort();
	}

	#restore = () => {
		if (location.pathname !== this.#pathname) return;
		const query = new URLSearchParams(location.search);
		const category = query.get("uncategorized")
			? this.dataset.uncategorized
			: query.get("category")?.trim();
		const tags = new Set(
			query
				.getAll("tag")
				.map((tag) => tag.trim())
				.filter(Boolean),
		);
		const choice = this.#categories.find((input) => input.value === category);
		(choice ?? this.#categories[0]).checked = true;
		for (const input of this.#tags) input.checked = tags.has(input.value);
		this.#update();
	};

	#update = () => {
		const category =
			this.#categories.find((input) => input.checked)?.value ?? "";
		const availableTags = new Set<string>();
		for (const { element, tags } of this.#posts) {
			if (category && element.dataset.category !== category) continue;
			for (const tag of tags) availableTags.add(tag);
		}
		const tags = new Set<string>();
		for (const input of this.#tags) {
			const available = availableTags.has(input.value);
			const chip = input.closest("label");
			if (chip) chip.hidden = !available;
			input.disabled = !available;
			input.checked &&= available;
			if (input.checked) tags.add(input.value);
		}
		const tagGroup = this.querySelector<HTMLElement>("[data-article-tags]");
		if (tagGroup) tagGroup.hidden = availableTags.size === 0;
		this.#writeUrl(category, tags);
		this.#render(category, tags);
	};

	#writeUrl(category: string, tags: Set<string>) {
		const next = new URL(location.href);
		for (const key of ["category", "uncategorized", "tag"])
			next.searchParams.delete(key);
		if (category === this.dataset.uncategorized) {
			next.searchParams.set("uncategorized", "true");
		} else if (category) {
			next.searchParams.set("category", category);
		}
		for (const tag of tags) next.searchParams.append("tag", tag);
		if (next.href === location.href) return;
		const relativeUrl = `${next.pathname}${next.search}${next.hash}`;
		history.replaceState(
			{ ...history.state, url: relativeUrl },
			"",
			relativeUrl,
		);
	}

	#render(category: string, tags: Set<string>) {
		const filtered = Boolean(category || tags.size);
		let count = 0;
		for (const { element, tags: postTags } of this.#posts) {
			const matches =
				(!category || element.dataset.category === category) &&
				(tags.size === 0 || postTags.some((tag) => tags.has(tag)));
			const visible = filtered
				? matches
				: element.hasAttribute("data-current-page");
			element.hidden = !visible;
			if (visible) count++;
		}
		this.toggleAttribute("data-filtered", filtered);
		const pagination = this.querySelector<HTMLElement>(
			"[data-article-pagination]",
		);
		if (pagination) pagination.hidden = filtered;
		const empty = this.querySelector<HTMLElement>(
			"[data-article-filter-empty]",
		);
		if (empty) empty.hidden = count > 0;
		const status = this.querySelector<HTMLElement>(
			"[data-article-filter-status]",
		);
		if (status) status.textContent = filtered ? `找到 ${count} 篇文章` : "";
	}
}

if (!customElements.get("article-filters")) {
	customElements.define("article-filters", ArticleFilters);
}
