<script lang="ts">
	import { bookSize, downloadBook, isBookDownloaded } from '../book/books.ts';

	let { bookId }: { bookId: string } = $props();

	let phase = $state<'missing' | 'downloading' | 'downloaded'>('missing');
	let sizeText = $state('');
	let error = $state('');

	$effect(() => {
		void bookSize(bookId).then((bytes) => { sizeText = bytes === undefined ? 'Size unknown' : `${Math.ceil(bytes / 1000).toLocaleString()} KB`; });
		// Blocked site storage: the book shows as not downloaded.
		isBookDownloaded(bookId).then((downloaded) => { if (downloaded) phase = 'downloaded'; }, console.error);
	});

	async function download(): Promise<void> {
		const previous = phase;
		phase = 'downloading';
		error = '';
		try {
			await downloadBook(bookId);
			phase = 'downloaded';
		}
		catch (reason) {
			phase = previous;
			error = `Could not download: ${reason instanceof Error ? reason.message : String(reason)}`;
		}
	}
</script>

<div class="book-hero__download">
	<button class="button button--quiet" type="button" disabled={phase === 'downloading'} onclick={download}>{phase === 'downloaded' ? 'Download again' : 'Download'}</button>
	<span role="status">{error || (phase === 'downloading' ? 'Downloading…' : [phase === 'downloaded' && 'Downloaded', sizeText].filter(Boolean).join(' · '))}</span>
</div>
