import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beatPhase, clickSamples, KeySound } from './sound.ts';

test('beat phase is the signed share of a beat to the nearest beat', () => {
	// 120 BPM: a beat every 0.5 s.
	assert.equal(beatPhase(0, 120), 0);
	assert.equal(beatPhase(1.05, 120), 0.10000000000000009);
	assert.ok(Math.abs(beatPhase(0.95, 120) + 0.1) < 1e-9);
	assert.equal(new KeySound().beatPhase(1000), undefined);
});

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
