<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { BookEntry } from './library.ts';
	import { routeHash } from './router.ts';

	let { entry, action }: { entry: BookEntry; action?: Snippet } = $props();
</script>

<li class="book-grid__item book-card">
	<span class="book-card__cover" aria-hidden="true">
		<span class="book-card__cover-title">{entry.title}</span>
		<span class="book-card__cover-author">{entry.author || 'Uploaded'}</span>
		<!-- A missing image leaves the typographic cover underneath. -->
		{#if entry.cover}<img class="book-card__cover-image" src={entry.cover} alt="" onerror={(event) => { (event.currentTarget as HTMLImageElement).hidden = true; }}>{/if}
		{#if entry.typed !== undefined}<span class="book-card__ribbon"></span>{/if}
	</span>
	<span class="book-card__body">
		<!-- The title link stretches over the whole card (style.css), so the cover opens the book too. -->
		<a class="book-card__title" href={routeHash({ screen: 'book', bookId: entry.id })}>{entry.title}</a>
		<span class="book-card__chapter">
			{#if entry.uploaded}<span class="tag">EPUB</span>{/if}
			{#if entry.lastChapter !== undefined}Continue from chapter&nbsp;{entry.lastChapter + 1}{:else}Not started{/if}
		</span>
		{#if entry.typed !== undefined}<span class="book-card__meta"><span class="meter" aria-hidden="true"><span class="meter__fill" style:--value={entry.typed}></span></span>{Math.floor(entry.typed * 100)}%</span>{/if}
		{#if action}
			{@render action()}
		{:else if entry.lastChapter !== undefined}
			<a class="button button--small book-card__action" href={routeHash({ screen: 'typing', bookId: entry.id, chapter: entry.lastChapter })} aria-label="Continue {entry.title}, chapter {entry.lastChapter + 1}">Continue</a>
		{:else}
			<a class="button button--quiet button--small book-card__action" href={routeHash({ screen: 'typing', bookId: entry.id, chapter: 0 })} aria-label="Start typing {entry.title}">Start</a>
		{/if}
	</span>
</li>
