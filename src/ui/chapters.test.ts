import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chapterRows } from './chapters.ts';

const book = { textHash: 'hash', chapters: [{ title: 'One', start: 0, end: 100 }, { title: 'Two', start: 100, end: 400 }, { title: 'Three', start: 400, end: 500 }] };
const stats = { bookId: 'b', chapter: 0, attempts: 200, errors: 10, matchedChars: 500, activeMs: 60_000, lastTypedDay: '2026-12-17' };

test('rows show progress, speed and accuracy per chapter', () => {
	const { rows, typed } = chapterRows(book, [{ chapter: 0, textHash: 'hash', offset: 100 }, { chapter: 1, textHash: 'hash', offset: 175 }], [stats]);
	assert.deepEqual(rows.map(row => row.progress), [1, 0.25, 0]);
	assert.equal(rows[0]!.accuracy, 95);
	assert.equal(rows[0]!.wpm, 100);
	assert.equal(rows[1]!.wpm, undefined);
	assert.equal(typed, 175 / 500);
});

test('records of another text version or without an offset show no progress', () => {
	const { rows, typed } = chapterRows(book, [{ chapter: 0, textHash: 'old', offset: 50 }, { chapter: 1, textHash: 'hash' }], []);
	assert.deepEqual(rows.map(row => row.progress), [0, 0, 0]);
	assert.equal(typed, 0);
});
