<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { databaseEvents } from '../store/storage.ts';
	import { SETTINGS_UPDATED_KEY } from '../settings/settings.ts';
	import { authorize, AuthorizationExpired, Drive, googleIdentity } from './drive.ts';
	import { clearToken, loadToken, saveToken } from './driveSession.ts';
	import { canSync } from './typing.ts';
	import logo from '../../presentation/assets/logo.svg?raw';

	let { clientId, typing, refresh }: { clientId: string; typing: boolean; refresh: () => void } = $props();
	const POLL_MS = 60_000;
	const SAVE_DELAY_MS = 15_000;
	const sessionKey = $derived('zen-type:drive-session:' + clientId);
	let dialog: HTMLDialogElement;
	let identity = $state.raw<Awaited<ReturnType<typeof googleIdentity>>>();
	let drive = $state.raw<Drive>();
	let account = $state('');
	let displayName = $state('');
	let status = $state('');
	let busy = $state(false);
	let failed = $state(false);
	let books = $state(false);
	let dirty = true;
	let booksDirty = false;
	let lastSettingsTime: string | null = null;
	let expiresAt = 0;
	let pending: number | undefined;
	let poll: number | undefined;
	let expiry: number | undefined;

	function stopTimers() {
		clearInterval(poll);
		clearTimeout(pending);
		clearTimeout(expiry);
		pending = undefined;
	}

	function disconnect(expired = false) {
		stopTimers();
		drive = undefined;
		expiresAt = 0;
		if (!expired) {
			account = '';
			displayName = '';
			books = false;
		}
		dirty = true;
		failed = expired;
		status = expired ? 'Reconnect Google Drive to resume sync. Your changes are saved on this device.' : '';
		try {
			if (account) remember();
			else localStorage.removeItem(sessionKey);
			void clearToken(clientId).catch(report);
		}
		catch (error) {
			report(error);
		}
		if (dialog?.open && !identity && !busy) void open();
	}

	function remember() {
		localStorage.setItem(sessionKey, JSON.stringify({ account, displayName, expiresAt, books }));
	}

	function chooseBooks(include: boolean) {
		if (books === include) return;
		books = include;
		remember();
		void sync(true);
	}

	function connect(connection: Drive) {
		drive = connection;
		booksDirty = books;
		expiry = window.setTimeout(() => { if (!busy) disconnect(true); }, expiresAt - Date.now());
		poll = window.setInterval(() => void sync(), POLL_MS);
	}

	async function restoreSession() {
		stopTimers();
		drive = undefined;
		account = '';
		displayName = '';
		books = false;
		failed = false;
		status = '';
		try {
			const stored = localStorage.getItem(sessionKey) ?? sessionStorage.getItem(sessionKey);
			if (!stored) return;
			const session = JSON.parse(stored);
			sessionStorage.removeItem(sessionKey);
			if (typeof session.account !== 'string' || !Number.isFinite(session.expiresAt)) return;
			account = session.account;
			displayName = typeof session.displayName === 'string' ? session.displayName : '';
			expiresAt = session.expiresAt;
			books = session.books === true;
			if (expiresAt <= Date.now()) return disconnect(true);
			busy = true;
			if (typeof session.accessToken === 'string') {
				await saveToken(clientId, account, expiresAt, session.accessToken);
				remember();
			}
			const accessToken = await loadToken(clientId, account, expiresAt);
			if (account !== session.account || expiresAt !== session.expiresAt) return;
			if (!accessToken) return disconnect(true);
			const connection = new Drive(accessToken);
			connect(connection);
			if (session.displayName === undefined && navigator.onLine) {
				const profile = await connection.account();
				if (connection !== drive) return;
				displayName = profile.displayName?.trim() ?? '';
				remember();
			}
		}
		catch (error) {
			report(error);
		}
		finally {
			busy = false;
		}
		await sync();
	}

	function report(error: unknown) {
		if (error instanceof AuthorizationExpired) return disconnect(true);
		failed = true;
		status = error instanceof Error ? error.message : 'Could not sync with Google Drive.';
	}

	async function open() {
		if (!dialog.open) dialog.showModal();
		if (drive || identity || busy) return;
		busy = true;
		try {
			identity = await googleIdentity();
		}
		catch (error) {
			report(error);
		}
		finally {
			busy = false;
		}
	}

	async function login() {
		if (!identity || busy) return;
		busy = true;
		failed = false;
		status = 'Waiting for Google…';
		try {
			const token = await authorize(identity, clientId);
			const connection = new Drive(token.access_token);
			const expiration = Date.now() + Number(token.expires_in) * 1000;
			const { emailAddress, displayName: name } = await connection.account();
			const selected = emailAddress || name || 'Google Drive';
			await saveToken(clientId, selected, expiration, token.access_token);
			if (!emailAddress || account !== emailAddress) books = false;
			expiresAt = expiration;
			account = selected;
			displayName = name?.trim() ?? '';
			remember();
			connect(connection);
		}
		catch (error) {
			report(error);
		}
		finally {
			busy = false;
		}
		await sync();
	}

	async function sync(force = false) {
		if (!drive || busy) return;
		if (force) {
			dirty = true;
			booksDirty = books;
		}
		if (Date.now() >= expiresAt) return disconnect(true);
		if (!navigator.onLine) {
			status = 'Offline. Sync will resume when you reconnect.';
			return;
		}
		busy = true;
		failed = false;
		status = 'Syncing…';
		try {
			const settingsTime = localStorage.getItem(SETTINGS_UPDATED_KEY);
			const upload = dirty || settingsTime !== lastSettingsTime;
			const uploadBooks = booksDirty;
			dirty = false;
			booksDirty = false;
			const waiting = await drive.sync({ includeBooks: books, upload, uploadBooks, canMerge: canSync, refresh });
			lastSettingsTime = settingsTime;
			if (waiting) status = 'History saved. Open or import missing books to rebuild detailed statistics.';
			else if (!canSync()) status = 'Open the library in the active typing tab to load changes.';
			else status = 'Last synced at ' + new Date().toLocaleTimeString();
		}
		catch (error) {
			dirty = true;
			booksDirty = books;
			report(error);
		}
		finally {
			busy = false;
			if (drive && Date.now() >= expiresAt) disconnect(true);
			else if (!drive && dialog.open && !identity) void open();
		}
	}

	function saved(event?: Event) {
		if (event?.type === 'book-saved') booksDirty = true;
		dirty = true;
		if (!drive || pending !== undefined) return;
		pending = window.setTimeout(() => {
			pending = undefined;
			void sync();
		}, SAVE_DELAY_MS);
	}

	void restoreSession();
	$effect(() => {
		if (!typing) untrack(() => void sync());
	});
	databaseEvents.addEventListener('saved', saved);
	databaseEvents.addEventListener('book-saved', saved);
	onDestroy(() => {
		databaseEvents.removeEventListener('saved', saved);
		databaseEvents.removeEventListener('book-saved', saved);
		stopTimers();
	});
</script>

<svelte:window ononline={() => void sync()} onstorage={event => {
	if (event.key === SETTINGS_UPDATED_KEY) saved();
	if (event.key === sessionKey || event.key === null) void restoreSession();
}} />
<button class="site-header__link login" onclick={open} aria-haspopup="dialog">
	{#if account}
		<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>
		<span>{displayName || account}</span>
		{#if failed} · Sync paused{/if}
	{:else}
		Log in
	{/if}
</button>
<dialog bind:this={dialog} aria-labelledby="sync-title">
	<button class="close" aria-label="Close" onclick={() => dialog.close()}>×</button>
	<span class="brand__logo" aria-hidden="true">{@html logo}</span>
	<h2 id="sync-title">{account ? 'Google Drive' : 'Log in to Zen-type'}</h2>
	{#if account}
		<p class="account">{drive ? 'Signed in as' : 'Account'} <strong>{displayName || account}</strong>
			{#if displayName && displayName !== account}<span class="muted">{account}</span>{/if}
		</p>
		<div class="segmented" role="group" aria-label="What to sync">
			<button class="segmented__option" type="button" disabled={busy} aria-pressed={!books} onclick={() => chooseBooks(false)}>Progress</button>
			<button class="segmented__option" type="button" disabled={busy} aria-pressed={books} onclick={() => chooseBooks(true)}>Progress + books</button>
		</div>
		<p class="muted">Both sync typing history, stats and settings. {books ? 'Imported books and covers sync too.' : 'Existing book copies stay in Drive.'}</p>
	{:else}
		<p>Merge this device’s progress, typing history (including keystrokes), stats and settings with your Google Drive.</p>
		<p class="muted">Books stay on this device unless you enable book sync. You can keep typing offline.</p>
	{/if}
	<p class="status" class:failed role="status">{status}</p>
	{#if drive}
		<button class="button" disabled={busy} onclick={() => sync(true)}>Sync now</button>
	{:else}
		<button class="button" disabled={busy} onclick={identity ? login : open}>{identity ? account ? 'Reconnect Google Drive' : 'Log in with Google' : busy ? 'Loading Google…' : 'Try again'}</button>
	{/if}
	{#if account}
		<button class="button button--ghost" disabled={busy} onclick={() => disconnect()}>Log out</button>
	{:else}
		<button class="button button--ghost" onclick={() => dialog.close()}>Continue offline</button>
	{/if}
</dialog>

<style>
	.login, .close { background: none; cursor: pointer; border: 0; padding: 0; font: inherit; }
	.login { display: inline-flex; align-items: center; gap: var(--space-1); max-width: 100%; font-weight: 600; color: var(--color-primary); }
	.login span { max-width: 16ch; overflow: hidden; text-overflow: ellipsis; }
	dialog { --dialog-width: 25rem; text-align: center; white-space: normal; gap: var(--space-3); padding: var(--space-8) min(var(--page-gutter), var(--space-8)); }
	dialog::backdrop { backdrop-filter: blur(4px); }
	.close { position: absolute; top: var(--space-2); right: var(--space-2); width: var(--space-10); height: var(--space-10); font-size: var(--text-xl); color: var(--color-ink-muted); }
	.brand__logo { height: var(--space-12); align-self: center; }
	dialog h2, p { margin: 0; }
	.account { overflow-wrap: anywhere; }
	.account span { display: block; }
	.segmented { align-self: center; max-width: 100%; }
	.segmented .segmented__option { min-height: var(--space-10); line-height: 1.25; }
	.muted, .status { font-size: var(--text-xs); }
	.status:empty { display: none; }
	.failed { color: var(--color-accent); }
	.button:not(.button--ghost) { --color-primary: var(--color-cta); --color-primary-strong: var(--color-cta-strong); }
</style>
