import { strFromU8, unzipSync } from 'fflate';

export interface CleanBook {
	title: string;
	author: string;
	language: string;
	text: string;
	/** SHA-256 hex of `text` (UTF-8); identifies the exact typed text for progress. */
	textHash: string;
	chapters: { title: string; start: number; end: number }[];
	splits: number[];
	/** `verse` spans one stanza; its lines are the "\n"-separated paragraphs inside it. */
	marks: { start: number; end: number; type: 'italic' | 'bold' | 'verse' }[];
}

export interface CleanOptions {
	/** CSS selectors of book-specific content to drop, kept in `overrides/<book>.json`. */
	skip?: string[];
}

// shortcut: sizes come from the zip directory, which a crafted file can fake; inflate in chunks with a running limit if uploads hit memory problems.
const maxUnpackedSize = 128 * 1024 * 1024;
const binaryFile = /\.(?:jpe?g|png|gif|webp|svg|bmp|tiff?|ico|ttf|otf|woff2?|eot|mp3|mp4|m4a|ogg|oga|wav|webm|pdf)$/i;
const fontObfuscation = new Set(['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC']);
// A bare numeral ("XII", "3.") or numeral with a title after a period ("I. The Start"); "I Sing" stays a plain heading.
const numeral = String.raw`(?:(?=[ivxlcdm])m{0,3}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})|\d+)`;
const chapterHeading = new RegExp(String.raw`^(?:(?:chapter|book|part|volume)(?:\s+\S|[ivxlcdm\d]+\b)|(?:prologue|epilogue|preface|foreword|introduction|afterword|appendix)\b|${numeral}(?:\.?$|\.\s))`, 'i');
const gluedHeading = /^(chapter|book|part|volume)(?=[ivxlcdm\d]+\.?$)/i;
const contentsHeading = /^(?:(?:table of )?contents|list of illustrations|footnotes|transcriber[’']?s notes?)\.?$/i;
// `l` and `lg` are TEI line and line group classes used by older Gutenberg books.
const verseClass = /(?:^|\s)(?:poem\S*|poetry\S*|stanza|lg|l)(?=\s|$)/i;
// Notes and publisher pages (Standard Ebooks marks them), never typed.
const skippedTypes = ['footnote', 'endnote', 'footnotes', 'endnotes', 'rearnotes', 'titlepage', 'halftitlepage', 'imprint', 'colophon', 'copyright-page', 'toc', 'loi', 'landmarks'];
const verseTypes = ['z3998:poem', 'z3998:verse', 'z3998:song', 'z3998:hymn', 'z3998:stanza'];
const xmlEntity =/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)[a-z][a-z\d]*;/i;

// Paths in EPUB manifests are relative to the package document.
function resolve(base: string, href: string): string {
	return decodeURIComponent(new URL(href, `https://epub.invalid/${base}`).pathname.slice(1));
}

function epubType(element: Element, type: string): boolean {
	const namespace = 'http://www.idpf.org/2007/ops';
	let value = typeof element.lookupNamespaceURI === 'function' ? element.getAttributeNS(namespace, 'type') ?? '' : '';
	// HTML parsers and linkedom keep prefixed attributes as plain names.
	if (!value) {
		for (const attribute of Array.from(element.attributes)) {
			const match = /^([^:]+):type$/.exec(attribute.name);
			if (!match) continue;
			let ancestor: Element | null = element;
			while (ancestor && !ancestor.hasAttribute(`xmlns:${match[1]}`)) ancestor = ancestor.parentElement;
			if (ancestor?.getAttribute(`xmlns:${match[1]}`) === namespace || (!ancestor && match[1] === 'epub')) value = attribute.value;
		}
	}
	return value.split(/\s+/).includes(type);
}

function isVerse(element: Element): boolean {
	return verseClass.test(element.getAttribute('class') ?? '') || verseTypes.some((type) => epubType(element, type));
}

/** `breaks` are offsets of lines that follow a blank line (`<br><br>`), i.e. stanza starts. */
function blockText(node: Element): { text: string; marks: CleanBook['marks']; breaks: number[] } {
	let text = '';
	const marks: CleanBook['marks'] = [];
	const breaks: number[] = [];
	const lineBreak = () => {
		const blank = text.endsWith('\n');
		text = text.trimEnd();
		if (text) text += '\n';
		if (text && blank && breaks.at(-1) !== text.length) breaks.push(text.length);
	};
	// `<pre>` newlines are source line breaks and stay typed; the cleaner never guesses wrapped lines (user, 2026-12-09).
	const pre = node.localName === 'pre';
	const visit = (child: Node, styles: ('italic' | 'bold')[]) => {
		if (child.nodeType === 3) {
			const value = (child.textContent ?? '').normalize('NFC').replace(/[­​-‍﻿]/g, '')
				.replace(/[ﬀ-ﬆ]/g, (ligature) => ligature.normalize('NFKC')).replace(/(?<!-)--(?!-)/g, '—');
			for (const char of value) {
				const start = text.length;
				if (pre && char === '\n') {
					lineBreak();
					continue;
				}
				if (/\s/u.test(char)) {
					if (text && !/[ \n]$/.test(text)) text += ' ';
				}
				else text += char;
				if (text.length === start) continue;
				for (const type of styles) {
					const previous = marks.findLast((mark) => mark.type === type);
					if (previous && previous.end === start) previous.end = text.length;
					else marks.push({ start, end: text.length, type });
				}
			}
			return;
		}
		if (child.nodeType !== 1) return;
		const element = child as Element;
		const tag = element.localName.toLowerCase();
		if (tag === 'br' && /^(?:p|div|pre)$/i.test(node.localName)) {
			lineBreak();
			return;
		}
		const type = tag === 'i' || tag === 'em' ? 'italic' : tag === 'b' || tag === 'strong' ? 'bold' : null;
		for (const nested of Array.from(child.childNodes)) visit(nested, type && !styles.includes(type) ? [...styles, type] : styles);
	};
	visit(node, []);
	text = text.trimEnd();
	return { text, marks: marks.filter((mark) => mark.start < text.length).map((mark) => ({ ...mark, end: Math.min(mark.end, text.length) })), breaks: breaks.filter((at) => at < text.length) };
}

const maxChapter = 60_000;

/** B5.4: a chapter over `maxChapter` chars becomes near-equal parts cut at a scene break near the ideal point, else at a paragraph end. */
function splitLongChapters(book: Omit<CleanBook, 'textHash'>): void {
	const chapters: CleanBook['chapters'] = [];
	const cuts = new Set<number>();
	// A cut is a paragraph-ending "\n" that no mark spans, so stanzas and italics stay in one chapter.
	const free = (pos: number) => !book.marks.some((mark) => mark.start <= pos && mark.end > pos);
	for (const chapter of book.chapters) {
		const length = chapter.end - chapter.start;
		const parts = Math.ceil(length / maxChapter);
		const pieces: [number, number][] = [];
		let start = chapter.start;
		if (parts > 1) {
			const scenes = book.splits.filter((pos) => pos > chapter.start && pos < chapter.end && free(pos));
			const lines: number[] = [];
			for (let pos = book.text.indexOf('\n', chapter.start); pos >= 0 && pos < chapter.end; pos = book.text.indexOf('\n', pos + 1)) if (free(pos)) lines.push(pos);
			for (let k = 1; k < parts; k++) {
				const target = chapter.start + (k * length) / parts;
				const nearest = (list: number[]) => list.filter((pos) => pos > start).reduce<number | undefined>((best, pos) => (best === undefined || Math.abs(pos - target) < Math.abs(best - target) ? pos : best), undefined);
				const scene = nearest(scenes);
				const cut = scene !== undefined && Math.abs(scene - target) <= length / parts / 4 ? scene : nearest(lines);
				if (cut === undefined) break;
				pieces.push([start, cut]);
				cuts.add(cut);
				start = cut + 1;
			}
		}
		pieces.push([start, chapter.end]);
		chapters.push(...pieces.map(([from, to], i) => ({ title: pieces.length > 1 ? `${chapter.title} (${i + 1}/${pieces.length})` : chapter.title, start: from, end: to })));
	}
	book.chapters = chapters;
	book.splits = book.splits.filter((pos) => !cuts.has(pos));
}

export async function sha256(text: string): Promise<string> {
	const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
	return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function cleanEpub(bytes: Uint8Array, parser: DOMParser, options: CleanOptions = {}): Promise<CleanBook> {
	let unpacked = 0;
	const files = unzipSync(bytes, {
		filter: (file) => {
			if (binaryFile.test(file.name)) return false;
			unpacked += file.originalSize;
			if (unpacked > maxUnpackedSize) throw new Error('EPUB text is too large');
			return true;
		},
	});
	const read = (path: string): string => {
		const file = files[path];
		if (!file) throw new Error(`Missing EPUB file: ${path}`);
		return strFromU8(file);
	};
	const xml = (path: string): Document => {
		const doc = parser.parseFromString(read(path), 'application/xml');
		if (doc.querySelector('parsererror')) throw new Error(`Invalid EPUB XML: ${path}`);
		return doc;
	};
	// Many EPUB 2 files use HTML entities such as &nbsp;, which XML parsers reject or keep as text.
	const content = (path: string): Document => {
		const source = read(path);
		if (!xmlEntity.test(source)) {
			const doc = parser.parseFromString(source, 'application/xml');
			if (!doc.querySelector('parsererror')) return doc;
		}
		return parser.parseFromString(source, 'text/html');
	};
	if (files['META-INF/encryption.xml']) {
		const algorithms = Array.from(xml('META-INF/encryption.xml').querySelectorAll('*'))
			.filter((element) => element.localName.split(':').at(-1) === 'EncryptionMethod').map((element) => element.getAttribute('Algorithm') ?? '');
		if (algorithms.some((algorithm) => !fontObfuscation.has(algorithm))) throw new Error('DRM-protected EPUB is not supported');
	}
	const packagePath = xml('META-INF/container.xml').querySelector('rootfile')?.getAttribute('full-path');
	if (!packagePath) throw new Error('Missing EPUB package');
	const opf = xml(packagePath);
	const metadata = (name: string): string => Array.from(opf.querySelectorAll('*'))
		.find((element) => element.localName.split(':').at(-1) === name)?.textContent?.trim() ?? '';
	const manifest = new Map(Array.from(opf.querySelectorAll('manifest > item')).map((item) => [item.getAttribute('id'), item.getAttribute('href')]));
	const spine = Array.from(opf.querySelectorAll('spine > itemref')).filter((item) => item.getAttribute('linear') !== 'no').map((item) => {
		const href = manifest.get(item.getAttribute('idref'));
		if (!href) throw new Error('Missing spine item');
		return resolve(packagePath, href);
	});
	if (!spine.length) throw new Error('Empty EPUB spine');
	const docs = spine.map(content);
	// Gutenberg HTML marks note bodies with class `footnote`; links to ids inside them are note references.
	const noteIds = new Set(docs.flatMap((doc) => Array.from(doc.querySelectorAll('.footnote[id], .footnote [id]')).map((element) => element.id)));
	const skip = options.skip?.join(', ');
	const toc = tocEntries();

	// Top-level table of contents entries (EPUB 3 nav, else EPUB 2 NCX) mapped to spine documents and target ids.
	function tocEntries(): { doc: number; id: string; title: string }[] {
		const items = Array.from(opf.querySelectorAll('manifest > item'));
		const navHref = items.find((item) => /(?:^|\s)nav(?:\s|$)/.test(item.getAttribute('properties') ?? ''))?.getAttribute('href');
		const ncxHref = items.find((item) => item.getAttribute('media-type') === 'application/x-dtbncx+xml')?.getAttribute('href');
		let links: [string, string][] = [];
		let tocPath = '';
		// The table of contents is optional; a broken one falls back to heading detection.
		try {
			if (navHref) {
				tocPath = resolve(packagePath!, navHref);
				const navs = Array.from(content(tocPath).querySelectorAll('nav'));
				const list = Array.from((navs.find((nav) => epubType(nav, 'toc')) ?? navs[0])?.children ?? []).find((child) => child.localName === 'ol');
				links = Array.from(list?.children ?? []).flatMap((item) => {
					const link = item.querySelector('a');
					return link ? [[link.getAttribute('href') ?? '', link.textContent ?? ''] as [string, string]] : [];
				});
			}
			else if (ncxHref) {
				tocPath = resolve(packagePath!, ncxHref);
				const map = Array.from(xml(tocPath).querySelectorAll('*')).find((element) => element.localName === 'navMap');
				links = Array.from(map?.children ?? []).filter((child) => child.localName === 'navPoint').map((point) => [
					Array.from(point.children).find((child) => child.localName === 'content')?.getAttribute('src') ?? '',
					point.querySelector('text')?.textContent ?? '',
				]);
			}
		}
		catch {
			return [];
		}
		return links.flatMap(([href, title]) => {
			const [file = '', id = ''] = href.split('#');
			const doc = spine.indexOf(file ? resolve(tocPath, file) : tocPath);
			return doc < 0 ? [] : [{ doc, id: decodeURIComponent(id), title: title.replace(/\s+/g, ' ').trim() }];
		});
	}

	// `toc` starts chapters at table of contents targets, `headings` at chapter-like headings, `files` at each spine file.
	const collect = (mode: 'toc' | 'headings' | 'files'): Omit<CleanBook, 'textHash'> => {
		const byFile = mode === 'files';
		const book = { title: metadata('title'), author: metadata('creator'), language: metadata('language'), text: '', chapters: [] as CleanBook['chapters'], splits: [] as number[], marks: [] as CleanBook['marks'] };
		let active = false;
		let prose = false;
		let chapterStart = -1;
		// The verse mark of the last appended block, extended while lines of the same stanza follow.
		let stanza: { group: Element; mark: CleanBook['marks'][number] } | null = null;
		// Title of the table of contents entry whose first text block is still to come.
		let pending: string | null = null;
		const startChapter = (title: string) => {
			stanza = null;
			const current = book.chapters.at(-1);
			// B5.4: a short table of contents chapter (title page, part title) merges into the chapter that follows it.
			if (mode === 'toc' && current && book.text.length - current.start < 500) {
				current.title += `, ${title}`;
				prose = false;
				return;
			}
			if (book.chapters.length) book.chapters[book.chapters.length - 1]!.end = book.text.length;
			if (book.text) book.text += '\n';
			chapterStart = book.text.length;
			book.chapters.push({ title, start: chapterStart, end: 0 });
			prose = false;
		};
		const append = (value: string, marks: CleanBook['marks'], separator: string) => {
			const start = book.text.length + separator.length;
			book.text += `${separator}${value}`;
			for (const mark of marks) book.marks.push({ ...mark, start: start + mark.start, end: start + mark.end });
		};
		documents: for (const [docIndex, doc] of docs.entries()) {
			if (byFile) {
				active = true;
				chapterStart = -1;
			}
			// Document order by index: linkedom's compareDocumentPosition reverses sibling order.
			const order = new Map(Array.from(doc.querySelectorAll('*')).map((element, i) => [element, i]));
			const targets = mode === 'toc' ? toc.filter((entry) => entry.doc === docIndex).flatMap((entry) => {
				const element = entry.id ? Array.from(doc.querySelectorAll('[id]')).find((candidate) => candidate.id === entry.id) : null;
				return element === undefined ? [] : [{ element, title: entry.title }];
			}) : [];
			for (const node of Array.from(doc.querySelectorAll('p, h1, h2, h3, h4, h5, h6, hr, div, pre'))) {
				// Only leaf divs hold paragraph text; wrapper divs are visited through their children.
				if (node.localName === 'div' && node.querySelector('p, div, h1, h2, h3, h4, h5, h6, hr, blockquote, ul, ol, table, pre')) continue;
				// A target starts its chapter at the first text block that is, holds, or follows it.
				while (targets[0] && (!targets[0].element || node.contains(targets[0].element) || order.get(targets[0].element)! <= order.get(node)!)) {
					pending = targets.shift()!.title;
					active = true;
				}
				if (node.closest('.pg-boilerplate, .caption, .figcenter, .x-ebookmaker-pageno, .toc, .footnote, nav, aside')) continue;
				if (skip && node.closest(skip)) continue;
				let ancestor: Element | null = node;
				while (ancestor && !skippedTypes.some((type) => epubType(ancestor!, type))) ancestor = ancestor.parentElement;
				if (ancestor) continue;
				for (const unwanted of Array.from(node.querySelectorAll('.caption, .x-ebookmaker-pageno, img, a'))) {
					const target = decodeURIComponent(unwanted.getAttribute('href')?.split('#')[1] ?? '');
					if (unwanted.localName !== 'a' || epubType(unwanted, 'noteref') || noteIds.has(target)) unwanted.remove();
				}
				if (skip) for (const unwanted of Array.from(node.querySelectorAll(skip))) unwanted.remove();
				const { text: raw, marks, breaks } = blockText(node);
				let value = raw;
				const heading = /^h[1-6]$/i.test(node.localName);
				const glued = heading ? gluedHeading.exec(value) : null;
				if (glued) {
					const at = glued[1]!.length;
					value = `${value.slice(0, at)} ${value.slice(at)}`;
					for (const mark of marks) {
						if (mark.start >= at) mark.start++;
						if (mark.end > at) mark.end++;
					}
				}
				if (/^\*{3}\s*START OF (?:THE|THIS) PROJECT GUTENBERG/i.test(value)) {
					Object.assign(book, { text: '', chapters: [], splits: [], marks: [] });
					active = byFile;
					chapterStart = -1;
					continue;
				}
				if (/^\*{3}\s*END OF (?:THE|THIS) PROJECT GUTENBERG/i.test(value)) break documents;
				if (heading && mode === 'headings' && chapterHeading.test(value)) {
					const current = book.chapters.at(-1);
					// A heading-only chapter (a part title) merges into the chapter that follows it.
					if (current && !prose) {
						current.title += `, ${value}`;
						append(value, marks, '\n');
					}
					else {
						startChapter(value);
						append(value, marks, '');
					}
					active = true;
					continue;
				}
				// Gutenberg titles some of these sections with a bold div, not a heading.
				if (contentsHeading.test(value)) {
					active = false;
					continue;
				}
				if (!active) continue;
				if (node.localName === 'hr' || /^\s*\*(?:\s*\*){2,}\s*$/.test(value)) {
					if (prose && book.splits.at(-1) !== book.text.length) book.splits.push(book.text.length);
					stanza = null;
					continue;
				}
				if (!value) continue;
				if (byFile && chapterStart < 0) startChapter(heading ? value : `Section ${book.chapters.length + 1}`);
				if (pending !== null) {
					startChapter(heading ? value : pending || `Section ${book.chapters.length + 1}`);
					pending = null;
				}
				if (!book.chapters.length) continue;
				const continuation = book.text.length > chapterStart && node.classList.contains('nind') && node.previousElementSibling?.classList.contains('figcenter')
					&& book.splits.at(-1) !== book.text.length && /[\p{L}\p{N},—-]$/u.test(book.text) && /^\p{Ll}/u.test(value);
				append(value, marks, book.text.length === chapterStart ? '' : continuation ? ' ' : '\n');
				if (!heading) prose = true;
				let verseAncestor: Element | null = node;
				while (verseAncestor && !isVerse(verseAncestor)) verseAncestor = verseAncestor.parentElement;
				// Verse comes only from explicit source markup, never from guessing line shapes (user, 2026-12-09).
				// `<pre>` is verse only when centered.
				// shortcut: no CSS check, because no corpus `<pre>` is centered; add one when a centered `<pre>` appears.
				if (heading || continuation || node.localName === 'pre' || !verseAncestor) {
					stanza = null;
					continue;
				}
				// Line-per-div books group lines by their parent; `<br>` blocks are one stanza each.
				const group = node.closest('.stanza, .lg') ?? (node.querySelector('br') ? node : node.parentElement ?? node);
				const start = book.text.length - value.length;
				[0, ...breaks].forEach((at, i) => {
					const end = start + (i < breaks.length ? breaks[i]! - 1 : value.length);
					if (i === 0 && stanza?.group === group && stanza.mark.end === start - 1) stanza.mark.end = end;
					else {
						stanza = { group, mark: { start: start + at, end, type: 'verse' } };
						book.marks.push(stanza.mark);
					}
				});
			}
		}
		if (book.chapters.length) book.chapters[book.chapters.length - 1]!.end = book.text.length;
		return book;
	};
	let book = collect(toc.length > 1 ? 'toc' : 'headings');
	if (!book.chapters.length) book = collect('headings');
	if (!book.chapters.length) book = collect('files');
	if (!book.chapters.length) throw new Error('No readable text found');
	splitLongChapters(book);
	return { ...book, textHash: await sha256(book.text) };
}
