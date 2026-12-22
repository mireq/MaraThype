import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WordSpeed, type WordPraise } from './wordSpeed.ts';

const text = 'word '.repeat(40);
const WORD_LENGTH = 5;

function typist() {
	const tracker = new WordSpeed();
	let cursor = 0;
	let time = 1_000_000;
	/** Types the next word and its space at `msPerKey`; returns the praise from the space. */
	function typeWord(msPerKey: number, { wrongKeyAt, backspaceAt }: { wrongKeyAt?: number; backspaceAt?: number } = {}): WordPraise | undefined {
		let praise: WordPraise | undefined;
		for (let index = 0; index < WORD_LENGTH; index++) {
			time += msPerKey;
			if (index === backspaceAt) {
				tracker.edit(time);
				time += msPerKey;
			}
			cursor++;
			praise = tracker.key(text, cursor, index !== wrongKeyAt, time);
		}
		return praise;
	}
	return { tracker, typeWord, pause: (ms: number) => (time += ms) };
}

function warmUp(typeWord: ReturnType<typeof typist>['typeWord']): void {
	// Slowing down, so no warm-up word beats the earlier ones.
	for (let index = 0; index < 12; index++) assert.equal(typeWord(200 + index * 5), undefined);
}

test('praises only clean words faster than the 75th percentile', () => {
	const { typeWord } = typist();
	warmUp(typeWord);
	assert.equal(typeWord(240), undefined);
	const praise = typeWord(150)!;
	assert.equal(praise.pos, 13 * WORD_LENGTH);
	assert.equal(praise.end, 13 * WORD_LENGTH + 4);
	assert.equal(praise.stars, 3);
	assert.equal(praise.praise, 'wow');
	assert.equal(Math.round(praise.wpm), 80);
});

test('first word, edited words, wrong keys and idle gaps get no praise', () => {
	const { typeWord, pause } = typist();
	assert.equal(typeWord(50), undefined);
	warmUp(typeWord);
	assert.equal(typeWord(100, { backspaceAt: 2 }), undefined);
	assert.equal(typeWord(100, { wrongKeyAt: 1 }), undefined);
	pause(10_000);
	assert.equal(typeWord(100), undefined);
	assert.ok(typeWord(100));
});

test('restart drops the open word', () => {
	const { tracker, typeWord } = typist();
	warmUp(typeWord);
	tracker.restart();
	assert.equal(typeWord(100), undefined);
	assert.ok(typeWord(100));
});
