import { createHash } from 'node:crypto';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMParser } from 'linkedom';
import type { CleanBook } from '../src/book/cleaner.ts';
import { lintBook } from '../src/book/lint.ts';
import { articleHeader, parseBook, parseChapter, sectionHtml } from '../src/book/html.ts';

const parser = new DOMParser() as unknown as globalThis.DOMParser;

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
		validateText(chapter, original.title, book.text.slice(original.start, original.end), index);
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

/** An agent's proposed changes to one chapter; every item is located by an exact unique substring. */
export interface Proposal {
	index: number;
	title?: string;
	edits?: { find: string; replace: string }[];
	marks?: { text: string; context?: string; type: CleanBook['marks'][number]['type'] }[];
	splits?: { before: string }[];
}

/** Apply a proposal to a chapter; items that are not unique or would cut a mark or split are logged and skipped. */
export function mergeProposal(chapter: ChapterReview, proposal: Proposal, log: (line: string) => void): ChapterReview {
	const once = (text: string, part: unknown): number => {
		if (typeof part !== 'string' || !part) return -1;
		const at = text.indexOf(part);
		return at >= 0 && text.indexOf(part, at + 1) < 0 ? at : -1;
	};
	let { text } = chapter;
	let splits = [...chapter.splits];
	let marks = chapter.marks.map((mark) => ({ ...mark }));
	for (const edit of proposal.edits ?? []) {
		let at = once(text, edit.find);
		if (at < 0 || typeof edit.replace !== 'string') { log(`skip edit, not found once: ${JSON.stringify(String(edit.find).slice(0, 60))}`); continue; }
		// Narrow the edit to the part that changes, so context the agent repeated keeps its marks.
		let end = at + edit.find.length;
		let replace = edit.replace;
		while (at < end && replace && text[at] === replace[0]) { at++; replace = replace.slice(1); }
		while (at < end && replace && text[end - 1] === replace.at(-1)) { end--; replace = replace.slice(0, -1); }
		const inside = (offset: number) => offset > at && offset < end;
		// Marks and splits wholly inside the replaced text go with it (deleted adverts); a mark crossing its edge blocks the edit.
		const within = (mark: CleanBook['marks'][number]) => mark.start >= at && mark.end <= end && (mark.start > at || mark.end < end || !replace);
		if (marks.some((mark) => !within(mark) && (inside(mark.start) || inside(mark.end)))) { log(`skip edit, cuts a mark: ${JSON.stringify(edit.find.slice(0, 60))}`); continue; }
		const dropped = marks.filter(within).length + splits.filter(inside).length;
		if (dropped) log(`edit drops ${dropped} mark(s) or split(s) inside: ${JSON.stringify(edit.find.slice(0, 60))}`);
		const move = (offset: number) => (offset >= end ? offset + replace.length - (end - at) : offset);
		text = text.slice(0, at) + replace + text.slice(end);
		splits = splits.filter((pos) => !inside(pos)).map(move);
		marks = marks.filter((mark) => !within(mark)).map((mark) => ({ ...mark, start: move(mark.start), end: move(mark.end) }));
	}
	for (const add of proposal.marks ?? []) {
		// `context` is a unique longer substring that holds a repeated `text` exactly once.
		const around = add.context === undefined ? 0 : once(text, add.context);
		const local = around < 0 ? -1 : once(add.context ?? text, add.text);
		const at = local < 0 ? -1 : around + local;
		if (at < 0 || !['italic', 'bold', 'verse'].includes(add.type)) { log(`skip mark, not found once: ${JSON.stringify(String(add.text).slice(0, 60))}`); continue; }
		if (!marks.some((mark) => mark.type === add.type && mark.start === at && mark.end === at + add.text.length)) marks.push({ start: at, end: at + add.text.length, type: add.type });
	}
	for (const add of proposal.splits ?? []) {
		const at = once(text, add.before);
		if (at < 1 || text[at - 1] !== '\n') { log(`skip split, not found once at a paragraph start: ${JSON.stringify(String(add.before).slice(0, 60))}`); continue; }
		splits.push(at - 1);
	}
	splits = [...new Set(splits)].sort((a, b) => a - b);
	marks.sort((a, b) => a.start - b.start || a.end - b.end);
	return {
		...chapter, title: proposal.title === undefined ? chapter.title : proposal.title, text, splits, marks,
		splitContexts: splits.map((pos) => splitContext(text, pos)),
		markTexts: marks.map((mark) => text.slice(mark.start, mark.end)),
		markContexts: marks.map((mark) => markContext(text, mark.start, mark.end)),
	};
}

function validateText(chapter: { title: string; text: string }, originalTitle: string, originalText: string, index: number) {
	if (typeof chapter.title !== 'string' || !chapter.title.trim() || /[\p{Cc}\p{Cf}]/u.test(chapter.title)) throw new Error(`Invalid title in chapter ${index + 1}`);
	if (typeof chapter.text !== 'string' || !chapter.text || chapter.text !== chapter.text.normalize('NFC')) {
		throw new Error(`Invalid text in chapter ${index + 1}`);
	}
	if (originalText.split('\n')[0] === originalTitle && chapter.text.split('\n')[0] !== chapter.title && (chapter.text.split('\n').includes(originalTitle) || !chapter.text.split('\n').includes(chapter.title))) throw new Error(`Heading and title differ in chapter ${index + 1}`);
	if (/\n\n|  | \n|\n |[^\S \n]/u.test(chapter.text) || /[\p{Cc}\p{Cf}\p{Cs}\u{fe00}-\u{fe0f}\u{10000}-\u{10ffff}]/u.test(chapter.text.replace(/\n/g, '')) || chapter.text.trim() !== chapter.text) throw new Error(`Invalid whitespace or characters in chapter ${index + 1}`);
}

export interface HtmlReview {
	source: string;
	bookHash: string;
	chapters: { index: number; originalHash: string; title: string; html: string }[];
}

export async function exportHtmlReview(source: string, epub: string): Promise<HtmlReview> {
	const book = await parseBook(source, parser);
	const chapters = book.chapters.map(({ title, html, start, end }, index) => {
		const text = book.text.slice(start, end);
		validateText({ title, text }, title, text, index);
		return { index, originalHash: hash(html), title, html };
	});
	return { source: epub, bookHash: hash(source), chapters };
}

export function mergeHtml(chapter: HtmlReview['chapters'][number], proposal: Proposal) {
	if (proposal.marks || proposal.splits) throw new Error('Use HTML edits for formatting');
	let html = chapter.html;
	for (const { find, replace } of proposal.edits ?? []) {
		if (typeof find !== 'string' || !find || typeof replace !== 'string' || !html.includes(find) || html.indexOf(find) !== html.lastIndexOf(find)) {
			throw new Error(`Expected one matching HTML fragment in chapter ${chapter.index}`);
		}
		html = html.replace(find, () => replace);
	}
	parseChapter(html, 0, parser);
	return { ...chapter, html, title: proposal.title === undefined ? chapter.title : proposal.title };
}

export async function applyHtmlReview(source: string, review: HtmlReview) {
	const book = await parseBook(source, parser);
	if (review.bookHash !== hash(source) || !Array.isArray(review.chapters) || review.chapters.length !== book.chapters.length) throw new Error('Review does not match the input book');
	const sections = review.chapters.map((chapter, index) => {
		const original = book.chapters[index]!;
		if (chapter.index !== index || chapter.originalHash !== hash(original.html)) throw new Error(`Invalid chapter identity: ${index + 1}`);
		const { text } = parseChapter(chapter.html, 0, parser);
		validateText({ title: chapter.title, text }, original.title, book.text.slice(original.start, original.end), index);
		return sectionHtml({ ...chapter, metadataTitle: original.metadataTitle });
	});
	return [articleHeader(book), ...sections, '</article>', ''].join('\n');
}

async function main(args: string[]): Promise<void> {
	if (args.length !== 4 || !['export', 'apply', 'merge'].includes(args[0]!)) throw new Error('Usage: node scripts/refine.ts export <book.html> <source.epub> <review.json> | apply <book.html> <review.json> <output.html> | merge <review.json> <proposals dir> <output review.json>');
	if (args[0] === 'merge') {
		const [, reviewPath, dir, outputPath] = args as [string, string, string, string];
		const review = JSON.parse(await readFile(reviewPath, 'utf8')) as Review | HtmlReview;
		const seen = new Set<number>();
		for (const file of (await readdir(dir)).filter((name) => name.endsWith('.json')).sort()) {
			const proposal = JSON.parse(await readFile(join(dir, file), 'utf8')) as Proposal;
			const i = review.chapters.findIndex((chapter) => chapter.index === proposal.index);
			if (i < 0) throw new Error(`${file}: no chapter ${proposal.index}`);
			if (seen.has(i)) throw new Error(`Duplicate proposal for chapter ${i}`);
			seen.add(i);
			const chapter = review.chapters[i]!;
			review.chapters[i] = 'html' in chapter ? mergeHtml(chapter, proposal) : mergeProposal(chapter, proposal, (line) => process.stdout.write(`${file}: ${line}\n`));
		}
		await writeFile(outputPath, `${JSON.stringify(review, null, 2)}\n`, { flag: 'wx' });
		process.stdout.write(`Wrote ${outputPath}\n`);
		return;
	}
	const [command, bookPath, inputPath, outputPath] = args as [string, string, string, string];
	const source = await readFile(bookPath, 'utf8');
	if (command === 'export' && !(await stat(inputPath)).isFile()) throw new Error('Source EPUB must be a file');
	const html = bookPath.endsWith('.html');
	if (command === 'export') {
		const review = html ? await exportHtmlReview(source, resolve(inputPath)) : exportReview(JSON.parse(source), resolve(inputPath));
		await writeFile(outputPath, `${JSON.stringify(review, null, 2)}\n`, { flag: 'wx' });
	}
	else {
		const review = JSON.parse(await readFile(inputPath, 'utf8'));
		const output = html ? await applyHtmlReview(source, review) : applyReview(JSON.parse(source), review);
		await writeFile(outputPath, typeof output === 'string' ? output : `${JSON.stringify(output, null, 2)}\n`, { flag: 'wx' });
		const { errors } = await lintBook(typeof output === 'string' ? await parseBook(output, parser) : output);
		for (const item of errors) process.stdout.write(`Lint error: ${item.rule} (${item.count}): ${JSON.stringify(item.contexts)}\n`);
		if (errors.length) throw new Error(`${errors.length} lint error type(s); ${outputPath} is not ready`);
	}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main(process.argv.slice(2)).catch((error: unknown) => {
		process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
		process.exitCode = 1;
	});
}
