<script lang="ts">
	import { loadLastChapter } from '../store/storage.ts';
	import { parseRoute, routeHash, type Route } from './router.ts';
	// Inlined, not an image, so the logo follows the theme colors.
	import logo from '../../presentation/assets/logo.svg?raw';

	let { onroute }: { onroute: (route: Route) => void } = $props();
	let route = $state(parseRoute(location.hash));
	$effect(() => onroute(route));

	const TITLES: Record<Route['screen'], string> = { home: 'Welcome back', library: 'Library', book: 'Book', typing: '', about: 'About', missing: 'Page not found' };

	// shortcut: placeholder screens until U6.1, U6.3, U6.6, U6.9 and U6.10; each only links to the typing page.
	async function continueHash(bookId: string): Promise<string> {
		let chapter = 0;
		try {
			chapter = (await loadLastChapter(bookId)) ?? 0;
		}
		catch (error) {
			// Without storage the book opens at its first chapter.
			console.error(error);
		}
		return routeHash({ screen: 'typing', bookId, chapter });
	}
	const lastBookId = (): string => localStorage.getItem('zen-type:book') ?? 'pride-and-prejudice';
</script>

<svelte:window onhashchange={() => (route = parseRoute(location.hash))} />

{#if route.screen !== 'typing'}
	<header class="app-bar">
		<a class="brand" href="#/"><span class="brand__logo" aria-hidden="true">{@html logo}</span><span class="brand__name">Zen-type</span></a>
		<nav class="app-bar__nav" aria-label="App">
			<a class="app-bar__link" href={routeHash({ screen: 'library' })} aria-current={route.screen === 'library' ? 'page' : undefined}>Books</a>
			<!-- Settings live in the panel beside the book, so this bar has no settings link. -->
			<a class="app-bar__link" href={routeHash({ screen: 'book', bookId: route.screen === 'book' ? route.bookId : lastBookId() })} aria-current={route.screen === 'book' ? 'page' : undefined}>Chapters</a>
			<a class="app-bar__link" href="../?home">Intro</a>
		</nav>
	</header>
	<main class="wrap">
		<div class="page-head">
			<h1 class="page-head__title">{route.screen === 'book' ? route.bookId : TITLES[route.screen]}</h1>
			{#await continueHash(route.screen === 'book' ? route.bookId : lastBookId()) then hash}
				<a class="button" href={hash}>Continue typing</a>
			{/await}
		</div>
		<div class="empty-state"><span class="empty-state__mark" aria-hidden="true">¶</span><h2 class="empty-state__title">Coming soon</h2><p class="empty-state__text">This screen is not built yet. Continue typing in the meantime.</p></div>
	</main>
{/if}
