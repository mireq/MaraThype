import { speed, type ChapterRecord } from '../store/stats.ts';
import type { ProgressRecord } from '../store/storage.ts';

export interface ChapterRow {
	title: string;
	progress: number; // 0 to 1, share of the chapter before the saved cursor
	wpm?: number;
	accuracy?: number; // whole percent
}

/** Typing time left at `cpm` matched characters per active minute, or undefined before the first session. */
export function timeLeft(remainingChars: number, cpm: number): string | undefined {
	if (!(cpm > 0)) return undefined;
	const minutes = remainingChars / cpm;
	return minutes < 60 ? `~ ${Math.max(1, Math.round(minutes))} min left` : `~ ${Math.round(minutes / 60)} h left`;
}

/** Rows of the book page (U6.3) and the share of the whole book typed. */
export function chapterRows(
	book: { textHash: string; chapters: readonly { title: string; start: number; end: number }[] },
	offsets: readonly Pick<ProgressRecord, 'chapter' | 'textHash' | 'offset'>[],
	stats: readonly ChapterRecord[],
): { rows: ChapterRow[]; typed: number } {
	// A record of another text version does not resume, so it shows no progress.
	const offsetByChapter = new Map(offsets.filter(record => record.textHash === book.textHash && record.offset !== undefined).map(record => [record.chapter, record.offset!]));
	const statsByChapter = new Map(stats.map(record => [record.chapter, record]));
	let typedChars = 0;
	let totalChars = 0;
	const rows = book.chapters.map((chapter, index): ChapterRow => {
		const length = chapter.end - chapter.start;
		const offset = offsetByChapter.get(index);
		// Same formula as the typing page foot.
		const progress = offset === undefined ? 0 : length > 0 ? Math.min(1, Math.max(0, (offset - chapter.start) / length)) : 1;
		typedChars += progress * length;
		totalChars += length;
		const record = statsByChapter.get(index);
		if (!record?.attempts) return { title: chapter.title, progress };
		return { title: chapter.title, progress, wpm: Math.round(speed([record]).wpm), accuracy: Math.round(100 * (1 - record.errors / record.attempts)) };
	});
	return { rows, typed: totalChars ? typedChars / totalChars : 0 };
}
