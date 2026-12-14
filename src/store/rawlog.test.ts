import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OP } from '../engine/engine.ts';
import { codeIndex, decodeKeys, decodeOps, DT_CAP, encodeKeys, encodeOps, KEY_CODES, KIND, type KeyRecord, MOD, type OpRecord, PAUSE_REASON, REWIND, UNKNOWN_CODE } from './rawlog.ts';

test('key records round-trip through the packed encoding', () => {
	const records: KeyRecord[] = [
		{ dt: 0, kind: KIND.CHAR, key: 'T'.codePointAt(0)!, code: codeIndex('KeyT'), mods: MOD.SHIFT, offset: 1000 },
		{ dt: 180, kind: KIND.CHAR, key: 'ž'.codePointAt(0)!, code: codeIndex('Digit2'), mods: 0, offset: 1001 },
		{ dt: 95, kind: KIND.BACKSPACE, key: 0, code: codeIndex('Backspace'), mods: MOD.REPEAT, offset: 1000 },
		{ dt: 120, kind: KIND.WORD_DELETE, key: 0, code: codeIndex('Backspace'), mods: 0, offset: 900 },
		{ dt: 2500, kind: KIND.PAUSE, key: 0, code: UNKNOWN_CODE, mods: PAUSE_REASON.HIDDEN, offset: 900 },
		{ dt: 300_000, kind: KIND.RESUME, key: 0, code: UNKNOWN_CODE, mods: 0, offset: 900 },
		{ dt: 140, kind: KIND.COMPOSITION, key: '😀'.codePointAt(0)!, code: UNKNOWN_CODE, mods: MOD.ALT, offset: 901 },
	];
	const bytes = encodeKeys(records, 999);
	assert.deepEqual(decodeKeys(bytes, 999), records);
	// dt is rounded and capped; offsets are relative to the chunk start.
	const [capped] = decodeKeys(encodeKeys([{ ...records[0]!, dt: 1e9 }, { ...records[1]!, dt: 12.6 }], 0), 0);
	assert.equal(capped!.dt, DT_CAP);
	assert.equal(decodeKeys(encodeKeys(records.slice(0, 2), 0), 0)[1]!.dt, 180);
});

test('decoder rejects truncated and malformed chunks', () => {
	const bytes = encodeKeys([{ dt: 200, kind: KIND.CHAR, key: 0x10ffff, code: 0, mods: 0, offset: 5 }], 0);
	for (let n = 1; n < bytes.length; n++) {
		assert.throws(() => decodeKeys(bytes.subarray(0, n), 0));
	}
	assert.throws(() => decodeKeys(Uint8Array.of(6, 0, 0, 0, 0), 0));
	assert.throws(() => decodeKeys(Uint8Array.of(0x40, 0, 0, 0, 0), 0));
});

test('code table fits a byte and has unique entries', () => {
	assert.ok(KEY_CODES.length < UNKNOWN_CODE);
	assert.equal(new Set(KEY_CODES).size, KEY_CODES.length);
	assert.equal(codeIndex('NoSuchKey'), UNKNOWN_CODE);
});

test('op records round-trip with implicit positions, rewinds and retypes', () => {
	const op = (o: Partial<OpRecord> & Pick<OpRecord, 'op' | 'pos' | 'ksIdx'>): OpRecord => ({ retype: false, corrected: false, typed: 0, ...o });
	const records: OpRecord[] = [
		op({ op: OP.MATCH, pos: 500, ksIdx: 40 }),
		op({ op: OP.SUB, pos: 501, ksIdx: 41, typed: 'ž'.codePointAt(0)!, corrected: true }),
		op({ op: OP.INS, pos: 502, ksIdx: 42, typed: ' '.codePointAt(0)! }),
		op({ op: OP.DEL, pos: 502, ksIdx: null }),
		op({ op: OP.TRANS, pos: 503, ksIdx: 43 }),
		op({ op: OP.TRANS, pos: 504, ksIdx: 44 }),
		op({ op: OP.ALT, pos: 505, ksIdx: 46 }),
		op({ op: OP.SKIP, pos: 506, ksIdx: null }),
		op({ op: REWIND, pos: 501, ksIdx: null }),
		op({ op: OP.MATCH, pos: 501, ksIdx: null, retype: true, corrected: true }),
		op({ op: OP.MATCH, pos: 502, ksIdx: 52, retype: true }),
		op({ op: OP.INS, pos: 503, ksIdx: 53, typed: '😀'.codePointAt(0)!, retype: true }),
	];
	const bytes = encodeOps(records, 500, 40);
	assert.deepEqual(decodeOps(bytes, 500, 40), records);
	assert.ok(bytes.length < records.length * 3, `${bytes.length} bytes`);
	assert.throws(() => encodeOps([op({ op: OP.MATCH, pos: 501, ksIdx: 0 })], 500, 0), /expected 500/);
});

test('op decoder rejects truncated and malformed chunks', () => {
	const bytes = encodeOps([{ op: OP.SUB, pos: 0, retype: false, corrected: false, ksIdx: 300, typed: 0x10ffff }], 0, 0);
	for (let n = 1; n < bytes.length; n++) {
		assert.throws(() => decodeOps(bytes.subarray(0, n), 0, 0));
	}
	assert.throws(() => decodeOps(Uint8Array.of(0x20, 0), 0, 0), /Bad op/, 'rewind with no-key bit');
	assert.throws(() => decodeOps(Uint8Array.of(0x41, 0), 0, 0), /Bad op/, 'reserved bit 6');
});
