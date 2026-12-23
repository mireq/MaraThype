<script lang="ts">
	import { onDestroy } from 'svelte';
	import BookCard from './BookCard.svelte';
	import EpubImport from './EpubImport.svelte';
	import { filterBooks, loadLibrary, type Shelf } from './library.ts';
	import { exportBackup, importBackup, localDay, PROGRESS_MIRROR_KEY } from '../store/storage.ts';
	import { loadSettings, parseSettings, saveSettings, serializeSettings } from '../settings/settings.ts';

	const SHELVES: { shelf: Shelf; label: string }[] = [
		{ shelf: 'all', label: 'All' },
		{ shelf: 'builtIn', label: 'Built-in' },
		{ shelf: 'uploaded', label: 'Uploaded' },
		{ shelf: 'recent', label: 'Recently opened' },
	];
	const BACKUP_TYPES = '.gz,.json,application/gzip,application/json';
	let { revision }: { revision: number } = $props();

	let shelf = $state<Shelf>('all');
	let query = $state('');
	let uploadStatus = $state('');
	let library = $state.raw(loadLibrary());
	let latest: typeof library | undefined;
	let destroyed = false;
	const revoke = (shown: typeof library) => void shown.then(({ coverUrls }) => coverUrls.forEach(url => URL.revokeObjectURL(url)), () => {});
	// A sync reload swaps in once loaded, so search, shelf and scroll survive instead of flashing the loading state.
	$effect(() => {
		void revision;
		if (!latest) {
			latest = library;
			return;
		}
		const next = latest = loadLibrary();
		void next.then(() => {
			if (destroyed || next !== latest) return revoke(next);
			revoke(library);
			library = next;
		}, console.error);
	});
	onDestroy(() => {
		destroyed = true;
		revoke(library);
	});

	async function downloadBackup(): Promise<void> {
		let settingsText: string | undefined;
		try {
			settingsText = serializeSettings(loadSettings(localStorage));
		}
		catch {
			// Blocked site storage holds no settings; the backup goes without them.
		}
		try {
			const backup = await exportBackup(settingsText);
			const link = document.createElement('a');
			link.href = URL.createObjectURL(backup);
			link.download = `backup-${localDay(Date.now())}.zen-type.json${backup.type === 'application/gzip' ? '.gz' : ''}`;
			link.click();
			setTimeout(() => URL.revokeObjectURL(link.href));
		}
		catch (error) {
			uploadStatus = `Could not export the backup: ${error instanceof Error ? error.message : String(error)}`;
		}
	}
	async function restoreBackup(event: Event): Promise<void> {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		let settingsText: string | undefined | false;
		try {
			uploadStatus = 'Checking the backup…';
			settingsText = await importBackup(file, ({ exportedAt, books, chapters, sessions, hasSettings }) => {
				const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(exportedAt);
				const accepted = confirm([
					`Restore backup from ${date}?`,
					'',
					`Uploaded books: ${books}`,
					`Chapters with saved progress: ${chapters}`,
					`Typing sessions: ${sessions}`,
					'',
					'This replaces all uploaded books, progress and statistics on this device.',
					hasSettings ? 'The backup will also replace your settings.' : 'Your current settings will stay unchanged.',
				].join('\n'));
				uploadStatus = accepted ? 'Restoring the backup…' : '';
				return accepted;
			});
			if (settingsText === false) return;
		}
		catch (error) {
			uploadStatus = `Could not restore ${file.name}: ${error instanceof Error ? error.message : String(error)}`;
			return;
		}
		try {
			// A mirror newer than the restored progress would win over it on the next load.
			localStorage.removeItem(PROGRESS_MIRROR_KEY);
			// Backups made before U10.7, or with damaged settings, keep the current settings.
			const settings = settingsText === undefined ? undefined : parseSettings(settingsText);
			if (settings) saveSettings(localStorage, settings);
		}
		catch {
			// Blocked site storage holds no mirror and no settings.
		}
		location.reload();
	}
</script>

<div class="page-head page-head--dunes">
	<div>
		<h1 class="page-head__title">Books</h1>
		{#await library then { entries }}
			<p class="page-head__meta">{entries.length} books, {entries.filter(entry => entry.typed !== undefined).length} in progress</p>
		{/await}
	</div>
	<div class="page-head__actions">
		<label class="search"><span class="visually-hidden">Search books</span><input class="search__input" type="search" placeholder="Title or author" bind:value={query}></label>
		<EpubImport bind:status={uploadStatus} />
		<button class="button button--quiet" type="button" onclick={downloadBackup}>Export backup</button>
		<label class="button button--quiet file-button">Restore backup<input class="visually-hidden" type="file" accept={BACKUP_TYPES} onchange={restoreBackup}></label>
	</div>
</div>
{#if uploadStatus}<p class="notice library__status" role="status">{uploadStatus}</p>{/if}
{#await library}
	<p class="page-head__meta" role="status">Loading books…</p>
{:then { entries, recentIds }}
	{@const shown = filterBooks(entries, recentIds, shelf, query)}
	<div class="segmented library__shelves" role="group" aria-label="Show books">
		{#each SHELVES as option (option.shelf)}
			<button class="segmented__option" type="button" aria-pressed={shelf === option.shelf} onclick={() => (shelf = option.shelf)}>{option.label}<span class="segmented__count">{filterBooks(entries, recentIds, option.shelf, query).length}</span></button>
		{/each}
	</div>
	{#if shown.length || shelf === 'uploaded'}
		<ul class="book-grid">
			{#each shown as entry (entry.id)}
				<BookCard {entry} />
			{/each}
			{#if shelf === 'uploaded'}
				<li class="book-grid__item">
					<EpubImport dropzone bind:status={uploadStatus} />
				</li>
			{/if}
		</ul>
	{:else}
		<div class="empty-state">
			<span class="empty-state__mark" aria-hidden="true">¶</span>
			<h2 class="empty-state__title">{query.trim() ? 'No books match' : shelf === 'recent' ? 'No books typed yet' : 'No books here'}</h2>
			<p class="empty-state__text">{query.trim() ? 'Try another title or author.' : 'Books you type appear here, newest first.'}</p>
		</div>
	{/if}
{/await}
