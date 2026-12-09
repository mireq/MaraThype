// Seeded fuzz on real book text (fixtures: Standard Ebooks Pride and Prejudice, CC0, rough paragraph text).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Engine, ERASED, OP } from './engine.ts';
import { typist } from './typist.ts';
import typingMap from './typing-map.json' with { type: 'json' };

const text = readFileSync(new URL('../fixtures/pride-and-prejudice.txt', import.meta.url), 'utf8');
const ERROR_WINDOW = 16; // keys after an error during which the cursor may be off
const MAX_SKIP_LAG = 128; // keys after skipped text until the cursor is back (measured max 114 at 10% errors)

const runs = [
	{ name: '3% errors', alternatives: typingMap, errorRate: 0.03 },
	// Seed 2 at 10% made resync jump falsely 100 chars ahead (garbage + "ed with " matched "delighted with ").
	{ name: '10% errors', alternatives: typingMap, errorRate: 0.1 },
	{ name: '1:N stress', alternatives: { ...typingMap, w: ['vv'], '—': ['--'] }, errorRate: 0.03 },
];

for (const { name, alternatives, errorRate } of runs) {
	test(`fuzz ${name}: cursor within 2 of truth outside error windows`, () => {
		const actions = typist(text, 0, 200000, 2, { alternatives, errorRate });
		const e = new Engine(text, { chapter: [0, text.length], alternatives });
		let lastError = -Infinity;
		let skipAt = -1;
		actions.forEach((a, k) => {
			if (a.error) {
				lastError = k;
			}
			if (a.skip) {
				skipAt = k;
			}
			if (a.key === '\b') {
				e.backspace(k);
			}
			else {
				e.key(a.key, k);
			}
			const d = Math.abs(e.cursor() - a.truth);
			if (skipAt >= 0) {
				if (d <= 2) {
					skipAt = -1;
				}
				else {
					assert.ok(k - skipAt <= MAX_SKIP_LAG, `no recovery ${k - skipAt} keys after skip at key ${skipAt}`);
				}
			}
			else if (k - lastError > ERROR_WINDOW) {
				assert.ok(d <= 2, `key ${k}: cursor ${e.cursor()}, truth ${a.truth}`);
			}
		});
	});
}

test('fuzz: holding backspace wipes a typed chapter to its start', () => {
	const chapter: [number, number] = [5000, 25000];
	const actions = typist(text, chapter[0], 30000, 7, { alternatives: typingMap, errorRate: 0.05 });
	const e = new Engine(text, { chapter, alternatives: typingMap });
	let kept = 0;
	for (const [k, a] of actions.entries()) {
		if (a.key === '\b') {
			e.backspace(k);
			kept--;
		}
		else {
			e.key(a.key, k);
			kept++;
		}
	}
	assert.ok(e.cursor() > chapter[1] - 100);
	e.drain();
	let presses = 0;
	while (e.backspace(0)) {
		presses++;
	}
	assert.equal(presses, kept);
	assert.equal(e.cursor(), chapter[0]);
	assert.ok(e.view(...chapter).ops.every((x) => (x & ~ERASED) === OP.NONE));
	assert.deepEqual(e.drain().ops, [{ type: 'rewind', pos: chapter[0] }]);
	const st = e.state();
	assert.equal(st.keys.pos.length, 0);
	assert.equal(st.open.code.length, 0);
});
