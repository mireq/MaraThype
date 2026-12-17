import { bookHtml, parseBook, type ReaderBook } from './html.ts';
import { loadStoredBook } from '../store/storage.ts';

/** Book ids with this prefix are uploads stored in IndexedDB; other ids are prebuilt books under `books/`. */
export const uploadPrefix = 'upload:';
export const defaultBookId = 'pride-and-prejudice';

/** Prebuilt books under `books/`, in library order; each may have a `<id>.jpg` cover beside it. */
// shortcut: hardcoded; generate from the catalog index (B4) when it exists.
export const builtInBooks = [
	{ id: defaultBookId, title: 'Pride and Prejudice', author: 'Jane Austen' },
	{ id: 'alice-in-wonderland', title: 'Alice\'s Adventures in Wonderland', author: 'Lewis Carroll' },
	{ id: '1984', title: 'Nineteen Eighty-Four', author: 'George Orwell' },
];

/** Cleaned book by app id; the text stays one string (no runtime chunks). */
// Default base is relative to the app page under `app/`; `books/` sits at the site root.
export async function loadBook(id: string, base = '../'): Promise<ReaderBook> {
	if (id.startsWith(uploadPrefix)) {
		const stored = await loadStoredBook(id);
		if (!stored) throw new Error('Book is not stored');
		return parseBook('html' in stored ? stored.html : bookHtml(stored));
	}
	const path = `${base}books/${encodeURIComponent(id)}`;
	const response = await fetch(`${path}.html`);
	if (response.ok) {
		const source = await response.text();
		if (!/^<!doctype html>/i.test(source)) return parseBook(source);
	}
	else if (response.status !== 404) throw new Error(`HTTP ${response.status}`);
	const legacy = await fetch(`${path}.json`);
	if (!legacy.ok) throw new Error(`HTTP ${legacy.status}`);
	return parseBook(bookHtml(await legacy.json()));
}
