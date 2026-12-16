import type { CleanBook } from './cleaner.ts';
import { loadStoredBook } from '../store/storage.ts';

/** Book ids with this prefix are uploads stored in IndexedDB; other ids are prebuilt books under `books/`. */
export const uploadPrefix = 'upload:';

/** Cleaned book by app id; the text stays one string (no runtime chunks). */
// Default base is relative to the app page under `app/`; `books/` sits at the site root.
export async function loadBook(id: string, base = '../'): Promise<CleanBook> {
	if (id.startsWith(uploadPrefix)) {
		const stored = await loadStoredBook(id);
		if (!stored) throw new Error('Book is not stored');
		return stored;
	}
	const response = await fetch(`${base}books/${encodeURIComponent(id)}.json`);
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	return await response.json() as CleanBook;
}
