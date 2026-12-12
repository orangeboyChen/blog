const headerMotion = {
	duration: 360,
	easing: "cubic-bezier(.2, .75, .25, 1)",
};

const filterFrames = [
	{ opacity: 0, transform: "translateX(28px)" },
	{ opacity: 1, transform: "none" },
];

function desktopPanel(menu: HTMLElement | null) {
	if (!menu || !matchMedia("(min-width: 1024px)").matches) return;
	const expanded = menu.classList.contains("desktop-expanded");
	const element = menu.querySelector<HTMLElement>(
		expanded ? ".menu-panel" : ".menu-trigger",
	);
	const box = element?.getBoundingClientRect();
	if (element && box?.width && box.bottom > 0)
		return { element, box, expanded };
}

export function captureHeader() {
	const menu = document.querySelector<HTMLElement>(".site-menu");
	const menuBox = menu?.getBoundingClientRect();
	const themeBox = document
		.querySelector(".theme-control")
		?.getBoundingClientRect();
	const panel = desktopPanel(menu);
	return {
		menuBox,
		themeBox,
		panel: panel && {
			...panel,
			element: panel.element.cloneNode(true) as HTMLElement,
		},
	};
}

function moveFrom(element: Element | null, previous?: DOMRect) {
	if (!element || !previous || previous.bottom <= 0) return;
	const current = element.getBoundingClientRect();
	const x = previous.left - current.left;
	const y = previous.top - current.top;
	if (Math.abs(x) < 1 && Math.abs(y) < 1) return;
	element.animate(
		[{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }],
		headerMotion,
	);
}

type DesktopPanel = NonNullable<ReturnType<typeof desktopPanel>>;

function animateDesktopPanel(previous: DesktopPanel, current: DesktopPanel) {
	const expanding = current.expanded;
	const panel = expanding
		? (current.element.cloneNode(true) as HTMLElement)
		: previous.element;
	panel.removeAttribute("id");
	panel.setAttribute("aria-hidden", "true");
	panel.inert = true;
	panel.classList.add("nav-transition-panel");
	panel.style.left = `${current.box.left}px`;
	panel.style.top = `${current.box.top}px`;

	const links = Array.from(panel.children);
	const trigger = expanding ? previous.element : current.element;
	if (expanding) {
		trigger.removeAttribute("aria-controls");
		trigger.classList.add("nav-transition-trigger");
		trigger.style.width = `${previous.box.width}px`;
		panel.append(trigger);
	}
	document.body.append(panel);
	const resize = panel.animate(
		[
			{
				width: `${previous.box.width}px`,
				transform: `translate(${previous.box.left - current.box.left}px, ${previous.box.top - current.box.top}px)`,
			},
			{ width: `${current.box.width}px`, transform: "none" },
		],
		headerMotion,
	);
	const hidden = expanding
		? { opacity: 0 }
		: { backgroundColor: "transparent", boxShadow: "none" };
	const reveal = current.element.animate([hidden, hidden], headerMotion);
	for (const link of links) {
		link.animate([{ opacity: 1 }, { opacity: 0 }], {
			duration: 185,
			delay: expanding ? 170 : 0,
			direction: expanding ? "reverse" : "normal",
			easing: "ease-in",
			fill: "both",
		});
	}
	for (const child of trigger.children) {
		child.animate([{ opacity: 0 }, { opacity: 1 }], {
			duration: 170,
			delay: expanding ? 0 : 185,
			direction: expanding ? "reverse" : "normal",
			easing: "ease-out",
			fill: expanding ? "forwards" : "backwards",
		});
	}

	const finish = () => {
		panel.remove();
		reveal.cancel();
	};
	void resize.finished.then(finish, finish);
}

export function animateHeader(previous: ReturnType<typeof captureHeader>) {
	const menu = document.querySelector<HTMLElement>(".site-menu");
	const current = desktopPanel(menu);
	moveFrom(menu, previous.menuBox);
	moveFrom(document.querySelector(".theme-control"), previous.themeBox);

	const collapsing = previous.panel?.expanded && current && !current.expanded;
	document.querySelector(".activity-switch")?.animate(filterFrames, {
		...headerMotion,
		delay: collapsing ? 180 : 60,
		fill: "backwards",
	});
	if (
		previous.panel &&
		current &&
		previous.panel.expanded !== current.expanded
	) {
		animateDesktopPanel(previous.panel, current);
	}
}

export function animateActivityFilterOut() {
	return document.querySelector(".activity-switch")?.animate(filterFrames, {
		...headerMotion,
		direction: "reverse",
		fill: "forwards",
	});
}
