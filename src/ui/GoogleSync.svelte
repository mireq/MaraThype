<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { databaseEvents, type ProgressRecord } from '../store/storage.ts';
	import { SETTINGS_UPDATED_KEY } from '../settings/settings.ts';
	import { AuthorizationExpired, Drive } from './drive.ts';
	import { logout, renewAccess } from './driveSession.ts';
	import { canSync, setTypingSync } from './typing.ts';
	import logo from '../../presentation/assets/logo.svg?raw';

	let { clientId, typing, refresh }: { clientId: string; typing: boolean; refresh: () => void } = $props();
	const POLL_MS = 15_000;
	const SAVE_DELAY_MS = 100;
	const RENEW_AHEAD_MS = 60_000;
	const RETURN_ROUTE = 'zen-type:drive-return';
	const sessionKey = $derived('zen-type:drive-session:' + clientId);
	let dialog: HTMLDialogElement;
	let active = $state(false);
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
	let generation = 0;
	let pendingPosition: ProgressRecord | undefined;
	let resync = false;

	function stopTimers() {
		generation++;
		clearInterval(poll);
		clearTimeout(pending);
		pending = undefined;
		setTypingSync(false);
		pendingPosition = undefined;
		resync = false;
		active = false;
		drive = undefined;
		busy = false;
		dirty = true;
	}

	function disconnect(expired = false) {
		stopTimers();
		if (!expired) {
			account = '';
			displayName = '';
			books = false;
			localStorage.removeItem(sessionKey);
		}
		failed = expired;
		status = expired ? 'Reconnect Google Drive to resume sync. Your changes are saved on this device.' : '';
	}

	async function signOut() {
		busy = true;
		try {
			await logout();
			disconnect();
		}
		catch (error) {
			report(error);
		}
		finally {
			busy = false;
		}
	}

	function remember() {
		localStorage.setItem(sessionKey, JSON.stringify({ account, displayName, books }));
	}

	function chooseBooks(include: boolean) {
		if (books === include) return;
		books = include;
		remember();
		void sync(true);
	}

	function restoreSession(connected = false) {
		stopTimers();
		account = '';
		displayName = '';
		books = false;
		failed = false;
		status = '';
		try {
			const stored = localStorage.getItem(sessionKey) ?? sessionStorage.getItem(sessionKey);
			if (stored) {
				const session = JSON.parse(stored);
				sessionStorage.removeItem(sessionKey);
				if (typeof session.account === 'string') {
					account = session.account;
					displayName = typeof session.displayName === 'string' ? session.displayName : '';
					books = session.books === true;
					if ('expiresAt' in session) remember();
				}
			}
			if (!account && !connected) return;
			active = true;
			setTypingSync(true);
			poll = window.setInterval(() => void sync(), POLL_MS);
			void sync();
		}
		catch (error) {
			report(error);
		}
	}

	async function renew(current: number, rejected: boolean) {
		const token = await renewAccess(rejected);
		if (current !== generation) return;
		if (!token) return disconnect(true);
		const connection = new Drive(token.access_token);
		const expiration = Date.now() + token.expires_in * 1000;
		const profile = await connection.account();
		if (current !== generation) return;
		if (!profile.emailAddress || account !== profile.emailAddress) books = false;
		account = profile.emailAddress || profile.displayName || 'Google Drive';
		displayName = profile.displayName?.trim() ?? '';
		remember();
		drive = connection;
		expiresAt = expiration;
		dirty = true;
		booksDirty = books;
	}

	function report(error: unknown) {
		if (error instanceof AuthorizationExpired) return disconnect(true);
		failed = true;
		status = error instanceof Error ? error.message : 'Could not sync with Google Drive.';
	}

	function login() {
		sessionStorage.setItem(RETURN_ROUTE, location.hash);
		location.assign('/api/oauth/login');
	}

	async function sync(force = false, rejected = false) {
		if (!active) return;
		if (force) {
			dirty = true;
			booksDirty = books;
		}
		if (busy) {
			resync = true;
			return;
		}
		clearTimeout(pending);
		pending = undefined;
		resync = false;
		const current = generation;
		if (!navigator.onLine) {
			status = 'Offline. Sync will resume when you reconnect.';
			return;
		}
		busy = true;
		failed = false;
		// Background syncs keep the last status, so an open dialog does not blink every poll.
		if (force || !status) status = 'Syncing…';
		const renewing = !drive || Date.now() + RENEW_AHEAD_MS >= expiresAt;
		try {
			if (renewing) await renew(current, rejected);
			if (current !== generation || !drive) return;
			const settingsTime = localStorage.getItem(SETTINGS_UPDATED_KEY);
			const upload = dirty || settingsTime !== lastSettingsTime;
			const uploadBooks = booksDirty;
			const position = pendingPosition;
			dirty = false;
			booksDirty = false;
			const waiting = await drive.sync({ includeBooks: books, upload, uploadBooks, canMerge: canSync, refresh });
			if (current !== generation) return;
			if (upload && position === pendingPosition) pendingPosition = undefined;
			lastSettingsTime = settingsTime;
			if (waiting) status = 'History saved. Open or import missing books to rebuild detailed statistics.';
			else if (!canSync()) status = 'Incoming changes will load when you pause.';
			else status = 'Last synced at ' + new Date().toLocaleTimeString();
		}
		catch (error) {
			if (current !== generation) return;
			dirty = true;
			booksDirty = books;
			if (!rejected && error instanceof AuthorizationExpired) {
				drive = undefined;
				busy = false;
				await sync(false, true);
				return;
			}
			report(error);
		}
		finally {
			if (current === generation) {
				busy = false;
				if (resync) void sync();
			}
		}
	}

	function trackPosition(event: Event) {
		if (active) pendingPosition = (event as CustomEvent<ProgressRecord>).detail;
	}

	function leaving() {
		if (!drive || !pendingPosition || !navigator.onLine) return;
		const current = generation;
		const position = pendingPosition;
		pendingPosition = undefined;
		void drive.savePosition(position).catch(error => {
			if (current === generation) pendingPosition ??= position;
			console.error(error);
		});
	}

	function saved(event?: Event) {
		if (event?.type === 'book-saved') booksDirty = true;
		dirty = true;
		if (!active || pending !== undefined) return;
		pending = window.setTimeout(() => {
			pending = undefined;
			void sync();
		}, SAVE_DELAY_MS);
	}

	$effect(() => {
		if (!typing) untrack(() => void sync());
	});
	onMount(() => {
		const result = new URLSearchParams(location.search).get('drive');
		if (result === 'connected' || result === 'cancelled') {
			history.replaceState(history.state, '', location.pathname + location.hash);
			const route = sessionStorage.getItem(RETURN_ROUTE);
			sessionStorage.removeItem(RETURN_ROUTE);
			if (route) location.hash = route;
			dialog.showModal();
		}
		restoreSession(result === 'connected');
		if (result === 'cancelled') status = 'Sign-in cancelled.';
		databaseEvents.addEventListener('saved', saved);
		databaseEvents.addEventListener('typing-progress', trackPosition);
		databaseEvents.addEventListener('book-saved', saved);
		return () => {
			databaseEvents.removeEventListener('saved', saved);
			databaseEvents.removeEventListener('typing-progress', trackPosition);
			databaseEvents.removeEventListener('book-saved', saved);
			stopTimers();
		};
	});
</script>

<svelte:document onvisibilitychange={() => document.hidden ? leaving() : void sync()} />
<svelte:window onpagehide={leaving} onfocus={() => void sync()} ononline={() => void sync()} onstorage={event => {
	if (event.key === SETTINGS_UPDATED_KEY) saved();
	if (event.key === sessionKey || event.key === null) restoreSession();
}} />
<button class="site-header__link login" onclick={() => dialog.showModal()} aria-haspopup="dialog">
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
			<button class="segmented__option" type="button" aria-pressed={!books} onclick={() => chooseBooks(false)}>Progress</button>
			<button class="segmented__option" type="button" aria-pressed={books} onclick={() => chooseBooks(true)}>Progress + books</button>
		</div>
		<p class="muted">Both sync typing history, stats and settings. {books ? 'Imported books and covers sync too.' : 'Existing book copies stay in Drive.'}</p>
	{:else}
		<p>Merge this device’s progress, typing history (including keystrokes), stats and settings with your Google Drive.</p>
		<p class="muted">Books stay on this device unless you enable book sync. You can keep typing offline.</p>
	{/if}
	{#if !active}
		<p class="muted">We show your Google name and email and store encrypted tokens to keep Drive sync connected.
			<a href="../privacy/" target="_blank" rel="noopener">Privacy policy</a> · <a href="../terms/" target="_blank" rel="noopener">Terms of service</a>
		</p>
	{/if}
	<p class="status" class:failed role="status">{status}</p>
	{#if active}
		<button class="button" onclick={() => sync(true)}>Sync now</button>
	{:else}
		<button class="button" disabled={busy} onclick={login}>{account ? 'Reconnect Google Drive' : 'Log in with Google'}</button>
	{/if}
	{#if account || active}
		<button class="button button--ghost" disabled={busy} onclick={signOut}>Log out</button>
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
