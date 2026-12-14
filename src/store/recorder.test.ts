import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BACKSPACE, Engine, type KeyEvent, type OpEvent } from '../engine/engine.ts';
import { decodeKeys, decodeOps, KIND, REWIND } from './rawlog.ts';
import { Recorder, type RawChunk } from './recorder.ts';
import { SessionClock } from './storage.ts';

const text = 'Title\nIt was the best of times, it was the worst of times, it was the age of wisdom.\nNext';
const chapter = [6, 88] as const;

test('chunks decode to the engine events, and each op links the key that produced it', () => {
	const engine = new Engine(text, { chapter });
	const session = new SessionClock().input(1000, 'book', 'hash', engine.cursor(), 1)!;
	const recorder = new Recorder(session);
	let t = 1000;
	const keys: KeyEvent[] = [];
	const ops: OpEvent[] = [];
	const chunks: RawChunk[] = [];
	const flush = (): void => {
		const batch = engine.drain();
		keys.push(...batch.keys);
		ops.push(...batch.ops);
		const chunk = recorder.chunk(batch);
		if (chunk) chunks.push(chunk);
	};
	for (const ch of 'It was teh best of tmes, it wass the worst of') engine.key(ch, t += 100);
	flush();
	for (let i = 0; i < 30; i++) engine.backspace(t += 50);
	flush();
	for (const ch of ' was the best of times, it was the worst of times, it xxxx the age') engine.key(ch, t += 100);
	flush();
	assert.equal(recorder.chunk(engine.drain()), undefined, 'empty batch gives no chunk');
	assert.deepEqual(chunks.map((c) => c.seq), [0, 1, 2]);
	assert.ok(chunks.every((c) => c.sessionId === session.sessionId && c.day === session.day && c.contentHash === 'hash'));

	const decodedKeys = chunks.flatMap((c) => decodeKeys(c.keys, c.firstOffset));
	assert.equal(decodedKeys.length, keys.length);
	assert.deepEqual(decodedKeys.map((k) => k.kind), keys.map((k) => (k.key === BACKSPACE ? KIND.BACKSPACE : KIND.CHAR)));
	assert.deepEqual(decodedKeys.map((k) => k.offset), keys.map((k) => k.pos));
	assert.deepEqual(decodedKeys.map((k) => k.dt), keys.map((k, i) => (i ? Math.round(k.t - keys[i - 1]!.t) : 0)));

	const decodedOps = chunks.flatMap((c) => decodeOps(c.ops, c.firstOffset, c.firstKey));
	assert.equal(decodedOps.length, ops.length);
	assert.ok(ops.some((o) => o.type === 'rewind') && ops.some((o) => o.type === 'op' && o.retype), 'stream covers rewind and retype');
	decodedOps.forEach((record, i) => {
		const event = ops[i]!;
		assert.equal(record.pos, event.pos);
		if (event.type === 'rewind') {
			assert.equal(record.op, REWIND);
			return;
		}
		assert.equal(record.op, event.op);
		assert.equal(record.retype, event.retype);
		assert.equal(record.corrected, event.erased);
		assert.equal(record.ksIdx === null ? null : keys[record.ksIdx]!.t, event.t, `op ${i} links the key with its time`);
	});
});

test('ops of keys typed before the session have no key link', () => {
	let t = 100;
	const first = new Engine(text, { chapter });
	for (const ch of 'It was the best') first.key(ch, t += 100);
	first.drain();
	const engine = new Engine(text, { chapter, state: first.state() });
	const recorder = new Recorder(new SessionClock().input(t, 'book', 'hash', engine.cursor(), 1)!);
	for (const ch of ' of times, it was') engine.key(ch, t += 100);
	const chunk = recorder.chunk(engine.drain())!;
	const records = decodeOps(chunk.ops, chunk.firstOffset, chunk.firstKey);
	assert.ok(records.some((r) => r.ksIdx === null), 'resumed open keys have no link');
	assert.ok(records.some((r) => r.ksIdx !== null), 'keys of this session link');
});
