<script lang="ts">
	import type { BookEntry } from './library.ts';
	import { routeHash } from './router.ts';

	let { entry }: { entry: BookEntry } = $props();
</script>

<li class="book-grid__item">
	<a class="book-card" href={routeHash({ screen: 'book', bookId: entry.id })}>
		{#if entry.typed !== undefined}<span class="book-card__ribbon" aria-hidden="true"></span>{/if}
		<span class="book-card__cover" aria-hidden="true">
			<span class="book-card__cover-title">{entry.title}</span>
			<span class="book-card__cover-author">{entry.author || 'Uploaded'}</span>
			<!-- A missing image leaves the typographic cover underneath. -->
			{#if entry.cover}<img class="book-card__cover-image" src={entry.cover} alt="" onerror={(event) => { (event.currentTarget as HTMLImageElement).hidden = true; }}>{/if}
		</span>
		<span class="book-card__title">{entry.title}</span>
		<span class="book-card__meta">
			{#if entry.uploaded}<span class="tag">EPUB</span>{/if}
			{#if entry.typed === undefined}Not started{:else}<span class="meter" aria-hidden="true"><span class="meter__fill" style:--value={entry.typed}></span></span>{Math.floor(entry.typed * 100)}%{/if}
		</span>
	</a>
	{#if entry.lastChapter !== undefined}
		<a class="button button--small" href={routeHash({ screen: 'typing', bookId: entry.id, chapter: entry.lastChapter })} aria-label="Continue {entry.title}, chapter {entry.lastChapter + 1}">Continue</a>
	{:else}
		<a class="button button--quiet button--small" href={routeHash({ screen: 'typing', bookId: entry.id, chapter: 0 })} aria-label="Start typing {entry.title}">Start</a>
	{/if}
</li>
