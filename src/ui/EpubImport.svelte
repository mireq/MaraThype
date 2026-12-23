<script lang="ts">
	import { routeHash } from './router.ts';
	import { addBook } from './upload.ts';

	const BOOK_TYPES = '.epub,application/epub+zip,.pdf,application/pdf,.txt,text/plain,.md,.markdown,text/markdown';
	let { status = $bindable(), dropzone = false }: { status: string; dropzone?: boolean } = $props();
	let dragging = $state(false);

	async function upload(file: File | undefined): Promise<void> {
		if (!file) return;
		try {
			const id = await addBook(file, (text) => { status = text; });
			// The book page lets the user pick where to start.
			if (id) location.hash = routeHash({ screen: 'book', bookId: id });
		}
		catch (error) {
			status = `Could not open ${file.name}: ${error instanceof Error ? error.message : String(error)}`;
		}
	}
	function chosen(event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		// Cleared, so choosing the same file again fires `change`.
		input.value = '';
		void upload(file);
	}
	function dropped(event: DragEvent): void {
		event.preventDefault();
		dragging = false;
		void upload(event.dataTransfer?.files[0]);
	}
</script>

{#if dropzone}
	<label class="dropzone" class:dropzone--active={dragging} ondragover={(event) => { event.preventDefault(); dragging = true; }} ondragleave={() => (dragging = false)} ondrop={dropped}>
		<span class="dropzone__plus" aria-hidden="true">+</span><span>Drop an EPUB, PDF, TXT or Markdown file here<br>or choose a file</span>
		<input class="visually-hidden" type="file" accept={BOOK_TYPES} onchange={chosen}>
	</label>
{:else}
	<label class="button button--quiet file-button">Import book<input class="visually-hidden" type="file" accept={BOOK_TYPES} onchange={chosen}></label>
{/if}
