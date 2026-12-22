import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lazy } from './lazy.ts';

test('loads once and retries after a failure', async () => {
	let calls = 0;
	const load = lazy(async () => {
		calls++;
		if (calls === 1) throw new Error('offline');
		return calls;
	});
	await assert.rejects(load(), /offline/);
	assert.equal(await load(), 2);
	assert.equal(await load(), 2);
	assert.equal(calls, 2);
});
