#!/usr/bin/env node
// Golden tests: clean every corpus EPUB and compare a snapshot with golden/<book>.json.
// Usage: node scripts/corpus-golden.ts [--update-golden]
// EPUBs come from $EPUB_CORPUS or fixtures/corpus/; overrides/<book>.json applies when present. Without a corpus the tests skip.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DOMParser } from 'linkedom';
import { cleanEpub, type CleanBook, type CleanOptions } from '../src/book/cleaner.ts';
import { lintBook } from '../src/book/lint.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const corpus = resolve(process.env.EPUB_CORPUS ?? join(root, 'fixtures', 'corpus'));
const goldenDir = join(root, 'golden');
const update = process.argv.includes('--update-golden');
const parser = new DOMParser() as unknown as globalThis.DOMParser;

/** What a golden file freezes: metadata, structure, lint summary and text samples; `textHash` catches any other text change. */
export async function snapshot(book: CleanBook) {
	const lint = await lintBook(book);
	const count = (list: { rule: string; count: number }[]) => Object.fromEntries(list.map((item) => [item.rule, item.count]));
	return {
		title: book.title,
		author: book.author,
		language: book.language,
		textHash: book.textHash,
		length: book.text.length,
		chapters: book.chapters.map((chapter) => [chapter.title, chapter.start, chapter.end]),
		splits: book.splits.length,
		marks: count(['italic', 'bold', 'verse'].map((type) => ({ rule: type, count: book.marks.filter((mark) => mark.type === type).length }))),
		errors: count(lint.errors),
		warnings: count(lint.warnings),
		head: book.text.slice(0, 300),
		tail: book.text.slice(-300),
	};
}

const books = existsSync(corpus) ? readdirSync(corpus).filter((name) => name.endsWith('.epub')).map((name) => name.slice(0, -5)).sort() : [];
if (!books.length) test('golden corpus', { skip: `no EPUBs in ${corpus}` }, () => {});
if (update) mkdirSync(goldenDir, { recursive: true });

for (const name of books) {
	test(`golden ${name}`, async () => {
		const overridePath = join(root, 'overrides', `${name}.json`);
		const options = existsSync(overridePath) ? JSON.parse(readFileSync(overridePath, 'utf8')) as CleanOptions : {};
		const actual = await snapshot(await cleanEpub(new Uint8Array(readFileSync(join(corpus, `${name}.epub`))), parser, options));
		const goldenPath = join(goldenDir, `${name}.json`);
		if (update) {
			writeFileSync(goldenPath, `${JSON.stringify(actual, null, '\t')}\n`);
			return;
		}
		assert.ok(existsSync(goldenPath), `${goldenPath} is missing; run with --update-golden`);
		assert.deepEqual(actual, JSON.parse(readFileSync(goldenPath, 'utf8')));
	});
}

if (!update && existsSync(goldenDir)) {
	test('every golden file has a corpus book', { skip: books.length ? false : 'no corpus' }, () => {
		const orphans = readdirSync(goldenDir).filter((file) => file.endsWith('.json') && !books.includes(file.slice(0, -5)));
		assert.deepEqual(orphans, [], 'golden files without an EPUB; remove them or restore the book');
	});
}
