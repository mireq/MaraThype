import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LATENCY_BUCKETS, latencyBucket, PHYSICAL_KEY_ORDER, WORD_ORDER, type ChapterRecord, type DailyRecord, type DayUnitRecord } from './stats.ts';
import { BEAT_PHASE_BUCKETS, SessionClock, type SessionHeader } from './storage.ts';
import { activityDays, chapterRecordsSinceReset, combinations, dayTotals, defaultRange, errorTypeBreakdown, hesitationPoints, joinSessions, keyboardMap, metronomeAccuracy, MIN_WORD_ATTEMPTS, PAGE_CHARS, problemWords, warmUpCurve, MIN_KEY_SAMPLES, progressPoints, sampleWords, sessionChart, sessionInChapter } from './views.ts';
import type { TrainingNeeds } from './weakKeys.ts';

test('session chart smooths speed over the trailing 30 s and keeps errors per bucket', () => {
	// 50 chars in each 5 s bucket of full activity is 120 WPM.
	const chars = [50, 50, 50, 50, 50, 50, 0, 0, 0, 0, 0, 0, 0];
	const activeMs = [5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 0];
	const points = sessionChart(1000, { chars, errors: [0, 2], activeMs });
	assert.equal(points.length, 13);
	assert.equal(points[1]!.t0, 6000);
	assert.deepEqual(points.map(point => point.errors).slice(0, 3), [0, 2, 0]);
	assert.equal(points[5]!.wpm, 120);
	assert.equal(points[8]!.wpm, 60);
	assert.equal(points[11]!.wpm, 0);
	// The window holds only idle buckets from here.
	assert.equal(sessionChart(0, { chars: [10], errors: [], activeMs: [5000, 0, 0, 0, 0, 0, 0] })[6]!.wpm, null);
});

const session = (sessionId: string, startedAt: number, matchedChars: number, errors: number, activeMs: number): SessionHeader => ({
	sessionId, bookId: 'book', contentHash: 'hash', startedAt, day: '2026-12-22', startOffset: 0, engineVersion: 1, activeMs,
	errorsByType: {}, matchedChars, latencyHistogram: [], series: { chars: [], errors: [errors], activeMs: [] },
});

test('progress points are sorted, skip sessions without active time and trend by EWMA', () => {
	const points = progressPoints([session('b', 2, 100, 0, 60_000), session('a', 1, 180, 20, 60_000), session('idle', 3, 0, 0, 0)]);
	assert.deepEqual(points.map(point => point.sessionId), ['a', 'b']);
	assert.equal(points[0]!.wpm, 36);
	assert.equal(points[0]!.accuracy, 0.9);
	assert.equal(points[0]!.trendWpm, 36);
	const decay = 2 ** (-1 / 10);
	assert.ok(Math.abs(points[1]!.trendWpm - (36 * decay + 20) / (decay + 1)) < 1e-9);
	assert.ok(points[1]!.trendAccuracy > 0.9 && points[1]!.trendAccuracy < 1);
});

test('default range is the last 365 local days', () => {
	assert.deepEqual(defaultRange(new Date(2026, 11, 22, 12).getTime()), { from: '2025-12-23', to: '2026-12-22' });
});

test('keyboard map sums days per key and shades only keys with enough samples', () => {
	const histogram = (ms: number, count: number) => Object.assign(new Array<number>(LATENCY_BUCKETS).fill(0), { [latencyBucket(ms)]: count });
	const key = (day: string, code: string, attempts: number, errors: number, ms: number): DayUnitRecord => ({ day, order: PHYSICAL_KEY_ORDER, gram: code, attempts, errors, latencyHistogram: histogram(ms, attempts) });
	const keys = keyboardMap([
		key('2026-12-21', 'KeyA', 15, 0, 100), key('2026-12-22', 'KeyA', 15, 3, 100),
		key('2026-12-22', 'KeyB', 40, 0, 300),
		key('2026-12-22', 'KeyC', 40, 4, 200),
		key('2026-12-22', 'KeyD', MIN_KEY_SAMPLES - 1, 0, 900),
	]);
	assert.deepEqual(keys.map(({ code, n }) => [code, n]), [['KeyA', 30], ['KeyB', 40], ['KeyC', 40], ['KeyD', 19]]);
	assert.equal(keys[0]!.errorRate, 0.1);
	assert.ok(Math.abs(keys[0]!.medianMs! - 100) < 10);
	assert.deepEqual(keys.map(({ speedShade }) => speedShade), [0, 1, 0.5, undefined]);
	assert.deepEqual(keys.map(({ errorShade }) => errorShade), [0.5, 0, 0.5, undefined]);
});

test('keyboard speed ranks medians after excluding fast and slow outliers per key', () => {
	const key = (gram: string, samples: [number, number][]): DayUnitRecord => {
		const latencyHistogram = new Array<number>(LATENCY_BUCKETS).fill(0);
		for (const [milliseconds, count] of samples) latencyHistogram[latencyBucket(milliseconds)] = count;
		return { day: '2026-12-22', order: PHYSICAL_KEY_ORDER, gram, attempts: 24, errors: 0, latencyHistogram };
	};
	const fast = key('KeyA', [[10, 4], [100, 9], [160, 11]]);
	const slow = key('KeyB', [[100, 11], [160, 9], [2000, 4]]);
	const middle = key('KeyC', [[115, 24]]);
	const keys = keyboardMap([fast, slow, middle]);
	assert.deepEqual(keys.map(key => key.speedShade), [1, 0, 0.5]);
	assert.equal(fast.latencyHistogram[latencyBucket(10)], 4);
	assert.equal(slow.latencyHistogram[latencyBucket(2000)], 4);
});

test('sample words take whole words around the gram, distinct, across a space', () => {
	const text = 'The theory, then the other theory.\nOn the\ttable';
	assert.deepEqual(sampleWords(text, 'he'), ['The', 'theory,', 'then']);
	assert.deepEqual(sampleWords(text, 'e t', 5), ['The theory,']);
	assert.deepEqual(sampleWords(text, 'ta'), ['table']);
	assert.deepEqual(sampleWords(text, 'xyz'), []);
});

test('combinations add sample words and rates to the weak grams', () => {
	const weak = { gram: 'th', attempts: 50, errors: 5, latencySamples: 40, medianMs: 180, shrunkErrorRate: 0.1, shrunkLogLatency: 5, weakness: 1.2 };
	const training: TrainingNeeds = { chars: [], bigrams: [weak], trigrams: [], confusions: [] };
	assert.deepEqual(combinations(training, 'this other'), { bigrams: [{ gram: 'th', n: 50, errorRate: 0.1, medianMs: 180, score: 1.2, examples: ['this', 'other'] }], trigrams: [] });
});

const daily = (day: string, deviceId: string, attempts: number, errors: number, errorsByType: DailyRecord['errorsByType']): DailyRecord => ({ day, deviceId, sessions: 1, activeMs: 60_000, attempts, errors, matchedChars: attempts - errors, errorsByType });

test('day totals sum devices per day, oldest first, with pages and accuracy', () => {
	const totals = dayTotals([daily('2026-12-22', 'b', 900, 9, {}), daily('2026-12-21', 'a', 300, 0, {}), daily('2026-12-22', 'a', 900, 9, {})]);
	assert.deepEqual(totals.map(({ day, sessions, chars }) => [day, sessions, chars]), [['2026-12-21', 1, 300], ['2026-12-22', 2, 1800]]);
	assert.equal(totals[1]!.pages, 1800 / PAGE_CHARS);
	assert.equal(totals[1]!.accuracy, 0.99);
	assert.equal(totals[1]!.wpm, (1800 - 18) / 2 / 5);
});

test('activity days fill the range and shade days against the busiest one', () => {
	const days = activityDays(dayTotals([daily('2026-12-21', 'a', 100, 0, {}), daily('2026-12-22', 'a', 400, 0, {})]), { from: '2026-12-20', to: '2026-12-22' });
	assert.deepEqual(days.map(({ day, weekday, chars, level }) => [day, weekday, chars, level]), [['2026-12-20', 6, 0, 0], ['2026-12-21', 0, 100, 1], ['2026-12-22', 1, 400, 4]]);
});

test('error-type breakdown sums the range, most common first', () => {
	assert.deepEqual(errorTypeBreakdown([daily('2026-12-21', 'a', 100, 3, { substitution: 2, omission: 1 }), daily('2026-12-22', 'a', 100, 1, { omission: 1 })]),
		[{ type: 'omission', count: 2, share: 0.5 }, { type: 'substitution', count: 2, share: 0.5 }]);
	assert.deepEqual(errorTypeBreakdown([]), []);
});

test('warm-up curve pools sessions per minute and skips idle minutes', () => {
	// Session one types the first minute at 60 WPM; session two types minutes one and three at 120 WPM with 10 errors in minute one.
	const minute = (chars: number, errors: number) => ({ chars: [chars, ...new Array<number>(11).fill(0)], errors: [errors, ...new Array<number>(11).fill(0)], activeMs: new Array<number>(12).fill(5000) });
	const idle = { chars: new Array<number>(12).fill(0), errors: new Array<number>(12).fill(0), activeMs: new Array<number>(12).fill(0) };
	const join = (...minutes: SessionHeader['series'][]) => ({ chars: minutes.flatMap(part => part.chars), errors: minutes.flatMap(part => part.errors), activeMs: minutes.flatMap(part => part.activeMs) });
	const first = { ...session('one', 0, 0, 0, 60_000), series: minute(300, 0) };
	const second = { ...session('two', 0, 0, 0, 120_000), series: join(minute(600, 10), idle, minute(600, 0)) };
	assert.deepEqual(warmUpCurve([first, second]), [
		{ minute: 0, sessions: 2, wpm: 90, accuracy: 900 / 910 },
		{ minute: 2, sessions: 1, wpm: 120, accuracy: 1 },
	]);
});

const wordDay = (day: string, word: string, attempts: number, errors: number, ms: number): DayUnitRecord => ({ day, order: WORD_ORDER, gram: word, attempts, errors, latencyHistogram: Object.assign(new Array<number>(LATENCY_BUCKETS).fill(0), { [latencyBucket(ms)]: attempts }) });

test('problem words rank by error rate over the range, skipping rare and clean words', () => {
	const words = problemWords([wordDay('2026-12-21', 'their', 5, 1, 150), wordDay('2026-12-22', 'their', 5, 3, 150), wordDay('2026-12-22', 'which', 10, 2, 150), wordDay('2026-12-22', 'the', 50, 0, 150), wordDay('2026-12-22', 'rare', MIN_WORD_ATTEMPTS - 1, 4, 150)]);
	assert.deepEqual(words.map(({ word, n, errorRate }) => [word, n, errorRate]), [['their', 10, 0.4], ['which', 10, 0.2]]);
});

test('hesitation points are words slower to start than the median word', () => {
	const points = hesitationPoints([wordDay('2026-12-22', 'the', 50, 0, 150), wordDay('2026-12-22', 'of', 30, 0, 150), wordDay('2026-12-22', 'whom', 10, 0, 600), wordDay('2026-12-22', 'rare', 2, 0, 900)]);
	assert.deepEqual(points.map(({ word }) => word), ['whom']);
	assert.ok(points[0]!.ratio > 3.5 && points[0]!.ratio < 4.5);
	assert.deepEqual(hesitationPoints([]), []);
});

test('metronome accuracy pools beat phases of the sessions that used it', () => {
	const clock = new SessionClock();
	clock.input(1000, 'book', 'hash', 0, 1);
	for (const phase of [0, 0.05, -0.04, 0.3, -0.5, 0.5]) clock.beat(phase);
	const accuracy = metronomeAccuracy([clock.current!, session('off', 0, 10, 0, 1000)])!;
	assert.equal(accuracy.inputs, 6);
	assert.equal(accuracy.onBeatShare, 0.5);
	assert.equal(accuracy.phaseHistogram[0], 1, '-0.5 lands in the first bucket');
	assert.equal(accuracy.phaseHistogram[BEAT_PHASE_BUCKETS - 1], 1, '0.5 lands in the last bucket');
	assert.equal(metronomeAccuracy([session('off', 0, 10, 0, 1000)]), undefined);
});

test('a reset chapter counts only its sessions after the reset; other chapters keep their aggregates', () => {
	const book = { textHash: 'hash', chapters: [{ start: 0, end: 100 }, { start: 100, end: 200 }, { start: 200, end: 300 }] };
	const aggregate = (chapter: number): ChapterRecord => ({ bookId: 'book', chapter, attempts: 50, errors: 5, matchedChars: 45, activeMs: 9000, lastTypedDay: '2026-12-01' });
	const sessions = [
		session('before', 10, 999, 9, 9000),
		session('after', 30, 90, 10, 60_000),
		{ ...session('other text', 40, 90, 0, 60_000), contentHash: 'old' },
		{ ...session('next chapter', 50, 90, 0, 60_000), startOffset: 100 },
	];
	const records = chapterRecordsSinceReset([aggregate(0), aggregate(1)], new Map([[0, 20], [2, 20]]), sessions, book);
	assert.deepEqual(records, [aggregate(1), { bookId: 'book', chapter: 0, attempts: 100, errors: 10, matchedChars: 90, activeMs: 60_000, lastTypedDay: '2026-12-22' }]);
	assert.deepEqual(chapterRecordsSinceReset([aggregate(0)], new Map([[0, 100]]), sessions, book), [], 'no typing since the reset leaves no record');
	const remaps = [{ from: 'old', to: 'hash', blocks: [[0, 150, 10]] as [number, number, number][] }];
	assert.equal(sessionInChapter(sessions[2]!, 'hash', book.chapters[1]!, remaps), true, 'a session of an older text counts where the remap chain moves it');
	assert.equal(sessionInChapter(sessions[2]!, 'hash', book.chapters[0]!, remaps), false);
	assert.equal(sessionInChapter(sessions[2]!, 'hash', book.chapters[1]!), false, 'without a chain an older text counts nowhere');
});

test('joined sessions sum in start order and put their series end to end', () => {
	const later = { ...session('b', 20, 30, 1, 4000), errorsByType: { omission: 1 }, latencyHistogram: [1, 2], series: { chars: [30], errors: [1], activeMs: [4000] } };
	const earlier = { ...session('a', 10, 50, 2, 9000), errorsByType: { omission: 1, insertion: 1 }, latencyHistogram: [3], series: { chars: [40, 10], errors: [2], activeMs: [5000, 4000] }, beatPhaseHistogram: [1] };
	const joined = joinSessions([later, earlier])!;
	assert.equal(joined.sessionId, 'a');
	assert.equal(joined.startedAt, 10);
	assert.equal(joined.activeMs, 13_000);
	assert.equal(joined.matchedChars, 80);
	assert.deepEqual(joined.errorsByType, { omission: 2, insertion: 1 });
	assert.deepEqual(joined.latencyHistogram, [4, 2]);
	assert.deepEqual(joined.series, { chars: [40, 10, 30], errors: [2, 0, 1], activeMs: [5000, 4000, 4000] }, 'a short errors array is padded to its session length');
	assert.equal(joined.beatPhaseHistogram, undefined);
	assert.deepEqual(earlier.series.chars, [40, 10], 'the input is not changed');
	assert.equal(joinSessions([]), undefined);
});
