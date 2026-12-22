import { IdleDetector } from '../store/storage.ts';

const RECENT_WORDS = 50;
/** Below this many words the percentiles are noise, so no praise yet. */
const MIN_RECENT_WORDS = 10;
/** About a quarter of words are faster than this share of recent words (U15.2). */
const PRAISE_PERCENTILE = 0.75;
const TWO_STARS_PERCENTILE = 0.9;
const PRAISE_WORDS = ['nice', 'great', 'wow'] as const;
const CHARS_PER_WORD = 5;

/** `pos` is the first word character, `end` the trailing space after the word. */
export type WordPraise = { pos: number; end: number; wpm: number; stars: 1 | 2 | 3; praise: string };

function percentile(sorted: readonly number[], share: number): number {
	return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]!;
}

/** Times each word from the end of the previous word to its own trailing space and praises clearly fast ones (U15). */
export class WordSpeed {
	private readonly idle = new IdleDetector();
	private readonly recentSpeeds: number[] = [];
	/** Position after the previous word's trailing space; undefined until a word ends in this chapter. */
	private wordStart: number | undefined;
	private activeMs = 0;
	private clean = true;
	/** False when an idle gap fell inside the word, so its active time is too short to trust. */
	private timed = true;

	/** Forgets the open word, for a new chapter or a jump. Recent speeds stay. */
	restart(): void {
		this.idle.pause();
		this.wordStart = undefined;
	}

	/** A backspace or word delete at epoch ms `t`: the word counts its time but never gets praise (U15.3). */
	edit(t: number): void {
		this.tick(t);
		this.clean = false;
	}

	/** A typed key at epoch ms `t` that left the cursor at `cursor`; returns praise when it ends a fast clean word. */
	key(text: string, cursor: number, correct: boolean, t: number): WordPraise | undefined {
		this.tick(t);
		if (!correct) this.clean = false;
		const end = cursor - 1;
		if (!correct || end < 1 || !/\s/.test(text[end]!) || !/\S/.test(text[end - 1]!)) return undefined;
		const { wordStart, activeMs, clean, timed } = this;
		this.wordStart = cursor;
		this.activeMs = 0;
		this.clean = true;
		this.timed = true;
		if (wordStart === undefined || !timed || activeMs <= 0 || wordStart > end) return undefined;
		const wpm = 60_000 * (cursor - wordStart) / activeMs / CHARS_PER_WORD;
		const sorted = this.recentSpeeds.toSorted((a, b) => a - b);
		this.recentSpeeds.push(wpm);
		if (this.recentSpeeds.length > RECENT_WORDS) this.recentSpeeds.shift();
		if (!clean || sorted.length < MIN_RECENT_WORDS || wpm <= percentile(sorted, PRAISE_PERCENTILE)) return undefined;
		const stars = wpm > sorted.at(-1)! ? 3 : wpm > percentile(sorted, TWO_STARS_PERCENTILE) ? 2 : 1;
		let pos = wordStart;
		while (pos < end && /\s/.test(text[pos]!)) pos++;
		return { pos, end, wpm, stars, praise: PRAISE_WORDS[stars - 1]! };
	}

	private tick(t: number): void {
		const gap = this.idle.input(t);
		if (gap) this.activeMs += gap;
		else this.timed = false;
	}
}
