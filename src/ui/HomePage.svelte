<script lang="ts">
	import { onDestroy } from 'svelte';
	import BookCard from './BookCard.svelte';
	import EpubImport from './EpubImport.svelte';
	import { filterBooks, loadLibrary } from './library.ts';
	import { routeHash } from './router.ts';

	// One row of cards on a laptop screen.
	const HOME_RECENT = 3;
	let { revision }: { revision: number } = $props();
	let uploadStatus = $state('');
	let library = $state.raw(loadLibrary());
	let latest: typeof library | undefined;
	let destroyed = false;
	const revoke = (shown: typeof library) => void shown.then(({ coverUrls }) => coverUrls.forEach(url => URL.revokeObjectURL(url)), () => {});
	// A sync reload swaps in once loaded, so the page keeps its content instead of flashing its loading state.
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
</script>

{#await library}
	<p class="page-head__meta" role="status">Loading books…</p>
{:then { entries, recentIds }}
	{@const recent = filterBooks(entries, recentIds, 'recent', '').slice(0, HOME_RECENT)}
	<div class="page-head page-head--dunes">
		<div>
			<h1 class="page-head__title">{#if recent.length}Welcome <em>back</em>{:else}Choose a <em>book</em>{/if}</h1>
			<p class="page-head__meta">{recent.length ? 'Pick up where you left off, or start another book.' : 'Type through a whole book, one chapter at a time.'}</p>
		</div>
		<div class="page-head__actions">
			<a class="button button--quiet" href={routeHash({ screen: 'library' })}>All books</a>
			<EpubImport bind:status={uploadStatus} />
		</div>
	</div>
	{#if uploadStatus}<p class="notice library__status" role="status">{uploadStatus}</p>{/if}
	{#if recent.length}
		<section class="home__shelf wave-band" aria-labelledby="home-recent">
			<h2 class="running-head" id="home-recent"><span class="running-head__number">§ 1</span><span class="running-head__title">Recently opened</span></h2>
			<ul class="book-grid">
				{#each recent as entry (entry.id)}<BookCard {entry} />{/each}
			</ul>
		</section>
	{/if}
	<section class="home__shelf" aria-labelledby="home-classics">
		<h2 class="running-head" id="home-classics"><span class="running-head__number">§ {recent.length ? 2 : 1}</span><span class="running-head__title">Classics</span></h2>
		<ul class="book-grid">
			{#each filterBooks(entries, recentIds, 'builtIn', '') as entry (entry.id)}<BookCard {entry} />{/each}
		</ul>
	</section>
{/await}
