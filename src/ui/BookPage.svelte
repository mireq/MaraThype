<script lang="ts">
	import { loadBook } from '../book/books.ts';
	import type { ChapterRecord } from '../store/stats.ts';
	import { loadChapterOffsets, loadChapterStats, loadLastChapter } from '../store/storage.ts';
	import { chapterRows } from './chapters.ts';
	import { routeHash } from './router.ts';

	let { bookId }: { bookId: string } = $props();

	async function load(id: string) {
		const book = await loadBook(id);
		let offsets: Awaited<ReturnType<typeof loadChapterOffsets>> = [];
		let stats: ChapterRecord[] = [];
		let last: number | undefined;
		try {
			[offsets, stats, last] = await Promise.all([loadChapterOffsets(id), loadChapterStats(id), loadLastChapter(id)]);
		}
		catch (error) {
			// Without storage the list shows titles only.
			console.error(error);
		}
		if (last !== undefined && !book.chapters[last]) last = undefined;
		return { book, last, ...chapterRows(book, offsets, stats) };
	}
	const page = $derived(load(bookId));
	const typingHash = (chapter: number): string => routeHash({ screen: 'typing', bookId, chapter });
</script>

{#await page}
	<p class="page-head__meta" role="status">Loading book…</p>
{:then { book, last, rows, typed }}
	<div class="page-head">
		<div>
			<h1 class="page-head__title">{book.title || bookId}</h1>
			<p class="page-head__meta">{[book.author, `${book.chapters.length} chapters`, `${Math.floor(typed * 100)}% typed`].filter(Boolean).join(' · ')}</p>
		</div>
		<div class="page-head__actions"><a class="button" href={typingHash(last ?? 0)}>{last === undefined ? 'Start typing' : `Continue chapter ${last + 1}`}</a></div>
	</div>
	<div class="chapter-list">
		<div class="chapter-list__item chapter-list__head label" aria-hidden="true"><span>No.</span><span>Chapter</span><span>Progress</span><span class="chapter-list__stat">Speed</span><span class="chapter-list__stat chapter-list__stat--accuracy">Accuracy</span></div>
		<ol class="chapter-list__items" aria-label="Chapters">
			{#each rows as row, index (index)}
				<li><a class="chapter-list__item" class:chapter-list__item--done={row.progress >= 1} class:chapter-list__item--current={index === last} href={typingHash(index)} aria-current={index === last ? 'true' : undefined}>
					<span class="chapter-list__number">{index + 1}</span>
					<span class="chapter-list__title">{row.title}</span>
					<span class="chapter-list__progress">{#if row.progress > 0}<span class="meter" aria-hidden="true"><span class="meter__fill" style:--value={row.progress}></span></span>{/if}{row.progress >= 1 ? 'Done' : row.progress > 0 ? `${Math.floor(row.progress * 100)}%` : 'Not started'}</span>
					<span class="chapter-list__stat">{row.wpm === undefined ? '·' : `${row.wpm} wpm`}</span>
					<span class="chapter-list__stat chapter-list__stat--accuracy">{row.accuracy === undefined ? '·' : `${row.accuracy}%`}</span>
				</a></li>
			{/each}
		</ol>
	</div>
{:catch error}
	<div class="empty-state" role="alert"><span class="empty-state__mark" aria-hidden="true">¶</span><h1 class="empty-state__title">Could not open this book</h1><p class="empty-state__text">{error instanceof Error ? error.message : String(error)}</p><a class="button" href={routeHash({ screen: 'library' })}>Back to books</a></div>
{/await}
