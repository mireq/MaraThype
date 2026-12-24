<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { Settings, SettingsStore } from '../settings/settings.ts';
	import VisibilityField from './VisibilityField.svelte';
	import { setupSamples } from './samples.ts';

	type Props = { settings: SettingsStore; onclose: () => void };
	let { settings, onclose }: Props = $props();

	const setupKeys = ['errorDisplay', 'wordPraise', 'showLiveStats', 'showLiveErrors', 'showChapterProgress'] as const;
	const presets = {
		hidden: { errorDisplay: 'hidden', wordPraise: 'hidden', showLiveStats: false, showLiveErrors: false, showChapterProgress: false },
		shown: { errorDisplay: 'shown', wordPraise: 'hidden', showLiveStats: true, showLiveErrors: false, showChapterProgress: true },
	} as const;
	let dialog: HTMLDialogElement;
	// Hovered or focused choices show on the sample page before they are picked.
	let previewValues = $state<Settings>(untrack(() => settings.values));
	$effect(() => {
		previewValues = $settings;
	});
	const selected = (preset: keyof typeof presets) => setupKeys.every(key => $settings[key] === presets[preset][key]);
	onMount(() => dialog.showModal());
</script>

<dialog id="typing-setup" aria-labelledby="setup-title" bind:this={dialog} {onclose}>
	<header><h2 id="setup-title">What would you like to see while typing?</h2>
		<!-- svelte-ignore a11y_autofocus -->
		<button class="button button--ghost" type="button" aria-label="Close setup" autofocus onclick={() => dialog.close()}><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19" /></svg></button>
	</header>
	<div class="setup-layout">
		<div class="setup-controls">
			<div class="setup-presets">
				<button type="button" aria-pressed={selected('hidden')} onclick={() => settings.replaceAll({ ...settings.values, ...presets.hidden })}>Distraction free<span class="sample" aria-hidden="true">{@html setupSamples.hidden}</span></button>
				<button type="button" aria-pressed={selected('shown')} onclick={() => settings.replaceAll({ ...settings.values, ...presets.shown })}>With errors<span class="sample" aria-hidden="true">{@html setupSamples.shown}</span></button>
			</div>
			<VisibilityField {settings} key="errorDisplay" label="Errors" setup preview={values => previewValues = values} />
			<VisibilityField {settings} key="wordPraise" label="Word speed praise" setup preview={values => previewValues = values} />
			<VisibilityField {settings} key="showLiveStats" label="WPM and accuracy" setup preview={values => previewValues = values} />
			<VisibilityField {settings} key="showLiveErrors" label="Error count" setup preview={values => previewValues = values} />
			<VisibilityField {settings} key="showChapterProgress" label="Chapter progress" setup preview={values => previewValues = values} />
		</div>
		<div class="setup-page sample" aria-hidden="true" data-error-display={previewValues.errorDisplay} data-word-praise={previewValues.wordPraise}
			data-show-live-stats={String(previewValues.showLiveStats)} data-show-live-errors={String(previewValues.showLiveErrors)} data-show-chapter-progress={String(previewValues.showChapterProgress)}>
			<div class="sample__head">Chapter 1</div>
			<p>{@html setupSamples.page}</p>
			<div class="sample__bar setup-progress"><span class="meter"><span class="meter__fill" style="--value: .4"></span></span>40%</div>
			<div class="sample__bar"><span class="sample__stat sample__stat--wpm"><strong>64</strong> wpm</span><span class="sample__stat"><strong>97%</strong> accuracy</span><span class="sample__stat"><strong>2</strong> errors</span></div>
		</div>
	</div>
</dialog>
