import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clickSamples, KeySound } from './sound.ts';

test('key click stays quiet and fades out', () => {
	const samples = clickSamples(48000);
	assert.ok(samples.length > 0);
	const peak = Math.max(...samples.map(Math.abs));
	assert.ok(peak > 0 && peak < 0.2, `peak ${peak}`);
	assert.ok(Math.abs(samples[samples.length - 1]!) < 0.001);
});

test('key sound without Web Audio does nothing', () => {
	const sound = new KeySound();
	sound.enabled = true;
	assert.doesNotThrow(() => sound.play());
});
