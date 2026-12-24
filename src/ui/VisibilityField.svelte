<script lang="ts">
	import typingMap from '../engine/typing-map.json';
	import type { Settings, SettingsStore } from '../settings/settings.ts';
	import PreviewToggle from './PreviewToggle.svelte';
	import { settingPreviews, standInExamples } from './samples.ts';

	type Key = 'errorDisplay' | 'wordPraise' | 'showLiveStats' | 'showLiveErrors' | 'showChapterProgress' | 'showReturns' | 'showSpaces' | 'showNextWord' | 'showPosition' | 'showGhost' | 'showMetronome' | 'keySound' | 'allowStandIns';
	type Value = Settings[Key];
	type Props = {
		settings: SettingsStore;
		key: Key;
		label: string;
		/** The setup dialog has no previews; its page shows each choice instead. */
		setup?: boolean;
		preview?: (values: Settings) => void;
		/** Called after a metronome choice, so a click on On plays the beat even when it was on already. */
		onbeat?: (beat: boolean) => void;
	};
	let { settings, key, label, setup = false, preview, onbeat }: Props = $props();

	const standIns: Record<string, string[]> = typingMap;
	const audio = $derived(key === 'keySound' || key === 'showMetronome' || key === 'allowStandIns');
	const show = $derived(audio ? /* @wc-include */ 'On' : /* @wc-include */ 'Show');
	const hide = $derived(audio ? /* @wc-include */ 'Off' : /* @wc-include */ 'Hide');
	const recent = /* @wc-include */ 'Recent';
	// Spaces sit inside the message, because markup text loses them.
	const or = /* @wc-include */ ' or ';
	const choices: [value: Value, text: string, title?: string][] = $derived(
		key === 'errorDisplay' ? [['shown', show], ['recent', recent, 'Current and previous word'], ['hidden', hide]]
		: key === 'wordPraise' ? [['shown', show], ['last', 'Last word', 'Last word only'], ['hidden', hide]]
		: [[true, show], [false, hide]]);
	const previews = $derived(settingPreviews({ chapter: 'Chapter 1', page: 'Page 3 of 12', wpm: /* @wc-include */ 'wpm', accuracy: /* @wc-include */ 'accuracy', errors: /* @wc-include */ 'errors' }));
	const samples = $derived(previews[key]);
	const labelId = $derived(`${setup ? 'setup-' : ''}${key}-label`);

	function choose(value: Value): void {
		settings.set(key, value as never);
		if (key === 'showMetronome') onbeat?.(value === true);
	}
	function showChoice(value: Value): void {
		preview?.({ ...settings.values, [key]: value });
	}
	function restore(): void {
		preview?.(settings.values);
	}
</script>

<div class="field">
	<span class="field__label" id={labelId}>{label}</span>
	<div class="field__control">
		<span class="segmented" role="group" aria-labelledby={labelId}>
			{#each choices as [value, text, title] (value)}
				<button class="segmented__option" type="button" {title} aria-pressed={$settings[key] === value} onclick={() => choose(value)}
					onpointerenter={event => { if (event.pointerType === 'mouse') showChoice(value); }} onpointerleave={restore} onfocus={() => showChoice(value)} onblur={restore}>{text}</button>
			{/each}
		</span>
		{#if !setup && key === 'allowStandIns'}
			<PreviewToggle id="help-allowStandIns" label="About ASCII stand-ins" title="Help" popoverLabel="ASCII stand-ins" help>
				<p>On: a plain keyboard key counts for a typographic character. Off: type each character exactly.</p>
				<dl class="stand-ins">
					{#each standInExamples as char (char)}
						<div><dt>{char}</dt><dd>{#each standIns[char] as standIn, index (standIn)}{#if index}{or}{/if}<kbd>{standIn}</kbd>{/each}</dd></div>
					{/each}
				</dl>
				<p>{Object.keys(standIns).length} characters in total.</p>
			</PreviewToggle>
		{:else if !setup && samples}
			<PreviewToggle id="preview-{key}" label="Preview {label}" title="Preview" popoverLabel="{label} preview">
				{#each samples as [value, sample] (value)}
					<span class="setting-preview__choice">{choices.find(choice => choice[0] === value)?.[1]}</span><span class="sample">{@html sample}</span>
				{/each}
			</PreviewToggle>
		{/if}
	</div>
</div>
