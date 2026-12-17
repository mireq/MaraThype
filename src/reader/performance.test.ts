import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Timings } from './performance.ts';

test('reader timings keep the latest 1000 samples and count all calls', () => {
	const timings = new Timings();
	assert.equal(timings.summary().max, undefined);
	timings.add(2000);
	for (let duration = 1000; duration > 0; duration--) timings.add(duration);
	assert.deepEqual(timings.summary(), { count: 1001, p50: 500, p95: 950, max: 1000 });
	timings.add(0);
	assert.equal(timings.summary().max, 999);
});
