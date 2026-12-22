<script lang="ts">
	import { untrack } from 'svelte';
	import type uPlot from 'uplot';
	import { defaultBookId, loadBook } from '../book/books.ts';
	import { PHYSICAL_KEY_ORDER } from '../store/stats.ts';
	import { loadDayUnits, loadSessions, loadTrainingNeeds, type SessionHeader } from '../store/storage.ts';
	import { combinations, defaultRange, keyboardMap, progressPoints, sessionChart, type DayRange } from '../store/views.ts';
	import Chart, { type ChartOptions } from './Chart.svelte';
	import { heatLevel, KEYBOARD_ROWS, layoutLabels } from './keyboard.ts';
	import { routeHash } from './router.ts';

	let { revision }: { revision: number } = $props();
	let range = $state<DayRange>(defaultRange(Date.now()));
	let keyShade = $state<'speed' | 'slips'>('speed');
	let sessionId = $state<string | undefined>();
	const labels = layoutLabels();

	/** Sample words come from the last opened book, so the combinations show words the user will meet. */
	async function sampleText(): Promise<string> {
		try {
			return (await loadBook(localStorage.getItem('zen-type:book') ?? defaultBookId)).text;
		}
		catch (error) {
			// Without a book the combinations show no sample words.
			console.error(error);
			return '';
		}
	}

	async function load({ from, to }: DayRange) {
		const [sessions, physicalKeyDays, training, text] = await Promise.all([loadSessions(from, to), loadDayUnits(from, to, PHYSICAL_KEY_ORDER), loadTrainingNeeds(), sampleText()]);
		const typed = sessions.filter(session => session.activeMs > 0).toSorted((a, b) => b.startedAt - a.startedAt);
		return { sessions: typed, progress: progressPoints(typed), keys: new Map(keyboardMap(physicalKeyDays).map(key => [key.code, key])), combos: combinations(training, text) };
	}
	let page = $state.raw(untrack(() => load(range)));
	let shownRange = untrack(() => range);
	let latest: typeof page | undefined;
	// A new range shows its loading state; a sync reload swaps in once loaded, so the page does not flash.
	$effect(() => {
		const current = range;
		void revision;
		if (current !== shownRange) {
			shownRange = current;
			latest = page = load(current);
			return;
		}
		if (!latest) {
			latest = page;
			return;
		}
		const next = latest = load(current);
		void next.then(() => { if (next === latest) page = next; }, console.error);
	});

	function setRange(edge: 'from' | 'to', value: string) {
		// An emptied or reversed date keeps the previous range.
		const next = { ...range, [edge]: value };
		if (value && next.from <= next.to) range = next;
	}

	const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
	const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
	const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;
	const round = (value: number | null | undefined): string => value === null || value === undefined ? '·' : String(Math.round(value));

	function axis(color: (variable: string) => string, font: string, extra: uPlot.Axis = {}): uPlot.Axis {
		return { font, labelFont: font, stroke: color('--color-ink-muted'), grid: { stroke: color('--color-rule'), width: 1 }, ticks: { stroke: color('--color-rule'), width: 1 }, ...extra };
	}

	const progressOptions: ChartOptions = (_library, color, font) => ({
		scales: { x: { time: true }, accuracy: { range: [0, 100] } },
		axes: [axis(color, font), axis(color, font, { label: 'wpm' }), axis(color, font, { scale: 'accuracy', side: 1, label: 'accuracy %', grid: { show: false } })],
		series: [
			{ label: 'Date' },
			{ label: 'Session', stroke: color('--color-primary'), paths: () => null, points: { show: true, size: 5, fill: color('--color-primary') }, value: (_chart, value) => round(value) },
			{ label: 'Speed trend', stroke: color('--color-primary-strong'), width: 2, points: { show: false }, value: (_chart, value) => round(value) },
			{ label: 'Accuracy trend', scale: 'accuracy', stroke: color('--color-cta'), width: 2, points: { show: false }, value: (_chart, value) => value === null ? '·' : `${value.toFixed(1)}%` },
		],
	});

	const sessionOptions: ChartOptions = (library, color, font) => ({
		scales: { x: { time: false } },
		axes: [axis(color, font, { label: 'minutes' }), axis(color, font, { label: 'wpm' }), axis(color, font, { scale: 'slips', side: 1, label: 'slips', grid: { show: false } })],
		series: [
			{ label: 'Minute', value: (_chart, value) => value === null ? '' : value.toFixed(1) },
			{ label: 'Speed', stroke: color('--color-primary'), width: 2, points: { show: false }, value: (_chart, value) => round(value) },
			{ label: 'Slips', scale: 'slips', stroke: color('--error-color'), fill: color('--error-color'), paths: library.paths.bars!({ size: [0.6, 12] }) },
		],
	});

	function sessionData(session: SessionHeader) {
		const points = sessionChart(session.startedAt, session.series);
		const minutes = points.map(point => (point.t0 - session.startedAt) / 60_000);
		return { points, minutes, data: [minutes, points.map(point => point.wpm), points.map(point => point.errors)] as uPlot.AlignedData };
	}
</script>

<div class="page-head">
	<div>
		<h1 class="page-head__title">Your <em>statistics</em></h1>
		<p class="page-head__meta">Speed, accuracy and keys from {date.format(new Date(`${range.from}T00:00`))} to {date.format(new Date(`${range.to}T00:00`))}.</p>
	</div>
	<div class="page-head__actions stats__range">
		<label class="stats__date"><span class="label">From</span><input type="date" value={range.from} max={range.to} onchange={(event) => setRange('from', event.currentTarget.value)}></label>
		<label class="stats__date"><span class="label">To</span><input type="date" value={range.to} min={range.from} onchange={(event) => setRange('to', event.currentTarget.value)}></label>
	</div>
</div>

{#await page}
	<p class="page-head__meta" role="status">Loading statistics…</p>
{:then { sessions, progress, keys, combos }}
	{#if !sessions.length}
		<div class="empty-state"><span class="empty-state__mark" aria-hidden="true">§</span><h2 class="empty-state__title">No typing in this range</h2><p class="empty-state__text">Type a page or two, or choose a wider date range.</p><a class="button" href={routeHash({ screen: 'home' })}>Choose a book</a></div>
	{:else}
		{@const session = sessions.find(entry => entry.sessionId === sessionId) ?? sessions[0]!}
		{@const chart = sessionData(session)}
		<section class="stats__section" aria-labelledby="stats-progress">
			<h2 class="running-head" id="stats-progress"><span class="running-head__number">§ 1</span><span class="running-head__title">Progress</span></h2>
			<Chart label="Speed per session with its trend, and the accuracy trend" options={progressOptions} data={[progress.map(point => point.startedAt / 1000), progress.map(point => point.wpm), progress.map(point => point.trendWpm), progress.map(point => point.trendAccuracy * 100)]} />
			<details class="stats__table">
				<summary>Show as a table</summary>
				<table>
					<thead><tr><th scope="col">Session</th><th scope="col">Speed</th><th scope="col">Accuracy</th><th scope="col">Speed trend</th><th scope="col">Accuracy trend</th></tr></thead>
					<tbody>
						{#each progress.toReversed() as point (point.sessionId)}
							<tr><th scope="row">{dateTime.format(point.startedAt)}</th><td>{round(point.wpm)} wpm</td><td>{percent(point.accuracy)}</td><td>{round(point.trendWpm)} wpm</td><td>{percent(point.trendAccuracy)}</td></tr>
						{/each}
					</tbody>
				</table>
			</details>
		</section>

		<section class="stats__section" aria-labelledby="stats-session">
			<h2 class="running-head" id="stats-session"><span class="running-head__number">§ 2</span><span class="running-head__title">One session</span></h2>
			<label class="stats__session"><span class="label">Session</span>
				<select value={session.sessionId} onchange={(event) => (sessionId = event.currentTarget.value)}>
					{#each sessions as entry (entry.sessionId)}<option value={entry.sessionId}>{dateTime.format(entry.startedAt)} · {Math.round(entry.activeMs / 60_000)} min</option>{/each}
				</select>
			</label>
			<Chart label="Speed over the last 30 seconds and slips during the session" options={sessionOptions} data={chart.data} />
			<details class="stats__table">
				<summary>Show as a table</summary>
				<table>
					<thead><tr><th scope="col">Minute</th><th scope="col">Speed</th><th scope="col">Slips</th></tr></thead>
					<tbody>
						{#each chart.points as point, index (index)}
							<tr><th scope="row">{chart.minutes[index]!.toFixed(1)}</th><td>{round(point.wpm)} wpm</td><td>{point.errors}</td></tr>
						{/each}
					</tbody>
				</table>
			</details>
		</section>

		<section class="stats__section" aria-labelledby="stats-keys">
			<h2 class="running-head" id="stats-keys"><span class="running-head__number">§ 3</span><span class="running-head__title">Keyboard</span></h2>
			<div class="segmented" role="group" aria-label="Shade keys by">
				<button class="segmented__option" type="button" aria-pressed={keyShade === 'speed'} onclick={() => (keyShade = 'speed')}>Speed</button>
				<button class="segmented__option" type="button" aria-pressed={keyShade === 'slips'} onclick={() => (keyShade = 'slips')}>Slips</button>
			</div>
			{#await labels then layout}
				<div class="keymap keymap--full" aria-hidden="true">
					{#each KEYBOARD_ROWS as row, rowIndex (rowIndex)}
						<div class="keymap__row">
							{#each row as [code, usLabel] (code)}
								{@const key = keys.get(code)}
								{@const heat = heatLevel(keyShade === 'speed' ? key?.speedShade : key?.errorShade)}
								<i class={['keymap__key', heat && `keymap__key--heat-${heat}`, (code === 'Enter' || code === 'Space') && `keymap__key--${code.toLowerCase()}`]}>{layout.get(code) ?? usLabel}</i>
							{/each}
						</div>
					{/each}
				</div>
			{/await}
			<p class="stats__note muted">Darker keys are {keyShade === 'speed' ? 'slower' : 'slipped more often'}. Keys with fewer than 20 presses stay plain.</p>
			<details class="stats__table">
				<summary>Show as a table</summary>
				<table>
					<thead><tr><th scope="col">Key</th><th scope="col">Presses</th><th scope="col">Median time</th><th scope="col">Slips</th></tr></thead>
					<tbody>
						{#each Array.from(keys.values()) as key (key.code)}
							<tr><th scope="row">{key.code}</th><td>{key.n}</td><td>{key.medianMs === undefined ? '·' : `${Math.round(key.medianMs)} ms`}</td><td>{percent(key.errorRate)}</td></tr>
						{/each}
					</tbody>
				</table>
			</details>
		</section>

		<section class="stats__section" aria-labelledby="stats-combos">
			<h2 class="running-head" id="stats-combos"><span class="running-head__number">§ 4</span><span class="running-head__title">Tricky combinations</span></h2>
			{#if combos.bigrams.length || combos.trigrams.length}
				<ul class="combo-list" aria-label="Letter combinations that trip you up most">
					{#each [...combos.trigrams, ...combos.bigrams] as combo (combo.gram)}
						<li class="combo-list__item"><span class="mono">{combo.gram.replaceAll(' ', '␣')}</span><span>{combo.examples.join(', ') || '·'} <span class="stats__combo-facts">{percent(combo.errorRate)} slips{combo.medianMs === undefined ? '' : `, ${Math.round(combo.medianMs)} ms`}</span></span></li>
					{/each}
				</ul>
			{:else}
				<p class="muted">Type a few more pages to find the letter pairs that slow you down.</p>
			{/if}
			<p class="stats__note muted">Combinations cover all your typing, not only this date range.</p>
		</section>
	{/if}
{:catch error}
	<div class="empty-state" role="alert"><span class="empty-state__mark" aria-hidden="true">¶</span><h2 class="empty-state__title">Could not load statistics</h2><p class="empty-state__text">{error instanceof Error ? error.message : String(error)}</p></div>
{/await}
