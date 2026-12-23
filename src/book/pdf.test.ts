import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DOMParser } from 'linkedom';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { cleanEpub } from './cleaner.ts';
import { parseBook } from './html.ts';
import { boxScale, pdfEpub, pdfPageMap, readPdf, type PdfLine, type PdfSource } from './pdf.ts';

GlobalWorkerOptions.workerSrc = import.meta.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs');

const parser = new DOMParser() as unknown as globalThis.DOMParser;
const pageWidth = 400;
const pageHeight = 600;

interface FixtureLine {
	x: number;
	/** From the page top, unlike PDF coordinates. */
	y: number;
	size?: number;
	text: string;
	/** Runs upwards, turned 90° counterclockwise. */
	rotated?: boolean;
}

/** Minimal PDF with Helvetica text lines, an optional outline and document info. */
function fixturePdf(pages: FixtureLine[][], outline: { title: string; page: number; y: number }[] = [], info = ''): Uint8Array {
	const pageId = (page: number) => 4 + page * 2;
	const fontId = pageId(pages.length);
	const outlineId = (index: number) => fontId + 1 + index;
	const objects = [
		`<< /Type /Catalog /Pages 2 0 R${outline.length ? ' /Outlines 3 0 R' : ''} >>`,
		`<< /Type /Pages /Kids [${pages.map((_, page) => `${pageId(page)} 0 R`).join(' ')}] /Count ${pages.length} >>`,
		`<< /Type /Outlines${outline.length ? ` /First ${outlineId(0)} 0 R /Last ${outlineId(outline.length - 1)} 0 R` : ''} /Count ${outline.length} >>`,
	];
	pages.forEach((lines, page) => {
		const content = lines.map((line) => `BT /F1 ${line.size ?? 10} Tf ${line.rotated ? `0 1 -1 0 ${line.x} ${pageHeight - line.y} Tm` : `${line.x} ${pageHeight - line.y} Td`} (${line.text.replace(/[\\()]/g, '\\$&')}) Tj ET`).join('\n');
		objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${pageId(page) + 1} 0 R >>`);
		objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
	});
	objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
	outline.forEach((entry, index) => objects.push(`<< /Title (${entry.title}) /Parent 3 0 R${index ? ` /Prev ${outlineId(index - 1)} 0 R` : ''}${index < outline.length - 1 ? ` /Next ${outlineId(index + 1)} 0 R` : ''} /Dest [${pageId(entry.page)} 0 R /XYZ 0 ${pageHeight - entry.y} null] >>`));
	if (info) objects.push(info);
	let pdf = '%PDF-1.4\n';
	const offsets = objects.map((body, index) => {
		const offset = pdf.length;
		pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
		return offset;
	});
	const xref = pdf.length;
	pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
	pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${info ? ` /Info ${objects.length} 0 R` : ''} >>\nstartxref\n${xref}\n%%EOF\n`;
	return new TextEncoder().encode(pdf);
}

async function load(bytes: Uint8Array) {
	// Text extraction needs only the built-in font metrics, so the missing font data warnings are noise.
	const task = getDocument({ data: bytes, verbosity: 0 });
	try {
		return await readPdf(await task.promise);
	}
	finally {
		await task.destroy();
	}
}

/** Body page: running header, wrapped lines with a hyphenated word, page number at the bottom. */
function bodyPage(page: number, lines: FixtureLine[]): FixtureLine[] {
	return [{ x: 150, y: 30, size: 8, text: 'A Fixture Book' }, ...lines, { x: 195, y: 570, size: 8, text: String(page + 1) }];
}

const filler = 'Plain words that make this chapter long enough to stay apart from the others in the book.';

test('PDF: outline chapters, joined lines and hyphens, headers and page numbers dropped, page map points at glyphs', async () => {
	const pages = [0, 1, 2].map((page) => bodyPage(page, [
		{ x: 50, y: 80, size: 16, text: `Chapter ${page + 1}` },
		{ x: 70, y: 120, text: 'It was a dark and stormy night; the rain fell in tor-' },
		{ x: 50, y: 132, text: 'rents, except at occasional intervals.' },
		{ x: 70, y: 144, text: 'A new paragraph starts with an indent.' },
		...Array.from({ length: 6 }, (_, i) => ({ x: i ? 50 : 70, y: 160 + i * 12, text: filler })),
	]));
	const source = await load(fixturePdf(pages, pages.map((_, page) => ({ title: `Chapter ${page + 1}`, page, y: 60 })), '<< /Title (Storm) /Author (Ann Writer) >>'));
	assert.equal(source.title, 'Storm');
	const book = await parseBook(cleanEpub(pdfEpub(source, 'file'), parser), parser);
	assert.equal(book.author, 'Ann Writer');
	assert.deepEqual(book.chapters.map((chapter) => chapter.title), ['Chapter 1', 'Chapter 2', 'Chapter 3']);
	const first = book.text.slice(book.chapters[0]!.start, book.chapters[0]!.end).split('\n');
	assert.deepEqual(first.slice(0, 3), ['Chapter 1', 'It was a dark and stormy night; the rain fell in torrents, except at occasional intervals.', 'A new paragraph starts with an indent.']);
	assert.ok(!/A Fixture Book|\n\d+\n/.test(book.text));

	const map = pdfPageMap(book.text, book.textHash, source);
	const offset = book.text.indexOf('torrents', book.chapters[1]!.start);
	const line = map.lineStarts.findLastIndex((start) => start <= offset);
	assert.equal(map.linePages[line], 1);
	// "t" of "torrents" ends the first wrapped line, "r" starts the next one at x = 50.
	const lineOf = (index: number) => map.lineStarts.findLastIndex((start) => start <= index);
	assert.equal(lineOf(offset + 3), line + 1);
	assert.equal(map.charBoxes[2 * (offset + 3)], Math.round(50 / pageWidth * boxScale));
	// Helvetica "r" is 0.333 em wide at size 10, so the "e" after it starts 3.33 points later.
	assert.ok(Math.abs(map.charBoxes[2 * (offset + 4)]! / boxScale * pageWidth - 53.33) < 0.05);
	assert.ok(Math.abs(map.lineBoxes[2 * (line + 1) + 1]! / boxScale * pageHeight - 134) < 1);
	// The heading text maps to its printed line, the space after it to nothing.
	const heading = book.chapters[2]!.start;
	assert.equal(map.linePages[lineOf(heading)], 2);
	assert.equal(map.charBoxes[2 * heading], Math.round(50 / pageWidth * boxScale));
	const space = book.text.indexOf(' ', offset);
	assert.deepEqual([map.charBoxes[2 * space], map.charBoxes[2 * space + 1]], [0, 0]);
	assert.equal(map.charBoxes.length, book.text.length * 2);
});

test('PDF without an outline: larger lines become headings', async () => {
	const pages = [0, 1, 2].map((page) => bodyPage(page, [
		{ x: 50, y: 80, size: 18, text: `Part ${page + 1}` },
		...Array.from({ length: 8 }, (_, i) => ({ x: i ? 50 : 70, y: 120 + i * 12, text: filler })),
	]));
	const book = await parseBook(cleanEpub(pdfEpub(await load(fixturePdf(pages)), 'file'), parser), parser);
	assert.equal(book.title, 'file');
	assert.deepEqual(book.chapters.map((chapter) => chapter.title), ['Part 1', 'Part 2', 'Part 3']);
});

test('PDF: a rotated margin note on every page is dropped, a single rotated line keeps boxes along y', async () => {
	const pages = [0, 1, 2].map((page) => [
		{ x: 20, y: 500, size: 8, text: 'DRAFT ver. 2 Copyright note', rotated: true },
		...page === 1 ? [{ x: 380, y: 400, text: 'Sideways caption', rotated: true }] : [],
		...Array.from({ length: 8 }, (_, i) => ({ x: i ? 50 : 70, y: 120 + i * 12, text: filler })),
	]);
	const source = await load(fixturePdf(pages));
	const book = await parseBook(cleanEpub(pdfEpub(source, 'file'), parser), parser);
	assert.ok(!book.text.includes('DRAFT'));
	const caption = book.text.indexOf('Sideways caption');
	assert.ok(caption >= 0);
	const map = pdfPageMap(book.text, book.textHash, source);
	const line = map.lineStarts.findLastIndex((start) => start <= caption);
	assert.equal(map.lineVertical![line], 1);
	// Text running up: glyph tops to the left of the baseline at x = 380, the first glyph starts at y = 400 and ends above it.
	const points = (value: number, size: number) => value / boxScale * size;
	assert.deepEqual([points(map.lineBoxes[2 * line]!, pageWidth), points(map.lineBoxes[2 * line + 1]!, pageWidth)].map(Math.round), [372, 382]);
	assert.ok(Math.abs(points(map.charBoxes[2 * caption]!, pageHeight) - 400) < 0.05);
	assert.ok(Math.abs(points(map.charBoxes[2 * caption + 1]!, pageHeight) - (400 - 6.67)) < 0.05);
	assert.ok(map.charBoxes[2 * book.text.indexOf('Plain', caption) + 1]! > 0);
});

test('page map: text missing from the page never resyncs on a repeat pages ahead', () => {
	const line = (page: number, baseline: number, text: string): PdfLine => ({
		page, baseline, left: 0, right: text.length, size: 10, vertical: 0, text,
		glyphs: [...text].map((char, i) => ({ char, left: i, right: i + 1 })),
	});
	const body = 'The body text of the first page goes on for a while.';
	const source: PdfSource = { title: '', author: '', pageSizes: [[100, 100], [100, 100]], outline: [], lines: [line(0, 10, body), line(1, 10, '1.1 Intro The body'), line(1, 20, 'Other words on the second page.')] };
	const text = `1.1 Intro\n${body}\nOther words on the second page.`;
	const map = pdfPageMap(text, 'hash', source);
	assert.equal(map.linePages[map.lineStarts.findLastIndex((start) => start <= text.indexOf('body'))], 0);
	assert.ok(map.charBoxes[2 * text.indexOf('body') + 1]! > 0);
});

test('PDF without a text layer is rejected', async () => {
	await assert.rejects(load(fixturePdf([[{ x: 50, y: 80, text: '12' }], []])), /no text layer/);
});
