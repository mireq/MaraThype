import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type { CleanBook } from './cleaner.ts';
import { findUnmappedLetters, findUnmappedSymbols, lintBook } from './lint.ts';

const book = (text: string, chapters: CleanBook['chapters'] = [{ title: 'One', start: 0, end: text.length }]): CleanBook => ({
	title: '', author: '', language: 'en', text, textHash: createHash('sha256').update(text).digest('hex'), chapters, splits: [], marks: [],
});

test('reports unmapped symbols with count and source context', () => {
	const report = findUnmappedSymbols(book('A £ sign + 😀, then 😀.'));
	assert.deepEqual(report, [{
		char: '😀', codePoint: 'U+1F600', count: 2, contexts: ['A £ sign + 😀, then 😀.','A £ sign + 😀, then 😀.'],
	}]);
});

test('reports unmapped non-ASCII punctuation', () => {
	assert.equal(findUnmappedSymbols(book('A question mark ‽.'))[0]?.char, '‽');
});

test('reports only unmapped numbers alongside symbols', () => {
	assert.deepEqual(findUnmappedSymbols(book('12†¹³⅛⅜⅝⅞⅓⅔')).map((item) => item.char), ['⅔']);
});

test('reports non-newline control characters', () => {
	assert.deepEqual(findUnmappedSymbols(book('a\u0001b\nc')).map((item) => item.codePoint), ['U+0001']);
});

test('reports unmapped letters separately for language review', () => {
	assert.deepEqual(new Set(findUnmappedLetters(book('tête-à-tête')).map((item) => item.char)), new Set(['ê', 'à']));
});

test('lint separates errors from warnings and counts chapters and chars', async () => {
	const text = 'Title\nA “quote” and "straight"  twice.\n\nProject Gutenberg eBook ‽\n12\nFOUR LOUD CAPITAL WORDS here, tête';
	const report = await lintBook(book(text, [{ title: 'One', start: 0, end: 5 }, { title: 'Two', start: 6, end: text.length }]));
	const rules = (list: { rule: string; count: number }[]) => Object.fromEntries(list.map((item) => [item.rule, item.count]));
	assert.deepEqual(rules(report.errors), { 'empty paragraph': 1, 'double space': 1, 'leftover boilerplate': 2, 'unmapped symbol ‽ U+203D': 1 });
	assert.deepEqual(rules(report.warnings), {
		'number-only paragraph': 1, 'all caps run of 4+ words': 1, 'paragraph under 3 chars': 1, 'straight double quote in a book with curly quotes': 2, 'chapter under 500 chars': 2, 'unmapped letter ê U+00EA': 1,
	});
	assert.deepEqual(report.chapters, [{ title: 'One', chars: 5 }, { title: 'Two', chars: text.length - 6 }]);
	assert.deepEqual(report.histogram[0], [' ', text.split(' ').length - 1]);
	assert.equal((await lintBook(book('Clean text.'))).errors.length, 0);
});

test('lint reports broken model invariants as errors', async () => {
	const text = 'One\nTwo\nThree';
	const good = { ...book(text, [{ title: 'A', start: 0, end: 7 }, { title: 'B', start: 8, end: 13 }]), splits: [3, 13], marks: [{ start: 4, end: 7, type: 'italic' as const }] };
	assert.deepEqual((await lintBook(good)).errors, []);
	const report = await lintBook({
		...good,
		textHash: 'stale',
		chapters: [{ title: 'A', start: 0, end: 6 }, { title: 'B', start: 7, end: 12 }],
		splits: [2, 3, 3],
		marks: [{ start: 4, end: 9, type: 'italic' }, { start: 1, end: 1, type: 'bold' }],
	});
	assert.deepEqual(Object.fromEntries(report.errors.map((item) => [item.rule, item.count])), {
		'invariant: textHash': 1, 'invariant: chapter ranges': 2, 'invariant: split position': 2, 'invariant: mark range': 2,
	});
});
