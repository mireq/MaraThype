import { createHash } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CleanBook } from './cleaner.ts';
import { findUnmappedSymbols } from './cleaner-cli.ts';

interface ChapterReview {
	index: number;
	originalHash: string;
	title: string;
	text: string;
	splits: number[];
	splitContexts: string[];
	marks: CleanBook['marks'];
	markTexts: string[];
	markContexts: string[];
}

export interface Review {
	source: string;
	bookHash: string;
	chapters: ChapterReview[];
}

function hash(value: string): string {
	return createHash('sha256').update(value).digest('hex');
}

function splitContext(text: string, pos: number): string {
	return text.slice(Math.max(0, pos - 12), Math.min(text.length, pos + 12));
}

function markContext(text: string, start: number, end: number): string {
	return text.slice(Math.max(0, start - 12), Math.min(text.length, end + 12));
}

export function exportReview(book: CleanBook, source: string): Review {
	if (!book.chapters.length || book.chapters[0]!.start !== 0 || book.chapters.at(-1)!.end !== book.text.length || book.chapters.some((chapter, i) => chapter.start >= chapter.end || (i > 0 && (chapter.start !== book.chapters[i - 1]!.end + 1 || book.text[chapter.start - 1] !== '\n')))) throw new Error('Invalid chapter ranges');
	const review = {
		source,
		bookHash: hash(JSON.stringify(book)),
		chapters: book.chapters.map((chapter, index) => ({
			index,
			originalHash: hash(book.text.slice(chapter.start, chapter.end)),
			title: chapter.title,
			text: book.text.slice(chapter.start, chapter.end),
			splits: book.splits.filter((pos) => pos >= chapter.start && pos <= chapter.end).map((pos) => pos - chapter.start),
			splitContexts: book.splits.filter((pos) => pos >= chapter.start && pos <= chapter.end).map((pos) => splitContext(book.text.slice(chapter.start, chapter.end), pos - chapter.start)),
			marks: book.marks.filter((mark) => mark.start >= chapter.start && mark.end <= chapter.end)
				.map((mark) => ({ ...mark, start: mark.start - chapter.start, end: mark.end - chapter.start })),
			markTexts: book.marks.filter((mark) => mark.start >= chapter.start && mark.end <= chapter.end).map((mark) => book.text.slice(mark.start, mark.end)),
			markContexts: book.marks.filter((mark) => mark.start >= chapter.start && mark.end <= chapter.end).map((mark) => markContext(book.text.slice(chapter.start, chapter.end), mark.start - chapter.start, mark.end - chapter.start)),
		})),
	};
	if (review.chapters.reduce((sum, chapter) => sum + chapter.splits.length, 0) !== book.splits.length || review.chapters.reduce((sum, chapter) => sum + chapter.marks.length, 0) !== book.marks.length) throw new Error('Split or mark outside a chapter');
	applyReview(book, review);
	return review;
}

export function applyReview(book: CleanBook, review: Review): CleanBook {
	if (!review || review.bookHash !== hash(JSON.stringify(book))) throw new Error('Review does not match the input book');
	if (!Array.isArray(review.chapters) || review.chapters.length !== book.chapters.length) throw new Error('Review must contain every chapter');
	const result: CleanBook = { ...book, text: '', chapters: [], splits: [], marks: [] };
	for (const [index, chapter] of review.chapters.entries()) {
		const original = book.chapters[index]!;
		if (!chapter || chapter.index !== index || chapter.originalHash !== hash(book.text.slice(original.start, original.end))) throw new Error(`Invalid chapter identity: ${index + 1}`);
		if (typeof chapter.title !== 'string' || !chapter.title.trim() || /[\p{Cc}\p{Cf}]/u.test(chapter.title)) throw new Error(`Invalid title in chapter ${index + 1}`);
		if (typeof chapter.text !== 'string' || !chapter.text || chapter.text !== chapter.text.normalize('NFC')) {
			throw new Error(`Invalid text in chapter ${index + 1}`);
		}
		if (book.text.slice(original.start, original.end).split('\n')[0] === original.title && chapter.text.split('\n')[0] !== chapter.title) throw new Error(`Heading and title differ in chapter ${index + 1}`);
		if (/\n\n|  | \n|\n |[^\S \n]/u.test(chapter.text) || /[\p{Cc}\p{Cf}\p{Cs}\u{fe00}-\u{fe0f}\u{10000}-\u{10ffff}]/u.test(chapter.text.replace(/\n/g, '')) || chapter.text.trim() !== chapter.text) throw new Error(`Invalid whitespace or characters in chapter ${index + 1}`);
		if (!Array.isArray(chapter.splits) || !Array.isArray(chapter.splitContexts) || !Array.isArray(chapter.marks) || !Array.isArray(chapter.markTexts) || !Array.isArray(chapter.markContexts)) throw new Error(`Invalid annotations in chapter ${index + 1}`);
		if (chapter.splits.some((pos, i) => !Number.isInteger(pos) || pos < 0 || pos > chapter.text.length || (i > 0 && pos <= chapter.splits[i - 1]!) || (pos < chapter.text.length && chapter.text[pos] !== '\n'))) throw new Error(`Invalid split in chapter ${index + 1}`);
		if (chapter.marks.some((mark) => !mark || !Number.isInteger(mark.start) || !Number.isInteger(mark.end) || mark.start < 0 || mark.start >= mark.end || mark.end > chapter.text.length || !['italic', 'bold', 'verse'].includes(mark.type))) throw new Error(`Invalid mark in chapter ${index + 1}`);
		if (new Set(chapter.marks.map((mark) => `${mark.start}:${mark.end}:${mark.type}`)).size !== chapter.marks.length) throw new Error(`Duplicate mark in chapter ${index + 1}`);
		if (chapter.splitContexts.length !== chapter.splits.length || chapter.splits.some((pos, i) => chapter.splitContexts[i] !== splitContext(chapter.text, pos))) throw new Error(`Stale split context in chapter ${index + 1}`);
		if (chapter.markTexts.length !== chapter.marks.length || chapter.marks.some((mark, i) => chapter.markTexts[i] !== chapter.text.slice(mark.start, mark.end))) throw new Error(`Stale mark text in chapter ${index + 1}`);
		if (chapter.markContexts.length !== chapter.marks.length || chapter.marks.some((mark, i) => chapter.markContexts[i] !== markContext(chapter.text, mark.start, mark.end))) throw new Error(`Stale mark context in chapter ${index + 1}`);
		if (result.text) result.text += '\n';
		const start = result.text.length;
		result.text += chapter.text;
		result.chapters.push({ title: chapter.title, start, end: result.text.length });
		result.splits.push(...chapter.splits.map((pos) => pos + start));
		result.marks.push(...chapter.marks.map((mark) => ({ ...mark, start: mark.start + start, end: mark.end + start })));
	}
	result.textHash = hash(result.text);
	return result;
}

async function main(args: string[]): Promise<void> {
	if (args.length !== 4 || !['export', 'apply'].includes(args[0]!)) throw new Error('Usage: node src/refine.ts export <book.json> <source.epub> <review.json> | apply <book.json> <review.json> <output.json>');
	const [command, bookPath, inputPath, outputPath] = args as [string, string, string, string];
	const book = JSON.parse(await readFile(bookPath, 'utf8')) as CleanBook;
	if (command === 'export' && !(await stat(inputPath)).isFile()) throw new Error('Source EPUB must be a file');
	const output = command === 'export' ? exportReview(book, resolve(inputPath)) : applyReview(book, JSON.parse(await readFile(inputPath, 'utf8')) as Review);
	await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, { flag: 'wx' });
	process.stdout.write(`Wrote ${outputPath}\n`);
	if (command === 'apply') {
		const symbols = findUnmappedSymbols(output as CleanBook);
		if (symbols.length) process.stdout.write(`Review unmapped characters: ${JSON.stringify(symbols)}\n`);
	}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main(process.argv.slice(2)).catch((error: unknown) => {
		process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
		process.exitCode = 1;
	});
}
