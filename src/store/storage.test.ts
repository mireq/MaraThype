import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Engine, ERASED, OP, type KeyEvent, type OpEvent } from '../engine/engine.ts';
import { BEAT_PHASE_BUCKETS, DB_VERSION,flagsFromRecord, fromRecord, IDLE_MIN_MS, IdleDetector, mirrorJson, PROGRESS_CONTEXT_CHARS, remapProgress, restartedState, SESSION_IDLE_MS, SessionClock, skippedState, stateFromMirror, toRecord, ulid, upgrade, WriteBuffer, type Batch } from './storage.ts';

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

test('a progress mirror newer than the stored record resumes at its committed position', () => {
	const engine = new Engine(text, { chapter });
	let t = 1000;
	for (const ch of 'It was the best of times, it was') engine.key(ch, t += 100);
	const state = engine.state();
	const position = { offset: engine.cursor(), context: '', updatedAt: 2000, sessionId: 's' };
	const stored = toRecord('book', 0, 'hash', state, undefined, { ...position, updatedAt: 1000 });
	const json = mirrorJson(toRecord('book', 0, 'hash', state, undefined, position));
	assert.ok(json.length < 1024);
	const resumed = stateFromMirror(json, stored, 'book', 0, 'hash', ...chapter)!;
	assert.equal(new Engine(text, { chapter, state: resumed }).cursor(), state.anchor);
	assert.deepEqual([...resumed.ops.subarray(0, state.anchor - chapter[0])], new Array(state.anchor - chapter[0]).fill(OP.SKIP), 'lost ops show as skipped');
	assert.equal(stateFromMirror(json, { ...stored, updatedAt: 2000 }, 'book', 0, 'hash', ...chapter), null, 'the record wins when it is as new');
	assert.equal(stateFromMirror(json, undefined, 'book', 1, 'hash', ...chapter), null, 'another chapter');
	assert.equal(stateFromMirror(json, undefined, 'book', 0, 'other', ...chapter), null, 'another text');
	assert.equal(stateFromMirror('{', undefined, 'book', 0, 'hash', ...chapter), null, 'broken JSON');
	assert.equal(stateFromMirror(null, undefined, 'book', 0, 'hash', ...chapter), null, 'no mirror');
});

test('progress for another text, range or shape is ignored', () => {
	const record = toRecord('book', 0, 'hash', new Engine(text, { chapter }).state());
	assert.equal(fromRecord(undefined, 'hash', ...chapter), null);
	assert.equal(fromRecord(record, 'other', ...chapter), null);
	assert.equal(fromRecord(record, 'hash', 0, 59), null);
	assert.equal(fromRecord({ ...record, ops: new Uint8Array(1) }, 'hash', ...chapter), null);
	assert.equal(fromRecord({ ...record, keys: { ...record.keys, code: new Uint16Array(1) } }, 'hash', ...chapter), null);
});

test('progress of a changed text moves to its saved context, else to an estimate the user confirms', () => {
	const recordAt = (offset: number, context = text.slice(offset, offset + PROGRESS_CONTEXT_CHARS)) =>
		toRecord('book', 0, 'hash', new Engine(text, { chapter }).state(), undefined, { offset, context, updatedAt: 1, sessionId: 's' });
	const changed = 'Title\nA new opening line.\nIt was the best of times, it was the worst of times.\nNext';
	const changedChapter = [6, changed.indexOf('\nNext')] as const;
	const worst = text.indexOf('it was the worst');
	assert.deepEqual(remapProgress(recordAt(worst), changed, ...changedChapter), { offset: changed.indexOf('it was the worst'), exact: true });
	const otherChapterFix = text.replace('Next', 'Nest');
	assert.deepEqual(remapProgress(recordAt(text.indexOf('times.'), 'times'), otherChapterFix, ...chapter), { offset: otherChapterFix.indexOf('times.'), exact: true }, 'the match nearest the old offset');
	const typoFix = changed.replace('times.', 'times!');
	assert.deepEqual(remapProgress(recordAt(text.indexOf('the best')), typoFix, ...changedChapter), { offset: typoFix.indexOf('the best'), exact: true }, 'an edit in the second half of the context');
	const rewritten = 'Title\nFirst paragraph here.\nSecond paragraph, quite different now.\nNext';
	const rewrittenChapter = [6, rewritten.indexOf('\nNext')] as const;
	assert.deepEqual(remapProgress(recordAt(worst), rewritten, ...rewrittenChapter), { offset: rewritten.indexOf('Second'), exact: false }, 'the paragraph at the same share');
	assert.deepEqual(remapProgress(recordAt(chapter[1]), rewritten, ...rewrittenChapter), { offset: rewrittenChapter[1], exact: true }, 'a finished chapter stays finished');
	assert.deepEqual(remapProgress(recordAt(worst), rewritten, ...rewrittenChapter, rewritten.indexOf('quite')), { offset: rewritten.indexOf('quite'), exact: true }, 'the remap chain wins over the context search');
	assert.deepEqual(remapProgress(recordAt(worst), changed, ...changedChapter, 0), { offset: changed.indexOf('it was the worst'), exact: true }, 'a chained offset in another chapter falls back to the context');
	assert.equal(remapProgress(toRecord('book', 0, 'hash', new Engine(text, { chapter }).state()), changed, ...changedChapter), null, 'a record saved before positions');
	const resumed = skippedState(...changedChapter, changed.indexOf('it was the worst'));
	assert.equal(new Engine(changed, { chapter: changedChapter, state: resumed }).cursor(), resumed.anchor);
});

test('a restarted chapter keeps typing before the anchor, skips untyped chars before it and clears the rest', () => {
	const engine = new Engine(text, { chapter });
	for (const character of text.slice(chapter[0], chapter[0] + 20)) engine.key(character, 0);
	const typed = engine.state();
	const committed = typed.ops.findIndex(op => op === OP.NONE);
	assert.ok(committed > 4, 'the engine committed some typing');
	const back = restartedState(typed, ...chapter, chapter[0] + 3);
	assert.deepEqual([...back.ops.subarray(0, 3)], [...typed.ops.subarray(0, 3)]);
	assert.ok(back.ops.subarray(3).every(op => op === OP.NONE), 'typing after the anchor shows as untyped');
	assert.ok(back.keys.pos.every(pos => pos < chapter[0] + 3));
	assert.equal(back.emittedEnd, chapter[0] + 3, 'retyping is emitted again');
	const forward = restartedState(typed, ...chapter, chapter[0] + committed + 5);
	assert.deepEqual([...forward.ops.subarray(0, committed)], [...typed.ops.subarray(0, committed)]);
	assert.ok(forward.ops.subarray(committed, committed + 5).every(op => op === OP.SKIP), 'untyped chars before the anchor are skipped');
	assert.equal(new Engine(text, { chapter, state: forward }).cursor(), forward.anchor);
	assert.deepEqual(restartedState(null, ...chapter, chapter[0] + 2), skippedState(...chapter, chapter[0] + 2));
});

test('counted flags round-trip with the progress, and missing or malformed flags read as clear', () => {
	const length = chapter[1] - chapter[0];
	const flags = new Uint8Array(length).fill(5);
	const record = structuredClone(toRecord('book', 0, 'hash', new Engine(text, { chapter }).state(), flags));
	assert.deepEqual(flagsFromRecord(record, ...chapter), flags);
	assert.deepEqual(flagsFromRecord(undefined, ...chapter), new Uint8Array(length));
	assert.deepEqual(flagsFromRecord({ ...record, positionFlags: new Uint8Array(1) }, ...chapter), new Uint8Array(length));
});

/** Runs `upgrade` on a fake database that already has `existing` stores; returns every store with its indexes. */
function upgradeFrom(oldVersion: number, existing: string[]): Map<string, string[]> {
	const stores = new Map<string, string[]>(existing.map((name) => [name, []]));
	// The fake cursor request never fires, so record-converting steps see empty stores.
	const store = (name: string) => ({ createIndex: (index: string) => void stores.get(name)!.push(index), openCursor: () => ({}) });
	const result = { createObjectStore: (name: string) => { assert.ok(!stores.has(name), `${name} created twice`); stores.set(name, []); return store(name); } };
	upgrade({ result, transaction: { objectStore: store } } as unknown as IDBOpenDBRequest, oldVersion);
	return stores;
}

test('upgrade builds the same schema from scratch and from version 3', () => {
	assert.equal(DB_VERSION, 6);
	const fresh = upgradeFrom(0, []);
	assert.deepEqual(upgradeFrom(3, ['progress', 'books', 'covers']), fresh);
	assert.deepEqual([...fresh.keys()].sort(), ['books', 'chapters', 'confusion', 'covers', 'daily', 'dayUnits', 'meta', 'pdfs', 'physKeys', 'progress', 'rawChunks', 'sessions', 'units']);
	assert.deepEqual(fresh.get('progress'), ['bookId']);
	assert.deepEqual(fresh.get('sessions'), ['bookStarted', 'day']);
	assert.deepEqual(upgradeFrom(DB_VERSION, ['progress']), new Map([['progress', []]]));
});

test('write buffer flushes at the commit limit, after idle, on demand, and retries failed events', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const written: Batch[] = [];
	let fail = false;
	const errors: unknown[] = [];
	let prepared = 0;
	const buffer = new WriteBuffer(batch => {
		prepared++;
		return async () => {
			if (fail) throw new Error('quota');
			written.push(batch);
		};
	}, (error) => { errors.push(error); }, 3, 5000);
	const op = (pos: number): OpEvent => ({ type: 'op', op: OP.MATCH, pos, expected: 'a', typed: null, t: pos, erased: false, retype: false });
	const key = (pos: number): KeyEvent => ({ t: pos, key: 'a', pos, verdict: OP.MATCH });

	buffer.add({ ops: [op(0), { type: 'rewind', pos: 0 }], keys: [key(1)] });
	buffer.add({ ops: [op(0), op(1)], keys: [key(2)] });
	assert.equal(written.length, 1, 'third op commit flushes; rewind does not count');
	assert.equal(written[0]!.ops.length, 4);
	await Promise.resolve();

	buffer.add({ ops: [], keys: [key(3)] });
	t.mock.timers.tick(4999);
	buffer.add({ ops: [], keys: [key(4)] });
	t.mock.timers.tick(4999);
	assert.equal(written.length, 1, 'input restarts the idle timer');
	t.mock.timers.tick(1);
	assert.deepEqual(written[1]!.keys.map((k) => k.pos), [3, 4]);
	await Promise.resolve();

	buffer.flush();
	assert.equal(written.length, 2, 'empty buffer writes nothing');

	fail = true;
	buffer.add({ ops: [op(2)], keys: [key(5)] });
	buffer.flush();
	await Promise.resolve();
	await Promise.resolve();
	assert.equal(errors.length, 1);
	fail = false;
	buffer.add({ ops: [op(3)], keys: [key(6)] });
	buffer.flush();
	await Promise.resolve();
	assert.equal(prepared, 4);
	assert.deepEqual(written.slice(2).flatMap(batch => batch.keys.map(k => k.pos)), [5, 6], 'failed events retry first');
	assert.deepEqual(written.slice(2).flatMap(batch => batch.ops.map(o => o.pos)), [2, 3]);
});

test('session starts at first input, after a book change and after a long idle gap', () => {
	const clock = new SessionClock();
	const t0 = new Date(2026, 11, 11, 23, 59).getTime();
	const first = clock.input(t0, 'a', 'hash', 100, 1);
	assert.ok(first);
	assert.equal(first.day, '2026-12-11');
	assert.equal(first.startOffset, 100);
	assert.equal(clock.input(t0 + SESSION_IDLE_MS, 'a', 'hash', 105, 1), undefined, 'gap of exactly the limit continues');
	assert.equal(clock.input(t0 + 2 * SESSION_IDLE_MS, 'a', 'hash', 110, 1), undefined, 'gaps are measured from the last input');
	const idle = clock.input(t0 + 3 * SESSION_IDLE_MS + 1, 'a', 'hash', 120, 1);
	assert.equal(idle?.day, '2026-12-12');
	assert.notEqual(idle.sessionId, first.sessionId);
	const switched = clock.input(t0 + 3 * SESSION_IDLE_MS + 2, 'b', 'other', 0, 1);
	assert.equal(switched?.bookId, 'b');
	assert.equal(clock.current, switched);
});

test('active time skips idle gaps and pauses', () => {
	const clock = new SessionClock();
	const header = clock.input(1000, 'a', 'hash', 0, 1)!;
	assert.equal(header.activeMs, 0, 'timer starts at the first input');
	for (let t = 1200; t <= 3000; t += 200) clock.input(t, 'a', 'hash', 0, 1);
	assert.equal(header.activeMs, 2000);
	clock.input(3000 + IDLE_MIN_MS + 1, 'a', 'hash', 0, 1);
	assert.equal(header.activeMs, 2000, 'gap over the floor is idle');
	clock.input(5001 + 1500, 'a', 'hash', 0, 1);
	assert.equal(header.activeMs, 3500, 'gap under the floor is active');
	clock.pause();
	clock.input(6501 + 100, 'a', 'hash', 0, 1);
	assert.equal(header.activeMs, 3500, 'gap across a pause is idle');
});

test('beat phases fill the session histogram from edge to edge', () => {
	const clock = new SessionClock();
	const header = clock.input(1000, 'book', 'hash', 0, 1)!;
	assert.equal(header.beatPhaseHistogram, undefined, 'absent without the metronome');
	for (const phase of [0, 0.05, -0.04, 0.3, -0.5, 0.5]) clock.beat(phase);
	assert.equal(header.beatPhaseHistogram!.reduce((sum, count) => sum + count, 0), 6);
	assert.equal(header.beatPhaseHistogram![0], 1, '-0.5 lands in the first bucket');
	assert.equal(header.beatPhaseHistogram![BEAT_PHASE_BUCKETS - 1], 1, '0.5 lands in the last bucket');
});

test('idle threshold is 6 x median of recent active gaps', () => {
	const idle = new IdleDetector();
	assert.equal(idle.threshold(), IDLE_MIN_MS);
	let t = 0;
	idle.input(t);
	for (let i = 0; i < 60; i++) idle.input(t += 500);
	assert.equal(idle.threshold(), 3000);
	assert.equal(idle.input(t += 2900), 2900);
	assert.equal(idle.input(t += 3001), 0);
});

test('ulid sorts by time and has 26 Crockford chars', () => {
	const a = ulid(1_700_000_000_000);
	const b = ulid(1_700_000_000_001);
	assert.match(a, /^[0-9A-HJKMNP-TV-Z]{26}$/);
	assert.ok(a.slice(0, 10) < b.slice(0, 10));
	assert.equal(ulid(0).slice(0, 10), '0000000000');
	assert.equal(ulid(2 ** 48 - 1).slice(0, 10), '7ZZZZZZZZZ');
});
