import { builtInBooks, downloadedBookSize, loadBook } from '../book/books.ts';
import { listProgressBookIds, listRecentBookIds, listStoredBooks, loadChapterOffsets, loadLastChapter, loadStoredCover } from '../store/storage.ts';
import { chapterRows } from './chapters.ts';

/** One book card on the home and library screens. */
export interface BookEntry {
	id: string;
	title: string;
	author: string;
	/** Primary subtag, such as `en`; empty when the EPUB names none. */
	language: string;
	uploaded: boolean;
	bytes?: number;
	cover?: string;
	typed?: number; // share of the book typed, only for books in progress
	lastChapter?: number;
}

/** Cover of a prebuilt book, served beside its text. */
export const builtInCoverUrl = (id: string): string => `../books/${encodeURIComponent(id)}.jpg`;

export type Shelf ='all' | 'builtIn' | 'uploaded' | 'recent';

/** How many recently typed books the shelves list. */
export const RECENT_LIMIT = 12;

/** Result of a storage read, or `fallback` when storage fails; the screens still list the prebuilt books. */
async function stored<T>(read: () => Promise<T>, fallback: T): Promise<T> {
	try {
		return await read();
	}
	catch (error) {
		console.error(error);
		return fallback;
	}
}

// shortcut: loads the whole text of each book in progress for its chapter lengths; store book lengths once the library lists many books.
async function withProgress(entry: BookEntry): Promise<BookEntry> {
	try {
		const [book, offsets, lastChapter] = await Promise.all([loadBook(entry.id), loadChapterOffsets(entry.id), loadLastChapter(entry.id)]);
		return { ...entry, typed: chapterRows(book, offsets, []).typed, lastChapter: lastChapter !== undefined && book.chapters[lastChapter] ? lastChapter : 0 };
	}
	catch (error) {
		// A book that no longer loads shows without progress.
		console.error(error);
		return entry;
	}
}

/** Every book, books in progress first, plus the ids of the most recently typed ones. Revoke `coverUrls` when the screen closes. */
export async function loadLibrary(includeSizes = false): Promise<{ entries: BookEntry[]; recentIds: string[]; coverUrls: string[] }> {
	const [uploaded, progressIds, recentIds] = await Promise.all([stored(() => listStoredBooks(includeSizes), []), stored(listProgressBookIds, []), stored(() => listRecentBookIds(RECENT_LIMIT), [])]);
	const coverUrls: string[] = [];
	const uploadedEntries = await Promise.all(uploaded.map(async (book): Promise<BookEntry> => {
		const blob = await stored(() => loadStoredCover(book.id), undefined);
		const cover = blob && URL.createObjectURL(blob);
		if (book.bytes !== undefined && blob) book.bytes += blob.size;
		if (cover) coverUrls.push(cover);
		// Uploads keep the EPUB value (`en-US`); catalog books already use the primary subtag.
		return { ...book, language: book.language.replace(/-.*/, '').toLowerCase(), author: '', uploaded: true, ...(cover && { cover }) };
	}));
	const books: BookEntry[] = [...builtInBooks.map(book => ({ ...book, uploaded: false, cover: builtInCoverUrl(book.id) })), ...uploadedEntries];
	if (includeSizes) await Promise.all(books.filter(book => !book.uploaded).map(async book => {
		const bytes = await stored(() => downloadedBookSize(book.id), undefined);
		if (bytes !== undefined) book.bytes = bytes;
	}));
	const inProgress = new Set(progressIds);
	const entries = await Promise.all(books.map(entry => (inProgress.has(entry.id) ? withProgress(entry) : entry)));
	// Books in progress first; the sort is stable, so each group keeps its order.
	entries.sort((a, b) => Number(b.typed !== undefined) - Number(a.typed !== undefined));
	// A recent id of a deleted upload has no card.
	return { entries, recentIds: recentIds.filter(id => entries.some(entry => entry.id === id)), coverUrls };
}

/** Books of one shelf whose title or author contains `query`, in `language` unless it is empty; the recent shelf keeps the most recent first. */
export function filterBooks(entries: readonly BookEntry[], recentIds: readonly string[], shelf: Shelf, query: string, language = ''): BookEntry[] {
	const shelved = (shelf === 'recent'
		? recentIds.flatMap(id => entries.filter(entry => entry.id === id))
		: entries.filter(entry => shelf === 'all' || entry.uploaded === (shelf === 'uploaded')))
		.filter(entry => !language || entry.language === language);
	const needle = query.trim().toLocaleLowerCase();
	return needle ? shelved.filter(entry => `${entry.title} ${entry.author}`.toLocaleLowerCase().includes(needle)) : shelved;
}

export function bookLanguages(entries: readonly BookEntry[]): string[] {
	return [...new Set(entries.map(entry => entry.language).filter(Boolean))].sort();
}
