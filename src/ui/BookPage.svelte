<script lang="ts">
	import { untrack } from 'svelte';
	import { builtInBooks, loadBook, loadRemaps } from '../book/books.ts';
	import { speed, type ChapterRecord } from '../store/stats.ts';
	import { loadBookSessions, loadChapterOffsets, loadChapterResets, loadChapterStats, loadLastChapter, loadStoredCover } from '../store/storage.ts';
	import { chapterRecordsSinceReset } from '../store/views.ts';
	import { chapterRows, timeLeft } from './chapters.ts';
	import DownloadButton from './DownloadButton.svelte';
	import { builtInCoverUrl } from './library.ts';
	import { routeHash } from './router.ts';

	let { bookId, revision }: { bookId: string; revision: number } = $props();

	async function load(id: string) {
		const book = await loadBook(id);
		let offsets: Awaited<ReturnType<typeof loadChapterOffsets>> = [];
		let stats: ChapterRecord[] = [];
		let last: number | undefined;
		let cover: string | undefined;
		try {
			let resets: Map<number, number>;
			[offsets, stats, last, resets] = await Promise.all([loadChapterOffsets(id), loadChapterStats(id), loadLastChapter(id), loadChapterResets(id)]);
			if (resets.size) stats = chapterRecordsSinceReset(stats, resets, await loadBookSessions(id, Math.min(...resets.values())), book, await loadRemaps(id));
			cover = builtInBooks.some(entry => entry.id === id) ? builtInCoverUrl(id) : await loadStoredCover(id).then(blob => blob && URL.createObjectURL(blob));
		}
		catch (error) {
			// Without storage the list shows titles only.
			console.error(error);
		}
		if (last !== undefined && !book.chapters[last]) last = undefined;
		const { rows, typed } = chapterRows(book, offsets, stats);
		const characters = book.chapters.reduce((sum, chapter) => sum + chapter.end - chapter.start, 0);
		return { book, last, cover, rows, typed, characters, left: timeLeft(characters * (1 - typed), speed(stats).cpm) };
	}
	const revokeCover = (shown: typeof page) => void shown.then(({ cover }) => { if (cover?.startsWith('blob:')) URL.revokeObjectURL(cover); }, () => {});
	let page = $state.raw(untrack(() => load(bookId)));
	let shownId = untrack(() => bookId);
	let latest: typeof page | undefined;
	// Another book shows its loading state; a sync reload swaps in once loaded, so the page does not flash.
	$effect(() => {
		const id = bookId;
		void revision;
		if (id !== shownId) {
			shownId = id;
			latest = page = load(id);
			return;
		}
		if (!latest) {
			latest = page;
			return;
		}
		const next = latest = load(id);
		void next.then(() => {
			if (next === latest) page = next;
			else revokeCover(next);
		}, console.error);
	});
	$effect(() => {
		const shown = page;
		// Uploaded covers are object URLs; prebuilt ones are plain paths.
		return () => void shown.then(({ cover }) => { if (cover?.startsWith('blob:')) URL.revokeObjectURL(cover); }, () => {});
	});
	const typingHash = (chapter: number): string => routeHash({ screen: 'typing', bookId, chapter });
</script>

{#await page}
	<p class="page-head__meta" role="status">Loading book…</p>
{:then { book, last, cover, rows, typed, characters, left }}
	<div class="page-head page-head--dunes book-hero">
		<span class="book-card__cover book-hero__cover" aria-hidden="true">
			<span class="book-card__cover-title">{book.title || bookId}</span>
			<span class="book-card__cover-author">{book.author || 'Uploaded'}</span>
			{#if cover}<img class="book-card__cover-image" src={cover} alt="" onerror={(event) => { (event.currentTarget as HTMLImageElement).hidden = true; }}>{/if}
			{#if last !== undefined}<span class="book-card__ribbon"></span>{/if}
		</span>
		<div class="book-hero__text">
			<h1 class="page-head__title">{book.title || bookId}</h1>
			<p class="page-head__meta">{[book.author, `${book.chapters.length} chapters`].filter(Boolean).join(' · ')}</p>
			<p class="book-hero__progress"><span class="meter" aria-hidden="true"><span class="meter__fill" style:--value={typed}></span></span>{Math.floor(typed * 100)}% typed</p>
		</div>
		<div class="page-head__actions"><a class="button button--large" href={typingHash(last ?? 0)}>{last === undefined ? 'Start typing' : `Continue chapter ${last + 1}`}</a><a class="button button--quiet" href={routeHash({ screen: 'typing', bookId, chapter: last ?? 0, read: true })}>Read</a>{#if builtInBooks.some(entry => entry.id === bookId)}<DownloadButton {bookId} />{/if}</div>
	</div>
	<div class="wave-band wave-band--fade">
		<ul class="book-facts">
			<li>{book.chapters.length} chapters</li>
			<li>{characters.toLocaleString()} characters</li>
			{#if left}<li>{left} at your pace</li>{/if}
		</ul>
		<div class="chapter-list">
			<div class="chapter-list__item chapter-list__head label" aria-hidden="true"><span>No.</span><span>Chapter</span><span class="chapter-list__progress">Progress</span><span class="chapter-list__stat">Speed</span><span class="chapter-list__stat chapter-list__stat--accuracy">Accuracy</span><span></span></div>
			<ol class="chapter-list__items" aria-label="Chapters">
				{#each rows as row, index (index)}
					<li><a class="chapter-list__item" class:chapter-list__item--done={row.progress >= 1} class:chapter-list__item--current={index === last} href={typingHash(index)} aria-current={index === last ? 'true' : undefined}>
						<span class="chapter-list__number">{index + 1}</span>
						<span class="chapter-list__title">{row.title}</span>
						<span class="chapter-list__progress">{#if row.progress > 0}<span class="meter" aria-hidden="true"><span class="meter__fill" style:--value={row.progress}></span></span>{row.progress >= 1 ? 'Done' : `${Math.floor(row.progress * 100)}%`}{:else}<span class="chapter-list__pill">Not started</span>{/if}</span>
						<span class="chapter-list__stat">{row.wpm === undefined ? '·' : `${row.wpm} wpm`}</span>
						<span class="chapter-list__stat chapter-list__stat--accuracy">{row.accuracy === undefined ? '·' : `${row.accuracy}%`}</span>
						<span class="chapter-list__play" aria-hidden="true"></span>
					</a></li>
				{/each}
			</ol>
		</div>
	</div>
{:catch error}
	<div class="empty-state" role="alert"><span class="empty-state__mark" aria-hidden="true">¶</span><h1 class="empty-state__title">Could not open this book</h1><p class="empty-state__text">{error instanceof Error ? error.message : String(error)}</p><a class="button" href={routeHash({ screen: 'library' })}>Back to books</a></div>
{/await}
