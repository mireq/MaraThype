<script lang="ts">
	import { untrack } from 'svelte';
	import { parseRoute, routeHash, type Route } from './router.ts';
	import { defaultBookId } from '../book/books.ts';
	import { databaseEvents, storageHistory } from '../store/storage.ts';
	import BookPage from './BookPage.svelte';
	import HomePage from './HomePage.svelte';
	import LibraryPage from './LibraryPage.svelte';
	import StatsPage from './StatsPage.svelte';
	import SessionDialog from './SessionDialog.svelte';
	import GoogleSync from './GoogleSync.svelte';
	import { SESSION_STATS_EVENT, syncedHistory } from './typing.ts';
	// Inlined, not an image, so the logo follows the theme colors.
	import logo from '../../presentation/assets/logo.svg?raw';

	let { onroute, worker }: { onroute: (route: Route) => void; worker: Promise<ServiceWorkerRegistration | undefined> | undefined } = $props();
	let route = $state(parseRoute(location.hash));
	let revision = $state(0);
	$effect(() => onroute(route));

	let waitingWorker = $state<ServiceWorker | null>(null);
	// The shell mounts once with the registration, so one subscription is enough.
	void untrack(() => worker)?.then(registration => {
		if (!registration) return;
		// Another tab can activate the waiting worker, so every state change rechecks.
		const check = () => (waitingWorker = registration.waiting);
		const watch = (candidate: ServiceWorker | null) => candidate?.addEventListener('statechange', check);
		check();
		watch(registration.waiting);
		registration.addEventListener('updatefound', () => watch(registration.installing));
	});
	function reloadUpdate(): void {
		navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
		waitingWorker?.postMessage('skip-waiting');
	}

	// Chromium only; other browsers install from their own menus.
	type InstallPromptEvent = Event & { prompt(): Promise<unknown> };
	let installPrompt = $state<InstallPromptEvent | undefined>();
	$effect(() => {
		const offer = (event: Event) => {
			event.preventDefault();
			installPrompt = event as InstallPromptEvent;
		};
		const installed = () => (installPrompt = undefined);
		addEventListener('beforeinstallprompt', offer);
		addEventListener('appinstalled', installed);
		return () => {
			removeEventListener('beforeinstallprompt', offer);
			removeEventListener('appinstalled', installed);
		};
	});
	function install(): void {
		// The event allows one prompt; Chromium sends a new one if the user declines.
		installPrompt?.prompt().catch(console.error);
		installPrompt = undefined;
	}

	let storageLow = $state(false);
	let quotaSmall = $state(false);
	let persistenceDenied = $state(false);
	let backupDue = $state(false);
	const smallQuota = 100 * 1024 * 1024;
	const reminderInterval = 14 * 24 * 60 * 60 * 1000;
	navigator.storage?.estimate?.().then(({ usage, quota }) => {
		storageLow = usage !== undefined && quota !== undefined && quota > 0 && usage / quota > 0.8;
		quotaSmall = quota !== undefined && quota < smallQuota;
	}).catch(console.error);

	async function checkStorage(): Promise<void> {
		const { granted, lastExportAt, firstSessionAt } = await storageHistory();
		persistenceDenied = granted === false;
		const since = lastExportAt ?? firstSessionAt;
		if (!navigator.vendor.includes('Apple') || since === undefined || Date.now() - since < reminderInterval) {
			backupDue = false;
			return;
		}
		const installed = matchMedia('(display-mode: standalone)').matches || ('standalone' in navigator && navigator.standalone === true);
		backupDue = !installed || !(await navigator.storage?.persisted?.().catch(() => false));
	}

	$effect(() => {
		const refresh = () => void checkStorage().catch(error => {
			persistenceDenied = true;
			console.error(error);
		});
		const onVisibility = () => {
			if (document.visibilityState === 'visible') refresh();
		};
		refresh();
		databaseEvents.addEventListener('storage-status', refresh);
		document.addEventListener('visibilitychange', onVisibility);
		return () => {
			databaseEvents.removeEventListener('storage-status', refresh);
			document.removeEventListener('visibilitychange', onVisibility);
		};
	});

	const TITLES: Partial<Record<Route['screen'], string>> = { about: /* @wc-include */ 'About', missing: 'Page not found' };

	/** Book the Chapters link opens: the one on screen, else the last opened; none until the user picks a book. */
	function chaptersBookId(current: Route): string | null {
		if (current.screen === 'book') return current.bookId;
		try {
			return localStorage.getItem('zen-type:book');
		}
		catch {
			// Blocked site storage: no remembered book.
			return null;
		}
	}
	const chaptersId = $derived(chaptersBookId(route));
	const settingsHref = $derived(routeHash({ screen: 'typing', bookId: chaptersId ?? defaultBookId, chapter: chaptersId === null ? 0 : undefined, settings: true }));
	// The popup sits over any screen, typing included, so it has no route.
	let sessionPopup = $state<{ sessionId: string | undefined } | undefined>();
	$effect(() => {
		// CustomEvent turns an undefined detail into null; the popup wants undefined for the newest session.
		const open = (event: Event) => (sessionPopup = { sessionId: (event as CustomEvent<string | null>).detail ?? undefined });
		addEventListener(SESSION_STATS_EVENT, open);
		return () => removeEventListener(SESSION_STATS_EVENT, open);
	});
</script>

<svelte:window onhashchange={() => (route = parseRoute(location.hash))} />

<!-- The landing palette follows the app's color mode. Custom reader colors apply to the typing screen only. -->
<div class="app-page" hidden={route.screen === 'typing'}>
	<header class="site-header">
		<div class="wrap site-header__inner">
			<a class="brand" href="../?home"><span class="brand__logo" aria-hidden="true">{@html logo}</span><span class="brand__name">zen-type</span></a>
			<nav class="site-header__nav" aria-label="App">
				<a class="site-header__link" href={routeHash({ screen: 'home' })} aria-current={route.screen === 'home' ? 'page' : undefined}>Home</a>
				<a class="site-header__link" href={routeHash({ screen: 'library' })} aria-current={route.screen === 'library' ? 'page' : undefined}>Books</a>
				{#if chaptersId !== null}
					<a class="site-header__link" href={routeHash({ screen: 'book', bookId: chaptersId })} aria-current={route.screen === 'book' ? 'page' : undefined}>Chapters</a>
				{/if}
				<a class="site-header__link" href={routeHash({ screen: 'stats' })} aria-current={route.screen === 'stats' ? 'page' : undefined}>Stats</a>
				<!-- Settings live in the panel beside the book, so the link opens the reader too. -->
				<a class="site-header__link" href={settingsHref}>Settings</a>
				{#if installPrompt}
					<button class="site-header__link" type="button" onclick={install}>Install</button>
				{/if}
				{#if import.meta.env.VITE_GOOGLE_CLIENT_ID}
					<GoogleSync clientId={import.meta.env.VITE_GOOGLE_CLIENT_ID} typing={route.screen === 'typing'} refresh={() => { syncedHistory(); revision++; }} />
				{/if}
			</nav>
		</div>
	</header>
	{#if route.screen !== 'typing'}
	<main class="wrap">
		{#if waitingWorker}
			<div class="notice library__status" role="status">
				<span class="notice__icon" aria-hidden="true">i</span>
				<span class="notice__title">Update available</span>
				<span class="notice__text">A new version of zen-type is ready. <button class="link-button" type="button" onclick={reloadUpdate}>Reload</button> to use it.</span>
			</div>
		{/if}
		{#if storageLow || quotaSmall || persistenceDenied || backupDue}
			<div class="notice library__status" role="status">
				<span class="notice__icon" aria-hidden="true">i</span>
				<span class="notice__title">{storageLow ? 'Storage over 80% full' : backupDue ? 'Time for a backup' : 'Storage may be temporary'}</span>
				<span class="notice__text">
					{#if backupDue}It’s been at least 14 days without a backup on this device.
					{:else if persistenceDenied || quotaSmall}Your browser may clear local data.{/if}
					Export a backup from <a href={routeHash({ screen: 'library' })}>Books</a>{storageLow ? /* @wc-include */ ' before removing local copies' : ''}.
				</span>
			</div>
		{/if}
		{#if route.screen === 'book'}
			<BookPage bookId={route.bookId} {revision} />
		{:else if route.screen === 'library'}
			<LibraryPage {revision} />
		{:else if route.screen === 'stats'}
			{#key routeHash(route)}
				<StatsPage {revision} scope={route.scope} />
			{/key}
		{:else if route.screen === 'home'}
			<HomePage {revision} />
		{:else}
			<!-- shortcut: About is a placeholder until U6.10. -->
			<div class="page-head"><h1 class="page-head__title">{TITLES[route.screen]}</h1></div>
			<div class="empty-state"><span class="empty-state__mark" aria-hidden="true">¶</span><h2 class="empty-state__title">{route.screen === 'about' ? 'Coming soon' : 'Nothing here'}</h2><p class="empty-state__text">Choose a book to type in the meantime.</p><a class="button" href={routeHash({ screen: 'home' })}>Choose a book</a></div>
		{/if}
	</main>
	<footer class="site-footer">
		<svg class="site-footer__wave" viewBox="0 0 896 115" preserveAspectRatio="none" aria-hidden="true">
			<defs>
				<linearGradient id="footer-wave-sand">
					<stop class="site-footer__wave-stop--start" />
					<stop class="site-footer__wave-stop--middle" offset=".55" />
					<stop class="site-footer__wave-stop--end" offset="1" />
				</linearGradient>
			</defs>
			<path class="site-footer__wave-sand" d="M0 54 C173 66 206 24 318 24 S527 72 650 58 S810 19 896 38 V99 H0Z" />
			<path class="site-footer__wave-front" d="M0 52 C147 12 244 85 374 85 S596 27 716 27 Q804 27 896 68 V115 H0Z" />
		</svg>
		<div class="wrap site-footer__inner">
			<p>No tracking. No account required. Just words.</p>
		</div>
	</footer>
	{/if}
</div>
{#if sessionPopup}
	{#key sessionPopup}
		<SessionDialog {revision} sessionId={sessionPopup.sessionId} onclose={() => (sessionPopup = undefined)} />
	{/key}
{/if}
