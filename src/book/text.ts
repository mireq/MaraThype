import { strToU8, zipSync } from 'fflate';
import { chapterHeading } from './cleaner.ts';
import { escape } from './html.ts';

export interface Block {
	tag: string;
	html: string;
}

const heading = /^h[1-6]$/;

/** Wraps plain text or Markdown as a one-file EPUB, so every upload format goes through the same cleaner, chapters and lint. */
export function textEpub(source: string, title: string, markdown: boolean): Uint8Array {
	return blocksEpub((markdown ? markdownBlocks : textBlocks)(source.replace(/\r\n?/g, '\n')), title);
}

/** One-file EPUB of `blocks`; chapters start at the top heading level used more than once. */
export function blocksEpub(blocks: Block[], title: string, author = ''): Uint8Array {
	const levels = blocks.map((block) => block.tag).filter((tag) => heading.test(tag)).sort();
	// A level used once is usually the document title above the real chapters.
	const chapterTag = levels.find((tag, i) => levels[i + 1] === tag) ?? levels[0];
	const body: string[] = [];
	const toc: string[] = [];
	for (const block of blocks) {
		if (block.tag === chapterTag) {
			// The cleaner skips text before the first contents entry as front matter, so that text gets its own entry.
			if (!toc.length && body.length) toc.push(`<li><a href="text.xhtml">${escape(title)}</a></li>`);
			const id = `chapter-${toc.length}`;
			toc.push(`<li><a href="text.xhtml#${id}">${block.html}</a></li>`);
			body.push(`<${block.tag} id="${id}">${block.html}</${block.tag}>`);
		}
		else if (block.tag === 'hr') body.push('<hr/>');
		else if (block.tag === 'blockquote') body.push(`<blockquote><p>${block.html}</p></blockquote>`);
		else body.push(`<${block.tag}>${block.html}</${block.tag}>`);
	}
	const page = (content: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${escape(title)}</title></head><body>\n${content}\n</body></html>`;
	return zipSync({
		'META-INF/container.xml': strToU8('<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
		'content.opf': strToU8(`<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/" version="3.0"><metadata><dc:title>${escape(title)}</dc:title>${author ? `<dc:creator>${escape(author)}</dc:creator>` : ''}</metadata><manifest><item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/><item id="text" href="text.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="text"/></spine></package>`),
		'nav.xhtml': strToU8(page(`<nav epub:type="toc"><ol>${toc.join('')}</ol></nav>`)),
		'text.xhtml': strToU8(page(body.join('\n'))),
	}, { level: 0 });
}

/** Blank lines end paragraphs; a one-line paragraph that reads like a chapter heading becomes one. */
function textBlocks(text: string): Block[] {
	// shortcut: a heading only counts on its own line; a heading glued to a subtitle line stays a paragraph, upgrade if real uploads need it.
	return text.split(/\n[^\S\n]*\n/).map((paragraph) => paragraph.trim()).filter(Boolean)
		.map((paragraph) => ({ tag: !paragraph.includes('\n') && chapterHeading.test(paragraph) ? 'h2' : 'p', html: escape(paragraph) }));
}

const fence = /^\s{0,3}(?:```|~~~)/;

// shortcut: covers headings, emphasis, links, images, quotes, lists, rules and fenced code; raw HTML, tables and setext headings stay literal text, upgrade if uploads need them.
function markdownBlocks(text: string): Block[] {
	const blocks: Block[] = [];
	let lines: string[] = [];
	let quote = false;
	let code: string[] | undefined;
	const flush = () => {
		const html = inline(lines.join(' ')).trim();
		if (html) blocks.push({ tag: quote ? 'blockquote' : 'p', html });
		lines = [];
	};
	for (const line of text.split('\n')) {
		if (code) {
			if (fence.test(line)) {
				blocks.push({ tag: 'pre', html: escape(code.join('\n')) });
				code = undefined;
			}
			else code.push(line);
			continue;
		}
		const quoted = /^\s{0,3}>\s?(.*)$/.exec(line);
		const content = quoted ? quoted[1]! : line;
		if (!!quoted !== quote) {
			flush();
			quote = !!quoted;
		}
		const title = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(content);
		const item = /^\s*(?:[-*+]|(\d+[.)]))\s+(.*)$/.exec(content);
		if (fence.test(content) || !content.trim() || title || item || /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(content)) flush();
		if (fence.test(content)) code = [];
		else if (title) blocks.push({ tag: `h${title[1]!.length}`, html: inline(title[2]!) });
		else if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(content)) blocks.push({ tag: 'hr', html: '' });
		// Each list item is its own paragraph; numbers stay typed, bullets do not.
		else if (item) lines.push(item[1] ? content.trim() : item[2]!);
		else if (content.trim()) lines.push(content.trim());
	}
	if (code) blocks.push({ tag: 'pre', html: escape(code.join('\n')) });
	flush();
	return blocks.filter((block) => block.html || block.tag === 'hr');
}

const privateUse = 0xe000;

function inline(text: string): string {
	// Backslash-escaped punctuation hides in private-use chars until links and emphasis are parsed.
	const html = escape(text.replace(/\\([!-/:-@[-`{-~])/g, (_, char: string) => String.fromCharCode(privateUse + char.charCodeAt(0))))
		.replace(/!\[[^\]]*\]\([^)]*\)/g, '')
		.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
		.replace(/`([^`]+)`/g, '$1')
		.replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '<strong>$2</strong>')
		.replace(/(?<![\p{L}\p{N}])_(?=\S)(.+?)(?<=\S)_(?![\p{L}\p{N}])|\*(?=\S)(.+?)(?<=\S)\*/gu, (_, underscored?: string, starred?: string) => `<em>${underscored ?? starred}</em>`);
	return html.replace(/[-]/g, (char) => escape(String.fromCharCode(char.charCodeAt(0) - privateUse)));
}
