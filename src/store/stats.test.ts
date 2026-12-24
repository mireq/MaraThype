import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Engine, OP, type Op, type OpEvent } from '../engine/engine.ts';
import { MARKER } from './rawlog.ts';
import { addSeriesActiveTime, CharStats, consistency,DAY_TRIGRAM_CAP, dayUnitDeltas, HALF_LIFE, LATENCY_BUCKETS, latencyBucket, mergeChapter, mergeConfusion, mergeDaily, mergeDayUnit, mergePhysicalKey, mergeUnit, PHYSICAL_KEY_ORDER, rhythm, SERIES_BUCKET_MS, speed, trigramsOverCap, withSeriesCounts, WORD_ORDER, type StatsDelta, type UnitDelta } from './stats.ts';

const text = 'Title\nIt was the best of times, it was the worst of times, it was the age of wisdom.\nNext';
const chapter = [6, 88] as const;

/** Types `typed` at 100 ms per key and returns the stats of everything committed. */
function typeAndCollect(typed: string): StatsDelta {
	const engine = new Engine(text, { chapter });
	const stats = new CharStats();
	let t = 1000;
	for (const ch of typed) engine.key(ch, t += 100);
	return stats.add(engine.drain());
}

const histogramTotal = (histogram: number[]): number => histogram.reduce((total, count) => total + count, 0);
const unitsOfOrder = (delta: StatsDelta, order = 1): UnitDelta[] => [...delta.units].filter(([gram]) => gram.length === order).map(([, unit]) => unit);
const latencySamples = (delta: StatsDelta): number => unitsOfOrder(delta).reduce((total, unit) => total + histogramTotal(unit.latencyHistogram), 0);
const sumOverUnits = (delta: StatsDelta, field: 'attempts' | 'errors' | 'corrected', order = 1): number => unitsOfOrder(delta, order).reduce((total, unit) => total + unit[field], 0);
const errorsByType = (delta: StatsDelta, order = 1): Record<string, number> => {
	const total: Record<string, number> = {};
	for (const unit of unitsOfOrder(delta, order)) for (const [type, count] of Object.entries(unit.errorsByType)) total[type] = (total[type] ?? 0) + count;
	return total;
};

test('all-match text gives attempts, no errors and one latency sample per char after the first', () => {
	const delta = typeAndCollect('It was the best of times, it was the worst of times,');
	assert.equal(delta.attempts, sumOverUnits(delta, 'attempts'));
	assert.ok(delta.attempts > 30, `committed ${delta.attempts}`);
	assert.equal(sumOverUnits(delta, 'errors'), 0);
	const t = delta.units.get('t')!;
	assert.equal(t.latencyHistogram[latencyBucket(100)], t.attempts);
	assert.equal(histogramTotal(delta.units.get('I')!.latencyHistogram), 0, 'first key has no latency');
});

test('mistake types land on the expected char, one error per position', () => {
	const delta = typeAndCollect('It wsa the bestof tmes, it xas the  worst of times, it was the age of');
	assert.deepEqual(errorsByType(delta), { transposition: 1, missedSpace: 1, omission: 1, substitution: 1, extraSpace: 1 });
	assert.deepEqual(delta.errorsByType, errorsByType(delta), 'batch distribution counts each position once');
	assert.equal(sumOverUnits(delta, 'errors'), 5);
	assert.equal(delta.units.get('a')!.errorsByType.transposition, 1, 'transposition counts on the first char');
	assert.equal(delta.units.get('w')!.errorsByType.substitution, 1);
	assert.equal(delta.units.get('i')!.errorsByType.omission, 1);
	// The engine aligns the doubled space as an extra before the reference space.
	assert.equal(delta.units.get(' ')!.errorsByType.extraSpace, 1, 'extra space counts on the next expected char');
});

test('a mistake fixed by backspace is an error and a correction', () => {
	const engine = new Engine(text, { chapter });
	const stats = new CharStats();
	let t = 1000;
	for (const ch of 'It wx') engine.key(ch, t += 100);
	engine.backspace(t += 100);
	for (const ch of 'as the best of times, it was the') engine.key(ch, t += 100);
	const delta = stats.add(engine.drain());
	const a = delta.units.get('a')!;
	assert.equal(a.corrected, 1);
	assert.equal(sumOverUnits(delta, 'errors'), 1);
	assert.equal(sumOverUnits(delta, 'corrected'), 1);
	assert.equal(histogramTotal(a.latencyHistogram), a.attempts - 1, 'the key after a backspace has no latency');
});

test('a retyped position counts its error and its correction at most once, also after a reload (S1.8)', () => {
	let stats = new CharStats();
	const op = (op: Op, pos: number, expected: string, erased: boolean, retype: boolean): OpEvent =>
		({ type: 'op', op, pos, expected, typed: op === OP.DEL ? null : expected, t: null, erased, retype });
	const rewind: OpEvent = { type: 'rewind', pos: 10 };
	const totals = { attempts: 0, errors: 0, corrected: 0, bigramErrors: 0 };
	const add = (ops: OpEvent[]): void => {
		const delta = stats.add({ ops, keys: [] });
		totals.attempts += sumOverUnits(delta, 'attempts');
		totals.errors += sumOverUnits(delta, 'errors');
		totals.corrected += sumOverUnits(delta, 'corrected');
		totals.bigramErrors += sumOverUnits(delta, 'errors', 2);
	};
	// 10 missed, 11 clean, 12 a substitution.
	add([op(OP.DEL, 10, 'a', false, false), op(OP.MATCH, 11, 'b', false, false), op(OP.SUB, 12, 'c', false, false)]);
	assert.deepEqual(totals, { attempts: 3, errors: 2, corrected: 0, bigramErrors: 1 });
	// Page reload: the flags come back from the saved progress.
	const saved = stats.flags(10, 13);
	stats = new CharStats();
	stats.restoreFlags(10, saved);
	// Wipe and retype: 10 missed again, 11 wrong then fixed, 12 fixed. Only 11 adds an error and only 11 and 12 add a correction.
	add([rewind, op(OP.DEL, 10, 'a', false, true), op(OP.MATCH, 11, 'b', true, true), op(OP.MATCH, 12, 'c', true, true)]);
	assert.deepEqual(totals, { attempts: 3, errors: 3, corrected: 2, bigramErrors: 2 });
	// A second wipe over the same positions adds nothing.
	add([rewind, op(OP.DEL, 10, 'a', false, true), op(OP.MATCH, 11, 'b', true, true), op(OP.MATCH, 12, 'c', true, true)]);
	assert.deepEqual(totals, { attempts: 3, errors: 3, corrected: 2, bigramErrors: 2 });
});

test('an idle gap and a pause exclude the next latency', () => {
	const engine = new Engine(text, { chapter });
	const stats = new CharStats();
	let t = 1000;
	const type = (typed: string): void => { for (const ch of typed) engine.key(ch, t += 100); };
	type('It was the best of ');
	t += 10_000;
	type('times, it was the worst of ');
	const beforePause = stats.add(engine.drain());
	const pause = stats.add({ ops: [], keys: [{ t: t += 50, key: MARKER.PAUSE_HIDDEN, pos: 0, verdict: OP.NONE }] });
	assert.equal(pause.attempts, 0, 'a marker is not an attempt');
	type('times, it was the age of wisdom.');
	const afterPause = stats.add(engine.drain());
	const steady = typeAndCollect('It was the best of times, it was the worst of times, it was the age of wisdom.');
	assert.equal(beforePause.attempts + afterPause.attempts, steady.attempts);
	assert.equal(latencySamples(beforePause) + latencySamples(afterPause), latencySamples(steady) - 2);
	assert.equal(beforePause.units.get('t')!.latencyHistogram[latencyBucket(10_100)], 0, 'idle gap is not a sample');
});

test('decayed counters weigh older chars down and merge across batches', () => {
	const unitDelta = (attempts: number, decayedAttempts: number): UnitDelta => ({
		attemptCounters: [0],
		attempts,
		errors: 0,
		corrected: 0,
		errorsByType: { omission: 1 },
		latencyHistogram: new Array<number>(LATENCY_BUCKETS).fill(1),
		decayedAttempts,
		decayedErrors: 0,
		decayedLogLatencySum: 0,
		decayedLatencySamples: 0,
	});
	const first = mergeUnit(undefined, 'a', unitDelta(1, 1), 10);
	assert.equal(first.charCounterAtUpdate, 10);
	const second = mergeUnit(first, 'a', unitDelta(1, 1), 10 + HALF_LIFE);
	assert.equal(second.attempts, 2);
	assert.deepEqual(second.attemptCounters, [10, 10 + HALF_LIFE]);
	assert.deepEqual(first.attemptCounters, [10]);
	assert.equal(second.decayedAttempts, 1.5, 'one half-life halves the old count');
	assert.equal(second.errorsByType.omission, 2);
	assert.equal(second.latencyHistogram[0], 2);
	assert.equal(first.decayedAttempts, 1, 'merge does not change the old record');
});

test('bigrams and trigrams count at their last char, one per consecutive run', () => {
	const delta = typeAndCollect('It was the best of times, it was the worst of times,');
	assert.equal(sumOverUnits(delta, 'attempts', 2), delta.attempts - 1);
	assert.equal(sumOverUnits(delta, 'attempts', 3), delta.attempts - 2);
	assert.equal(delta.units.get('th')!.attempts, 2);
	const he = delta.units.get('he')!;
	assert.equal(he.latencyHistogram[latencyBucket(100)], he.attempts);
	assert.equal(mergeUnit(undefined, 'the', delta.units.get('the')!, 0).order, 3);
});

test('gram errors follow the last char; a transposition counts on the swapped pair', () => {
	const delta = typeAndCollect('It wsa the best of tmes, it was the');
	assert.equal(delta.units.get('as')!.errorsByType.transposition, 1);
	assert.equal(delta.units.get('was')!.errorsByType.transposition, 1);
	assert.equal(delta.units.get('wa')!.errors, 0);
	assert.equal(delta.units.get('ti')!.errorsByType.omission, 1);
	assert.equal(sumOverUnits(delta, 'errors', 2), 2);
	assert.equal(sumOverUnits(delta, 'errors', 3), 2);
});

test('a gram latency needs every earlier char typed right', () => {
	const delta = typeAndCollect('It wxs the best of times,');
	assert.equal(histogramTotal(delta.units.get('as ')!.latencyHistogram), 0);
	assert.equal(histogramTotal(delta.units.get('s ')!.latencyHistogram), 1);
});

test('a committed substitution counts as a confusion pair and merges with decay', () => {
	const delta = typeAndCollect('It wsa the bestof tmes, it xas the  worst of times, it was the age of');
	assert.deepEqual([...delta.confusions.values()].map(({ expected, typed, count }) => [expected, typed, count]), [['w', 'x', 1]]);
	const first = mergeConfusion(undefined, delta.confusions.get('wx')!, 10);
	const second = mergeConfusion(first, { expected: 'w', typed: 'x', count: 1, decayedCount: 1 }, 10 + HALF_LIFE);
	assert.equal(second.count, 2);
	assert.equal(second.decayedCount, first.decayedCount / 2 + 1, 'one half-life halves the old count');
});

test('physical keys count the positions they produced, errors on the key pressed', () => {
	const engine = new Engine(text, { chapter });
	const stats = new CharStats();
	let t = 1000;
	const physical = (code: string) => ({ code, shift: false, alt: false, repeat: false, composed: false });
	for (const ch of 'It xas the best of times, it was the worst of times, it was the') engine.key(ch, t += 100, physical(ch === ' ' ? 'Space' : /[a-z]/i.test(ch) ? `Key${ch.toUpperCase()}` : ''));
	const delta = stats.add(engine.drain());
	const keyX = delta.physicalKeys.get('KeyX')!;
	assert.deepEqual([keyX.attempts, keyX.errors], [1, 1]);
	assert.equal(delta.physicalKeys.get('KeyW')!.errors, 0, 'the intended key takes no error');
	const keyT = delta.physicalKeys.get('KeyT')!;
	assert.equal(keyT.attempts, delta.units.get('t')!.attempts);
	assert.equal(histogramTotal(keyT.latencyHistogram), histogramTotal(delta.units.get('t')!.latencyHistogram));
	const merged = mergePhysicalKey(keyT, keyT);
	assert.deepEqual([merged.attempts, histogramTotal(merged.latencyHistogram)], [2 * keyT.attempts, 2 * histogramTotal(keyT.latencyHistogram)]);
});

test('speed counts matched chars over active time only', () => {
	const delta = typeAndCollect('It xas the best of times, it was the worst of times,');
	assert.equal(delta.matchedChars, delta.attempts - 1, 'the substitution is not a matched char');
	assert.deepEqual(speed([{ matchedChars: 300, activeMs: 60_000 }, { matchedChars: 200, activeMs: 40_000 }]), { cpm: 300, wpm: 60 });
	assert.deepEqual(speed([]), { cpm: 0, wpm: 0 });
});

test('rhythm is the median absolute deviation of log intervals', () => {
	const steady = typeAndCollect('It was the best of times, it was the worst of times,');
	assert.equal(histogramTotal(steady.latencyHistogram), latencySamples(steady));
	assert.ok(rhythm(steady.latencyHistogram)! < 1e-6, 'equal intervals');
	const histogram = new Array<number>(LATENCY_BUCKETS).fill(0);
	histogram[10] = 2;
	histogram[12] = 2;
	histogram[20] = 1;
	assert.ok(Math.abs(rhythm(histogram)! - Math.sqrt(1.5 ** 2 - 0.25 ** 2) * Math.log(1.125)) < 1e-9, 'median 12.25 inside bucket 12; half the samples within 1.5 buckets');
	assert.equal(rhythm(new Array<number>(LATENCY_BUCKETS).fill(0)), undefined);
	assert.ok(consistency(steady.latencyHistogram)! > 0.999999, 'steady typing is 100%');
	assert.ok(consistency(histogram)! < consistency(steady.latencyHistogram)!, 'spread lowers consistency');
	assert.equal(consistency(new Array<number>(LATENCY_BUCKETS).fill(0)), undefined);
});

test('daily counts add up per day and leave the old record alone', () => {
	const delta = typeAndCollect('It xas the best of times, it was the worst of times,');
	assert.equal(delta.errors, 1);
	const counts = { sessions: 1, activeMs: 5000, attempts: delta.attempts, errors: delta.errors, matchedChars: delta.matchedChars, errorsByType: delta.errorsByType };
	const first = mergeDaily(undefined, '2026-12-14', 'device', counts);
	const second = mergeDaily(first, '2026-12-14', 'device', { ...counts, sessions: 0 });
	assert.equal(second.sessions, 1);
	assert.equal(second.activeMs, 10_000);
	assert.equal(second.attempts, 2 * delta.attempts);
	assert.equal(second.errorsByType.substitution, 2);
	assert.equal(first.errorsByType.substitution, 1, 'merge does not change the old record');
	assert.equal(delta.errorsByType.substitution, 1, 'merge does not change the batch delta');
	assert.equal(speed([second]).cpm, 60_000 * 2 * delta.matchedChars / 10_000);
});

test('chapter counts add up and keep the latest typed day', () => {
	const counts = { attempts: 100, errors: 4, matchedChars: 96, activeMs: 20_000, lastTypedDay: '2026-12-14' };
	const first = mergeChapter(undefined, 'book', 2, counts);
	const second = mergeChapter(first, 'book', 2, { ...counts, lastTypedDay: '2026-12-13' });
	assert.deepEqual(second, { bookId: 'book', chapter: 2, attempts: 200, errors: 8, matchedChars: 192, activeMs: 40_000, lastTypedDay: '2026-12-14' });
	assert.equal(first.attempts, 100, 'merge does not change the old record');
});

test('day units hold chars, grams and physical keys of a flush', () => {
	const engine = new Engine(text, { chapter });
	let t = 1000;
	for (const ch of 'It xas the best of times, it was the worst') engine.key(ch, t += 100, { code: ch === ' ' ? 'Space' : `Key${ch.toUpperCase()}`, shift: false, alt: false, repeat: false, composed: false });
	const delta = new CharStats().add(engine.drain());
	const records = dayUnitDeltas(delta, '2026-12-14');
	const keyX = records.find(({ order, gram }) => order === PHYSICAL_KEY_ORDER && gram === 'KeyX')!;
	assert.deepEqual([keyX.attempts, keyX.errors], [1, 1]);
	const w = records.find(({ order, gram }) => order === 1 && gram === 'w')!;
	assert.deepEqual([w.attempts, w.errors], [delta.units.get('w')!.attempts, 1]);
	assert.ok(records.some(({ order, gram }) => order === 3 && gram === 'the'));
	const merged = mergeDayUnit(keyX, keyX);
	assert.deepEqual([merged.attempts, histogramTotal(merged.latencyHistogram)], [2, 2 * histogramTotal(keyX.latencyHistogram)]);
	assert.equal(keyX.attempts, 1, 'merge does not change the old record');
});

test('words count once per finished occurrence, lowercase, with one error and the first-char latency', () => {
	const delta = typeAndCollect('It xas the best of times, it was the worst');
	assert.deepEqual([delta.words.get('it')!.attempts, delta.words.get('it')!.errors], [2, 0]);
	// Commits lag behind the keys, so the second "was" and "worst" are not committed yet.
	assert.deepEqual([delta.words.get('was')!.attempts, delta.words.get('was')!.errors], [1, 1]);
	assert.equal(delta.words.get('times')!.attempts, 1);
	assert.equal(delta.words.has('worst'), false);
	assert.equal(histogramTotal(delta.words.get('it')!.latencyHistogram), 1, 'the first key of the session has no latency');
	assert.ok(dayUnitDeltas(delta, '2026-12-22').some(({ order, gram }) => order === WORD_ORDER && gram === 'it'));
});

test('a word ends at a non-word char, keeps inner apostrophes and is not counted again when retyped', () => {
	const stats = new CharStats();
	const op = (pos: number, expected: string, retype = false, code: Op = OP.MATCH): OpEvent => ({ type: 'op', op: code, pos, expected, typed: expected, t: null, erased: false, retype });
	const word = (start: number, retype = false) => [..."Don't' "].map((ch, i) => op(start + i, ch, retype));
	assert.deepEqual([...stats.add({ ops: word(10), keys: [] }).words.keys()], ["don't"]);
	assert.equal(stats.add({ ops: [{ type: 'rewind', pos: 10 }, ...word(10, true)], keys: [] }).words.size, 0);
	// A skip drops the word in progress.
	assert.equal(stats.add({ ops: [op(30, 'a'), op(31, 'b', false, OP.SKIP), op(32, ' ')], keys: [] }).words.size, 0);
});

test('a finished day drops trigrams beyond the cap, least typed first', () => {
	const record = (order: number, gram: string, attempts: number) => ({ day: '2026-12-14', order, gram, attempts, errors: 0, latencyHistogram: [] });
	const trigrams = Array.from({ length: DAY_TRIGRAM_CAP + 2 }, (_, i) => record(3, `t${String(i).padStart(4, '0')}`, i < 2 ? 1 : 5));
	const dropped = trigramsOverCap([record(1, 'a', 0), record(2, 'ab', 0), ...trigrams.toReversed()]);
	assert.deepEqual(dropped.map(({ gram }) => gram), ['t0000', 't0001']);
	assert.deepEqual(trigramsOverCap(trigrams.slice(2)), []);
	// Equal counts drop the higher gram, whatever the input order.
	const tied = Array.from({ length: DAY_TRIGRAM_CAP + 1 }, (_, i) => record(3, `t${String(i).padStart(4, '0')}`, 5));
	assert.deepEqual(trigramsOverCap(tied.toReversed()).map(({ gram }) => gram), [`t${DAY_TRIGRAM_CAP}`]);
});

test('grams with digits or other symbols are not counted', () => {
	const digitText = 'ab 1c d. It was the best of times, it was the worst of times.';
	const engine = new Engine(digitText, { chapter: [0, digitText.length] });
	let t = 1000;
	for (const ch of digitText) engine.key(ch, t += 100);
	const delta = new CharStats().add(engine.drain());
	assert.ok(delta.units.has('ab') && delta.units.has('c d') && delta.units.has('d. '));
	assert.deepEqual([...delta.units.keys()].filter((gram) => gram.length > 1 && gram.includes('1')), []);
});

test('session series counts chars and errors by key time and splits active gaps across buckets', () => {
	const delta = typeAndCollect('It xas the best of times, it was the worst of times,');
	assert.ok(delta.matchedChars > 30 && delta.errors === 1, `matched ${delta.matchedChars}, errors ${delta.errors}`);
	assert.equal([...delta.countsByKeyTime.values()].reduce((total, { chars }) => total + chars, 0), delta.matchedChars);
	assert.equal([...delta.countsByKeyTime.values()].reduce((total, { errors }) => total + errors, 0), delta.errors);
	// Keys come after 1000 ms, so a session started 5 s before has none in its first bucket.
	const series = withSeriesCounts({ chars: [], errors: [], activeMs: [] }, 1000 - SERIES_BUCKET_MS, delta.countsByKeyTime);
	assert.equal(series.chars[0], 0);
	assert.equal(series.chars.reduce((total, count) => total + count, 0), delta.matchedChars);
	assert.equal(series.errors.reduce((total, count) => total + count, 0), delta.errors);

	const split = { chars: [], errors: [], activeMs: [] };
	addSeriesActiveTime(split, 0, 11_000, 1500);
	assert.deepEqual(split.activeMs, [0, 500, 1000]);
	addSeriesActiveTime(split, 0, 10_000, 300);
	assert.deepEqual(split.activeMs, [0, 800, 1000], 'a gap ending on a bucket edge belongs to the bucket before');
});
