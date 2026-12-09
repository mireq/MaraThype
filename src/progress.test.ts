import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Engine, ERASED } from './engine.ts';
import { fromRecord, toRecord } from './progress.ts';

const text = 'Title\nIt was the best of times, it was the worst of times.\nNext';
const chapter = [6, 59] as const;

test('saved progress resumes the same cursor, display and keys', () => {
	const a = new Engine(text, { chapter });
	for (const ch of 'It was teh best of tmes, it was the') a.key(ch, 1_700_000_000_000.25);
	a.backspace(1_700_000_000_001);
	a.state().ops[0]! |= ERASED;
	const record = structuredClone(toRecord('book', 0, 'hash', a.state()));
	const state = fromRecord(record, 'hash', ...chapter);
	assert.ok(state);
	assert.deepEqual(state, a.state());
	const b = new Engine(text, { chapter, state });
	assert.equal(b.cursor(), a.cursor());
	assert.deepEqual(b.view(...chapter), a.view(...chapter));
});

test('progress for another text, range or shape is ignored', () => {
	const record = toRecord('book', 0, 'hash', new Engine(text, { chapter }).state());
	assert.equal(fromRecord(undefined, 'hash', ...chapter), null);
	assert.equal(fromRecord(record, 'other', ...chapter), null);
	assert.equal(fromRecord(record, 'hash', 0, 59), null);
	assert.equal(fromRecord({ ...record, ops: new Uint8Array(1) }, 'hash', ...chapter), null);
	assert.equal(fromRecord({ ...record, keys: { ...record.keys, code: new Uint16Array(1) } }, 'hash', ...chapter), null);
});
