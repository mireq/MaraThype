import { bookHtml, parseBook, type ReaderBook } from './html.ts';
import type { Remap } from './remap.ts';
import { loadStoredBook } from '../store/storage.ts';
import catalog from './catalog.json' with { type: 'json' };

/** Book ids with this prefix are uploads stored in IndexedDB; other ids are prebuilt books under `books/`. */
export const uploadPrefix = 'upload:';
export const defaultBookId = 'pride-and-prejudice-demo';

/** Prebuilt books under `books/`, in library order; each may have a `<id>.jpg` cover beside it. The review app (`python/review_app.py`) adds entries when it publishes a book. */
export const builtInBooks: readonly { id: string; title: string; author: string; language: string }[] = catalog;

/** Cache holding the downloaded prebuilt books, keyed by their URL. */
const bookCacheName = 'zen-type:books';
const bookUrl = (id: string, base: string): string => `${base}books/${encodeURIComponent(id)}.html`;

/** Uncompressed size of a prebuilt book in bytes; `undefined` when the server does not tell. */
export async function bookSize(id: string, base = '../'): Promise<number | undefined> {
	try {
		// Browsers ask for uncompressed content with a Range header; servers often drop the length of compressed responses.
		const response = await fetch(bookUrl(id, base), { method: 'HEAD', headers: { Range: 'bytes=0-' } });
		return response.ok ? Number(response.headers.get('Content-Length')) || undefined : undefined;
	}
	catch {
		return undefined;
	}
}

/** Whether a prebuilt book is kept on this device. */
export async function isBookDownloaded(id: string, base = '../'): Promise<boolean> {
	// Browsers offer no Cache API on insecure origins.
	if (!globalThis.caches) return false;
	const cache = await caches.open(bookCacheName);
	return await cache.match(bookUrl(id, base)) !== undefined;
}

export async function downloadedBookSize(id: string, base = '../'): Promise<number | undefined> {
	if (!globalThis.caches) return undefined;
	const cache = await caches.open(bookCacheName);
	const response = await cache.match(bookUrl(id, base));
	return response && (await response.blob()).size;
}

export async function removeDownloadedBook(id: string, base = '../'): Promise<void> {
	const cache = await caches.open(bookCacheName);
	await cache.delete(bookUrl(id, base));
}

/** Keeps a prebuilt book on this device; a repeated download replaces the old copy. */
export async function downloadBook(id: string, base = '../'): Promise<void> {
	if (!globalThis.caches) throw new Error('This browser cannot store books on this address');
	const response = await fetch(bookUrl(id, base), { cache: 'no-cache' });
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	const source = await response.text();
	// A fallback page served with status 200 must not be stored as a book.
	await parseBook(source);
	const cache = await caches.open(bookCacheName);
	await cache.put(bookUrl(id, base), new Response(source, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
}

/** Downloaded copy of a prebuilt book; `undefined` sends the caller to the network. */
async function loadDownloadedBook(id: string, base: string): Promise<ReaderBook | undefined> {
	if (!globalThis.caches) return undefined;
	try {
		const cache = await caches.open(bookCacheName);
		const response = await cache.match(bookUrl(id, base));
		return response && await parseBook(await response.text());
	}
	catch (error) {
		console.error(error);
		return undefined;
	}
}

/** Cleaned book by app id; the text stays one string (no runtime chunks). */
// Default base is relative to the app page under `app/`; `books/` sits at the site root.
export async function loadBook(id: string, base = '../'): Promise<ReaderBook> {
	if (id.startsWith(uploadPrefix)) {
		const stored = await loadStoredBook(id);
		if (!stored) throw new Error('Book is not stored');
		return parseBook('html' in stored ? stored.html : bookHtml(stored));
	}
	// shortcut: a downloaded copy stays until downloaded again, add an update check with book versions (B6).
	const downloaded = await loadDownloadedBook(id, base);
	if (downloaded) return downloaded;
	const response = await fetch(bookUrl(id, base));
	if (response.ok) {
		const source = await response.text();
		if (!/^<!doctype html>/i.test(source)) return parseBook(source);
	}
	else if (response.status !== 404) throw new Error(`HTTP ${response.status}`);
	const legacy = await fetch(`${base}books/${encodeURIComponent(id)}.json`);
	if (!legacy.ok) throw new Error(`HTTP ${legacy.status}`);
	return parseBook(bookHtml(await legacy.json()));
}

/** Remap chain of a prebuilt book written when its text was replaced (B6); empty for uploads, books never replaced, or offline. */
// shortcut: not stored with downloaded books, so offline the context search (S7.3) moves saved positions; cache it beside the book if offline updates matter.
export async function loadRemaps(id: string, base = '../'): Promise<Remap[]> {
	if (id.startsWith(uploadPrefix)) return [];
	try {
		const response = await fetch(`${base}books/${encodeURIComponent(id)}.remaps.json`);
		if (!response.ok) return [];
		const remaps: unknown = await response.json();
		return Array.isArray(remaps) ? remaps : [];
	}
	catch {
		// Offline or a fallback page instead of JSON: the callers fall back to the context search.
		return [];
	}
}
