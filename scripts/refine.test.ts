import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { DOMParser } from 'linkedom';
import type { CleanBook } from '../src/book/cleaner.ts';
import { applyHtmlReview, applyReview, exportHtmlReview, exportReview, mergeHtml, mergeProposal } from './refine.ts';
import { bookHtml, parseBook } from '../src/book/html.ts';

const book: CleanBook = {
	title: 'Book', author: 'Author', language: 'en', text: 'First\nHello world\nSecond\nGoodbye',
	textHash: createHash('sha256').update('First\nHello world\nSecond\nGoodbye').digest('hex'),
	chapters: [{ title: 'First', start: 0, end: 17 }, { title: 'Second', start: 18, end: 32 }],
	splits: [17], marks: [{ start: 6, end: 11, type: 'italic' }, { start: 25, end: 32, type: 'bold' }],
};

test('HTML review preserves untouched markup, rejects stale input and recomputes offsets after edits', async () => {
	const source = bookHtml(book);
	const review = await exportHtmlReview(source, 'source.epub');
	assert.equal(await applyHtmlReview(source, review), source);
	const chapter = review.chapters[0]!;
	assert.throws(() => mergeHtml(chapter, { index: 0, edits: [{ find: 'l', replace: 'L' }] }));
	assert.throws(() => mergeHtml(chapter, { index: 0, edits: [{ find: 'world', replace: '<script>unsafe</script>' }] }));
	review.chapters[0] = mergeHtml(chapter, { index: 0, edits: [{ find: 'world', replace: '<strong>big world</strong>' }] });
	const result = await parseBook(await applyHtmlReview(source, review), new DOMParser() as unknown as globalThis.DOMParser);
	assert.equal(result.chapters[1]!.start, 22);
	assert.equal(result.text, book.text.replace('world', 'big world'));
	await assert.rejects(applyHtmlReview(source.replace('Hello', 'HELLO'), review));
	review.chapters.reverse();
	await assert.rejects(applyHtmlReview(source, review));
});

test('round-trips chapters, split positions, and formatting', () => {
	assert.deepEqual(applyReview(book, exportReview(book, 'book.epub')), book);
});

test('reassembles edited chapters with updated global offsets', () => {
	const review = exportReview(book, 'book.epub');
	review.chapters[0]!.text = 'First\nHello big world';
	review.chapters[0]!.splits = [21];
	review.chapters[0]!.splitContexts = [review.chapters[0]!.text.slice(-12)];
	review.chapters[0]!.markContexts = [review.chapters[0]!.text.slice(0, 23)];
	const result = applyReview(book, review);
	assert.equal(result.text, 'First\nHello big world\nSecond\nGoodbye');
	assert.equal(result.chapters[1]!.start, 22);
	assert.equal(result.text.slice(result.marks[1]!.start, result.marks[1]!.end), 'Goodbye');
	assert.equal(result.splits[0], 21);
	assert.equal(result.textHash, createHash('sha256').update(result.text).digest('hex'));
});

test('rejects stale reviews and invalid text or offsets', () => {
	const review = exportReview(book, 'book.epub');
	assert.throws(() => applyReview({ ...book, title: 'Changed' }, review), /does not match/);
	review.chapters[0]!.text = 'First\nHello  world';
	assert.throws(() => applyReview(book, review), /Invalid whitespace/);
	review.chapters[0]!.text = 'First\nHello world';
	review.chapters[0]!.marks[0]!.end = 999;
	assert.throws(() => applyReview(book, review), /Invalid mark/);
});

test('rejects formatting that crosses chapter boundaries', () => {
	assert.throws(() => exportReview({ ...book, marks: [{ start: 16, end: 20, type: 'italic' }] }, 'book.epub'), /outside a chapter/);
});

test('rejects stale marks and split contexts after text edits', () => {
	const review = exportReview(book, 'book.epub');
	review.chapters[0]!.text = 'First\nNew Hello world';
	review.chapters[0]!.splits[0] = review.chapters[0]!.text.length;
	assert.throws(() => applyReview(book, review), /Stale split context/);
	review.chapters[0]!.splitContexts[0] = review.chapters[0]!.text.slice(-12);
	assert.throws(() => applyReview(book, review), /Stale mark text/);
});

test('rejects missing titles, inconsistent headings, and unsupported text on export', () => {
	const review = exportReview(book, 'book.epub');
	review.chapters[0]!.title = '';
	assert.throws(() => applyReview(book, review), /Invalid title/);
	review.chapters[0]!.title = 'Changed';
	assert.throws(() => applyReview(book, review), /Heading and title differ/);
	const text = 'First\n𠮷';
	assert.throws(() => exportReview({ ...book, text, chapters: [{ title: 'First', start: 0, end: text.length }], splits: [], marks: [] }, 'book.epub'), /Invalid whitespace or characters/);
});

test('rejects stale marks when identical text was inserted before them', () => {
	const review = exportReview(book, 'book.epub');
	review.chapters[0]!.text = 'First\nHello Hello world';
	review.chapters[0]!.splits[0] = review.chapters[0]!.text.length;
	review.chapters[0]!.splitContexts[0] = review.chapters[0]!.text.slice(-12);
	assert.throws(() => applyReview(book, review), /Stale mark context/);
});

test('removes title credits while preserving a dedication before the new heading', () => {
	const text = 'Title\nDedication\nPreface\nStory';
	const source = { ...book, text, chapters: [{ title: 'Title', start: 0, end: text.length }], splits: [], marks: [] };
	const review = exportReview(source, 'book.epub');
	review.chapters[0] = mergeProposal(review.chapters[0]!, { index: 0, title: 'Preface', edits: [{ find: 'Title\n', replace: '' }] }, () => {});
	const result = applyReview(source, review);
	assert.equal(result.text, 'Dedication\nPreface\nStory');
	assert.equal(result.chapters[0]!.title, 'Preface');
	review.chapters[0]!.title = 'Wrong';
	assert.throws(() => applyReview(source, review), /Heading and title differ/);
});

test('merges proposals, moves offsets, and skips ambiguous or mark-cutting items', () => {
	const review = exportReview(book, 'book.epub');
	const skipped: string[] = [];
	review.chapters[1] = mergeProposal(review.chapters[1]!, {
		index: 1,
		edits: [{ find: 'Second', replace: 'Second' }, { find: 'Goodbye', replace: 'Bye' }, { find: 'e', replace: '3' }],
		marks: [{ text: 'Second', type: 'bold' }],
		splits: [{ before: 'Bye' }],
	}, (line) => skipped.push(line));
	review.chapters[0] = mergeProposal(review.chapters[0]!, { index: 0, edits: [{ find: 'world', replace: 'big world' }, { find: 'llo wo', replace: 'LLO WO' }] }, (line) => skipped.push(line));
	assert.equal(skipped.length, 2);
	const result = applyReview(book, review);
	assert.equal(result.text, 'First\nHello big world\nSecond\nBye');
	assert.deepEqual(result.marks.map((mark) => result.text.slice(mark.start, mark.end)), ['Hello', 'Second', 'Bye']);
	assert.deepEqual(result.splits, [21, 28]);
});

test('merges a deletion that holds whole marks and splits and keeps marks in repeated context', () => {
	const review = exportReview(book, 'book.epub');
	const skipped: string[] = [];
	review.chapters[0] = mergeProposal(review.chapters[0]!, { index: 0, edits: [{ find: 'First\nHello world', replace: 'First\nHello' }] }, (line) => skipped.push(line));
	review.chapters[1] = mergeProposal(review.chapters[1]!, {
		index: 1, edits: [{ find: 'Second\nGoodbye', replace: 'Second' }], marks: [{ text: 'c', context: 'econ', type: 'italic' }, { text: 'e', context: 'Se', type: 'bold' }],
	}, (line) => skipped.push(line));
	const result = applyReview(book, review);
	assert.equal(result.text, 'First\nHello\nSecond');
	assert.deepEqual(result.marks.map((mark) => [mark.start, mark.end]), [[6, 11], [13, 14], [14, 15]]);
	assert.deepEqual(result.splits, [11]);
	assert.equal(skipped.length, 1);
});
