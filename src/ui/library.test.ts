import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterBooks, type BookEntry } from './library.ts';

const entries: BookEntry[] = [
	{ id: 'a', title: 'Pride and Prejudice', author: 'Jane Austen', uploaded: false, typed: 0.5 },
	{ id: 'b', title: 'Nineteen Eighty-Four', author: 'George Orwell', uploaded: false },
	{ id: 'upload:c', title: 'My Notes', author: '', uploaded: true },
];
const ids = (list: BookEntry[]): string[] => list.map(entry => entry.id);

test('shelves split built-in and uploaded books', () => {
	assert.deepEqual(ids(filterBooks(entries, [], 'all', '')), ['a', 'b', 'upload:c']);
	assert.deepEqual(ids(filterBooks(entries, [], 'builtIn', '')), ['a', 'b']);
	assert.deepEqual(ids(filterBooks(entries, [], 'uploaded', '')), ['upload:c']);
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
