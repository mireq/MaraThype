<script lang="ts">
	import { onMount } from 'svelte';
	import { parseSettings, serializeSettings, SETTINGS, type Settings, type SettingsStore } from '../settings/settings.ts';
	import { caretSample } from './samples.ts';
	import VisibilityField from './VisibilityField.svelte';

	type Props = {
		settings: SettingsStore;
		/** Close button or Escape; the typing screen takes focus back. */
		onclose: () => void;
		onbeat: (beat: boolean) => void;
	};
	let { settings, onclose, onbeat }: Props = $props();

	const tabs = [
		{ name: 'appearance', label: 'Appearance', path: 'M12 3a9 9 0 1 0 0 18c3 0-1-5 2-5h3a4 4 0 0 0 4-4 9 9 0 0 0-9-9ZM7 11h.5M10 7.5h.5M15 8h.5M17 12h.5' },
		{ name: 'typing', label: 'Typing and caret', path: 'M2 5h20v14H2zM6 9h.3M10 9h.3M14 9h.3M18 9h.3M6 12h.3M10 12h.3M14 12h.3M18 12h.3M8 15h8' },
		{ name: 'progress', label: 'Progress and pacing', path: 'M12 6a8 8 0 1 0 .01 0M10 2h4M12 2v4M12 14l3-4M18 8l2-2' },
		{ name: 'sound', label: 'Sound', path: 'M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 6q6 6 0 12' },
		{ name: 'file', label: 'Settings file', path: 'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h6' },
	] as const;
	type TabName = typeof tabs[number]['name'];

	// Font names are proper names and stay untranslated; other values without a label get a title-cased name.
	const choiceLabels: Record<string, string> = {
		system: /* @wc-include */ 'Auto', dark: /* @wc-include */ 'Dark', light: /* @wc-include */ 'Light',
		scheme: 'Color scheme', custom: 'Custom colors',
		beam: /* @wc-include */ 'I-beam', block: /* @wc-include */ 'Block', underline: /* @wc-include */ 'Underline',
		smooth: /* @wc-include */ 'Smooth', jump: /* @wc-include */ 'Jumping', steady: /* @wc-include */ 'Steady', blink: /* @wc-include */ 'Blinking',
		average: /* @wc-include */ 'Average', 'last-minute': 'Last minute',
		serif: 'Literata (default)', sans: 'Sans serif', mono: /* @wc-include */ 'Monospace',
		'dejavu-sans': /* @wc-ignore */ 'DejaVu Sans', 'eb-garamond': /* @wc-ignore */ 'EB Garamond', 'ibm-plex-mono': /* @wc-ignore */ 'IBM Plex Mono',
		opendyslexic: /* @wc-ignore */ 'OpenDyslexic', 'pt-sans': /* @wc-ignore */ 'PT Sans', 'pt-serif': /* @wc-ignore */ 'PT Serif',
		default: /* @wc-include */ 'Default', 'high-contrast': 'High contrast', sepia: /* @wc-include */ 'Sepia', green: /* @wc-include */ 'Green',
		blue: /* @wc-include */ 'Blue', purple: /* @wc-include */ 'Purple', red: /* @wc-include */ 'Red', yellow: /* @wc-include */ 'Yellow',
		gray: /* @wc-include */ 'Gray', olive: /* @wc-include */ 'Olive', orange: /* @wc-include */ 'Orange', pink: /* @wc-include */ 'Pink',
		crimson: /* @wc-include */ 'Crimson', neon: /* @wc-include */ 'Neon', pastel: /* @wc-include */ 'Pastel',
	};
	const choiceLabel = (value: string) => choiceLabels[value] ?? value.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

	// Reader colors first, then the progress and live stats around the text.
	const colorLabels = {
		backgroundColor: 'Background color', pageTextColor: 'Page text color', textColor: 'Text color', typedTextColor: 'Typed text color',
		nextWordColor: 'Next word color', caretColor: 'Caret color', errorColor: 'Error text color', errorBackground: 'Error background',
		praiseColor: 'Word praise color', praiseBadgeColor: /* @wc-include */ '2–3 star badge color', praiseStarColor: /* @wc-include */ '2–3 star symbol color',
		mutedTextColor: 'Label color', primaryColor: 'Button and link color', dividerColor: 'Hairline color',
	};
	type ColorKey = keyof typeof colorLabels;
	// Derived: Wuchale makes each message a derived value, and a plain read during setup gets no translation yet.
	const colors = $derived(Object.entries(colorLabels) as [ColorKey, string][]);
	const tempoLabel = /* @wc-include */ 'Tempo';
	type CaretKey = 'caretShape' | 'caretMovement' | 'caretBlink';
	type RangeKey = 'lineWidth' | 'wordSpacing' | 'letterSpacing';
	type PaceKey = 'ghostPace' | 'metronomeTempo';

	let open = $state(false);
	let selected = $state<TabName>('appearance');
	let search = $state('');
	let searching = $state(false);
	let panelMatches = $state<Partial<Record<TabName, boolean>>>({});
	let anyMatch = $state(true);
	let fileStatus = $state('');
	let importText = $state('');
	let panel: HTMLElement;
	let body: HTMLElement;
	let schemeList: HTMLElement;
	let fonts: HTMLElement;
	let fontFace: HTMLButtonElement;
	let importConfirm: HTMLDialogElement;

	/** Shows or hides the panel; it is not modal, so the book stays visible and takes each change live (U6.6). */
	export function show(shown: boolean): void {
		open = shown;
		if (shown) markSingleVariantSchemes();
	}
	export function isOpen(): boolean {
		return open;
	}

	// A search shows matches from every tab; a class, not `hidden`, so it never fights the settings that hide their own rows.
	function filterSettings(): void {
		const query = search.trim().toLocaleLowerCase();
		const matches: Partial<Record<TabName, boolean>> = {};
		for (const { name } of tabs) {
			const sections: { heading: Element; items: Element[] }[] = [];
			for (const item of panel.querySelector(`#panel-${name}`)!.children) {
				if (item.tagName === 'H3') sections.push({ heading: item, items: [] });
				else sections.at(-1)?.items.push(item);
			}
			let panelMatch = false;
			for (const { heading, items } of sections) {
				// A matching heading keeps its whole section, so "sound" lists every sound setting.
				const headingMatch = heading.textContent!.toLocaleLowerCase().includes(query);
				let sectionMatch = false;
				for (const item of items) {
					const itemName = item.querySelector('.field__label')?.textContent ?? item.getAttribute('aria-label') ?? '';
					const match = !query || headingMatch || itemName.toLocaleLowerCase().includes(query);
					item.classList.toggle('search-miss', !match);
					if (match && !(item as HTMLElement).hidden) sectionMatch = true;
				}
				heading.classList.toggle('search-miss', query !== '' && !sectionMatch);
				panelMatch ||= sectionMatch;
			}
			matches[name] = panelMatch;
		}
		panelMatches = matches;
		anyMatch = Object.values(matches).some(Boolean);
		searching = query !== '';
	}
	function selectTab(name: TabName): void {
		selected = name;
		search = '';
		filterSettings();
		body.scrollTop = 0;
	}
	function tabKeydown(event: KeyboardEvent, index: number): void {
		let next = index;
		switch (event.key) {
			case 'ArrowDown': next = (index + 1) % tabs.length; break;
			case 'ArrowUp': next = (index + tabs.length - 1) % tabs.length; break;
			case 'Home': next = 0; break;
			case 'End': next = tabs.length - 1; break;
			default: return;
		}
		event.preventDefault();
		const { name } = tabs[next]!;
		panel.querySelector<HTMLElement>(`#tab-${name}`)!.focus();
		selectTab(name);
	}
	function panelKeydown(event: KeyboardEvent): void {
		if (event.key !== 'Escape') return;
		if ((event.target as HTMLElement).id === 'settings-search' && search) {
			search = '';
			filterSettings();
			return;
		}
		// The open font list or preview closes first; the panel stays.
		if (panel.querySelector(':popover-open')) return;
		if (CSS.supports('selector(:open)') && panel.querySelector('select:open')) return;
		onclose();
	}

	function pickFont(value: Settings['fontFace']): void {
		settings.set('fontFace', value);
		fonts.hidePopover();
		fontFace.focus();
	}
	function fontKeydown(event: KeyboardEvent): void {
		const buttons = [...fonts.querySelectorAll('button')];
		const index = buttons.indexOf(event.target as HTMLButtonElement);
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			buttons[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
		}
	}

	// A single-variant scheme sets its own `color-scheme`; the others keep the preview default `light dark`.
	function markSingleVariantSchemes(): void {
		for (const preview of schemeList.querySelectorAll<HTMLElement>('.scheme-preview')) {
			preview.toggleAttribute('data-single-variant', getComputedStyle(preview).colorScheme !== 'light dark');
		}
	}

	let palette: CanvasRenderingContext2D;
	const prefersDark = matchMedia('(prefers-color-scheme: dark)');
	// Pickers edit the colors of the variant in use; read from CSS, because single-variant color schemes set their own `color-scheme`.
	function colorKey(key: ColorKey): ColorKey | `${ColorKey}Dark` {
		const { colorScheme } = getComputedStyle(document.documentElement);
		return colorScheme === 'dark' || (colorScheme !== 'light' && prefersDark.matches) ? `${key}Dark` : key;
	}
	function refreshColors(): void {
		if (!open) return;
		for (const [key] of colors) {
			const value = settings.values[colorKey(key)];
			panel.querySelector<HTMLElement>(`[data-reset="${key}"]`)!.hidden = !value;
			// Native color inputs need hex even when the theme uses light-dark() or oklch(); a drawn pixel is always sRGB.
			palette.canvas.style.color = `var(${SETTINGS[key].cssVariable.replace(/^--(.*)-light$/, '--theme-$1')})`;
			palette.fillStyle = getComputedStyle(palette.canvas).color;
			palette.fillRect(0, 0, 1, 1);
			const [red, green, blue] = palette.getImageData(0, 0, 1, 1).data;
			panel.querySelector<HTMLInputElement>(`#${key}`)!.value = value || `#${[red, green, blue].map(channel => channel!.toString(16).padStart(2, '0')).join('')}`;
		}
	}
	onMount(() => {
		palette = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;
		// Resolve swatches in the reader's palette even when settings use the opposite mode.
		palette.canvas.hidden = true;
		document.body.append(palette.canvas);
		prefersDark.addEventListener('change', refreshColors);
		return () => {
			prefersDark.removeEventListener('change', refreshColors);
			palette.canvas.remove();
		};
	});
	$effect(() => {
		void $settings;
		refreshColors();
	});

	function setPace(key: PaceKey, field: HTMLInputElement): void {
		settings.set(key, Math.round(field.valueAsNumber));
		field.valueAsNumber = settings.values[key];
		if (key === 'metronomeTempo') onbeat(settings.values.showMetronome);
	}
	function rangeText(key: RangeKey, value: number): string {
		return `${key === 'lineWidth' ? '' : '+'}${value} ${SETTINGS[key].unit}`;
	}

	// Settings file (U10.7): same JSON as storage, so an import runs the storage migrations.
	function exportSettings(): void {
		const link = document.createElement('a');
		link.href = URL.createObjectURL(new Blob([serializeSettings(settings.values)], { type: 'application/json' }));
		link.download = 'zen-type-settings.json';
		link.click();
		URL.revokeObjectURL(link.href);
		fileStatus = 'Exported settings.';
	}
	async function importSettings(event: Event): Promise<void> {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		// Cleared, so choosing the same file again fires `change`.
		input.value = '';
		if (!file) return;
		const values = parseSettings(await file.text());
		const fileName = file.name;
		if (!values) {
			fileStatus = `${fileName} is not a settings file.`;
			return;
		}
		importText = `Settings from ${fileName} replace all current settings. Export first to keep them.`;
		// Escape closes without a button value, which counts as cancel.
		importConfirm.returnValue = '';
		importConfirm.showModal();
		await new Promise(resolve => importConfirm.addEventListener('close', resolve, { once: true }));
		if (importConfirm.returnValue !== 'accept') {
			fileStatus = 'Import cancelled.';
			return;
		}
		settings.replaceAll(values);
		fileStatus = `Imported settings from ${fileName}.`;
	}
</script>

{#snippet caretControl(key: CaretKey, label: string)}
	<div class="field field--stacked">
		<span class="field__label" id="{key}-label">{label}</span>
		<span class="segmented caret-choices" role="group" aria-labelledby="{key}-label">
			{#each SETTINGS[key].choices as value (value)}
				<button class="segmented__option" type="button" aria-pressed={$settings[key] === value} onclick={() => settings.set(key, value as never)}>{choiceLabel(value)}<span aria-hidden="true">{@html caretSample(key, value)}</span></button>
			{/each}
		</span>
	</div>
{/snippet}

{#snippet paceControl(key: PaceKey, label: string, hidden: boolean)}
	{@const { min, max, step, unit } = SETTINGS[key]}
	<label class="field" {hidden}><span class="field__label">{label}</span>
		<span class="field__control"><input type="number" {min} {max} {step} value={$settings[key]} onchange={event => setPace(key, event.currentTarget)}>{unit}</span></label>
{/snippet}

{#snippet rangeControl(key: RangeKey, label: string)}
	{@const { min, max, step } = SETTINGS[key]}
	{@const value = $settings[key]}
	<div class="field"><label class="field__label" for={key}>{label}</label>
		<div class="field__control"><input type="range" id={key} {min} {max} {step} {value} style:--fill="{100 * (value - min) / (max - min)}%" aria-valuetext={rangeText(key, value)}
			oninput={event => settings.set(key, event.currentTarget.valueAsNumber)}><output for={key}>{rangeText(key, value)}</output></div></div>
{/snippet}

{#snippet schemeVariant(scheme: string)}
	<span class="scheme-preview__variant"><span class="scheme-preview__name">{choiceLabel(scheme)}</span>
		<span class="scheme-preview__text">{@html '<span class="scheme-preview__typed">It is a truth univ</span><span class="scheme-preview__error">a</span><span class="scheme-preview__caret"></span>rsally acknowledged'}</span>
		<span class="scheme-preview__foot">{@html '64 WPM<span class="meter"><span class="meter__fill" style="--value: .4"></span></span>40%'}</span></span>
{/snippet}

<!-- Escape bubbles up from any control inside the panel. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside class="settings-panel" id="settings" aria-labelledby="settings-title" hidden={!open} data-searching={searching || undefined} bind:this={panel} onkeydown={panelKeydown}>
	<div class="settings-tabs" role="tablist" aria-label="Settings" aria-orientation="vertical">
		{#each tabs as { name, label, path }, index (name)}
			<button type="button" role="tab" id="tab-{name}" aria-label={label} title={label} aria-controls="panel-{name}" aria-selected={selected === name} tabindex={selected === name ? 0 : -1}
				onclick={() => selectTab(name)} onkeydown={event => tabKeydown(event, index)}><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={path} /></svg></button>
		{/each}
	</div>
	<header class="settings-panel__head">
		<h2 class="page-head__title" id="settings-title">Settings</h2>
		<button class="button button--ghost button--small" id="settings-close" type="button" aria-label="Close settings" onclick={onclose}><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19" /></svg></button>
	</header>
	<div class="settings-body" bind:this={body}>
		<search class="settings-search"><input type="search" id="settings-search" placeholder="Search settings" aria-label="Search settings" autocomplete="off" bind:value={search} oninput={filterSettings}></search>
		<p class="hint settings-no-match" id="settings-no-match" role="status" hidden={!searching || anyMatch}>No setting matches.</p>
		{#snippet tabPanel(name: TabName, content: import('svelte').Snippet)}
			<div class="settings-layout" role="tabpanel" id="panel-{name}" aria-labelledby="tab-{name}" hidden={searching ? !panelMatches[name] : selected !== name}>
				{@render content()}
			</div>
		{/snippet}
		{#snippet appearance()}
			<h3>Appearance</h3>
			<div class="field">
				<span class="field__label" id="theme-label">Theme</span>
				<div class="field__control"><span class="segmented" role="group" aria-labelledby="theme-label">
					{#each SETTINGS.theme.choices as mode (mode)}
						<button class="segmented__option" type="button" aria-pressed={$settings.theme === mode} onclick={() => settings.set('theme', mode)}>{choiceLabel(mode)}</button>
					{/each}
				</span></div>
			</div>
			<div class="field">
				<span class="field__label" id="color-mode-label">Palette</span>
				<div class="field__control"><span class="segmented" role="group" aria-labelledby="color-mode-label">
					{#each SETTINGS.colorMode.choices as mode (mode)}
						<button class="segmented__option" type="button" aria-pressed={$settings.colorMode === mode} onclick={() => settings.set('colorMode', mode)}>{choiceLabel(mode)}</button>
					{/each}
				</span></div>
			</div>
			<!-- Both variants share the markup; CSS gives each its color scheme and cuts the dark one diagonally. -->
			<div class="scheme-list" id="scheme-list" role="group" aria-label="Color scheme" hidden={$settings.colorMode !== 'scheme'} bind:this={schemeList}>
				{#each SETTINGS.colorScheme.choices as scheme (scheme)}
					<button class="scheme-option" type="button" aria-pressed={$settings.colorScheme === scheme} onclick={() => settings.set('colorScheme', scheme)}><span class="visually-hidden">{choiceLabel(scheme)}</span><span class="scheme-preview" aria-hidden="true" data-color-scheme={scheme}>{@render schemeVariant(scheme)}{@render schemeVariant(scheme)}</span></button>
				{/each}
			</div>
			{#each colors as [key, label] (key)}
				<div class="field" hidden={$settings.colorMode !== 'custom'}><label class="field__label" for={key}>{label}</label>
					<div class="field__control"><button class="button button--ghost button--small" type="button" aria-label="Reset {label}" title="Reset to theme color" data-reset={key} hidden onclick={() => settings.set(colorKey(key), '')}><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg></button>
						<input type="color" id={key} oninput={event => settings.set(colorKey(key), event.currentTarget.value)}></div></div>
			{/each}
			<h3>Text</h3>
			<div class="field">
				<label class="field__label" id="font-label" for="font-face">Font</label>
				<span class="navigation-select"><button type="button" id="font-face" popovertarget="fonts" aria-labelledby="font-label font-face" bind:this={fontFace}>{choiceLabel($settings.fontFace)}</button></span>
				<div id="fonts" popover="auto" role="toolbar" aria-orientation="vertical" tabindex="-1" aria-labelledby="font-label" bind:this={fonts} onkeydown={fontKeydown}
					ontoggle={() => { if (fonts.matches(':popover-open')) fonts.querySelector<HTMLButtonElement>('[aria-pressed="true"]')!.focus(); }}>
					{#each SETTINGS.fontFace.choices as value (value)}
						<button type="button" data-reader-font={value} aria-pressed={$settings.fontFace === value} onclick={() => pickFont(value)}>{choiceLabel(value)}<span aria-hidden="true">The quick fox 123</span></button>
					{/each}
				</div>
			</div>
			<!-- `set` clamps to the registry range; a button at its limit is disabled. -->
			<div class="field">
				<span class="field__label" id="font-size-label">Text size</span>
				<div class="text-size" role="group" aria-labelledby="font-size-label">
					<button type="button" aria-label="Smaller text" disabled={$settings.fontSize <= SETTINGS.fontSize.min} onclick={() => settings.set('fontSize', settings.values.fontSize - 0.125)}>−</button>
					<output id="text-size" aria-labelledby="font-size-label">{$settings.fontSize} {SETTINGS.fontSize.unit}</output>
					<button type="button" aria-label="Larger text" disabled={$settings.fontSize >= SETTINGS.fontSize.max} onclick={() => settings.set('fontSize', settings.values.fontSize + 0.125)}>+</button>
				</div>
			</div>
			{@render rangeControl('lineWidth', 'Line width')}
			{@render rangeControl('wordSpacing', 'Word spacing')}
			{@render rangeControl('letterSpacing', 'Letter spacing')}
		{/snippet}
		{#snippet typing()}
			<h3>Typing</h3>
			<VisibilityField {settings} key="showReturns" label="Return symbols" />
			<VisibilityField {settings} key="showSpaces" label="Space marks" />
			<VisibilityField {settings} key="showNextWord" label="Next word" />
			<VisibilityField {settings} key="wordPraise" label="Word speed praise" />
			<VisibilityField {settings} key="errorDisplay" label="Errors" />
			<VisibilityField {settings} key="allowStandIns" label="ASCII stand-ins" />
			<h3>Caret</h3>
			{@render caretControl('caretShape', 'Caret shape')}
			{@render caretControl('caretMovement', 'Caret movement')}
			{@render caretControl('caretBlink', 'Caret blink')}
		{/snippet}
		{#snippet progress()}
			<h3>Progress</h3>
			<VisibilityField {settings} key="showPosition" label="Page and chapter" />
			<VisibilityField {settings} key="showChapterProgress" label="Chapter progress" />
			<VisibilityField {settings} key="showLiveStats" label="WPM and accuracy" />
			<label class="field" hidden={!$settings.showLiveStats}><span class="field__label">WPM</span>
				<span class="navigation-select"><select value={$settings.wpmWindow} onchange={event => settings.set('wpmWindow', SETTINGS.wpmWindow.choices[event.currentTarget.selectedIndex]!)}>
					{#each SETTINGS.wpmWindow.choices as value (value)}<option {value}>{choiceLabel(value)}</option>{/each}
				</select></span></label>
			<VisibilityField {settings} key="showLiveErrors" label="Error count" />
			<h3>Pacing</h3>
			<VisibilityField {settings} key="showGhost" label="Ghost cursor" />
			{@render paceControl('ghostPace', 'Ghost pace', !$settings.showGhost)}
		{/snippet}
		{#snippet sound()}
			<h3>Sound</h3>
			<VisibilityField {settings} key="keySound" label="Key sound" />
			<VisibilityField {settings} key="showMetronome" label="Metronome" {onbeat} />
			{@render paceControl('metronomeTempo', tempoLabel, false)}
		{/snippet}
		{#snippet file()}
			<h3>Settings file</h3>
			<div class="field">
				<span class="field__label">JSON file</span>
				<div class="field__control">
					<button class="button button--quiet button--small" id="settings-export" type="button" onclick={exportSettings}>Export</button>
					<label class="button button--quiet button--small file-button">Import<input class="visually-hidden" id="settings-import" type="file" accept=".json,application/json" onchange={importSettings}></label>
				</div>
			</div>
			<p class="hint" id="settings-file-status" role="status">{fileStatus}</p>
		{/snippet}
		{@render tabPanel('appearance', appearance)}
		{@render tabPanel('typing', typing)}
		{@render tabPanel('progress', progress)}
		{@render tabPanel('sound', sound)}
		{@render tabPanel('file', file)}
	</div>
</aside>
<dialog id="settings-import-confirm" aria-labelledby="settings-import-title" aria-describedby="settings-import-text" bind:this={importConfirm}>
	<h2 id="settings-import-title">Replace settings?</h2>
	<p id="settings-import-text">{importText}</p>
	<!-- svelte-ignore a11y_autofocus -->
	<form method="dialog"><button value="cancel" autofocus>Cancel</button><button value="accept">Replace settings</button></form>
</dialog>
