<script lang="ts">
	import { parseRoute, routeHash, type Route } from './router.ts';
	import BookPage from './BookPage.svelte';
	import HomePage from './HomePage.svelte';
	import LibraryPage from './LibraryPage.svelte';
	// Inlined, not an image, so the logo follows the theme colors.
	import logo from '../../presentation/assets/logo.svg?raw';

	let { onroute }: { onroute: (route: Route) => void } = $props();
	let route = $state(parseRoute(location.hash));
	$effect(() => onroute(route));

	const TITLES: Partial<Record<Route['screen'], string>> = { about: 'About', missing: 'Page not found' };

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
</script>

<svelte:window onhashchange={() => (route = parseRoute(location.hash))} />

{#if route.screen !== 'typing'}
<!-- Landing palette and look; the theme settings apply to the typing screen only. -->
<div class="app-page">
	<header class="site-header">
		<div class="wrap site-header__inner">
			<a class="brand" href="#/"><span class="brand__logo" aria-hidden="true">{@html logo}</span><span class="brand__name">zen-type</span></a>
			<nav class="site-header__nav" aria-label="App">
				<a class="site-header__link" href={routeHash({ screen: 'library' })} aria-current={route.screen === 'library' ? 'page' : undefined}>Books</a>
				<!-- Settings live in the panel beside the book, so this bar has no settings link. -->
				{#if chaptersId !== null}
					<a class="site-header__link" href={routeHash({ screen: 'book', bookId: chaptersId })} aria-current={route.screen === 'book' ? 'page' : undefined}>Chapters</a>
				{/if}
				<a class="site-header__link" href="../?home">Intro</a>
			</nav>
		</div>
	</header>
	<main class="wrap">
		{#if route.screen === 'book'}
			<BookPage bookId={route.bookId} />
		{:else if route.screen === 'library'}
			<LibraryPage />
		{:else if route.screen === 'home'}
			<HomePage />
		{:else}
			<!-- shortcut: About is a placeholder until U6.10. -->
			<div class="page-head"><h1 class="page-head__title">{TITLES[route.screen]}</h1></div>
			<div class="empty-state"><span class="empty-state__mark" aria-hidden="true">¶</span><h2 class="empty-state__title">{route.screen === 'about' ? 'Coming soon' : 'Nothing here'}</h2><p class="empty-state__text">Choose a book to type in the meantime.</p><a class="button" href={routeHash({ screen: 'home' })}>Choose a book</a></div>
		{/if}
	</main>
	<footer class="site-footer">
		<div class="wrap site-footer__inner">
			<p>No tracking. No account. Just words.</p>
			<p class="site-footer__colophon">Public-domain books, typed slowly.</p>
		</div>
	</footer>
</div>
{/if}
