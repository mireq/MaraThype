import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Engine } from '../engine/engine.ts';
import { lastMinuteWpm, sessionSummary } from './session.ts';

test('rolling WPM uses elapsed active time and drops matches a minute old', () => {
	const matches = [0, 1000, 2000, 3000, 4000];
	assert.equal(lastMinuteWpm(matches, 5000), 12);
	assert.equal(lastMinuteWpm(matches, 61000), 0.6);
	assert.equal(lastMinuteWpm(matches, 64000), 0);
});

test('session summary excludes restored and erased keys across the engine commit boundary', () => {
	const previous = 'Before ';
	const word = 'word ';
	const text = previous + word.repeat(750);
	const engine = new Engine(text, { chapter: [0, text.length] });
	let timestamp = 0;
	function typeThrough(words: number): string {
		const end = previous.length + words * word.length;
		while (timestamp < end) engine.key(text[timestamp]!, timestamp++);
		return sessionSummary(engine.state(), previous.length, 3);
	}
	assert.equal(typeThrough(0), '');
	assert.equal(typeThrough(1), 'You typed 1 word of Chapter 4.');
	assert.equal(typeThrough(249), 'You typed 249 words of Chapter 4.');
	assert.equal(typeThrough(250), 'You typed 1 page of Chapter 4.');
	assert.equal(typeThrough(750), 'You typed 3 pages of Chapter 4.');
	engine.deleteWord(timestamp);
	assert.equal(sessionSummary(engine.state(), previous.length, 3), 'You typed 2 pages of Chapter 4.');
});
