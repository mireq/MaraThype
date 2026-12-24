<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import BookCard from './BookCard.svelte';
	import EpubImport from './EpubImport.svelte';
	import { bookLanguages, filterBooks, loadLibrary, type BookEntry, type Shelf } from './library.ts';
	import { loadBook, removeDownloadedBook } from '../book/books.ts';
	import { exportBackup, importBackup, localDay, PROGRESS_MIRROR_KEY, recordBackupExport, removeStoredBook, type BackupPreview } from '../store/storage.ts';
	import { loadSettings, parseSettings, saveSettings, serializeSettings } from '../settings/settings.ts';

	const SHELVES: { shelf: Shelf; label: string }[] = [
		{ shelf: 'all', label: 'All' },
		{ shelf: 'builtIn', label: 'Built-in' },
		{ shelf: 'uploaded', label: 'Uploaded' },
		{ shelf: 'recent', label: 'Recently opened' },
	];
	const BACKUP_TYPES = '.gz,.json,application/gzip,application/json';
	// Chromium shows an Install button in the header instead.
	const showInstallSteps = !('onbeforeinstallprompt' in window) && !matchMedia('(display-mode: standalone)').matches && !('standalone' in navigator && navigator.standalone === true);
	let { revision }: { revision: number } = $props();

	let shelf = $state<Shelf>('all');
	let query = $state('');
	let language = $state('');
	const languageNames = new Intl.DisplayNames([document.documentElement.lang], { type: 'language' });
	// An upload's EPUB may carry a code Intl rejects; show it as written.
	const languageName = (code: string): string => {
		try {
			return languageNames.of(code) ?? code;
		}
		catch {
			return code;
		}
	};
	// A language whose last book was removed no longer filters.
	const shownLanguage = (entries: readonly BookEntry[]): string => (bookLanguages(entries).includes(language) ? language : '');
	let uploadStatus = $state('');
	let backupDialog: HTMLDialogElement;
	let preview = $state<BackupPreview>();
	let restoring = $state(false);
	let removalDialog: HTMLDialogElement;
	let selected = $state.raw<BookEntry>();
	let library = $state.raw(loadLibrary(true));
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
		reloadLibrary();
	});
	function reloadLibrary(): void {
		const next = latest = loadLibrary(true);
		void next.then(() => {
			if (destroyed || next !== latest) return revoke(next);
			revoke(library);
			library = next;
		}, console.error);
	}
	onDestroy(() => {
		destroyed = true;
		backupDialog?.close('cancel');
		revoke(library);
	});

	async function confirmRemoval(entry: BookEntry): Promise<void> {
		selected = entry;
		await tick();
		if (destroyed) return;
		removalDialog.returnValue = 'cancel';
		removalDialog.showModal();
	}

	async function removeBook(): Promise<void> {
		const entry = selected;
		selected = undefined;
		if (!entry || removalDialog.returnValue !== 'remove') return;
		try {
			if (entry.uploaded) await removeStoredBook(entry.id);
			else await removeDownloadedBook(entry.id);
			if (destroyed) return;
			reloadLibrary();
			uploadStatus = `Removed the local copy of ${entry.title}.`;
		}
		catch (error) {
			uploadStatus = `Could not remove ${entry.title}: ${error instanceof Error ? error.message : String(error)}`;
		}
	}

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
			void recordBackupExport().catch(console.error);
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
		if (!file || restoring) return;
		restoring = true;
		let merging = false;
		let settingsText: string | undefined | false;
		try {
			uploadStatus = 'Checking the backup…';
			settingsText = await importBackup(file, async summary => {
				preview = summary;
				uploadStatus = '';
				await tick();
				if (destroyed) return false;
				backupDialog.returnValue = 'cancel';
				backupDialog.showModal();
				const action = await new Promise<string>(resolve => backupDialog.addEventListener('close', () => resolve(backupDialog.returnValue), { once: true }));
				if (destroyed) return false;
				merging = action === 'merge';
				if (!merging && action !== 'replace') return false;
				uploadStatus = merging ? 'Merging the backup…' : 'Restoring the backup…';
				return merging ? { merge: loadBook } : true;
			});
			if (settingsText === false) return;
		}
		catch (error) {
			uploadStatus = `Could not restore ${file.name}: ${error instanceof Error ? error.message : String(error)}`;
			return;
		}
		finally {
			restoring = false;
			preview = undefined;
		}
		try {
			// A mirror newer than the restored progress would win over it on the next load.
			if (!merging) localStorage.removeItem(PROGRESS_MIRROR_KEY);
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
		{#await library then { entries }}
			{@const languages = bookLanguages(entries)}
			<!-- One language leaves nothing to choose. -->
			{#if languages.length > 1}
				<label><span class="visually-hidden">Language</span><select class="library__language" bind:value={language}>
					<option value="">All languages</option>
					{#each languages as code (code)}<option value={code}>{languageName(code)}</option>{/each}
				</select></label>
			{/if}
		{/await}
		<EpubImport bind:status={uploadStatus} />
		<button class="button button--quiet" type="button" aria-describedby="storage-notice" onclick={downloadBackup}>Export backup</button>
		<label class="button button--quiet file-button">Restore backup<input class="visually-hidden" type="file" accept={BACKUP_TYPES} onchange={restoreBackup} disabled={restoring}></label>
	</div>
	<p class="hint" id="storage-notice">Clearing site data deletes local books, progress, statistics and settings. Private windows can lose them on close. Export a backup first.{#if showInstallSteps}
		To open zen-type from your home screen or Dock, install it. In Safari on iPhone or iPad, tap Share, then Add to Home Screen. In Safari on Mac, choose File, then Add to Dock. In Firefox for Android, open the menu, then Add to Home screen.{/if}</p>
</div>
{#if uploadStatus}<p class="notice library__status" role="status">{uploadStatus}</p>{/if}
<dialog bind:this={removalDialog} aria-labelledby="remove-title" aria-describedby="remove-description remove-detail" onclose={removeBook}>
	<h2 id="remove-title">Remove book?</h2>
	<p id="remove-description">Remove “{selected?.title}” from this device? Your progress and statistics will stay.</p>
	<p id="remove-detail">{selected?.uploaded ? 'Keep the original file or a backup to import it again. Book sync may restore this copy.' : 'The book will stay in the catalog. You can download it again.'}</p>
	<form method="dialog">
		<button value="cancel" class="button button--ghost">Cancel</button>
		<button value="remove" class="button">Remove book</button>
	</form>
</dialog>
<dialog bind:this={backupDialog} aria-labelledby="backup-title">
	<h2 id="backup-title">Restore backup</h2>
	{#if preview}
		<p>Saved {new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' }).format(preview.exportedAt)}</p>
		<dl>
			<dt>Uploaded books</dt><dd>{preview.books}</dd>
			<dt>Saved chapter positions</dt><dd>{preview.chapters}</dd>
			<dt>Typing sessions</dt><dd>{preview.sessions}</dd>
		</dl>
		<p><strong>Merge</strong> combines books and history. It keeps the latest save per chapter and your current settings.</p>
		<p><strong>Replace</strong> overwrites your uploaded books, progress and statistics. {preview.hasSettings ? 'It also replaces your settings.' : 'Your settings stay unchanged.'}</p>
	{/if}
	<form method="dialog">
		<button value="cancel" class="button button--ghost">Cancel</button>
		<button value="replace" class="button button--quiet">Replace</button>
		<button value="merge" class="button">Merge</button>
	</form>
</dialog>
{#await library}
	<p class="page-head__meta" role="status">Loading books…</p>
{:then { entries, recentIds }}
	{@const active = shownLanguage(entries)}
	{@const shown = filterBooks(entries, recentIds, shelf, query, active)}
	<div class="segmented library__shelves" role="group" aria-label="Show books">
		{#each SHELVES as option (option.shelf)}
			<button class="segmented__option" type="button" aria-pressed={shelf === option.shelf} onclick={() => (shelf = option.shelf)}>{option.label}<span class="segmented__count">{filterBooks(entries, recentIds, option.shelf, query, active).length}</span></button>
		{/each}
	</div>
	{#if shown.length || shelf === 'uploaded'}
		<ul class="book-grid">
			{#each shown as entry (entry.id)}
				<BookCard {entry} onremove={confirmRemoval} />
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
			<h2 class="empty-state__title">{query.trim() || active ? 'No books match' : shelf === 'recent' ? 'No books typed yet' : 'No books here'}</h2>
			<p class="empty-state__text">{query.trim() ? 'Try another title or author.' : active ? 'Try another language.' : 'Books you type appear here, newest first.'}</p>
		</div>
	{/if}
{/await}

<style>
	dialog { --dialog-width: 32rem; font-size: var(--text-sm); }
	dialog p { margin: 0; }
	dialog p + p { margin-top: var(--space-3); }
	dl { display: grid; grid-template-columns: 1fr auto; margin-block: var(--space-4); padding-block: var(--space-3); border-block: var(--rule); }
	dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
	form { flex-wrap: wrap; }
	@media (max-width: 25rem) {
		dialog { padding: var(--space-4); }
		form { gap: var(--space-2); margin-top: var(--space-4); }
		form .button { padding-inline: var(--space-2); }
	}
</style>
