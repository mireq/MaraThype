// Per-keystroke engine timing on real book text. Run: npm run bench [-- keys]
// Fails (exit 1) when key p99 >= 10 us or key + view p99.9 >= 100 us.
import { readFileSync } from 'node:fs';
import { Engine } from '../src/engine/engine.ts';
import { typist } from '../src/engine/typist.ts';
import typingMap from '../src/engine/typing-map.json' with { type: 'json' };

const KEY_P99_US = 10;
const FRAME_P999_US = 100;
const VIEW_BEFORE = 200; // chars rendered behind the cursor
const VIEW_AFTER = 50;

const text = readFileSync(new URL('../fixtures/pride-and-prejudice.txt', import.meta.url), 'utf8');
const count = Number(process.argv[2] ?? 300000);

const quantiles = (xs: Float64Array): string => {
	xs.sort();
	const q = (f: number): string => (xs[Math.floor(f * (xs.length - 1))]! * 1000).toFixed(1);
	return `p50 ${q(0.5)} | p99 ${q(0.99)} | p99.9 ${q(0.999)} | max ${q(1)}`;
};

let failed = false;
console.log(`text ${text.length} chars, node ${process.version}`);
for (const [name, alternatives, errorRate] of [
	['3% errors', typingMap, 0.03],
	['10% errors', typingMap, 0.1],
	['1:N stress 3%', { ...typingMap, w: ['vv'], '—': ['--'] }, 0.03],
] as const) {
	const actions = typist(text, 0, count, 42, { alternatives, errorRate });
	const e = new Engine(text, { chapter: [0, text.length], alternatives });
	const key = new Float64Array(actions.length);
	const frame = new Float64Array(actions.length);
	for (const [k, a] of actions.entries()) {
		const t0 = performance.now();
		if (a.key === '\b') {
			e.backspace(k);
		}
		else {
			e.key(a.key, k);
		}
		const t1 = performance.now();
		const c = e.cursor();
		e.view(c - VIEW_BEFORE, c + VIEW_AFTER);
		const t2 = performance.now();
		e.drain();
		key[k] = t1 - t0;
		frame[k] = t2 - t0;
	}
	key.sort();
	frame.sort();
	const keyP99 = key[Math.floor(0.99 * (key.length - 1))]! * 1000;
	const frameP999 = frame[Math.floor(0.999 * (frame.length - 1))]! * 1000;
	const ok = keyP99 < KEY_P99_US && frameP999 < FRAME_P999_US;
	failed ||= !ok;
	console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}, ${actions.length} keys (us)`);
	console.log(`     key        ${quantiles(key)}`);
	console.log(`     key + view ${quantiles(frame)}`);
}
process.exitCode = failed ? 1 : 0;
