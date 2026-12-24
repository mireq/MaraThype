<script lang="ts">
	import { loadBook, loadRemaps } from '../book/books.ts';
	import type { ErrorType } from '../store/stats.ts';
	import { loadBookSessions, loadChapterResets, loadSession, type SessionHeader } from '../store/storage.ts';
	import { errorTypeBreakdown, joinSessions, progressPoints, sessionInChapter } from '../store/views.ts';
	import { parseRoute, routeHash, type Route } from './router.ts';
	import SessionChart from './SessionChart.svelte';

	/** Chapter end (U6.18): the report covers every session of the chapter once `saved` settles; any key continues. */
	interface ChapterEnd { bookId: string; index: number; saved: Promise<void>; last: boolean; oncontinue: () => void }
	// The shell remounts the popup when the session id changes.
	let { revision = 0, sessionId, chapter, onclose }: { revision?: number; sessionId?: string | undefined; chapter?: ChapterEnd; onclose: () => void } = $props();
	let dialog: HTMLDialogElement;
	let continueButton: HTMLButtonElement | undefined = $state();

	const ERROR_LABELS: Record<ErrorType, string> = { substitution: 'Wrong letter', omission: 'Left out letter', insertion: 'Extra letter', transposition: 'Swapped letters', missedSpace: 'Missed space', extraSpace: 'Extra space' };
	// Wuchale skips the include comment inside a markup expression, so one-word labels live here.
	const SUMMARY_LABELS = { accuracy: /* @wc-include */ 'Accuracy', consistency: /* @wc-include */ 'Consistency', slips: /* @wc-include */ 'Slips' };

	async function loadChapter({ bookId, index, saved }: ChapterEnd): Promise<SessionHeader | undefined> {
		await saved;
		const [book, remaps, resets] = await Promise.all([loadBook(bookId), loadRemaps(bookId), loadChapterResets(bookId)]);
		const entry = book.chapters[index];
		if (!entry) throw new Error(`The book has no chapter ${index + 1}`);
		// Starting the chapter over drops earlier sessions from the chapter view, as on the statistics page.
		const sessions = await loadBookSessions(bookId, resets.get(index) ?? -Infinity);
		return joinSessions(sessions.filter(session => sessionInChapter(session, book.textHash, entry, remaps)));
	}

	async function load() {
		const session = await (chapter ? loadChapter(chapter) : loadSession(sessionId));
		if (!session) return undefined;
		let back: Route = { screen: 'book', bookId: session.bookId };
		let place: string[] = [];
		try {
			const book = await loadBook(session.bookId);
			const chapter = book.chapters.findIndex(entry => session.startOffset >= entry.start && session.startOffset < entry.end);
			place = [book.title, ...(chapter < 0 ? [] : [book.chapters[chapter]!.title || `Chapter ${chapter + 1}`])];
			if (chapter >= 0) back = { screen: 'typing', bookId: session.bookId, chapter };
		}
		catch (error) {
			// A removed book still has its session; the popup shows it without the book name.
			console.error(error);
		}
		const totals = progressPoints([session])[0];
		const slips = session.series.errors.reduce((sum, count) => sum + count, 0);
		return { session, back, place, totals, slips, errorTypes: errorTypeBreakdown([session]) };
	}

	let page = $state.raw(load());
	let latest: typeof page | undefined;
	// A sync reload swaps in once loaded, so the popup does not flash.
	$effect(() => {
		void revision;
		if (!latest) {
			latest = page;
			return;
		}
		const next = latest = load();
		void next.then(() => { if (next === latest) page = next; }, console.error);
	});

	$effect(() => {
		dialog.showModal();
		// The first focusable element is a link, so Enter would leave the chapter end.
		continueButton?.focus({ preventScroll: true });
	});

	function continueOnKey(event: KeyboardEvent) {
		// Shift+Tab moves focus and browser shortcuts stay; Enter and Space activate the focused link, summary or button.
		if (!chapter || event.key === 'Tab' || event.key === 'Shift' || event.ctrlKey || event.metaKey || event.altKey || (event.target !== dialog && (event.key === 'Enter' || event.key === ' '))) return;
		event.preventDefault();
		if (!event.repeat) chapter.oncontinue();
	}

	const dateTime = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' });
	const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;
</script>

{#snippet stat(value: number | string, label: string, path: string)}
	<div class="stat">
		<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={path}/></svg>
		<span class="stat__value">{value}</span>
		<span class="stat__label">{label}</span>
	</div>
{/snippet}

{#snippet links(back?: Route)}
	{@const current = parseRoute(location.hash)}
	{@const target = current.screen === 'typing' ? current : back}
	<p>
		{#if back && location.hash !== routeHash(back)}<a href={routeHash(back)} onclick={() => dialog.close()}>Go to the chapter</a> · {/if}
		{#if target?.screen === 'typing' && target.chapter !== undefined}
			<a href={routeHash({ screen: 'stats', scope: { bookId: target.bookId, chapter: target.chapter } })} onclick={() => dialog.close()}>Chapter statistics</a> ·
		{/if}
		<a href={routeHash({ screen: 'stats' })} onclick={() => dialog.close()}>All statistics</a>
	</p>
{/snippet}

<dialog class="session-dialog" bind:this={dialog} aria-labelledby="session-title" onclose={onclose} onkeydown={continueOnKey}>
	<header>
		{#if chapter}
			<h2 id="session-title">Chapter {chapter.index + 1} complete</h2>
		{:else}
			<h2 id="session-title">Session statistics</h2>
			<button class="close" type="button" aria-label="Close" onclick={() => dialog.close()}>
				<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg>
			</button>
		{/if}
	</header>
	{#if chapter}
		<div class="continue">
			<button class="button" type="button" bind:this={continueButton} onclick={chapter.oncontinue}>{chapter.last ? 'Back to chapters' : 'Next chapter'}</button>
			<small class="muted">Press any key to continue.</small>
		</div>
	{/if}
	{#await page}
		<p class="muted" role="status">{chapter ? 'Saving…' : 'Loading the session…'}</p>
	{:then loaded}
		{#if !loaded}
			<p class="muted">{chapter ? 'No saved typing in this chapter.' : 'No session yet. Type a line or two, then open this again.'}</p>
			{@render links()}
		{:else}
			{@const { session, back, place, totals, slips, errorTypes } = loaded}
			<div class="metadata">
				<span><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M7 2v4m10-4v4M3 9h18"/></svg>{dateTime.format(session.startedAt)}</span>
				<span><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 3"/></svg>{Math.round(session.activeMs / 60_000)} min typed</span>
				{#if place.length}
					<span><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6Q8 3 2 4v16q6-1 10 2 4-3 10-2V4q-6-1-10 2v16"/></svg>{place.join(' · ')}</span>
				{/if}
			</div>
			{@render links(back)}

			<section class="stats__section" aria-labelledby="session-summary">
				<h3 class="running-head" id="session-summary"><span class="running-head__number">§ 1</span><span class="running-head__title">Summary</span></h3>
				<p class="muted">{chapter ? 'Totals for every session of this chapter.' : 'Totals for the whole session.'}</p>
				<div class="stats__summary">
					{@render stat(totals ? Math.round(totals.wpm) : '·', 'WPM', 'M3 19a10 10 0 1 1 18 0M12 14l5-5M13 14a1 1 0 1 1-2 0 1 1 0 1 1 2 0')}
					{@render stat(totals ? percent(totals.accuracy) : '·', SUMMARY_LABELS.accuracy,'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M12 1v2m0 18v2M1 12h2m18 0h2')}
					{@render stat(totals?.consistency !== undefined ? percent(totals.consistency) : '·', SUMMARY_LABELS.consistency,'M2 12h3l2-6 3 12 3-12 3 12 2-6h4')}
					{@render stat(slips, SUMMARY_LABELS.slips,'M11 4q1-2 2 0l9 15q1 2-1 2H3q-2 0-1-2ZM12 10v4m0 3v.2')}
				</div>
			</section>

			<section class="stats__section" aria-labelledby="session-speed">
				<h3 class="running-head" id="session-speed"><span class="running-head__number">§ 2</span><span class="running-head__title">Speed and slips</span></h3>
				<p class="muted">The line shows speed over the last 30 seconds; each dot marks a slip.</p>
				<SessionChart {session} popup />
			</section>

			<section class="stats__section" aria-labelledby="session-slips">
				<h3 class="running-head" id="session-slips"><span class="running-head__number">§ 3</span><span class="running-head__title">Kinds of slips</span></h3>
				{#if errorTypes.length}
					<p class="muted">What went wrong at each slip, compared with the book text.</p>
					<div class="stats__table"><table>
						<thead><tr><th scope="col">Slip</th><th scope="col">Count</th><th scope="col">Share</th></tr></thead>
						<tbody>
							{#each errorTypes as entry (entry.type)}
								<tr><th scope="row">{ERROR_LABELS[entry.type]}</th><td>{entry.count}</td><td>{percent(entry.share)}</td></tr>
							{/each}
						</tbody>
					</table></div>
				{:else}
					<p class="no-slips"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m7 12 3 3 7-7"/></svg>{chapter ? 'No slips in this chapter.' : 'No slips in this session.'}</p>
				{/if}
			</section>
		{/if}
	{:catch error}
		<p role="alert">Could not load the session: {error instanceof Error ? error.message : String(error)}</p>
	{/await}
</dialog>

<style>
	.session-dialog {
		--dialog-width: 62.5rem;
		--session-accent: light-dark(#686122, #d2c983);
		--inset: clamp(var(--space-4), 4vw, var(--space-10));
		--divider: 1px solid color-mix(in srgb, var(--color-rule-strong), var(--color-rule));
		padding: var(--space-6) var(--inset) max(var(--space-6), var(--inset));
		border-radius: var(--space-4);
		overflow-y: auto;
	}
	.session-dialog[open] { display: block; }
	header, .metadata, .metadata span, .no-slips { display: flex; align-items: center; gap: var(--space-3); }
	header { justify-content: space-between; }
	h2, p { margin: 0; }
	h2 { font-weight: 500; font-size: min(var(--text-2xl), 2.25rem); }
	/* Sections follow the statistics page, packed tighter for the popup. */
	.stats__section { margin-block: var(--space-8) 0; }
	.running-head { margin-bottom: var(--space-4); }
	.running-head + p { margin-top: 0; }
	.continue { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3) var(--space-5); margin-top: var(--space-4); }
	.close { display: grid; place-items: center; flex: none; width: var(--space-10); height: var(--space-10); margin-right: calc(-1 * var(--space-2)); padding: 0; border: 0; background: none; font-size: var(--text-lg); color: inherit; cursor: pointer; }
	.icon { flex: none; width: 1.2em; height: 1.2em; }
	.metadata, p { margin-top: var(--space-4); font: var(--text-base)/1.45 var(--font-serif); }
	.metadata { gap: var(--space-5); overflow-wrap: anywhere; }
	.metadata span:nth-child(-n + 2) { flex: none; }
	.metadata span + span { padding-left: var(--space-5); border-left: var(--divider); }
	.stats__summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: var(--space-5); margin-block: var(--space-4) 0; }
	.stat { grid-template-columns: auto 1fr; justify-items: start; column-gap: var(--space-4); padding: var(--space-3) var(--space-4); border: var(--rule); border-radius: var(--space-3); background: color-mix(in srgb, var(--color-primary) 5%, transparent); }
	.stat .icon { grid-row: span 2; align-self: center; width: var(--space-8); height: var(--space-8); color: var(--session-accent); opacity: 1; }
	.stat__value { font-weight: 500; line-height: 1.2; }
	.stat__label { color: inherit; }
	.session-dialog :global(.chart) { font-size: var(--text-sm); }
	.session-dialog :global(summary), .no-slips { padding: var(--space-2) var(--space-4); border-radius: var(--space-2); color: inherit; font: var(--text-base)/1.5 var(--font-serif); }
	.session-dialog :global(summary) { width: fit-content; background: color-mix(in srgb, var(--color-primary) 10%, transparent); border: var(--rule); }
	.no-slips { padding-block: var(--space-3); background: color-mix(in srgb, var(--session-accent) 14%, transparent); }
	.no-slips .icon { color: var(--session-accent); font-size: var(--text-lg); }
	@media (max-width: 66rem) {
		.stats__summary { grid-template-columns: repeat(2, 1fr); gap: var(--space-3); }
		.metadata { flex-direction: column; align-items: start; gap: var(--space-2); }
		.metadata span + span { padding: 0; border: none; }
	}
	@media (max-width: 36rem) {
		h2 { font-size: var(--text-xl); }
		.stat { grid-template-columns: 1fr; justify-items: center; padding-inline: var(--space-1); text-align: center; }
		.stat .icon { width: var(--space-6); height: var(--space-6); margin-bottom: var(--space-1); }
		.stat__label { letter-spacing: normal; }
		.session-dialog :global(.chart) { font-size: var(--text-xs); }
	}
</style>
