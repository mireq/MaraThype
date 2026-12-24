<script lang="ts">
	import { untrack } from 'svelte';
	import { defaultBookId, loadBook, loadRemaps } from '../book/books.ts';
	import { PHYSICAL_KEY_ORDER, speed } from '../store/stats.ts';
	import { loadBookSessions, loadChapterResets, loadChapterStats, loadDaily, loadDayUnits, loadSessions, loadTrainingNeeds } from '../store/storage.ts';
	import { activityDays, chapterRecordsSinceReset, combinations, dayTotals, defaultRange, keyboardMap, progressPoints, sessionInChapter, type ActivityDay, type DayRange } from '../store/views.ts';
	import Chart, { axis, fromZero, round, speedFill, type ChartOptions } from './Chart.svelte';
	import SessionChart from './SessionChart.svelte';
	import { heatLevel, KEYBOARD_ROWS, layoutLabels } from './keyboard.ts';
	import { routeHash } from './router.ts';
	import { SESSION_STATS_EVENT } from './typing.ts';

	// With a scope the page shows one chapter; the shell remounts the page when the scope changes.
	let { revision, scope }: { revision: number; scope?: { bookId: string; chapter: number } | undefined } = $props();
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
		if (scope) return loadChapter(scope, from, to);
		const [sessions, physicalKeyDays, training, text] = await Promise.all([loadSessions(from, to), loadDayUnits(from, to, PHYSICAL_KEY_ORDER), loadTrainingNeeds(), sampleText()]);
		const typed = sessions.filter(session => session.activeMs > 0).toSorted((a, b) => b.startedAt - a.startedAt);
		return { sessions: typed, progress: progressPoints(typed), keys: new Map(keyboardMap(physicalKeyDays).map(key => [key.code, key])), combos: combinations(training, text), chapter: undefined };
	}

	/** Keys and combinations are not stored per chapter, so the chapter view shows sessions and chapter totals only. */
	async function loadChapter({ bookId, chapter: index }: { bookId: string; chapter: number }, from: string, to: string) {
		const [book, remaps, sessions, chapterRecords, resets] = await Promise.all([loadBook(bookId), loadRemaps(bookId), loadSessions(from, to), loadChapterStats(bookId), loadChapterResets(bookId)]);
		const chapter = book.chapters[index];
		if (!chapter) throw new Error(`The book has no chapter ${index + 1}`);
		const resetAt = resets.get(index);
		const chapterResets = new Map(resetAt === undefined ? [] : [[index, resetAt]]);
		const typed = sessions.filter(session => session.bookId === bookId && session.startedAt > (resetAt ?? -Infinity) && sessionInChapter(session, book.textHash, chapter, remaps)).toSorted((a, b) => b.startedAt - a.startedAt);
		const records = resetAt === undefined ? chapterRecords : chapterRecordsSinceReset(chapterRecords, chapterResets, await loadBookSessions(bookId, resetAt), book, remaps);
		const record = records.find(entry => entry.chapter === index);
		const totals = record && record.attempts > 0 ? { wpm: speed([record]).wpm, accuracy: 1 - record.errors / record.attempts, activeMs: record.activeMs } : undefined;
		return { sessions: typed, progress: progressPoints(typed), keys: new Map(), combos: { bigrams: [], trigrams: [] }, chapter: { title: chapter.title, totals } };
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

	// The activity bar always shows the last year, so a picked day keeps its neighbors in view.
	let activity = $state.raw<ActivityDay[]>([]);
	$effect(() => {
		void revision;
		if (scope) return;
		const year = defaultRange(Date.now());
		loadDaily(year.from, year.to).then(records => { activity = activityDays(dayTotals(records), year); }, console.error);
	});

	function pickDay(day: string) {
		range = range.from === day && range.to === day ? defaultRange(Date.now()) : { from: day, to: day };
	}

	function setRange(edge: 'from' | 'to', value: string) {
		// An emptied or reversed date keeps the previous range.
		const next = { ...range, [edge]: value };
		if (value && next.from <= next.to) range = next;
	}

	// Month names follow the app language set in main.ts, not the browser's.
	const dateTime = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' });
	const date = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium' });
	const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;

	const progressOptions: ChartOptions = (library, color, font) => ({
		scales: { x: { time: true }, y: fromZero(library), accuracy: { range: [0, 100] } },
		axes: [axis(color, font, { grid: { show: false } }), axis(color, font, { label: 'wpm' }), axis(color, font, { scale: 'accuracy', side: 1, label: 'accuracy %', grid: { show: false } })],
		series: [
			{ label: 'Date' },
			{ label: 'Session', stroke: color('--color-primary'), paths: () => null, points: { show: true, size: 5, fill: color('--color-primary') }, value: (_chart, value) => round(value) },
			{ label: 'Speed trend', stroke: color('--color-primary-strong'), fill: speedFill(color('--color-primary')), width: 3, paths: library.paths.spline!(), points: { show: false }, value: (_chart, value) => round(value) },
			{ label: 'Accuracy trend', scale: 'accuracy', stroke: color('--color-cta'), width: 2, paths: library.paths.spline!(), points: { show: false }, value: (_chart, value) => value === null ? '·' : `${value.toFixed(1)}%` },
		],
	});
</script>

<div class="page-head">
	<div>
		{#if scope}
			<h1 class="page-head__title">Chapter {scope.chapter + 1} <em>statistics</em></h1>
			<p class="page-head__meta"><a href={routeHash({ screen: 'typing', bookId: scope.bookId, chapter: scope.chapter })}>Back to the chapter</a> · <a href={routeHash({ screen: 'stats' })}>All statistics</a></p>
		{:else}
			<h1 class="page-head__title">Your <em>statistics</em></h1>
		{/if}
		<p class="page-head__meta">Speed, accuracy{scope ? '' : /* @wc-include */ ' and keys'} from {date.format(new Date(`${range.from}T00:00`))} to {date.format(new Date(`${range.to}T00:00`))}.</p>
	</div>
	<div class="page-head__actions stats__range">
		<label class="stats__date"><span class="label">From</span><input type="date" value={range.from} max={range.to} onchange={(event) => setRange('from', event.currentTarget.value)}></label>
		<label class="stats__date"><span class="label">To</span><input type="date" value={range.to} min={range.from} onchange={(event) => setRange('to', event.currentTarget.value)}></label>
	</div>
</div>

{#if activity.some(entry => entry.chars > 0)}
	<!-- A narrow screen scrolls the bar; it opens on the latest weeks. -->
	<div class="activity" {@attach (node) => { node.scrollLeft = node.scrollWidth; }} role="group" aria-label="Characters typed per day; pick a day to show only that day">
		{#each activity as entry, index (entry.day)}
			{@const style = index === 0 ? `grid-row-start: ${entry.weekday + 1}` : undefined}
			{@const label = `${date.format(new Date(`${entry.day}T00:00`))}: ${entry.chars.toLocaleString()} characters`}
			{#if entry.chars > 0}
				<button class={['activity__day', `activity__day--level-${entry.level}`]} type="button" {style} title={label} aria-label={label} aria-pressed={range.from === entry.day && range.to === entry.day} onclick={() => pickDay(entry.day)}></button>
			{:else}
				<span class="activity__day" {style} title={label} aria-hidden="true"></span>
			{/if}
		{/each}
	</div>
	<p class="stats__note muted">Darker days have more characters typed. Pick a day to show only that day; pick it again for the whole year.</p>
{/if}

{#await page}
	<p class="page-head__meta" role="status">Loading statistics…</p>
{:then { sessions, progress, keys, combos, chapter }}
	{#if chapter}
		<!-- Chapter totals cover all typing of the chapter, not only the date range. -->
		<p class="stats__note">{[chapter.title, ...(chapter.totals ? [`${Math.round(chapter.totals.wpm)} wpm`, `${percent(chapter.totals.accuracy)} accuracy`, `${Math.round(chapter.totals.activeMs / 60_000)} min typed in total`] : [])].join(' · ')}</p>
	{/if}
	{#if !sessions.length}
		<div class="empty-state"><span class="empty-state__mark" aria-hidden="true">§</span><h2 class="empty-state__title">{scope ? 'No typing in this chapter' : 'No typing in this range'}</h2><p class="empty-state__text">Type a page or two, or choose a wider date range.</p>{#if scope}<a class="button" href={routeHash({ screen: 'typing', bookId: scope.bookId, chapter: scope.chapter })}>Type this chapter</a>{:else}<a class="button" href={routeHash({ screen: 'home' })}>Choose a book</a>{/if}</div>
	{:else}
		{@const session = sessions.find(entry => entry.sessionId === sessionId) ?? sessions[0]!}
		<section class="stats__section" aria-labelledby="stats-progress">
			<h2 class="running-head" id="stats-progress"><span class="running-head__number">§ 1</span><span class="running-head__title">Progress</span></h2>
			<Chart label="Speed per session with its trend, and the accuracy trend" options={progressOptions} data={[progress.map(point => point.startedAt / 1000), progress.map(point => point.wpm), progress.map(point => point.trendWpm), progress.map(point => point.trendAccuracy * 100)]} />
			<details class="stats__table">
				<summary>Show as a table</summary>
				<table>
					<thead><tr><th scope="col">Session</th><th scope="col">Speed</th><th scope="col">Accuracy</th><th scope="col">Consistency</th><th scope="col">Speed trend</th><th scope="col">Accuracy trend</th></tr></thead>
					<tbody>
						{#each progress.toReversed() as point (point.sessionId)}
							<tr><th scope="row">{dateTime.format(point.startedAt)}</th><td>{round(point.wpm)} wpm</td><td>{percent(point.accuracy)}</td><td>{point.consistency === undefined ? '·' : percent(point.consistency)}</td><td>{round(point.trendWpm)} wpm</td><td>{percent(point.trendAccuracy)}</td></tr>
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
			<p class="stats__note"><button class="button button--ghost" type="button" aria-haspopup="dialog" onclick={() => dispatchEvent(new CustomEvent(SESSION_STATS_EVENT, { detail: session.sessionId }))}>Session details</button></p>
			<SessionChart {session} />
		</section>

		{#if scope}
			<p class="stats__note muted">Sessions count in the chapter where they started. Keys and combinations cover all books: see <a href={routeHash({ screen: 'stats' })}>all statistics</a>.</p>
		{:else}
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
			<p class="stats__note muted">{keyShade === 'speed' ? 'Darker keys are slower.' : 'Darker keys slipped more often.'} Keys with fewer than 20 presses stay plain.</p>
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
	{/if}
{:catch error}
	<div class="empty-state" role="alert"><span class="empty-state__mark" aria-hidden="true">¶</span><h2 class="empty-state__title">Could not load statistics</h2><p class="empty-state__text">{error instanceof Error ? error.message : String(error)}</p></div>
{/await}
