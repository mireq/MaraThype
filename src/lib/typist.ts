// Simulated typist for engine fuzz tests and benchmarks: a seeded keystroke stream with typos, fixes and skips.
import type { Alternatives } from './engine.ts';

export interface Action {
	key: string; // one char, or '\b' for backspace
	truth: number; // where the cursor should be after this key
	error: boolean; // the key is part of an injected error (or a backspace)
	skip: boolean; // the key follows skipped text
}

export interface TypistOptions {
	errorRate: number; // single-char errors per typed position
	burst: number; // garbage bursts of 4 to 9 letters
	wordSkip: number; // skipped word
	lineSkip: number; // skipped 30 to 120 chars
	correct: number; // share of single-char errors fixed by backspace
	altRate: number; // share of chars with a map entry typed as an alternative
	alternatives: Alternatives;
}

const DEFAULTS: TypistOptions = {
	errorRate: 0.03,
	burst: 0.002,
	wordSkip: 0.001,
	lineSkip: 0.0003,
	correct: 0.4,
	altRate: 0.8,
	alternatives: {},
};
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

// mulberry32
export function rng(seed: number): () => number {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Keystrokes typing text from position `from` until `count` keys or the text end. */
export function typist(text: string, from: number, count: number, seed: number, options: Partial<TypistOptions> = {}): Action[] {
	const o = { ...DEFAULTS, ...options };
	const R = rng(seed);
	const out: Action[] = [];
	const letter = (): string => LETTERS[(R() * 26) | 0]!;
	const type = (key: string, truth: number, error: boolean, skip = false): void => {
		out.push({ key, truth, error, skip });
	};
	// The char at q as the typist writes it: itself or one of its alternatives. Ends at truth q + 1.
	const typeAt = (q: number, error: boolean, skip = false): void => {
		const c = text[q]!;
		const alts = o.alternatives[c];
		const s = alts && R() < o.altRate ? alts[(R() * alts.length) | 0]! : c;
		for (let k = 0; k < s.length; k++) {
			type(s[k]!, k === s.length - 1 ? q + 1 : q, error, skip && k === 0);
		}
	};
	const isLetter = (c: string | undefined): boolean => c !== undefined && c >= 'a' && c <= 'z';
	let p = from;
	while (out.length < count && p < text.length - 2) {
		const x = R();
		const c = text[p]!;
		if (x < o.errorRate) {
			const kind = (R() * 6) | 0;
			const p0 = p;
			const n0 = out.length;
			if (kind === 0) {
				type(letter(), ++p, true); // substitution
			}
			else if (kind === 1) {
				typeAt(++p, true); // missing char
				p++;
			}
			else if (kind === 2) {
				type(letter(), p, true); // extra char
			}
			else if (kind === 3 && isLetter(c) && isLetter(text[p + 1]) && c !== text[p + 1]) {
				type(text[p + 1]!, p + 1, true); // transposition
				type(c, (p += 2), true);
			}
			else if (kind === 4 && c !== '\n') {
				type(c, p + 1, false); // doubled
				type(c, ++p, true);
			}
			else {
				if (c === ' ') {
					p++; // missing space
				}
				typeAt(p++, true);
			}
			if (R() < o.correct) {
				// Notice and fix: type 0 to 2 more, erase back to before the error, retype.
				const more = (R() * 3) | 0;
				for (let m = 0; m < more && p < text.length; m++) {
					typeAt(p++, false);
				}
				for (let m = out.length - n0; m > 0; m--) {
					type('\b', 0, true);
				}
				p = p0;
			}
		}
		else if (x < o.errorRate + o.burst) {
			const n = 4 + ((R() * 6) | 0);
			for (let m = 0; m < n; m++) {
				type(letter(), p, true);
			}
		}
		else if (x < o.errorRate + o.burst + o.wordSkip) {
			const s = text.indexOf(' ', p + 1);
			if (s > 0 && s - p < 15) {
				p = s + 1;
			}
			typeAt(p++, true, true);
		}
		else if (x < o.errorRate + o.burst + o.wordSkip + o.lineSkip) {
			const s = text.indexOf(' ', p + 30 + ((R() * 90) | 0));
			if (s > 0) {
				p = s + 1;
			}
			typeAt(p++, true, true);
		}
		else {
			typeAt(p++, false);
		}
	}
	// Truth after a backspace: truth of the key before the erased one.
	const stack = [from];
	for (const a of out) {
		if (a.key === '\b') {
			stack.pop();
			a.truth = stack[stack.length - 1]!;
		}
		else {
			stack.push(a.truth);
		}
	}
	return out;
}
