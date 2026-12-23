import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DOMParser } from 'linkedom';
import { cleanEpub } from './cleaner.ts';
import { maxChapter, parseBook } from './html.ts';
import { textEpub } from './text.ts';

const parser = new DOMParser() as unknown as globalThis.DOMParser;

async function clean(source: string, markdown: boolean) {
	return parseBook(cleanEpub(textEpub(source, 'My Book', markdown), parser), parser);
}

test('TXT: blank lines end paragraphs, wrapped lines join, heading lines start chapters and text before them stays', async () => {
	const intro = 'A short note before the story begins, long enough to stay a chapter of its own. '.repeat(8).trim();
	const book = await clean(`﻿${intro}\r\n\r\nCHAPTER I.\r\n\r\nIt was a dark\r\nnight -- cold.\r\n  \r\n* * *\r\n\r\nNext <scene> & more.\n\n${intro}\n\nChapter II\n\nThe end.\n`, false);
	assert.equal(book.title, 'My Book');
	// A chapter under 500 chars merges into the next one, as in EPUB contents mode.
	assert.deepEqual(book.chapters.map((chapter) => chapter.title), ['My Book', 'CHAPTER I.', 'Chapter II']);
	assert.equal(book.text.slice(book.chapters[1]!.start, book.chapters[1]!.end), `CHAPTER I.\nIt was a dark night — cold.\nNext <scene> & more.\n${intro}`);
	assert.match(book.chapters[1]!.html, /cold\.<\/p>\n<hr>/);
});

test('TXT without headings splits into size chunks', async () => {
	const paragraph = 'Words without any chapter heading at all. '.repeat(20).trim();
	const book = await clean(Array(Math.ceil(maxChapter * 1.5 / paragraph.length)).fill(paragraph).join('\n\n'), false);
	assert.equal(book.chapters.length, 2);
	assert.ok(book.chapters.every((chapter) => chapter.end - chapter.start <= maxChapter));
});

test('Markdown: the repeated heading level makes chapters, inline markup becomes marks or plain text', async () => {
	const body = 'Plain paragraph text that is long enough to keep this chapter apart from the next one. '.repeat(7).trim();
	const book = await clean([
		'# My Title', '', 'Opening words.', '',
		'## The *First* Part', '', `Some **bold** and _italic_ text, a [link](https://example.com) and ![a picture](x.png)here, snake_case and \\*stars\\*.`, '', body, '',
		'---', '', '> Quoted', '> line.', '', '- bullet item', '1. numbered item', '', '### Detail', '', '```', 'code  line', '```', '',
		'## Second', '', 'The end.',
	].join('\n'), true);
	assert.deepEqual(book.chapters.map((chapter) => chapter.title), ['My Title, The First Part', 'Second']);
	const first = book.text.slice(book.chapters[0]!.start, book.chapters[0]!.end).split('\n');
	assert.deepEqual(first.slice(0, 4), ['My Title', 'Opening words.', 'The First Part', 'Some bold and italic text, a link and here, snake_case and *stars*.']);
	assert.deepEqual(first.slice(5), ['Quoted line.', 'bullet item', '1. numbered item', 'Detail', 'code line']);
	const html = book.chapters[0]!.html;
	assert.match(html, /<strong>bold<\/strong> and <em>italic<\/em>/);
	assert.match(html, /<hr>\n<blockquote>Quoted line\.<\/blockquote>/);
});
