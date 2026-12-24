import 'fake-indexeddb/auto';
import { DOMParser } from 'linkedom';
import assert from 'node:assert/strict';
import { saveStoredBook, listStoredBooks } from '../store/storage.ts';
import { bookHtml, parseBook, parseChapter } from './html.ts';
import { test } from 'node:test';
import { downloadBook, downloadedBookSize, isBookDownloaded, loadBook, removeDownloadedBook } from './books.ts';

Object.assign(globalThis, { document: new DOMParser().parseFromString('', 'text/html') });

test('prebuilt book loads from books/ under the base URL', async (t) => {
	const urls: string[] = [];
	t.mock.method(globalThis, 'fetch', async (url: string) => {
		urls.push(url);
		return new Response('<article lang="en" data-title="Title" data-author="">\n<section aria-label="Title">\n<h1>Title</h1>\n<p>Text</p>\n</section>\n</article>');
	});
	const book = await loadBook('pride-and-prejudice', './');
	assert.deepEqual(urls, ['./books/pride-and-prejudice.html']);
	assert.equal(book.text, 'Title\nText');
});

test('old uploads and HTML uploads share typing offsets and hash across nested emphasis and scenes', async () => {
	const legacy = {
		title: 'A & B', language: 'en', author: '"Someone"\n& others', text: 'Title\nA < B\nC\nD', textHash: '',
		chapters: [{ title: 'Title', start: 0, end: 15 }],
		splits: [11], marks: [
			{ start: 6, end: 11, type: 'italic' as const }, { start: 10, end: 11, type: 'bold' as const },
			{ start: 12, end: 15, type: 'verse' as const },
		],
	};
	const html = bookHtml(legacy);
	await saveStoredBook('upload:old', legacy);
	await saveStoredBook('upload:new', { title: legacy.title, html });
	const book = await loadBook('upload:new');
	assert.deepEqual(await loadBook('upload:old'), book);
	assert.equal(book.text, legacy.text);
	assert.equal(book.author, legacy.author);
	assert.deepEqual((await listStoredBooks()).filter(item => item.title === legacy.title).map(item => item.language), ['en', 'en']);
	const { paragraphs } = parseChapter(book.chapters[0]!.html);
	assert.equal(paragraphs[2]!.start, 12);
	assert.ok(paragraphs[1]!.html.endsWith('<hr>'));
	assert.ok(parseChapter('<p>End</p>\n<hr>').paragraphs[0]!.html.endsWith('<hr>'));
	assert.match(paragraphs[3]!.html, /stanza-end/);
	assert.match(html, /<strong><em>B<\/em><\/strong>/);
	assert.equal((await parseBook(bookHtml({ ...legacy, marks: [] }))).textHash, book.textHash);
});

test('rejects active markup and malformed nesting before rendering', () => {
	for (const html of ['<p onclick="alert(1)">A</p>', '<p><img src=x></p>', '<p><em>X</strong></p>', '<p>X</p>\n<hr>\n<hr>', '<p>&nbsp;</p>']) {
		assert.throws(() => parseChapter(html));
	}
	for (const html of ['<p>Missing end tag', '<P>Uppercase</P>', '<p><!--hidden-->Text</p>', '<p><em id="x">Text</em></p>']) {
		assert.throws(() => parseChapter(html));
	}
	assert.equal(parseChapter('<p>&lt;script&gt;</p>').text, '<script>');
	assert.equal(parseChapter('<p>&quot;A\u00a0&amp; B&quot;</p>').text, '"A\u00a0& B"');
});

test('downloaded book loads without the network; a fallback page is not stored', async (t) => {
	const stored = new Map<string, Response>();
	const cache = {
		match: async (url: string) => stored.get(url)?.clone(),
		put: async (url: string, response: Response) => void stored.set(url, response),
		delete: async (url: string) => stored.delete(url),
	};
	Object.assign(globalThis, { caches: { open: async () => cache } });
	t.after(() => { Reflect.deleteProperty(globalThis, 'caches'); });
	let page = '<!doctype html><html><body>App</body></html>';
	const network = t.mock.method(globalThis, 'fetch', async () => new Response(page));
	await assert.rejects(downloadBook('1984', './'));
	assert.equal(await isBookDownloaded('1984', './'), false);
	page = '<article lang="en" data-title="Title" data-author="">\n<section aria-label="Title">\n<h1>Title</h1>\n<p>Text</p>\n</section>\n</article>';
	await downloadBook('1984', './');
	assert.equal(await isBookDownloaded('1984', './'), true);
	network.mock.mockImplementation(async () => { throw new Error('Offline'); });
	assert.equal((await loadBook('1984', './')).text, 'Title\nText');
	assert.equal(await downloadedBookSize('1984', './'), new Blob([page]).size);
	await removeDownloadedBook('1984', './');
	assert.equal(await downloadedBookSize('1984', './'), undefined);
	assert.equal(await isBookDownloaded('1984', './'), false);
});

test('missing prebuilt book rejects with the HTTP status', async (t) => {
	t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }));
	await assert.rejects(loadBook('missing', './'), /HTTP 404/);
});
