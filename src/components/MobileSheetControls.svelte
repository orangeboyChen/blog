<script lang="ts">
export type SheetMode = "short" | "expanded" | "focused";
export type SheetTab = "activities" | "goals" | "data";

export let mode: SheetMode;
export let activeTab: SheetTab;
export let showGoals: boolean;
export let showData: boolean;
export let goalLabel: string;
export let onModeChange: (mode: SheetMode) => void;
export let onTabChange: (tab: SheetTab) => void;
export let onDragHeight: (height: number) => void;
export let onDragEnd: (mode: SheetMode | null) => void;

let pointerId: number | null = null;
let startY = 0;
let startHeight = 0;
let ignoreClick = false;

function onPointerDown(event: PointerEvent) {
	if (event.button !== 0) return;
	pointerId = event.pointerId;
	startY = event.clientY;
	startHeight =
		(event.currentTarget as HTMLElement)
			.closest(".activity-panel")
			?.getBoundingClientRect().height ?? 0;
	(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}

function onPointerMove(event: PointerEvent) {
	if (pointerId !== event.pointerId) return;
	const panel = (event.currentTarget as HTMLElement).closest(".activity-panel");
	const toolbarBottom =
		panel?.parentElement
			?.querySelector(".activity-toolbar")
			?.getBoundingClientRect().bottom ?? 68;
	const bottomGap =
		window.innerHeight -
		(panel?.getBoundingClientRect().bottom ?? window.innerHeight);
	const mapMinimumHeight = Math.min(
		150,
		Math.max(96, window.innerHeight * 0.2),
	);
	const expandedHeight = Math.max(
		0,
		window.innerHeight - toolbarBottom - 12 - mapMinimumHeight - bottomGap,
	);
	const shortHeight = Math.min(350, expandedHeight);
	const minimum = mode === "expanded" ? shortHeight : startHeight;
	const desired = startHeight + startY - event.clientY;
	const resisted =
		desired < minimum
			? minimum + (desired - minimum) * 0.25
			: Math.min(desired, expandedHeight);
	onDragHeight(resisted);
}

function onPointerUp(event: PointerEvent) {
	if (pointerId !== event.pointerId) return;
	const delta = startY - event.clientY;
	ignoreClick = Math.abs(delta) > 6;
	pointerId = null;
	if (delta > 72 && mode === "focused") onDragEnd("short");
	else if (delta > 72 && mode === "short") onDragEnd("expanded");
	else if (delta < -72 && mode === "expanded") onDragEnd("short");
	else onDragEnd(null);
}

function onPointerCancel() {
	pointerId = null;
	onDragEnd(null);
}

function onHandleClick() {
	if (ignoreClick) {
		ignoreClick = false;
		return;
	}
	onModeChange(
		mode === "expanded" ? "short" : mode === "short" ? "expanded" : "short",
	);
}
</script>

<div class="mobile-controls">
	<button
		class="sheet-grabber"
		aria-label={activeTab !== "activities" && mode !== "focused" ? "面板拖动条" : mode === "expanded" ? "拖动缩短面板" : "拖动展开面板"}
		disabled={activeTab !== "activities" && mode !== "focused"}
		onpointerdown={onPointerDown}
		onpointermove={onPointerMove}
		onpointerup={onPointerUp}
		onpointercancel={onPointerCancel}
		onclick={onHandleClick}
	><span></span></button>
	{#if mode !== "focused"}
		<div class="sheet-tabs" role="group" aria-label="切换轨迹面板">
			{#if showGoals}<button class:active={activeTab === "goals"} aria-pressed={activeTab === "goals"} onclick={() => onTabChange("goals")}>{goalLabel}</button>{/if}
			{#if showData}<button class:active={activeTab === "data"} aria-pressed={activeTab === "data"} onclick={() => onTabChange("data")}>数据</button>{/if}
			<button class:active={activeTab === "activities"} aria-pressed={activeTab === "activities"} onclick={() => onTabChange("activities")}>活动</button>
		</div>
	{/if}
</div>

<style>
	.mobile-controls { flex: none; border-bottom: 1px solid #edf0ed; }
	.sheet-grabber { display: grid; place-items: center; width: 100%; height: 1.15rem; padding: 0; border: 0; background: transparent; cursor: ns-resize; touch-action: none; }
	.sheet-grabber span { width: 2.25rem; height: .25rem; border-radius: 1rem; background: #bec9c6; }
	.sheet-grabber:disabled { cursor: default; }
	.sheet-tabs { display: flex; gap: .25rem; height: 2.55rem; padding: 0 .8rem; }
	.sheet-tabs button { position: relative; border: 0; background: transparent; padding: 0 .8rem; color: #7c898c; font-size: .84rem; font-weight: 700; cursor: pointer; }
	.sheet-tabs button.active { color: #263238; }
	.sheet-tabs button.active::after { position: absolute; right: .65rem; bottom: 0; left: .65rem; height: 2px; border-radius: 1rem; background: #c96643; content: ""; }
	button:focus-visible { outline: 3px solid #6553b3; outline-offset: -2px; }
</style>
