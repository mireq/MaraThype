<script lang="ts">
	import type { Snippet } from 'svelte';

	type Props = { id: string; label: string; title: string; popoverLabel: string; help?: boolean; children: Snippet };
	let { id, label, title, popoverLabel, help = false, children }: Props = $props();
	let toggle: HTMLButtonElement;
	let preview: HTMLElement;
	// While hover-opened, `data-hover` lets the pointer pass through the preview to the rows it covers.
	let hover = $state(false);

	// A mouse opens previews on hover; touch has no hover, so it keeps the click toggle.
	function enter(event: PointerEvent): void {
		if (event.pointerType !== 'mouse' || preview.matches(':popover-open')) return;
		// `source` makes the button the anchor, as a click on `popovertarget` does.
		preview.showPopover({ source: toggle });
		hover = true;
	}
	function leave(event: PointerEvent): void {
		if (event.pointerType === 'mouse' && hover) preview.hidePopover();
	}
	// A click on a hovered preview pins it open instead of toggling it shut.
	function pin(event: MouseEvent): void {
		if (!hover) return;
		event.preventDefault();
		hover = false;
	}
</script>

<button class="button button--ghost button--small preview-toggle" type="button" popovertarget={id} aria-label={label} {title} bind:this={toggle} onpointerenter={enter} onpointerleave={leave} onclick={pin}>
	<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
		{#if help}<circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01" />
		{:else}<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{/if}
	</svg>
</button>
<div class={['setting-preview', help && 'setting-preview--help']} {id} popover="auto" role={help ? 'note' : 'group'} aria-label={popoverLabel} data-hover={hover || undefined} bind:this={preview} ontoggle={() => { if (!preview.matches(':popover-open')) hover = false; }}>
	{@render children()}
</div>
