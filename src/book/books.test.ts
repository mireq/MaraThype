import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadBook } from './books.ts';

test('prebuilt book loads from books/ under the base URL', async (t) => {
	const urls: string[] = [];
	t.mock.method(globalThis, 'fetch', async (url: string) => {
		urls.push(url);
		return Response.json({ text: 'Title\nText' });
	});
	const book = await loadBook('pride-and-prejudice', './');
	assert.deepEqual(urls, ['./books/pride-and-prejudice.json']);
	assert.equal(book.text, 'Title\nText');
});

test('missing prebuilt book rejects with the HTTP status', async (t) => {
	t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }));
	await assert.rejects(loadBook('missing', './'), /HTTP 404/);
});
