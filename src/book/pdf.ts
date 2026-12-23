import type { PDFDocumentProxy, PageViewport } from 'pdfjs-dist';
import { escape } from './html.ts';
import { blocksEpub, type Block } from './text.ts';

/** One UTF-16 unit of the text layer; `left` and `right` in page points. */
interface Glyph {
	char: string;
	left: number;
	right: number;
}

/** One text line of a page, in page points with y growing down. */
export interface PdfLine {
	page: number;
	baseline: number;
	left: number;
	right: number;
	size: number;
	glyphs: Glyph[];
	text: string;
}

export interface PdfSource {
	title: string;
	author: string;
	/** Width and height of each page in points. */
	pageSizes: [number, number][];
	lines: PdfLine[];
	/** Chapter starts; `top` is the y of the outline target, undefined when it points at the whole page. */
	outline: { title: string; page: number; top: number | undefined }[];
}

/**
 * Where each typed char sits on the PDF pages (B12.5), for the page view (U18).
 * Persisted in the `pdfs` store: fields only append, never change meaning.
 * Coordinates are fractions of the page width or height times `boxScale`, measured from the top left corner.
 */
export interface PdfPageMap {
	/** Typed text the map was built for. */
	textHash: string;
	/** Text offset where each line starts; a line runs to the next line's start. Chars before the first start have no line. */
	lineStarts: Uint32Array;
	/** Page index of each line, from 0. */
	linePages: Uint16Array;
	/** Top and bottom of each line. */
	lineBoxes: Uint16Array;
	/** Left and right of each typed char; 0, 0 when the char has no glyph (spaces, line ends, headings the page does not print). */
	charBoxes: Uint16Array;
}

export const boxScale = 0xffff;

/** Fewer text chars per page than this means scanned pages without a text layer. */
const minCharsPerPage = 20;
/** Gap between two text items, in font sizes, that counts as a space. */
const wordGap = 0.2;
/** Glyph ascent and descent in font sizes, for line boxes. */
const ascent = 0.8;
const descent = 0.2;
/** A header or footer repeats on at least this many pages. */
const repeatedPages = 3;
/** Lines at the top and at the bottom of a page checked for headers, footers and page numbers. */
const edgeLines = 2;
/** Paragraph breaks: a line gap over this many normal line gaps, an indent over this many font sizes, a size change over this fraction, a line shorter than the page by this many font sizes. */
const paragraphGap = 1.4;
const indent = 0.8;
const sizeChange = 0.1;
const shortLine = 3;
/** Size headings: lines at least this much larger than body text, and paragraphs under this many chars. */
const headingScale = 1.15;
const maxHeadingChars = 200;
/** Page map alignment: non-space chars that must match to resync, and how far ahead in glyphs to look. */
const resyncChars = 12;
const resyncWindow = 50_000;

const ligatures = /[ﬀ-ﬆ]/;
const pageNumber = /^[\s\-–—]*(?:\d+|[ivxlcdm]+)[\s\-–—]*$/i;

/** Text layer, outline and metadata of a PDF; rejects PDFs without a text layer (B12.7). */
export async function readPdf(document: PDFDocumentProxy): Promise<PdfSource> {
	const lines: PdfLine[] = [];
	const viewports: PageViewport[] = [];
	for (let page = 0; page < document.numPages; page++) {
		const proxy = await document.getPage(page + 1);
		const viewport = proxy.getViewport({ scale: 1 });
		viewports.push(viewport);
		let line: PdfLine | undefined;
		let lineEnded = true;
		for (const item of (await proxy.getTextContent()).items) {
			if (!('str' in item)) continue;
			if (item.str) {
				// shortcut: assumes horizontal text on unrotated pages and equal glyph widths inside one text item; upgrade if rotated or vertical PDFs show up, or the caret box is off by too much.
				const [, , c, d, e, f] = item.transform as number[];
				const size = Math.hypot(c!, d!);
				const [left, baseline] = viewport.convertToViewportPoint(e!, f!) as [number, number];
				const right = viewport.convertToViewportPoint(e! + item.width, f!)[0]!;
				if (lineEnded || !line || Math.abs(baseline - line.baseline) > line.size / 2 || left < line.right - line.size) {
					line = { page, baseline, left, right: left, size, glyphs: [], text: '' };
					lines.push(line);
				}
				else if (left - line.right > size * wordGap && !/\s$/.test(line.text) && !/^\s/.test(item.str)) {
					line.glyphs.push({ char: ' ', left: line.right, right: left });
					line.text += ' ';
				}
				const points = [...item.str];
				const width = (right - left) / points.length;
				points.forEach((point, i) => {
					// The cleaner expands ligatures, so the text has two chars where the page has one glyph.
					for (const char of (ligatures.test(point) ? point.normalize('NFKC') : point).split('')) line!.glyphs.push({ char, left: left + i * width, right: left + (i + 1) * width });
				});
				line.text += line.glyphs.slice(line.text.length).map((glyph) => glyph.char).join('');
				line.right = Math.max(line.right, right);
				line.size = Math.max(line.size, size);
			}
			lineEnded = item.hasEOL;
		}
		proxy.cleanup();
	}
	const kept = lines.filter((line) => line.text.trim());
	if (kept.reduce((total, line) => total + line.text.replace(/\s/g, '').length, 0) < document.numPages * minCharsPerPage) {
		throw new Error('This PDF has no text layer. Scanned books are not supported.');
	}
	const outline: PdfSource['outline'] = [];
	let entries = await document.getOutline() ?? [];
	// A single top entry is usually the book title above the chapters.
	if (entries.length === 1 && entries[0]!.items.length) entries = entries[0]!.items;
	for (const entry of entries) {
		try {
			const destination = typeof entry.dest === 'string' ? await document.getDestination(entry.dest) : entry.dest;
			if (!Array.isArray(destination) || destination[0] == null) continue;
			const page = typeof destination[0] === 'number' ? destination[0] : await document.getPageIndex(destination[0]);
			const viewport = viewports[page];
			if (!viewport) continue;
			const mode = destination[1]?.name;
			const y = mode === 'XYZ' ? destination[3] : mode === 'FitH' || mode === 'FitBH' ? destination[2] : undefined;
			outline.push({ title: entry.title.replace(/\s+/g, ' ').trim(), page, top: typeof y === 'number' ? viewport.convertToViewportPoint(0, y)[1] : undefined });
		}
		catch {
			// A broken outline target only loses that chapter start.
		}
	}
	const { info } = await document.getMetadata() as { info: { Title?: unknown; Author?: unknown } };
	return {
		title: typeof info.Title === 'string' ? info.Title.trim() : '',
		author: typeof info.Author === 'string' ? info.Author.trim() : '',
		pageSizes: viewports.map((viewport) => [viewport.width, viewport.height]),
		lines: kept,
		outline: outline.filter((entry) => entry.title),
	};
}

/** Wraps the text layer as a one-file EPUB, like TXT uploads, so the EPUB cleaner runs unchanged (B12.4). */
export function pdfEpub(source: PdfSource, fileName: string): Uint8Array {
	return blocksEpub(pdfBlocks(source), source.title || fileName, source.author);
}

/** Most common font size, weighted by text length. */
function bodySize(lines: PdfLine[]): number {
	const weights = new Map<number, number>();
	for (const line of lines) weights.set(line.size, (weights.get(line.size) ?? 0) + line.text.length);
	return [...weights].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

/** Lines without running headers, footers and page numbers. */
function bodyLines(source: PdfSource): PdfLine[] {
	const size = bodySize(source.lines);
	const pages = new Map<number, PdfLine[]>();
	for (const line of source.lines) pages.set(line.page, [...pages.get(line.page) ?? [], line]);
	// Page numbers inside running headers differ on every page.
	const key = (line: PdfLine) => line.text.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
	const edges = [...pages.values()].map((lines) => lines.toSorted((a, b) => a.baseline - b.baseline));
	const keyPages = new Map<string, Set<number>>();
	for (const lines of edges) {
		for (const line of new Set([...lines.slice(0, edgeLines), ...lines.slice(-edgeLines)])) keyPages.set(key(line), (keyPages.get(key(line)) ?? new Set()).add(line.page));
	}
	// Chapter titles repeat as "Chapter #" too, but in a larger font.
	const running = (line: PdfLine) => pageNumber.test(line.text) || (line.size <= size * (1 + sizeChange) && keyPages.get(key(line))!.size >= repeatedPages);
	const dropped = new Set<PdfLine>();
	for (const lines of edges) {
		for (let i = 0; i < Math.min(edgeLines, lines.length) && running(lines[i]!); i++) dropped.add(lines[i]!);
		for (let i = lines.length - 1; i >= Math.max(0, lines.length - edgeLines) && running(lines[i]!); i--) dropped.add(lines[i]!);
	}
	return source.lines.filter((line) => !dropped.has(line));
}

/** Letters and digits only, for matching outline titles to the lines that print them. */
function letters(text: string): string {
	return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/** Lines of one paragraph as one string; a word hyphenated at a line end joins again. */
function joinLines(lines: PdfLine[]): string {
	let text = '';
	for (const line of lines) {
		const part = line.text.replace(/\s+/g, ' ').trim();
		if (/\p{L}[-­]$/u.test(text) && /^\p{Ll}/u.test(part)) text = text.slice(0, -1) + part;
		else text += (text ? ' ' : '') + part;
	}
	return text;
}

function pdfBlocks(source: PdfSource): Block[] {
	const lines = bodyLines(source);
	const size = bodySize(lines);
	const gaps = lines.slice(1).flatMap((line, i) => {
		const previous = lines[i]!;
		return line.page === previous.page && line.baseline > previous.baseline && line.size === previous.size ? [line.baseline - previous.baseline] : [];
	}).sort((a, b) => a - b);
	const leading = gaps[Math.floor(gaps.length / 2)] ?? size * 1.2;
	const margins = new Map<number, { left: number; right: number }>();
	for (const line of lines) {
		const margin = margins.get(line.page) ?? { left: Infinity, right: -Infinity };
		margins.set(line.page, { left: Math.min(margin.left, line.left), right: Math.max(margin.right, line.right) });
	}
	const breaks = (previous: PdfLine, line: PdfLine): boolean => {
		if (Math.abs(line.size - previous.size) > previous.size * sizeChange) return true;
		if (line.page === previous.page) {
			if (line.baseline - previous.baseline > leading * paragraphGap) return true;
			if (line.left > previous.left + line.size * indent) return true;
		}
		else if (line.left > margins.get(line.page)!.left + line.size * indent) return true;
		// A short line that ends a sentence is the last line of its paragraph.
		return previous.right < margins.get(previous.page)!.right - previous.size * shortLine && /[.!?:…"”’)]$/.test(previous.text.trim());
	};
	// Outline entries mark chapter starts; without an outline, larger fonts mark headings.
	const titles = new Map<number, string>();
	for (const entry of source.outline) {
		const index = lines.findIndex((line) => line.page > entry.page || (line.page === entry.page && (entry.top === undefined || line.baseline >= entry.top)));
		if (index >= 0 && !titles.has(index)) titles.set(index, entry.title);
	}
	const headingSizes = titles.size ? [] : [...new Set(lines.map((line) => line.size).filter((lineSize) => lineSize >= size * headingScale))].sort((a, b) => b - a);
	const blocks: Block[] = [];
	let paragraph: PdfLine[] = [];
	const flush = () => {
		if (!paragraph.length) return;
		const text = joinLines(paragraph);
		const level = text.length < maxHeadingChars ? headingSizes.indexOf(Math.min(...paragraph.map((line) => line.size))) : -1;
		blocks.push({ tag: level < 0 ? 'p' : `h${Math.min(level + 1, 6)}`, html: escape(text) });
		paragraph = [];
	};
	for (let i = 0; i < lines.length;) {
		const title = titles.get(i);
		if (title !== undefined) {
			flush();
			blocks.push({ tag: 'h2', html: escape(title) });
			// Lines that spell the outline title are the printed heading.
			const target = letters(title);
			let spelled = '';
			const start = i;
			while (i < lines.length && (i === start || !titles.has(i)) && letters(lines[i]!.text) && target.startsWith(spelled + letters(lines[i]!.text))) spelled += letters(lines[i++]!.text);
			if (i === start) {
				paragraph.push(lines[i]!);
				i++;
			}
			continue;
		}
		if (paragraph.length && breaks(paragraph.at(-1)!, lines[i]!)) flush();
		paragraph.push(lines[i]!);
		i++;
	}
	flush();
	return blocks;
}

/** Index of the next non-space char at or after `from`, or the text length. */
function nextChar(text: string, from: number): number {
	while (from < text.length && /\s/.test(text[from]!)) from++;
	return from;
}

/** Aligns the cleaned text with the glyphs of the page, so every typed char finds its box (B12.5). */
export function pdfPageMap(text: string, textHash: string, source: PdfSource): PdfPageMap {
	const lines = bodyLines(source);
	// Whitespace differs between the page and the cleaned text, so only other glyphs take part.
	const glyphs: { glyph: Glyph; line: number }[] = [];
	lines.forEach((line, index) => {
		for (const glyph of line.glyphs) if (!/\s/.test(glyph.char)) glyphs.push({ glyph, line: index });
	});
	const stream = glyphs.map((entry) => entry.glyph.char).join('');
	const glyphOf = new Int32Array(text.length).fill(-1);
	let next = 0;
	for (let i = nextChar(text, 0); i < text.length && next < stream.length; i = nextChar(text, i + 1)) {
		const char = text[i]!;
		if (stream[next] === char) glyphOf[i] = next++;
		// An extra glyph, such as the hyphen of a word the text joined again.
		else if (stream[next + 1] === char) {
			glyphOf[i] = next + 1;
			next += 2;
		}
		// A char the cleaner replaced: the glyph after it matches again.
		else if (stream[next + 1] !== undefined && stream[next + 1] === text[nextChar(text, i + 1)]) glyphOf[i] = next++;
		else {
			// Text the page does not print, or page text the cleaner dropped: find where both agree again.
			let needle = '';
			for (let j = i; j < text.length && needle.length < resyncChars; j = nextChar(text, j + 1)) needle += text[j];
			const found = needle.length === resyncChars ? stream.slice(next, next + resyncWindow).indexOf(needle) : -1;
			if (found >= 0) {
				next += found;
				glyphOf[i] = next++;
			}
		}
	}
	const lineStarts: number[] = [];
	const linePages: number[] = [];
	const lineBoxes: number[] = [];
	const charBoxes = new Uint16Array(text.length * 2);
	const fraction = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * boxScale);
	let current = -1;
	for (let i = 0; i < text.length; i++) {
		const entry = glyphs[glyphOf[i]!];
		if (!entry) continue;
		const line = lines[entry.line]!;
		const [width, height] = source.pageSizes[line.page]!;
		if (entry.line !== current) {
			current = entry.line;
			lineStarts.push(i);
			linePages.push(line.page);
			lineBoxes.push(fraction((line.baseline - line.size * ascent) / height), fraction((line.baseline + line.size * descent) / height));
		}
		charBoxes[2 * i] = fraction(entry.glyph.left / width);
		charBoxes[2 * i + 1] = fraction(entry.glyph.right / width);
	}
	return { textHash, lineStarts: new Uint32Array(lineStarts), linePages: new Uint16Array(linePages), lineBoxes: new Uint16Array(lineBoxes), charBoxes };
}
