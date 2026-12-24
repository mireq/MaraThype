import type { ChapterState } from '../engine/engine.ts';
import { speed } from '../store/stats.ts';
import type { Locale } from '../locales/data.js';
import plural from '../locales/plural.js';

export const minuteMs = 60_000;

export function lastMinuteWpm(matches: number[], activeMs: number): number {
	while (matches.length && matches[0]! <= activeMs - minuteMs) matches.shift();
	return speed([{ matchedChars: matches.length, activeMs: Math.min(minuteMs, activeMs) }]).wpm;
}

const wordsPerPage = 250;

export function sessionSummary({ keys, open }: ChapterState, startKeys: number, chapterIndex: number, locale: Locale = 'en'): string {
	// The cursor can jump over skipped text. Count only keys that survived corrections.
	const codes = keys.code.slice(startKeys).concat(open.code.slice(Math.max(0, startKeys - keys.code.length)));
	const text = codes.map(code => String.fromCharCode(code)).join('');
	let words = 0;
	for (const segment of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)) {
		if (segment.isWordLike) words++;
	}
	if (!words) return '';
	const pages = Math.floor(words / wordsPerPage);
	const chapter = chapterIndex + 1;
	// Wuchale swaps each candidate list for the translated plural forms; `#` becomes the count.
	return pages
		? plural(pages, [`You typed # page of Chapter ${chapter}.`, `You typed # pages of Chapter ${chapter}.`], locale) ?? ''
		: plural(words, [`You typed # word of Chapter ${chapter}.`, `You typed # words of Chapter ${chapter}.`], locale) ?? '';
}
