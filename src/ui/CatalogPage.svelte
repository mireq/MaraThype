<script lang="ts">
	import { onDestroy } from 'svelte';
	import { bookSize, downloadBook, listDownloadedBookIds } from '../book/books.ts';
	import BookCard from './BookCard.svelte';
	import { filterBooks, loadLibrary, type BookEntry } from './library.ts';

	let downloadedIds = $state<string[]>([]);
	let downloadingIds = $state<string[]>([]);
	let status = $state('');
	const library = loadLibrary();
	onDestroy(() => void library.then(({ coverUrls }) => coverUrls.forEach(url => URL.revokeObjectURL(url))));
	// Blocked site storage: every book shows as not downloaded.
	listDownloadedBookIds().then(ids => downloadedIds.push(...ids), console.error);

	const sizeLabel = (bytes: number | undefined): string => (bytes === undefined ? 'Size unknown' : `${Math.ceil(bytes / 1000).toLocaleString()} KB`);

	async function download({ id, title }: BookEntry): Promise<void> {
		downloadingIds.push(id);
		status = `Downloading ${title}…`;
		try {
			await downloadBook(id);
			if (!downloadedIds.includes(id)) downloadedIds.push(id);
			status = `${title} is stored on this device.`;
		}
		catch (error) {
			status = `Could not download ${title}: ${error instanceof Error ? error.message : String(error)}`;
		}
		finally {
			downloadingIds = downloadingIds.filter(downloadingId => downloadingId !== id);
		}
	}
</script>

<div class="page-head page-head--dunes">
	<div>
		<h1 class="page-head__title">Catalog</h1>
		<p class="page-head__meta">Download a book to keep its text on this device.</p>
	</div>
</div>
{#if status}<p class="notice library__status" role="status">{status}</p>{/if}
{#await library}
	<p class="page-head__meta" role="status">Loading books…</p>
{:then { entries }}
	<ul class="book-grid">
		{#each filterBooks(entries, [], 'builtIn', '') as entry (entry.id)}
			{@const downloading = downloadingIds.includes(entry.id)}
			{@const downloaded = downloadedIds.includes(entry.id)}
			<BookCard {entry}>
				{#snippet action()}
					<span class="book-card__meta">{#await bookSize(entry.id)}…{:then size}{sizeLabel(size)}{/await}{downloaded ? ' · Downloaded' : ''}</span>
					<button class="button button--quiet button--small book-card__action" type="button" disabled={downloading} aria-label="{downloaded ? 'Download again' : 'Download'}: {entry.title}" onclick={() => download(entry)}>{downloading ? 'Downloading…' : downloaded ? 'Download again' : 'Download'}</button>
				{/snippet}
			</BookCard>
		{/each}
	</ul>
{/await}
