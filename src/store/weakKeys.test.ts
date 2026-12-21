import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HALF_LIFE, LATENCY_BUCKETS, latencyBucket, medianLogLatency, type UnitRecord } from './stats.ts';
import { scoreWeakKeys } from './weakKeys.ts';

function unit(gram: string, attempts: number, errors: number, latency?: number): UnitRecord {
	const latencyHistogram = new Array<number>(LATENCY_BUCKETS).fill(0);
	if (latency) latencyHistogram[latencyBucket(latency)] = attempts;
	return {
		gram, order: gram.length, attempts, errors, corrected: 0, errorsByType: {}, latencyHistogram,
		decayedAttempts: attempts, decayedErrors: errors, decayedLatencySamples: latency ? attempts : 0,
		decayedLogLatencySum: latency ? attempts * Math.log(latency) : 0,
		charCounterAtUpdate: 1000, attemptCounters: Array.from({ length: Math.min(20, attempts) }, (_, index) => 1000 - index).reverse(),
	};
}

test('error priors use only the same order and decay to the query counter', () => {
	const records = [unit('a', 20, 10), unit('b', 180, 0), unit('ab', 100, 100)];
	const counter = 1000 + HALF_LIFE / 2;
	const { training } = scoreWeakKeys(records, [], counter, new Set());
	const weight = Math.SQRT1_2;
	const rate = (10 * weight + 30 * 0.05) / (20 * weight + 30);
	assert.ok(Math.abs(training.chars[0]!.weakness - Math.log2(rate / 0.05)) < 1e-12);
	assert.equal(training.chars[0]!.shrunkLogLatency, undefined);
	assert.deepEqual(training.bigrams, []);
	assert.deepEqual(scoreWeakKeys(records.toReversed(), [], counter, new Set()).training, training);
});

test('latency alone scores slow combinations against the pooled median', () => {
	const fast = unit('ab', 100, 0, 100);
	const slow = unit('cd', 30, 0, 400);
	const { training } = scoreWeakKeys([fast, slow, unit('a', 200, 0, 600)], [], 1000, new Set());
	const baseline = medianLogLatency(fast.latencyHistogram)!;
	const shrunk = (30 * Math.log(400) + 15 * baseline) / 45;
	assert.equal(training.bigrams[0]!.latencySamples, 30);
	assert.equal(training.bigrams[0]!.weakness, 2 * (shrunk - baseline) / Math.LN2);
	assert.deepEqual(training.chars, []);
});

test('hysteresis retains all qualified units until exit or expiry of the twentieth attempt', () => {
	const records = [...'abcdef'].map(letter => unit(letter.repeat(3), 20, 10));
	const score = (otherAttempts: number, previous: string[], counter = 1000) =>
		scoreWeakKeys([...records, unit('xyz', otherAttempts, 0)], [], counter, new Set(previous));
	const { training, weakGrams } = score(300, []);
	assert.equal(training.trigrams.length, 5);
	assert.equal(weakGrams.length, 6);
	assert.equal(score(100, []).weakGrams.length, 0);
	assert.equal(score(100, weakGrams).weakGrams.length, 6);
	assert.equal(score(50, weakGrams).weakGrams.length, 0);
	assert.equal(score(300, weakGrams, 980 + HALF_LIFE).weakGrams.length, 6);
	assert.equal(score(300, weakGrams, 981 + HALF_LIFE).weakGrams.length, 0);
});

test('recent confusion pairs outrank more frequent old pairs without changing stored counts', () => {
	const old = { expected: 'a', typed: 'b', count: 10, decayedCount: 10, charCounterAtUpdate: 10 };
	const recent = { ...old, typed: 'c', count: 6, decayedCount: 6, charCounterAtUpdate: 10 + HALF_LIFE };
	const { training } = scoreWeakKeys([], [old, recent], 10 + HALF_LIFE, new Set());
	assert.deepEqual(training.confusions.map(pair => [pair.typed, pair.count, pair.decayedCount]), [['c', 6, 6], ['b', 10, 5]]);
	assert.equal(old.decayedCount, 10);
});
