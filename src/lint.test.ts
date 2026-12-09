import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CleanBook } from './cleaner.ts';
import { findUnmappedLetters, findUnmappedSymbols, lintBook } from './lint.ts';

const book = (text: string, chapters: CleanBook['chapters'] = [{ title: 'One', start: 0, end: text.length }]): CleanBook => ({
	title: '', author: '', language: 'en', text, textHash: '', chapters, splits: [], marks: [],
});

test('reports unmapped symbols with count and source context', () => {
	const report = findUnmappedSymbols(book('A £ sign + 😀, then 😀.'));
	assert.deepEqual(report, [{
		char: '😀', codePoint: 'U+1F600', count: 2, contexts: ['A £ sign + 😀, then 😀.','A £ sign + 😀, then 😀.'],
	}]);
});

test('reports unmapped non-ASCII punctuation', () => {
	assert.equal(findUnmappedSymbols(book('A dagger †.'))[0]?.char, '†');
});

test('reports non-newline control characters', () => {
	assert.deepEqual(findUnmappedSymbols(book('a\u0001b\nc')).map((item) => item.codePoint), ['U+0001']);
});

test('reports unmapped letters separately for language review', () => {
	assert.deepEqual(new Set(findUnmappedLetters(book('tête-à-tête')).map((item) => item.char)), new Set(['ê', 'à']));
});

test('lint separates errors from warnings and counts chapters and chars', () => {
	const text = 'Title\nA “quote” and "straight"  twice.\n\nProject Gutenberg eBook †\n12\nFOUR LOUD CAPITAL WORDS here, tête';
	const report = lintBook(book(text, [{ title: 'One', start: 0, end: 5 }, { title: 'Two', start: 6, end: text.length }]));
	const rules = (list: { rule: string; count: number }[]) => Object.fromEntries(list.map((item) => [item.rule, item.count]));
	assert.deepEqual(rules(report.errors), { 'empty paragraph': 1, 'double space': 1, 'leftover boilerplate': 2, 'unmapped symbol † U+2020': 1 });
	assert.deepEqual(rules(report.warnings), {
		'number-only paragraph': 1, 'all caps run of 4+ words': 1, 'paragraph under 3 chars': 1, 'straight double quote in a book with curly quotes': 2, 'chapter under 500 chars': 2, 'unmapped letter ê U+00EA': 1,
	});
	assert.deepEqual(report.chapters, [{ title: 'One', chars: 5 }, { title: 'Two', chars: text.length - 6 }]);
	assert.deepEqual(report.histogram[0], [' ', text.split(' ').length - 1]);
	assert.equal(lintBook(book('Clean text.')).errors.length, 0);
});
