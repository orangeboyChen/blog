<script lang="ts">
import Icon from "@iconify/svelte";

export type SheetMode = "short" | "expanded" | "focused";
export type SheetTab = "activities" | "goals";

export let mode: SheetMode;
export let activeTab: SheetTab;
export let showGoals: boolean;
export let goalLabel: string;
export let onModeChange: (mode: SheetMode) => void;
export let onTabChange: (tab: SheetTab) => void;
export let onReturn: () => void;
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
	const goalHeight =
		panel?.querySelector(".goal-card")?.getBoundingClientRect().height ?? 0;
	const controlsHeight =
		panel?.querySelector(".mobile-sheet-top")?.getBoundingClientRect().height ??
		0;
	const shortHeight =
		activeTab === "goals"
			? goalHeight + controlsHeight
			: Math.min(350, window.innerHeight - 96);
	const expandedHeight = window.innerHeight * 0.92;
	const minimum = mode === "expanded" ? shortHeight : startHeight;
	const desired = startHeight + startY - event.clientY;
	const resisted =
		desired < minimum
			? minimum + (desired - minimum) * 0.25
			: desired > expandedHeight
				? expandedHeight + (desired - expandedHeight) * 0.25
				: desired;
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
		aria-label={activeTab === "goals" && mode !== "focused" ? "面板拖动条" : mode === "expanded" ? "拖动缩短面板" : "拖动展开面板"}
		disabled={activeTab === "goals" && mode !== "focused"}
		onpointerdown={onPointerDown}
		onpointermove={onPointerMove}
		onpointerup={onPointerUp}
		onpointercancel={onPointerCancel}
		onclick={onHandleClick}
	><span></span></button>
	{#if mode === "focused"}
		<div class="focused-heading">
			<button onclick={onReturn}><Icon icon="material-symbols:arrow-back-rounded" width="19" height="19" />全部活动</button>
		</div>
	{:else}
		<div class="sheet-tabs" role="group" aria-label="切换轨迹面板">
			{#if showGoals}<button class:active={activeTab === "goals"} aria-pressed={activeTab === "goals"} onclick={() => onTabChange("goals")}>{goalLabel}</button>{/if}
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
	.focused-heading { display: flex; align-items: center; height: 2.55rem; padding: 0 1rem; }
	.focused-heading button { display: inline-flex; align-items: center; gap: .25rem; border: 0; background: transparent; padding: .3rem 0; color: #56666a; font-size: .8rem; font-weight: 700; cursor: pointer; }
	button:focus-visible { outline: 3px solid #6553b3; outline-offset: -2px; }
</style>
