import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DOMParser } from 'linkedom';
import { fallbackCover } from './cover.ts';

const hue = (svg: string): string => /hsl\((\d+) /.exec(svg)![1]!;

test('fallback cover color follows the book id', () => {
	assert.equal(fallbackCover('a', 'T', 'A'), fallbackCover('a', 'T', 'A'));
	assert.equal(hue(fallbackCover('a', 'One', 'X')), hue(fallbackCover('a', 'Other', 'Y')));
	assert.notEqual(hue(fallbackCover('upload:1', 'T', 'A')), hue(fallbackCover('upload:2', 'T', 'A')));
});

test('fallback cover is valid XML with escaped, wrapped and capped text', () => {
	const svg = fallbackCover('x', 'Tom & Jerry <in> "the" very long title of a book that goes on and on and on forever', 'A & B');
	const doc = (new DOMParser() as unknown as globalThis.DOMParser).parseFromString(svg, 'image/svg+xml');
	const lines = Array.from(doc.querySelectorAll('tspan')).map((span) => span.textContent!);
	assert.equal(lines[0], 'Tom & Jerry');
	assert.equal(lines.length, 6);
	assert.ok(lines.at(-1)!.endsWith('…'));
	assert.equal(doc.querySelectorAll('text')[1]!.textContent, 'A & B');
});
