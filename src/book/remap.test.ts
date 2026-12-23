import assert from 'node:assert/strict';
import { test } from 'node:test';
import { remapOffset, type Remap } from './remap.ts';

// Blocks as `python/remap.py` writes them for the same edits (python/remap_test.py).
const oldText = 'Chapter One\nIt was dark.\nThe rain fell.\nThe end.';
const deleted = 'Chapter One\nIt was dark.\nThe end.';
const typoFixed = 'Chapter One\nIt was dork.\nThe rain fell.\nThe end.';
const typoDeleted = 'Chapter One\nIt was dork.\nThe end.';

test('an offset after a deleted paragraph moves back, one inside it lands where the next paragraph starts', () => {
	const remaps: Remap[] = [{ from: 'old', to: 'new', blocks: [[0, 0, oldText.indexOf('The rain')], [oldText.indexOf('The end'), deleted.indexOf('The end'), 8]] }];
	assert.equal(remapOffset(remaps, 'old', 'new', oldText.indexOf('end')), deleted.indexOf('end'));
	assert.equal(remapOffset(remaps, 'old', 'new', oldText.indexOf('rain')), deleted.indexOf('The end'));
	assert.equal(remapOffset(remaps, 'old', 'new', oldText.length), deleted.length);
});

test('the chain follows several versions and stops without a connection or in a loop', () => {
	const remaps: Remap[] = [
		{ from: 'old', to: 'typo', blocks: [[0, 0, oldText.indexOf('dark') + 1], [oldText.indexOf('ark') + 1, typoFixed.indexOf('ork') + 1, typoFixed.length - typoFixed.indexOf('ork') - 1]] },
		{ from: 'typo', to: 'new', blocks: [[0, 0, typoFixed.indexOf('The rain')], [typoFixed.indexOf('The end'), typoDeleted.indexOf('The end'), 8]] },
		{ from: 'a', to: 'b', blocks: [] },
		{ from: 'b', to: 'a', blocks: [] },
	];
	assert.equal(remapOffset(remaps, 'old', 'new', oldText.indexOf('The end')), typoDeleted.indexOf('The end'));
	assert.equal(remapOffset(remaps, 'old', 'new', oldText.indexOf('was')), typoDeleted.indexOf('was'));
	assert.equal(remapOffset(remaps, 'new', 'new', 5), 5, 'same text keeps the offset');
	assert.equal(remapOffset(remaps, 'new', 'old', 5), undefined, 'no chain back');
	assert.equal(remapOffset(remaps, 'a', 'c', 5), undefined);
});
