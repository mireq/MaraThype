import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bookLanguages, filterBooks, type BookEntry } from './library.ts';

const entries: BookEntry[] = [
	{ id: 'a', title: 'Pride and Prejudice', author: 'Jane Austen', language: 'en', uploaded: false, typed: 0.5 },
	{ id: 'b', title: 'Nineteen Eighty-Four', author: 'George Orwell', language: 'en', uploaded: false },
	{ id: 'upload:c', title: 'My Notes', author: '', language: 'sk', uploaded: true },
	{ id: 'upload:d', title: 'Untitled', author: '', language: '', uploaded: true },
];
const ids = (list: BookEntry[]): string[] => list.map(entry => entry.id);

test('shelves split built-in and uploaded books', () => {
	assert.deepEqual(ids(filterBooks(entries, [], 'all', '')), ['a', 'b', 'upload:c', 'upload:d']);
	assert.deepEqual(ids(filterBooks(entries, [], 'builtIn', '')), ['a', 'b']);
	assert.deepEqual(ids(filterBooks(entries, [], 'uploaded', '')), ['upload:c', 'upload:d']);
});

test('recent shelf keeps the most recent first', () => {
	assert.deepEqual(ids(filterBooks(entries, ['upload:c', 'a'], 'recent', '')), ['upload:c', 'a']);
	assert.deepEqual(filterBooks(entries, [], 'recent', ''), []);
});

test('search matches title or author, ignoring case and spaces around', () => {
	assert.deepEqual(ids(filterBooks(entries, [], 'all', ' orwell ')), ['b']);
	assert.deepEqual(ids(filterBooks(entries, [], 'all', 'PRIDE')), ['a']);
	assert.deepEqual(filterBooks(entries, [], 'uploaded', 'austen'), []);
});

test('language filter combines with shelf and search; empty keeps every book', () => {
	assert.deepEqual(ids(filterBooks(entries, [], 'all', '', 'sk')), ['upload:c']);
	assert.deepEqual(ids(filterBooks(entries, ['upload:c', 'a'], 'recent', '', 'en')), ['a']);
	assert.deepEqual(filterBooks(entries, [], 'builtIn', 'orwell', 'sk'), []);
	assert.equal(filterBooks(entries, [], 'all', '', '').length, entries.length);
	assert.deepEqual(bookLanguages(entries), ['en', 'sk']);
});
