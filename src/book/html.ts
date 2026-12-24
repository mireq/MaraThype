export const maxChapter = 60_000;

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

export async function sha256(text: string): Promise<string> {
	const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
	return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export type BookText = Pick<CleanBook, 'text' | 'textHash' | 'chapters'>;
export interface Paragraph {
	start: number;
	end: number;
	html: string;
}

export function escape(value: string): string {
	return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function attribute(value: string): string {
	return escape(value).replaceAll('\n', '&#10;').replaceAll('\r', '&#13;');
}

// Only older JSON uploads and prebuilt books need range conversion.
export function bookHtml(book: CleanBook): string {
	const lines = [articleHeader(book)];
	const scenes = new Set(book.splits);
	const marks = [...book.marks].sort((a, b) => a.start - b.start);
	let next = 0;
	let active: CleanBook['marks'] = [];
	for (const chapter of book.chapters) {
		lines.push(sectionHeader(chapter.title));
		let start = chapter.start;
		for (const line of book.text.slice(start, chapter.end).split('\n')) {
			const end = start + line.length;
			active = active.filter(mark => mark.end > start);
			while (next < marks.length && marks[next]!.start < end) active.push(marks[next++]!);
			const verse = active.find(mark => mark.type === 'verse');
			const tag = verse ? 'p' : (start === chapter.start && line === chapter.title ? 'h1' : 'p');
			const style = verse ? (verse.end <= end ? ' class="verse stanza-end"' : ' class="verse"') : '';
			const boundaries = [...new Set([start, end, ...active.flatMap(mark => [Math.max(start, mark.start), Math.min(end, mark.end)])])].sort((a, b) => a - b);
			let content = '';
			for (let i = 1; i < boundaries.length; i++) {
				const from = boundaries[i - 1]!;
				const to = boundaries[i]!;
				let run = escape(book.text.slice(from, to));
				for (const mark of active) {
					if (mark.start > from || mark.end < to) continue;
					if (mark.type === 'italic') run = `<em>${run}</em>`;
					if (mark.type === 'bold') run = `<strong>${run}</strong>`;
				}
				content += run;
			}
			lines.push(`<${tag}${style}>${content}</${tag}>`);
			if (scenes.has(end)) lines.push('<hr>');
			start = end + 1;
		}
		lines.push('</section>');
	}
	return [...lines, '</article>', ''].join('\n');
}

// Validate before any markup reaches the browser, including edits from offline review.
function fragment(source: string, parser?: DOMParser) {
	// Template contents stay inert, including images and frames in rejected input.
	const owner = parser ? parser.parseFromString('', 'text/html') : document;
	const template = owner.createElement('template');
	template.innerHTML = source;
	return template.content;
}

export function parseChapter(html: string, start = 0, parser?: DOMParser) {
	return readChapter(fragment(html, parser).children, html.split('\n'), start);
}

const blockTags = new Set(['p', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

function readChapter(blocks: HTMLCollection, markup: string[], start: number) {
	if (!blocks.length || blocks.length !== markup.length) throw new Error('Invalid book chapter');
	const paragraphs: Paragraph[] = [];
	const lines: string[] = [];
	for (const [index, block] of Array.from(blocks).entries()) {
		const html = markup[index]!;
		// Reject silent parser repairs while retaining the original spelling for review hashes.
		const serialized = block.outerHTML.replaceAll('&nbsp;', '\u00a0').replaceAll('&#160;', '\u00a0');
		if (serialized !== html.replaceAll('&quot;', '"') || html.includes('<!')) throw new Error('Invalid book markup');
		const previous = paragraphs.at(-1);
		if (html === '<hr>' && previous && block.previousElementSibling?.localName !== 'hr') {
			previous.html += html;
			continue;
		}
		if (!blockTags.has(block.localName)) throw new Error('Invalid book block');
		const verse = block.localName === 'p' && (block.className === 'verse' || block.className === 'verse stanza-end');
		if (block.attributes.length !== (verse ? 1 : 0)) throw new Error('Invalid block attributes');
		for (const child of block.querySelectorAll('*')) {
			if ((child.localName !== 'em' && child.localName !== 'strong') || child.attributes.length) throw new Error('Invalid inline markup');
		}
		const line = block.textContent;
		if (!line) throw new Error('Invalid book paragraph');
		lines.push(line);
		const end = start + line.length;
		paragraphs.push({ start, end, html });
		start = end + 1;
	}
	return { paragraphs, text: lines.join('\n') };
}

export function articleHeader(book: { language: string; title: string; author: string }): string {
	return `<article lang="${attribute(book.language)}" data-title="${attribute(book.title)}" data-author="${attribute(book.author)}">`;
}

/** `lang` of a stored book's `articleHeader`, read without parsing the whole book. */
export function headerLanguage(source: string): string {
	return /^\s*<article lang="([^"]*)"/.exec(source)?.[1] ?? '';
}

function sectionHeader(title: string, metadataTitle = false): string {
	return `<section aria-label="${attribute(title)}"${metadataTitle ? ' data-title-source="metadata"' : ''}>`;
}

export function sectionHtml(chapter: { title: string; html: string; metadataTitle: boolean }): string {
	return `${sectionHeader(chapter.title, chapter.metadataTitle)}\n${chapter.html}\n</section>`;
}

export async function parseBook(source: string, parser?: DOMParser) {
	source = source.replaceAll('\r\n', '\n').trim();
	const article = fragment(source, parser).firstElementChild;
	if (article?.localName !== 'article' || !article.children.length) throw new Error('Invalid book HTML');
	const metadata = {
		language: article.getAttribute('lang') ?? '',
		title: article.getAttribute('data-title') ?? '',
		author: article.getAttribute('data-author') ?? '',
	};
	const lines = source.split('\n');
	if (lines[0] !== articleHeader(metadata)) throw new Error('Invalid book header');
	const chapters = [];
	const texts = [];
	let index = 1;
	let start = 0;
	for (const section of article.children) {
		const title = section.getAttribute('aria-label') ?? '';
		const metadataTitle = section.getAttribute('data-title-source') === 'metadata';
		if (section.localName !== 'section' || lines[index++] !== sectionHeader(title, metadataTitle)) throw new Error('Invalid book section');
		const blocks = lines.slice(index, index + section.children.length);
		index += blocks.length;
		if (lines[index++] !== '</section>') throw new Error('Invalid book section');
		const { text } = readChapter(section.children, blocks, start);
		texts.push(text);
		const end = start + text.length;
		chapters.push({ start, end, title, metadataTitle, html: blocks.join('\n') });
		start = end + 1;
	}
	if (index !== lines.length - 1 || lines[index] !== '</article>') throw new Error('Invalid book HTML');
	const text = texts.join('\n');
	return { ...metadata, chapters, text, textHash: await sha256(text) };
}

export type ReaderBook = Awaited<ReturnType<typeof parseBook>>;
