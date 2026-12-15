import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BACKSPACE, Engine, type KeyEvent, OP, type OpEvent, type PhysicalKey } from '../engine/engine.ts';
import { codeIndex, decodeKeys, decodeOps, KIND, MARKER, MOD, PAUSE_REASON, REWIND, UNKNOWN_CODE } from './rawlog.ts';
import { recordFlush, Recorder, type RawChunk } from './recorder.ts';
import { CharStats } from './stats.ts';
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

test('physical keys become code, modifiers and kind in the raw log', () => {
	const engine = new Engine(text, { chapter });
	const recorder = new Recorder(new SessionClock().input(1000, 'book', 'hash', engine.cursor(), 1)!);
	const physical = (code: string, extra: Partial<PhysicalKey> = {}): PhysicalKey => ({ code, shift: false, alt: false, repeat: false, composed: false, ...extra });
	engine.key('I', 1100, physical('KeyI', { shift: true }));
	engine.key('t', 1200);
	engine.key('ŵ', 1300, physical('KeyW', { composed: true, alt: true }));
	engine.backspace(1400, physical('Backspace', { repeat: true }));
	engine.key(' ', 1500, physical('Space'));
	engine.deleteWord(1600, physical('Backspace'));
	const chunk = recorder.chunk(engine.drain())!;
	const records = decodeKeys(chunk.keys, chunk.firstOffset);
	assert.deepEqual(records.map((r) => r.kind), [KIND.CHAR, KIND.CHAR, KIND.COMPOSITION, KIND.BACKSPACE, KIND.CHAR, KIND.WORD_DELETE]);
	assert.deepEqual(records.map((r) => r.code), ['KeyI', null, 'KeyW', 'Backspace', 'Space', 'Backspace'].map((code) => code === null ? UNKNOWN_CODE : codeIndex(code)));
	assert.deepEqual(records.map((r) => r.mods), [MOD.SHIFT, 0, MOD.ALT, MOD.REPEAT, 0, 0]);
	assert.deepEqual(records.map((r) => r.key), ['I'.charCodeAt(0), 't'.charCodeAt(0), 'ŵ'.charCodeAt(0), 0, ' '.charCodeAt(0), 0]);
});

test('pause and resume markers become PAUSE and RESUME records between the keys', () => {
	const engine = new Engine(text, { chapter });
	const recorder = new Recorder(new SessionClock().input(1000, 'book', 'hash', engine.cursor(), 1)!);
	engine.key('I', 1100);
	const pause: KeyEvent = { t: 1150, key: MARKER.PAUSE_HIDDEN, pos: engine.cursor(), verdict: OP.NONE };
	const resume: KeyEvent = { t: 1300, key: MARKER.RESUME, pos: engine.cursor(), verdict: OP.NONE };
	const before = engine.drain();
	let t = 1300;
	for (const ch of 't was the best of times, it') engine.key(ch, t += 100);
	const after = engine.drain();
	const chunk = recorder.chunk({ ops: [...before.ops, ...after.ops], keys: [...before.keys, pause, resume, ...after.keys] })!;
	const records = decodeKeys(chunk.keys, chunk.firstOffset);
	assert.deepEqual(records.slice(0, 4).map((r) => [r.kind, r.mods, r.dt]), [[KIND.CHAR, 0, 0], [KIND.PAUSE, PAUSE_REASON.HIDDEN, 50], [KIND.RESUME, 0, 150], [KIND.CHAR, 0, 100]]);
	const ops = decodeOps(chunk.ops, chunk.firstOffset, chunk.firstKey);
	assert.ok(ops.length > 0);
	assert.deepEqual(ops.slice(0, 2).map((r) => r.ksIdx), [0, 3], 'ops link keys past the markers');
});

test('a flush gives the chunk, the stats and a header copy with the flush counts', () => {
	const engine = new Engine(text, { chapter });
	const session = new SessionClock().input(1000, 'book', 'hash', engine.cursor(), 1)!;
	const before = structuredClone(session);
	const recorder = new Recorder(session);
	const charStats = new CharStats();
	let t = 1000;
	for (const ch of 'It wxs the best of times, it was the worst of') engine.key(ch, t += 100);
	const flushed = recordFlush(engine.drain(), recorder, charStats, session);
	assert.ok(flushed.chunk && flushed.stats);
	assert.deepEqual(session, before, 'the input header is unchanged until the write succeeds');
	assert.equal(flushed.session.matchedChars, flushed.stats.matchedChars);
	assert.deepEqual(flushed.session.errorsByType, { substitution: 1 });
	assert.equal(flushed.session.latencyHistogram.reduce((total, count) => total + count, 0), flushed.stats.latencyHistogram.reduce((total, count) => total + count, 0));
	assert.equal(flushed.session.series.errors.reduce((total, count) => total + count, 0), 1);
	assert.equal(recordFlush({ ops: [], keys: [] }, recorder, charStats, flushed.session).chunk, undefined, 'an empty batch gives no chunk');
});
