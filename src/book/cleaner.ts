import { strFromU8, unzipSync } from 'fflate';
import { articleHeader, escape, maxChapter, sectionHtml } from './html.ts';

export { sha256, type CleanBook } from './html.ts';

export interface CleanOptions {
	/** CSS selectors of book-specific content to drop, kept in `overrides/<book>.json`. */
	skip?: string[];
	/** Forces how the book splits into chapters, when automatic detection picks wrong: top-level contents, nested contents, chapter headings or spine files. */
	chapters?: ChapterMode;
}

export const chapterModes = ['toc', 'nested', 'headings', 'files'] as const;
export type ChapterMode = typeof chapterModes[number];

// shortcut: sizes come from the zip directory, which a crafted file can fake; inflate in chunks with a running limit if uploads hit memory problems.
const maxUnpackedSize = 128 * 1024 * 1024;
const binaryFile = /\.(?:jpe?g|png|gif|webp|svg|bmp|tiff?|ico|ttf|otf|woff2?|eot|mp3|mp4|m4a|ogg|oga|wav|webm|pdf)$/i;
const fontObfuscation = new Set(['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC']);
// A bare numeral ("XII", "3.") or numeral with a title after a period ("I. The Start"); "I Sing" stays a plain heading.
const numeral = String.raw`(?:(?=[ivxlcdm])m{0,3}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})|\d+)`;
export const chapterHeading = new RegExp(String.raw`^(?:(?:chapter|book|part|volume)(?:\s+\S|[ivxlcdm\d]+\b)|(?:prologue|epilogue|preface|foreword|introduction|afterword|appendix)\b|${numeral}(?:\.?$|\.\s))`, 'i');
const gluedHeading = /^(chapter|book|part|volume)(?=[ivxlcdm\d]+\.?$)/i;
const contentsHeading = /^(?:(?:table of )?contents|list of illustrations|footnotes|transcriber[’']?s notes?)\.?$/i;
// `l` and `lg` are TEI line and line group classes used by older Gutenberg books.
const verseClass = /(?:^|\s)(?:poem\S*|poetry\S*|stanza|lg|l)(?=\s|$)/i;
// Notes and publisher pages (Standard Ebooks marks them), never typed.
const skippedTypes = ['footnote', 'endnote', 'footnotes', 'endnotes', 'rearnotes', 'titlepage', 'halftitlepage', 'imprint', 'colophon', 'copyright-page', 'toc', 'loi', 'landmarks', 'pagebreak'];
const noteTypes = ['footnote', 'endnote', 'rearnote'];
// Removed inside a text block: page numbers, note references and inline note bodies.
const inlineSkippedTypes = ['pagebreak', 'noteref', ...noteTypes];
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

// EPUB 3 `epub:type`, or its DPUB-ARIA role (`doc-footnote` for `footnote`).
function typed(element: Element, types: string[]): boolean {
	const roles = (element.getAttribute('role') ?? '').split(/\s+/);
	return types.some((type) => roles.includes(`doc-${type}`) || epubType(element, type));
}

function typedAncestor(element: Element | null, types: string[]): boolean {
	for (; element; element = element.parentElement) if (typed(element, types)) return true;
	return false;
}

/** A list item that is only one link inside the book is a contents entry, not book text. */
function isContentsEntry(item: Element): boolean {
	const links = Array.from(item.querySelectorAll('a[href]'));
	return links.length === 1 && !/^[a-z][a-z0-9+.-]*:/i.test(links[0]!.getAttribute('href')!) && links[0]!.textContent!.trim() === item.textContent!.trim();
}

function isVerse(element: Element): boolean {
	return verseClass.test(element.getAttribute('class') ?? '') || verseTypes.some((type) => epubType(element, type));
}

interface Block {
	doc: number;
	node: Element;
	tag: string;
	text: string;
	html: string;
	scene?: boolean;
	verse?: 'verse' | 'verse stanza-end';
	blankBefore: boolean;
}

interface Chapter {
	title: string;
	metadataTitle: boolean;
	blocks: Block[];
}

function readBlocks(node: Element, doc: number): Block[] {
	const blocks: Block[] = [];
	const heading = /^h[1-6]$/.test(node.localName);
	const tag = heading ? node.localName : node.closest('blockquote') ? 'blockquote' : 'p';
	const runs: { text: string; styles: string[] }[] = [];
	let blankBefore = false;
	const lineBreak = () => {
		if (runs.length) runs.at(-1)!.text = runs.at(-1)!.text.trimEnd();
		if (!runs.length) {
			blankBefore = true;
			return;
		}
		const glued = heading && gluedHeading.exec(runs.map(run => run.text).join(''));
		let prefix = glued ? glued[1]!.length : 0;
		let html = '';
		let text = '';
		let open: string[] = [];
		const setStyles = (styles: string[]) => {
			let shared = 0;
			while (shared < open.length && open[shared] === styles[shared]) shared++;
			for (let i = open.length - 1; i >= shared; i--) html += `</${open[i]}>`;
			for (let i = shared; i < styles.length; i++) html += `<${styles[i]}>`;
			open = styles;
		};
		for (const run of runs) {
			if (!run.text) continue;
			setStyles(run.styles);
			if (prefix && prefix < run.text.length) {
				run.text = run.text.slice(0, prefix) + ' ' + run.text.slice(prefix);
				prefix = 0;
			}
			html += escape(run.text);
			text += run.text;
			if (prefix) {
				prefix -= run.text.length;
				if (!prefix) { setStyles([]); html += ' '; text += ' '; }
			}
		}
		setStyles([]);
		blocks.push({ doc, node, tag, text, html, blankBefore });
		blankBefore = false;
		runs.length = 0;
	};
	// `<pre>` newlines are source line breaks and stay typed; the cleaner never guesses wrapped lines (user, 2026-12-09).
	const pre = node.localName === 'pre';
	const visit = (child: Node, styles: string[]) => {
		if (child.nodeType === 3) {
			let value = (child.textContent ?? '').normalize('NFC').replace(/[­​-‍﻿]/g, '')
				.replace(/[ﬀ-ﬆ]/g, (ligature) => ligature.normalize('NFKC')).replace(/(?<!-)--(?!-)/g, '—');
			// A line-break hyphen from a scanned page ("arm- chair") keeps its hyphen; "fore- and main-sails" keeps its space.
			if (!pre) value = value.replace(/(?<=\p{L})-\s+(?!(?:and|or|nor)\b)(?=\p{Ll})/gu, '-');
			for (const chunk of pre ? value.split(/(\n)/) : [value]) {
				if (pre && chunk === '\n') { lineBreak(); continue; }
				let text = chunk.replace(/\s+/gu, ' ');
				const previous = runs.at(-1);
				if (!previous || previous.text.endsWith(' ')) text = text.trimStart();
				if (!text) continue;
				runs.push({ text, styles });
			}
			return;
		}
		if (child.nodeType !== 1) return;
		const element = child as Element;
		const tag = element.localName.toLowerCase();
		if (tag === 'br' && /^(?:p|div|pre|li|dd|dt|blockquote)$/i.test(node.localName)) {
			lineBreak();
			return;
		}
		// Tags a browser shows in italics or bold by default.
		const type = /^(?:i|em|cite|dfn|var)$/.test(tag) ? 'em' : tag === 'b' || tag === 'strong' ? 'strong' : null;
		for (const nested of Array.from(child.childNodes)) visit(nested, type && !styles.includes(type) ? [...styles, type] : styles);
	};
	visit(node, []);
	lineBreak();
	return blocks;
}

function blockHtml(block: Block): string {
	const tag = block.verse ? 'p' : block.tag;
	const style = block.verse ? ` class="${block.verse}"` : '';
	return `<${tag}${style}>${block.html}</${tag}>${block.scene ? '\n<hr>' : ''}`;
}

function chapterLength(blocks: Block[]): number {
	return blocks.reduce((size, block) => size + block.text.length + 1, -1);
}

/** B5.4: a chapter over `maxChapter` chars becomes near-equal parts cut at a scene break near the ideal point, else at a paragraph end. */
function splitLongChapters(chapter: Chapter): Chapter[] {
	const { title, blocks, metadataTitle } = chapter;
	const length = chapterLength(blocks);
	const parts = Math.ceil(length / maxChapter);
	if (parts <= 1) return [chapter];
	const pieces: Block[][] = [];
	let first = 0;
	let consumed = 0;
	for (let k = 1; k < parts; k++) {
		const target = k * length / parts;
		let size = consumed - 1;
		let best = Infinity;
		let cut = first;
		// Only cut between complete blocks, keeping each stanza and its inline formatting in one chapter.
		for (let i = first; i < blocks.length - 1; i++) {
			const block = blocks[i]!;
			size += block.text.length + 1;
			if (block.verse === 'verse') continue;
			const distance = Math.abs(size - target);
			const score = block.scene && distance <= length / parts / 4 ? distance - length : distance;
			if (score < best) {
				best = score;
				cut = i + 1;
				consumed = size + 1;
			}
		}
		if (cut === first) break;
		blocks[cut - 1]!.scene = false;
		pieces.push(blocks.slice(first, cut));
		first = cut;
	}
	pieces.push(blocks.slice(first));
	return pieces.map((blocks, i) => ({ title: pieces.length > 1 ? `${title} (${i + 1}/${pieces.length})` : title, metadataTitle: metadataTitle || i > 0, blocks }));
}

type Declarations = [string, string][];
type CssRule = { selectors: string[]; values: Declarations };
type Utility = { pseudo: string | null; name: string; value: string; className: string };

// Short utility class names for common declarations; others get a name built from property and value.
const utilityNames = new Map([['font-style:italic', 'italic'], ['font-style:normal', 'upright'], ['font-weight:bold', 'bold'], ['font-weight:normal', 'not-bold'], ['font-variant:small-caps', 'small-caps'], ['text-transform:uppercase', 'uppercase'], ['text-align:center', 'center'], ['text-align:right', 'right'], ['text-align:left', 'left'], ['text-align:justify', 'justify'], ['display:none', 'hidden'], ['display:block', 'block']]);
// Browser defaults (HTML user-agent stylesheet), used to drop declarations that change nothing.
const inheritedRoot: Record<string, string | null> = { 'font-style': 'normal', 'font-weight': 'normal', 'font-variant': 'normal', 'text-align': 'left', 'text-indent': '0', 'text-transform': 'none', 'white-space': 'normal', 'letter-spacing': 'normal', 'word-spacing': 'normal', 'line-height': 'normal', 'visibility': 'visible', 'font-size': null, 'color': null, 'font-family': null };
const tagInherited: Record<string, Record<string, string>> = {
	...Object.fromEntries(['i', 'em', 'cite', 'var', 'dfn', 'address'].map((tag) => [tag, { 'font-style': 'italic' }])),
	...Object.fromEntries(['b', 'strong'].map((tag) => [tag, { 'font-weight': 'bold' }])),
	th: { 'font-weight': 'bold', 'text-align': 'center' }, center: { 'text-align': 'center' }, pre: { 'white-space': 'pre' },
	...Object.fromEntries(['small', 'sub', 'sup'].map((tag) => [tag, { 'font-size': 'smaller' }])), big: { 'font-size': 'larger' },
	...Object.fromEntries(['2em', '1.5em', '1.17em', '1em', '0.83em', '0.67em'].map((size, i) => [`h${i + 1}`, { 'font-weight': 'bold', 'font-size': size }])),
};
const tagDisplay: Record<string, string> = { ...Object.fromEntries('address article aside blockquote body center dd div dl dt figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr main nav ol p pre section ul'.split(' ').map((tag) => [tag, 'block'])), li: 'list-item', table: 'table', tr: 'table-row', td: 'table-cell', th: 'table-cell' };
const tagMargin: Record<string, string> = { ...Object.fromEntries(['p', 'pre', 'dl', 'ul', 'ol', 'h3'].map((tag) => [tag, '1em 0'])), blockquote: '1em 40px', figure: '1em 40px', h1: '0.67em 0', h2: '0.83em 0', h4: '1.33em 0', h5: '1.67em 0', h6: '2.33em 0', body: '8px', hr: '0.5em auto', dd: '0 0 0 40px' };
const tagPadding: Record<string, string> = { ul: '0 0 0 40px', ol: '0 0 0 40px' };
const initialValues: [RegExp, Set<string>][] = [[/^border/, new Set(['0', 'none', '0 none', 'none 0'])], [/^(?:clear|float)$/, new Set(['none'])], [/^(?:width|height)$/, new Set(['auto'])], [/^max-/, new Set(['none'])], [/^min-/, new Set(['0', 'auto'])], [/^background/, new Set(['none', 'transparent', 'initial'])], [/^(?:page-)?break-/, new Set(['auto'])], [/^vertical-align$/, new Set(['baseline'])], [/^position$/, new Set(['static'])], [/^text-decoration/, new Set(['none'])], [/^overflow/, new Set(['visible'])]];
const boxSides = ['top', 'right', 'bottom', 'left'];

function declarations(text: string): Declarations {
	return text.split(';').flatMap((item): Declarations => {
		const at = item.indexOf(':');
		const name = item.slice(0, at).trim().toLowerCase();
		const value = item.slice(at + 1).split(/\s+/).filter(Boolean).join(' ');
		return at >= 0 && name && value ? [[name, value]] : [];
	});
}

function cssRules(css: string): CssRule[] {
	const plain = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@[^{};]*;/g, '');
	// shortcut: regex parser, rules inside @media count as unconditional; upgrade to a CSS parser if sheets need it.
	return Array.from(plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)).flatMap(([, selectors, body]) => {
		const values = declarations(body!);
		return values.length ? [{ selectors: selectors!.split(',').map((selector) => selector.trim()), values }] : [];
	});
}

function cascade(resolved: Map<string, string>, values: Declarations): void {
	for (const [name, value] of values) {
		// A shorthand resets its longhands set before it, as in the cascade.
		for (const key of Array.from(resolved.keys())) if (key.startsWith(`${name}-`)) resolved.delete(key);
		resolved.set(name, value);
	}
}

function normal(name: string, value: string): string {
	const result = value.toLowerCase().replace(/(?<![\w.])0*\.?0+(?:%|px|r?em|pt)?(?![\w.%])/g, '0').split(/\s+/).filter(Boolean).join(' ');
	if (name === 'font-weight') return ({ 400: 'normal', 700: 'bold' } as Record<string, string>)[result] ?? result;
	return name === 'text-align' && result === 'start' ? 'left' : result;
}

function sides(value: string): string[] {
	const parts = value.split(/\s+/).filter(Boolean);
	const pick = [[0, 0, 0, 0], [0, 1, 0, 1], [0, 1, 2, 1], [0, 1, 2, 3]][parts.length - 1];
	return pick ? pick.map((i) => parts[i]!) : parts;
}

// True when the declaration gives the same result as leaving it out; `tagRule` holds the bare element rule kept in the style block.
function noEffect(tag: string, name: string, value: string, resolved: Map<string, string>, parent: Record<string, string | null>, tagRule: Map<string, string>): boolean {
	if (Array.from(resolved.keys()).some((key) => name.startsWith(`${key}-`))) return false;
	if (tagRule.has(name)) return normal(name, value) === normal(name, tagRule.get(name)!);
	if (Array.from(tagRule.keys()).some((key) => key.startsWith(`${name}-`))) return false;
	const plain = normal(name, value);
	if (name in inheritedRoot) {
		const own = tagInherited[tag]?.[name];
		if (own !== undefined) return plain === normal(name, own);
		// shortcut: em lengths compare as text, although they scale with the element's font size.
		return plain === 'inherit' || (name === 'font-size' ? plain === '100%' || plain === '1em' : plain === parent[name]);
	}
	const box = /^(margin|padding)(?:-(top|right|bottom|left))?$/.exec(name);
	if (box) {
		const fallback = sides((box[1] === 'margin' ? tagMargin : tagPadding)[tag] ?? '0');
		return box[2] ? plain === fallback[boxSides.indexOf(box[2])] : sides(plain).join(' ') === fallback.join(' ');
	}
	if (name === 'display') return plain === (tagDisplay[tag] ?? 'inline');
	return initialValues.some(([pattern, values]) => pattern.test(name) && values.has(plain));
}

// Splits off a trailing pseudo-element and computes the (id, class, type) specificity.
function parseSelector(selector: string): { base: string; pseudo: string | null; specificity: number[] } {
	const match = /(?:::([\w-]+)|:(before|after|first-letter|first-line))$/i.exec(selector);
	const pseudo = match ? (match[1] ?? match[2])!.toLowerCase() : null;
	let base = match ? selector.slice(0, match.index) : selector;
	if (!base.trim() || /[\s>+~]$/.test(base)) base += '*';
	const plain = base.replace(/"[^"]*"|'[^']*'/g, '').replace(/\[[^\]]*\]/g, '[]');
	const count = (pattern: RegExp) => plain.match(pattern)?.length ?? 0;
	return { base, pseudo, specificity: [count(/#[\w-]+/g), count(/\.[\w-]+|\[\]|:(?!not\()[\w-]+/g), count(/(?:^|[\s>+~(])[a-zA-Z][\w-]*/g) + (pseudo ? 1 : 0)] };
}

// Replaces class and style attributes with one utility class per resolved declaration that bare element rules do not give.
// `utilities` maps (pseudo, property, value) to class names; `tagRules` gets the bare element rules of tags present in `body`.
function writeUtilities(rules: CssRule[], body: Element, utilities: Map<string, Utility>, tagRules: Map<string, Map<string, string>>): void {
	const matched = new Map<Element, { specificity: number[]; order: number; pseudo: string | null; values: Declarations }[]>();
	const bare = new Map<string, Map<string, string>>();
	rules.forEach(({ selectors, values }, order) => {
		for (const selector of selectors) {
			if (/^[a-zA-Z][\w-]*$/.test(selector)) {
				const tag = selector.toLowerCase();
				if (!bare.has(tag)) bare.set(tag, new Map());
				cascade(bare.get(tag)!, values);
			}
			const { base, pseudo, specificity } = parseSelector(selector);
			let nodes: Element[];
			try {
				// :link matches links with href as a browser shows them; :hover, :visited and similar states never match.
				nodes = [...(body.matches(base) ? [body] : []), ...Array.from(body.querySelectorAll(base))];
			}
			catch {
				continue;
			}
			for (const node of nodes) {
				if (!matched.has(node)) matched.set(node, []);
				matched.get(node)!.push({ specificity, order, pseudo, values });
			}
		}
	});
	const compare = (a: number[], b: number[]) => {
		const at = a.findIndex((value, i) => value !== b[i]);
		return at < 0 ? 0 : a[at]! - b[at]!;
	};
	const visit = (node: Element, parent: Record<string, string | null>) => {
		const tag = node.localName.toLowerCase();
		// shortcut: !important is not ranked above other declarations; upgrade if a book depends on it.
		const own = new Map<string | null, Map<string, string>>();
		const entries = (matched.get(node) ?? []).slice().sort((a, b) => compare(a.specificity, b.specificity) || a.order - b.order);
		for (const { pseudo, values } of [...entries, { pseudo: null, values: declarations(node.getAttribute('style') ?? '') }]) {
			if (!own.has(pseudo)) own.set(pseudo, new Map());
			cascade(own.get(pseudo)!, values);
		}
		const element = own.get(null) ?? new Map<string, string>();
		const computed: Record<string, string | null> = {};
		for (const name of Object.keys(inheritedRoot)) {
			let value: string | null = element.has(name) ? normal(name, element.get(name)!) : 'inherit';
			const tagValue = tagInherited[tag]?.[name];
			if (value === 'inherit' && tagValue !== undefined) value = normal(name, tagValue);
			// Relative font sizes compound, so a changed size is unknown.
			if (value === 'inherit' || (name === 'font-size' && (value === '100%' || value === '1em'))) value = parent[name]!;
			else if (name === 'font-size') value = null;
			computed[name] = value;
		}
		const classes: string[] = [];
		for (const [pseudo, resolved] of own) {
			for (const [name, value] of resolved) {
				if (pseudo === null && noEffect(tag, name, value, resolved, parent, bare.get(tag) ?? new Map())) continue;
				const key = JSON.stringify([pseudo, name, value]);
				if (!utilities.has(key)) {
					const base = (pseudo ? `${pseudo}-` : '') + (utilityNames.get(`${name}:${value.toLowerCase()}`) ?? `${name}-${value}`.toLowerCase().replaceAll('%', 'pct').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''));
					const taken = new Set(Array.from(utilities.values(), (utility) => utility.className));
					let n = 0;
					while (taken.has(n ? `${base}-${n}` : base)) n++;
					utilities.set(key, { pseudo, name, value, className: n ? `${base}-${n}` : base });
				}
				classes.push(utilities.get(key)!.className);
			}
		}
		node.removeAttribute('style');
		node.removeAttribute('class');
		if (classes.length) node.setAttribute('class', classes.join(' '));
		for (const child of Array.from(node.children)) visit(child, computed);
	};
	visit(body, inheritedRoot);
	for (const node of [body, ...Array.from(body.querySelectorAll('*'))]) {
		const tag = node.localName.toLowerCase();
		// shortcut: when spine files define the same tag differently, the first file's rule wins.
		if (bare.has(tag) && !tagRules.has(tag)) tagRules.set(tag, bare.get(tag)!);
	}
}

function utilityCss(utilities: Map<string, Utility>, tagRules: Map<string, Map<string, string>>): string {
	// Element rules first; utility classes override them by specificity.
	// Shorthands (fewer dashes) come first, so a longhand that won the cascade also wins here.
	return Array.from(tagRules, ([tag, values]) => `${tag} { ${Array.from(values, ([name, value]) => `${name}: ${value}`).join('; ')} }\n`).join('')
		+ Array.from(utilities.values()).sort((a, b) => a.name.split('-').length - b.name.split('-').length)
			.map(({ pseudo, name, value, className }) => `.${className}${pseudo ? `::${pseudo}` : ''} { ${name}: ${value} }\n`).join('');
}

function keepFrom(node: Node, body: Node): void {
	for (let current = node; current !== body; current = current.parentNode!) {
		while (current.previousSibling) (current.previousSibling as ChildNode).remove();
	}
}

function dropFrom(node: Node, body: Node): void {
	for (let current = node; current !== body;) {
		const parent = current.parentNode!;
		while (current.nextSibling) (current.nextSibling as ChildNode).remove();
		if (current === node) (current as ChildNode).remove();
		current = parent;
	}
}

// Cover image declared in the package: EPUB 3 `cover-image` property, else EPUB 2 `<meta name="cover">`.
export function epubCover(bytes: Uint8Array, parser: DOMParser): { type: string; bytes: Uint8Array } | undefined {
	const unzip = (wanted: (name: string) => boolean) => unzipSync(bytes, {
		filter: (file) => {
			if (!wanted(file.name)) return false;
			if (file.originalSize > maxUnpackedSize) throw new Error('EPUB file is too large');
			return true;
		},
	});
	const xml = (file: Uint8Array | undefined): Document | undefined => file && parser.parseFromString(strFromU8(file), 'application/xml');
	const packagePath = xml(unzip((name) => name === 'META-INF/container.xml')['META-INF/container.xml'])?.querySelector('rootfile')?.getAttribute('full-path');
	if (!packagePath) return undefined;
	const opf = xml(unzip((name) => name === packagePath)[packagePath]);
	const items = Array.from(opf?.querySelectorAll('manifest > item') ?? []);
	const coverId = opf?.querySelector('meta[name="cover"]')?.getAttribute('content');
	const item = items.find((candidate) => /(?:^|\s)cover-image(?:\s|$)/.test(candidate.getAttribute('properties') ?? ''))
		?? items.find((candidate) => coverId && candidate.getAttribute('id') === coverId);
	const href = item?.getAttribute('href');
	const type = item?.getAttribute('media-type') ?? '';
	if (!href || !type.startsWith('image/')) return undefined;
	const path = resolve(packagePath, href);
	const file = unzip((name) => name === path)[path];
	return file && { type, bytes: file };
}

// A `sources` array gets one source HTML fragment per chapter:the EPUB markup from the chapter's first block up to the next chapter, with CSS as utility classes.
export function cleanEpub(bytes: Uint8Array, parser: DOMParser, options: CleanOptions = {}, sources?: string[]): string {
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
		if (algorithms.some((algorithm) => !fontObfuscation.has(algorithm))) throw new Error('This EPUB is DRM-protected. Only DRM-free EPUBs can be opened.');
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
	})
		// Wikisource exports end with an "about this e-book" page: license and contributor list, never typed.
		.filter((path) => !/<title>MediaWiki:Wsexport_about<\/title>/.test(read(path)));
	if (!spine.length) throw new Error('Empty EPUB spine');
	const docs = spine.map(content);
	// collect() removes nodes from docs, so record child index paths before it runs.
	const paths = new Map<Element, number[]>();
	const walk = (element: Element, path: number[]): void => Array.from(element.children).forEach((child, i) => {
		paths.set(child, [...path, i]);
		walk(child, [...path, i]);
	});
	if (sources) for (const doc of docs) walk(doc.documentElement, []);
	// Gutenberg HTML marks note bodies with class `footnote`; links to ids inside them are note references.
	// EPUB 3 notes carry `epub:type` or a role; a plain link to an id inside one is a note reference too.
	const noteIds = new Set(docs.flatMap((doc) => Array.from(doc.querySelectorAll('[id]'))
		.filter((element) => element.closest('.footnote') || typedAncestor(element, noteTypes)).map((element) => element.id)));
	const skip = options.skip?.join(', ');
	let toc = tocEntries();

	// Top-level table of contents entries (EPUB 3 nav, else EPUB 2 NCX) mapped to spine documents and target ids.
	function tocEntries(nested = false): { doc: number; id: string; title: string }[] {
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
				for (const item of Array.from(list?.children ?? [])) {
					for (const link of Array.from(item.querySelectorAll('a'))) {
						links.push([link.getAttribute('href') ?? '', link.textContent ?? '']);
						if (!nested) break;
					}
				}
			}
			else if (ncxHref) {
				tocPath = resolve(packagePath!, ncxHref);
				const map = Array.from(xml(tocPath).querySelectorAll('*')).find((element) => element.localName === 'navMap');
				const points = nested ? map?.querySelectorAll('*') : map?.children;
				links = Array.from(points ?? []).filter((child) => child.localName === 'navPoint').map((point) => [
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
	const collect = (mode: 'toc' | 'headings' | 'files'): Chapter[] => {
		const byFile = mode === 'files';
		const chapters: Chapter[] = [];
		let skipped = 0;
		let active = false;
		let prose = false;
		let newFile = false;
		// Keep the source group so consecutive blocks in one stanza share a single final line.
		let stanza: Element | null = null;
		// Title of the table of contents entry whose first text block is still to come.
		let pending: string | null = null;
		const startChapter = (title: string, metadataTitle = false) => {
			stanza = null;
			newFile = false;
			prose = false;
			const current = chapters.at(-1);
			// B5.4: a short table of contents chapter (title page, part title) merges into the chapter that follows it.
			if (mode === 'toc' && current && chapterLength(current.blocks) < 500) {
				current.title += `, ${title}`;
				current.metadataTitle &&= metadataTitle;
			}
			else chapters.push({ title, metadataTitle, blocks: [] });
		};
		documents: for (const [docIndex, doc] of docs.entries()) {
			if (byFile) {
				active = true;
				newFile = true;
			}
			// Document order by index: linkedom's compareDocumentPosition reverses sibling order.
			const order = new Map(Array.from(doc.querySelectorAll('*')).map((element, i) => [element, i]));
			const targets = mode === 'toc' ? toc.filter((entry) => entry.doc === docIndex).flatMap((entry) => {
				const element = entry.id ? Array.from(doc.querySelectorAll('[id]')).find((candidate) => candidate.id === entry.id) : null;
				return element === undefined ? [] : [{ element, title: entry.title }];
			}) : [];
			for (const node of Array.from(doc.querySelectorAll('p, h1, h2, h3, h4, h5, h6, hr, div, pre, li, dd, dt, blockquote'))) {
				// The source block being read, recorded with each appended text.
				// Only leaf containers hold paragraph text; wrappers are visited through their children.
				// shortcut: text beside block children in a wrapper ("Item<ul>…</ul>") is lost; read mixed content if a book needs it.
				if (/^(?:div|li|dd|dt|blockquote)$/.test(node.localName) && node.querySelector('p, div, h1, h2, h3, h4, h5, h6, hr, blockquote, ul, ol, dl, li, table, pre')) continue;
				if (node.localName === 'li' && isContentsEntry(node)) continue;
				// A target starts its chapter at the first text block that is, holds, or follows it.
				while (targets[0] && (!targets[0].element || node.contains(targets[0].element) || order.get(targets[0].element)! <= order.get(node)!)) {
					pending = targets.shift()!.title;
					active = true;
				}
				if (node.closest('.pg-boilerplate, .caption, .figcenter, .x-ebookmaker-pageno, .toc, .footnote, nav, aside, figcaption')) continue;
				if (skip && node.closest(skip)) continue;
				if (typedAncestor(node, skippedTypes)) continue;
				for (const unwanted of Array.from(node.querySelectorAll('*'))) {
					const target = decodeURIComponent(unwanted.getAttribute('href')?.split('#')[1] ?? '');
					if (typed(unwanted, inlineSkippedTypes) || (unwanted.localName === 'a' ? noteIds.has(target) : unwanted.matches('.caption, .x-ebookmaker-pageno, img, svg, figcaption'))) unwanted.remove();
				}
				if (skip) for (const unwanted of Array.from(node.querySelectorAll(skip))) unwanted.remove();
				const lines = readBlocks(node, docIndex);
				const value = lines.map(line => line.text).join('\n');
				const heading = /^h[1-6]$/i.test(node.localName);
				if (/^\*{3}\s*START OF (?:THE|THIS) PROJECT GUTENBERG/i.test(value)) {
					// Text that was discarded and restarted leaves blocks at or after the new start; forget them.
					chapters.length = 0;
					skipped = 0;
					active = newFile = byFile;
					prose = false;
					stanza = null;
					continue;
				}
				if (/^\*{3}\s*END OF (?:THE|THIS) PROJECT GUTENBERG/i.test(value)) break documents;
				if (heading && mode === 'headings' && chapterHeading.test(value)) {
					const current = chapters.at(-1);
					// A heading-only chapter (a part title) merges into the chapter that follows it.
					if (current && !prose) current.title += `, ${value}`;
					else startChapter(value);
					chapters.at(-1)!.blocks.push(...lines);
					active = true;
					continue;
				}
				// Gutenberg titles some of these sections with a bold div, not a heading.
				if (contentsHeading.test(value)) {
					active = false;
					continue;
				}
				if (!active) {
					if (mode === 'toc') skipped += value.length;
					continue;
				}
				if (node.localName === 'hr' || /^\s*\*(?:\s*\*){2,}\s*$/.test(value)) {
					const previous = chapters.at(-1)?.blocks.at(-1);
					if (prose && previous) previous.scene = true;
					stanza = null;
					continue;
				}
				if (!value) continue;
				// Book text stays English in every locale, so a book cleans to the same content hash on every device.
				if (newFile) startChapter(heading ? value : /* @wc-ignore */ `Section ${chapters.length + 1}`);
				if (pending !== null) {
					startChapter(heading ? value : pending || /* @wc-ignore */ `Section ${chapters.length + 1}`, !heading && !!pending);
					pending = null;
				}
				const chapter = chapters.at(-1);
				if (!chapter) continue;
				const previous = chapter.blocks.at(-1);
				const continuation = previous && !previous.scene && node.classList.contains('nind') && node.previousElementSibling?.classList.contains('figcenter')
					&& /[\p{L}\p{N},—-]$/u.test(previous.text) && /^\p{Ll}/u.test(value);
				if (continuation) {
					const first = lines.shift()!;
					previous.text += ' ' + first.text;
					previous.html += ' ' + first.html;
				}
				if (!heading) prose = true;
				let verseAncestor: Element | null = node;
				while (verseAncestor && !isVerse(verseAncestor)) verseAncestor = verseAncestor.parentElement;
				// Verse comes only from explicit source markup, never from guessing line shapes (user, 2026-12-09).
				// `<pre>` is verse only when centered.
				// shortcut: no CSS check, because no corpus `<pre>` is centered; add one when a centered `<pre>` appears.
				if (heading || continuation || node.localName === 'pre' || !verseAncestor) stanza = null;
				else {
					// Line-per-div books group lines by their parent; `<br>` blocks are one stanza each.
					const group = node.closest('.stanza, .lg') ?? (node.querySelector('br') ? node : node.parentElement ?? node);
					let last = previous;
					for (const line of lines) {
						if (last && stanza === group && !line.blankBefore) last.verse = 'verse';
						line.verse = 'verse stanza-end';
						stanza = group;
						last = line;
					}
				}
				for (const line of lines) chapter.blocks.push(line);
			}
		}
		// A contents list can point only to front or back matter and skip most of the book.
		if (mode === 'toc' && skipped > chapters.reduce((total, chapter) => total + chapterLength(chapter.blocks), 0)) return [];
		return chapters;
	};
	const forced = options.chapters;
	let collected = forced === 'toc' || (forced === undefined && toc.length > 1) ? collect('toc') : [];
	// Top-level entries can be parts that hold the real chapters one level down; size splits would cut them blindly.
	if (forced === 'nested' || (forced === undefined && toc.length && (!collected.length || collected.some((chapter) => chapterLength(chapter.blocks) > maxChapter)))) {
		const nested = tocEntries(true);
		if (forced === 'nested' || nested.length > toc.length) {
			toc = nested;
			const deeper = collect('toc');
			if (forced === 'nested' || deeper.length > collected.length) collected = deeper;
		}
	}
	if (!collected.length && (forced === undefined || forced === 'headings')) collected = collect('headings');
	if (!collected.length && (forced === undefined || forced === 'files')) collected = collect('files');
	if (!collected.length) throw new Error(forced ? `No chapters found with chapter mode ${forced}` : 'No readable text found');
	const chapters = collected.flatMap(splitLongChapters);
	if (sources) {
		const sheets = new Map<string, CssRule[]>();
		for (const [index, chapter] of chapters.entries()) {
			// From the block holding the chapter start up to the first block after the chapter, or the book end.
			const first = chapter.blocks[0]!;
			// A long source block can supply lines to both sides of a chapter cut.
			const end = chapter.blocks.at(-1)!.node;
			const last = chapters[index + 1]?.blocks.find(block => block.node !== end);
			const parts: string[] = [];
			const utilities = new Map<string, Utility>();
			const tagRules = new Map<string, Map<string, string>>();
			let bodyClass: string | null = null;
			for (let index = first.doc; index <= (last ? last.doc : docs.length - 1); index++) {
				const doc = content(spine[index]!);
				const rules: CssRule[] = [];
				for (const node of Array.from(doc.querySelectorAll('link, style'))) {
					if (node.localName === 'style') rules.push(...cssRules(node.textContent ?? ''));
					else if ((node.getAttribute('rel') ?? '').toLowerCase().split(/\s+/).includes('stylesheet')) {
						const name = resolve(spine[index]!, node.getAttribute('href') ?? '');
						if (!sheets.has(name)) sheets.set(name, cssRules(files[name] ? strFromU8(files[name]) : ''));
						rules.push(...sheets.get(name)!);
					}
				}
				const body = doc.querySelector('body') ?? doc.documentElement;
				const find = (node: Element) => paths.get(node)!.reduce<Element>((element, i) => element.children[i]!, doc.documentElement);
				if (last && index === last.doc) dropFrom(find(last.node), body);
				if (index === first.doc) keepFrom(find(first.node), body);
				writeUtilities(rules, body, utilities, tagRules);
				// shortcut: the wrapper takes the body style of the first file only; upgrade if spine files style body differently.
				if (index === first.doc) bodyClass = body.getAttribute('class');
				parts.push(`<!-- ${spine[index]} -->\n${Array.from(body.childNodes, (node) => node.toString()).join('')}`);
			}
			const style = utilityCss(utilities, tagRules);
			sources.push(`${bodyClass ? `<body class="${bodyClass}">` : '<body>'}\n${style ? `<style>\n${style}</style>\n` : ''}${parts.join('\n')}\n</body>\n`);
		}
	}
	const header = articleHeader({ title: metadata('title'), author: metadata('creator'), language: metadata('language') });
	const sections = chapters.map(({ title, metadataTitle, blocks }) => sectionHtml({ title, metadataTitle, html: blocks.map(blockHtml).join('\n') }));
	return [header, ...sections, '</article>', ''].join('\n');
}
