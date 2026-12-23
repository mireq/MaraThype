import typingMap from '../engine/typing-map.json' with { type: 'json' };
import { maxChapter, sha256, type CleanBook, type ReaderBook } from './html.ts';

type LintBook = ReaderBook | CleanBook;

export interface UnmappedCharacter {
	char: string;
	codePoint: string;
	count: number;
	contexts: string[];
}

export interface LintIssue {
	rule: string;
	count: number;
	/** Up to 3 occurrences with 30 chars on each side. */
	contexts: string[];
}

export interface LintReport {
	errors: LintIssue[];
	warnings: LintIssue[];
	/** Every char of the text with its count, most frequent first. */
	histogram: [string, number][];
	chapters: { title: string; chars: number }[];
}

const context = (text: string, at: number, length: number) => text.slice(Math.max(0, at - 30), Math.min(text.length, at + length + 30));

function findUnmapped(book: LintBook, category: RegExp): UnmappedCharacter[] {
	const chars = new Map<string, { count: number; contexts: string[] }>();
	for (let i = 0; i < book.text.length;) {
		const cp = book.text.codePointAt(i)!;
		const char = String.fromCodePoint(cp);
		if ((cp > 0x7f || (cp < 0x20 && cp !== 0x0a) || cp === 0x7f) && category.test(char) && !(char in typingMap)) {
			const entry = chars.get(char) ?? { count: 0, contexts: [] };
			entry.count++;
			if (entry.contexts.length < 3) {
				entry.contexts.push(book.text.slice(Math.max(0, i - 30), Math.min(book.text.length, i + char.length + 30)).replace(/\n/g, ' '));
			}
			chars.set(char, entry);
		}
		i += char.length;
	}
	return [...chars].sort(([a], [b]) => a.localeCompare(b)).map(([char, value]) => ({
		char,
		codePoint: `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`,
		...value,
	}));
}

export function findUnmappedSymbols(book: LintBook): UnmappedCharacter[] {
	return findUnmapped(book, /[\p{S}\p{P}\p{C}\p{M}\p{N}]/u);
}

export function findUnmappedLetters(book: LintBook): UnmappedCharacter[] {
	return findUnmapped(book, /\p{L}/u);
}

// Checks from the cleaned book format spec. Errors block a release; warnings need a look.
const errorRules: [string, RegExp][] = [
	// Control and format chars are reported as unmapped symbols.
	['astral character', /[\u{10000}-\u{10ffff}]/gu],
	['empty paragraph', /\n\n|^\n|\n$/g],
	['double space', / {2}/g],
	['space next to newline', / \n|\n /g],
	['space at text edge', /^ | $/g],
	['leftover boilerplate', /Project Gutenberg|Gutenberg(?:-tm|™| Literary| EBook)|\*\*\* ?START|\*\*\* ?END|eBook|http/g],
];
const warningRules: [string, RegExp][] = [
	['markup-like character', /[[\]{}<>_*#|~]/g],
	['number-only paragraph', /^(?:\d+|[ivxlcdm]+)\.?$/gim],
	['all caps run of 4+ words', /\b\p{Lu}{2,}(?:[\s,;:—-]+\p{Lu}{2,}){3,}\b/gu],
	['hyphen before space', /\p{L}- \p{L}/gu],
	['paragraph over 5000 chars', /^.{5001,}$/gm],
	['paragraph under 3 chars', /^.{1,2}$/gm],
];

/** B3.4 model invariants; each list holds a description of every broken item. */
async function invariants(book: LintBook): Promise<[string, string[]][]> {
	const { text, chapters } = book;
	const hash = await sha256(text) === book.textHash ? [] : [`textHash ${book.textHash} does not match the text`];
	const ranges = chapters.length ? [] : ['no chapters'];
	chapters.forEach((chapter, i) => {
		const start = i ? chapters[i - 1]!.end + 1 : 0;
		if (chapter.start !== start || chapter.end <= chapter.start || (i && text[chapter.start - 1] !== '\n')) ranges.push(`${chapter.title} [${chapter.start}, ${chapter.end})`);
	});
	if (chapters.length && chapters.at(-1)!.end !== text.length) ranges.push(`last chapter ends at ${chapters.at(-1)!.end}, text at ${text.length}`);
	if (!('marks' in book)) return [['invariant: textHash', hash], ['invariant: chapter ranges', ranges]];
	const splits = book.splits.filter((pos, i) => !Number.isInteger(pos) || pos <= 0 || pos > text.length || (pos < text.length && text[pos] !== '\n') || (i && pos <= book.splits[i - 1]!))
		.map((pos) => `split at ${pos}`);
	const marks = book.marks.filter((mark) => !['italic', 'bold', 'verse'].includes(mark.type) || !(mark.start < mark.end)
		|| !chapters.some((chapter) => chapter.start <= mark.start && mark.end <= chapter.end))
		.map((mark) => `${mark.type} [${mark.start}, ${mark.end})`);
	return [['invariant: textHash', hash], ['invariant: chapter ranges', ranges], ['invariant: split position', splits], ['invariant: mark range', marks]];
}

export async function lintBook(book: LintBook): Promise<LintReport> {
	const { text } = book;
	const issue = (rule: string, hits: { index: number; length: number }[]): LintIssue[] => (hits.length
		? [{ rule, count: hits.length, contexts: hits.slice(0, 3).map((hit) => context(text, hit.index, hit.length)) }]
		: []);
	const run = (rules: [string, RegExp][]) => rules.flatMap(([rule, pattern]) => issue(rule, [...text.matchAll(pattern)].map((match) => ({ index: match.index, length: match[0].length }))));
	const unmapped = (rule: string, list: UnmappedCharacter[]): LintIssue[] => list.map((item) => ({ rule: `${rule} ${item.char} ${item.codePoint}`, count: item.count, contexts: item.contexts }));
	const quotes = (straight: RegExp, curly: RegExp, rule: string) => {
		const plain = [...text.matchAll(straight)];
		return plain.length && curly.test(text) ? issue(rule, plain.map((match) => ({ index: match.index, length: 1 }))) : [];
	};
	const chapterSizes = (rule: string, test: (chars: number) => boolean): LintIssue[] => {
		const titles = book.chapters.filter((chapter) => test(chapter.end - chapter.start)).map((chapter) => chapter.title);
		return titles.length ? [{ rule, count: titles.length, contexts: titles.slice(0, 3) }] : [];
	};
	const histogram = new Map<string, number>();
	for (const char of text) histogram.set(char, (histogram.get(char) ?? 0) + 1);
	return {
		errors: [
			...(await invariants(book)).flatMap(([rule, broken]) => (broken.length ? [{ rule, count: broken.length, contexts: broken.slice(0, 3) }] : [])),
			...run(errorRules),
			...unmapped('unmapped symbol', findUnmappedSymbols(book)),
		],
		warnings: [
			...run(warningRules),
			...quotes(/"/g, /[“”]/, 'straight double quote in a book with curly quotes'),
			...quotes(/'/g, /[‘’]/, 'straight single quote in a book with curly quotes'),
			...chapterSizes('chapter under 500 chars', (chars) => chars < 500),
			...chapterSizes('chapter over 60K chars', (chars) => chars > maxChapter),
			...unmapped('unmapped letter', findUnmappedLetters(book)),
		],
		histogram: [...histogram].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
		chapters: book.chapters.map((chapter) => ({ title: chapter.title, chars: chapter.end - chapter.start })),
	};
}
