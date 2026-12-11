import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeIndex, decodeKeys, DT_CAP, encodeKeys, KEY_CODES, KIND, type KeyRecord, MOD, PAUSE_REASON, UNKNOWN_CODE } from './rawlog.ts';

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
