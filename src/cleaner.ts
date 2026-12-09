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
const bareNumeral = new RegExp(String.raw`^${numeral}\.?$`, 'i');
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

async function sha256(text: string): Promise<string> {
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

	// byFile: fallback for books without chapter headings; each spine file becomes a chapter.
	const collect = (byFile: boolean): Omit<CleanBook, 'textHash'> => {
		const book = { title: metadata('title'), author: metadata('creator'), language: metadata('language'), text: '', chapters: [] as CleanBook['chapters'], splits: [] as number[], marks: [] as CleanBook['marks'] };
		let active = false;
		let prose = false;
		let chapterStart = -1;
		// The last titled chapter heading; deeper bare numerals ("II.") are its sections and carry its title.
		let parent: { level: number; title: string } | null = null;
		// The verse mark of the last appended block, extended while lines of the same stanza follow.
		let stanza: { group: Element; mark: CleanBook['marks'][number] } | null = null;
		const startChapter = (title: string) => {
			stanza = null;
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
		documents: for (const doc of docs) {
			if (byFile) {
				active = true;
				chapterStart = -1;
			}
			for (const node of Array.from(doc.querySelectorAll('p, h1, h2, h3, h4, h5, h6, hr, div, pre'))) {
				if (node.closest('.pg-boilerplate, .caption, .figcenter, .x-ebookmaker-pageno, .toc, .footnote, nav, aside')) continue;
				if (skip && node.closest(skip)) continue;
				// Only leaf divs hold paragraph text; wrapper divs are visited through their children.
				if (node.localName === 'div' && node.querySelector('p, div, h1, h2, h3, h4, h5, h6, hr, blockquote, ul, ol, table, pre')) continue;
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
				if (heading && !byFile && chapterHeading.test(value)) {
					const current = book.chapters.at(-1);
					const level = Number(node.localName[1]);
					const section = bareNumeral.test(value) && parent !== null && level > parent.level;
					// A heading-only chapter (a part title) merges into the chapter that follows it.
					if (current && !prose) {
						current.title += `, ${value}`;
						append(value, marks, '\n');
					}
					else {
						startChapter(section ? `${parent!.title}, ${value}` : value);
						append(value, marks, '');
					}
					if (!section) parent = bareNumeral.test(value) ? null : { level, title: value };
					active = true;
					continue;
				}
				// Gutenberg titles some of these sections with a bold div, not a heading.
				if (contentsHeading.test(value)) {
					active = false;
					continue;
				}
				if (!active) continue;
				if (node.localName === 'hr' || /^\s*([*.])(?:\s*\1){2,}\s*$/.test(value)) {
					if (prose && book.splits.at(-1) !== book.text.length) book.splits.push(book.text.length);
					stanza = null;
					continue;
				}
				if (!value) continue;
				if (byFile && chapterStart < 0) startChapter(heading ? value : `Section ${book.chapters.length + 1}`);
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
	let book = collect(false);
	const byFile = collect(true);
	// Headings that skip much text (numbered poem sections, unlabelled chapters before the first heading) lose to per-file chapters.
	// The 5000-char floor keeps heading mode when only a title page or imprint is skipped.
	if (!book.chapters.length || byFile.text.length - book.text.length > Math.max(5000, byFile.text.length * 0.1)) book = byFile;
	if (!book.chapters.length) throw new Error('No readable text found');
	return { ...book, textHash: await sha256(book.text) };
}
