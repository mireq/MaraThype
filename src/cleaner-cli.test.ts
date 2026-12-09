import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findUnmappedLetters, findUnmappedSymbols } from './cleaner-cli.ts';

test('reports unmapped symbols with count and source context', () => {
	const report = findUnmappedSymbols({
		title: '', author: '', language: 'en', text: 'A £ sign + 😀, then 😀.', textHash: '', chapters: [], splits: [], marks: [],
	});
	assert.deepEqual(report, [{
		char: '😀', codePoint: 'U+1F600', count: 2, contexts: ['A £ sign + 😀, then 😀.','A £ sign + 😀, then 😀.'],
	}]);
});

test('reports unmapped non-ASCII punctuation', () => {
	const report = findUnmappedSymbols({ title: '', author: '', language: 'en', text: 'A dagger †.', textHash: '', chapters: [], splits: [], marks: [] });
	assert.equal(report[0]?.char, '†');
});

test('reports non-newline control characters', () => {
	const report = findUnmappedSymbols({ title: '', author: '', language: 'en', text: 'a\u0001b\nc', textHash: '', chapters: [], splits: [], marks: [] });
	assert.deepEqual(report.map((item) => item.codePoint), ['U+0001']);
});

test('reports unmapped letters separately for language review', () => {
	const report = findUnmappedLetters({ title: '', author: '', language: 'en', text: 'tête-à-tête', textHash: '', chapters: [], splits: [], marks: [] });
	assert.deepEqual(new Set(report.map((item) => item.char)), new Set(['ê', 'à']));
});

