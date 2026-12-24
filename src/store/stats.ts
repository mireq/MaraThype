// Per-char, bigram and trigram statistics (S3.2, S3.3), the confusion matrix (S3.4) and per-physical-key stats (S3.9). Pure: drained engine events in, deltas out; storage merges them into `units`, `confusion` and `physKeys` records.

import { BACKSPACE, OP, WORD_DELETE } from '../engine/engine.ts';
import { MARKER, PAUSE_REASON_BY_MARKER } from './rawlog.ts';
import { IdleDetector, type Batch } from './storage.ts';

/** Decay half-life in committed chars (weak-unit score). */
export const HALF_LIFE = 20_000;
export const MIN_RECENT_ATTEMPTS = 20;
/** Latency histogram: log buckets from 30 ms, ratio 1.125; the last bucket also holds slower keys. */
export const LATENCY_BUCKETS = 40;
const LATENCY_MIN_MS = 30;
const LATENCY_BUCKET_RATIO = 1.125;
/** Longest gram: trigrams. */
const MAX_ORDER = 3;
/** Grams count only when made of letters, spaces and punctuation. */
const GRAM_CHARS = /^[\p{L}\p{P} ]+$/u;
/** Words are runs of letters and digits; an apostrophe belongs to a word only after its first char. */
const WORD_CHAR = /^[\p{L}\p{N}]$/u;
const INNER_WORD_CHAR = /^['’]$/u;

export type ErrorType = 'substitution' | 'omission' | 'insertion' | 'transposition' | 'missedSpace' | 'extraSpace';

/** Counts of one unit; decayed fields are decayed to the end of their batch. */
export interface UnitDelta {
	attemptCounters: number[]; // Last attempts relative to the batch end, absolute in stored records.
	attempts: number;
	errors: number; // error positions, at most one per position
	corrected: number; // mistakes fixed by backspace; still errors
	errorsByType: Partial<Record<ErrorType, number>>;
	latencyHistogram: number[]; // latency samples per bucket
	decayedAttempts: number;
	decayedErrors: number;
	decayedLogLatencySum: number; // sum of ln(latency ms) over the decayed latency samples
	decayedLatencySamples: number;
}

/** Substitutions of one expected char by one typed char; `decayedCount` is decayed to the end of its batch. */
export interface ConfusionDelta {
	expected: string;
	typed: string;
	count: number;
	decayedCount: number;
}

/** Counts of one physical key (`KeyboardEvent.code`) over the committed positions it produced; also the `physKeys` record, key `code`. */
export interface PhysicalKeyCounts {
	code: string;
	attempts: number;
	errors: number;
	latencyHistogram: number[];
}

export interface StatsDelta {
	attempts: number; // attempts in the batch: advances the global char counter
	errors: number; // error positions in the batch, for accuracy
	matchedChars: number; // positions typed right at their first commit, for speed (S3.6)
	latencyHistogram: number[]; // char latency samples of the batch, for rhythm (S3.7)
	errorsByType: Partial<Record<ErrorType, number>>; // error-type distribution of the batch, per reference position (S3.5)
	units: Map<string, UnitDelta>; // by gram: chars, bigrams and trigrams
	confusions: Map<string, ConfusionDelta>; // by expected + typed
	physicalKeys: Map<string, PhysicalKeyCounts>; // by `KeyboardEvent.code`, for the keyboard heatmap (S3.9)
	countsByKeyTime: Map<number, { chars: number; errors: number }>; // matched chars and error positions by the time of the key that produced them, for the session series (S3.14)
	words: Map<string, WordCounts>; // by lowercase word, for problem words and hesitation points (S9.5)
}

/** Counts of one word: a typed occurrence is one attempt, an error at any of its chars makes it one error; latency is that of its first char, the hesitation before the word. */
export interface WordCounts {
	attempts: number;
	errors: number;
	latencyHistogram: number[];
}

/** Width of one session time series bucket (S3.14). */
export const SERIES_BUCKET_MS = 5000;

/**
 * Session time series (S3.14): entry i is the bucket from `startedAt + i * SERIES_BUCKET_MS`; missing trailing entries are 0.
 * Plain number arrays instead of one object per bucket keep an hour of typing at a few KB in IndexedDB.
 */
export interface SessionSeries {
	chars: number[]; // matched chars, as `matchedChars`
	errors: number[]; // error positions, as `errors`
	activeMs: number[];
}

function addAt(counts: number[], index: number, amount: number): void {
	while (counts.length <= index) counts.push(0);
	counts[index]! += amount;
}

/** Copy of `series` with the batch counts added; keys before `startedAt` (an earlier session on the same page) count in the first bucket. `activeMs` stays shared, since the session clock adds to it in place. */
export function withSeriesCounts(series: SessionSeries, startedAt: number, countsByKeyTime: ReadonlyMap<number, { chars: number; errors: number }>): SessionSeries {
	const result = { chars: [...series.chars], errors: [...series.errors], activeMs: series.activeMs };
	for (const [time, { chars, errors }] of countsByKeyTime) {
		const index = Math.max(0, Math.floor((time - startedAt) / SERIES_BUCKET_MS));
		addAt(result.chars, index, chars);
		addAt(result.errors, index, errors);
	}
	return result;
}

/** Adds the active gap that ends at `t` to the buckets it spans. */
export function addSeriesActiveTime(series: SessionSeries, startedAt: number, t: number, activeMs: number): void {
	let end = t - startedAt;
	let rest = activeMs;
	while (rest > 0) {
		// Bucket i holds the gap time in (i, i + 1] x SERIES_BUCKET_MS; time before the start goes to bucket 0.
		const index = Math.max(0, Math.ceil(end / SERIES_BUCKET_MS) - 1);
		const part = index === 0 ? rest : Math.min(rest, end - index * SERIES_BUCKET_MS);
		addAt(series.activeMs, index, part);
		rest -= part;
		end -= part;
	}
}

/** Lifetime record of the `confusion` store, key [expected, typed]. */
export interface ConfusionRecord extends ConfusionDelta {
	charCounterAtUpdate: number; // global char counter at the last update
}

/** Lifetime record of the `units` store, key [order, gram]. `order` is the gram length: every reference position is one UTF-16 unit. */
export interface UnitRecord extends UnitDelta {
	order: number;
	gram: string;
	charCounterAtUpdate: number; // global char counter at the last update
}

export function latencyBucket(ms: number): number {
	return Math.min(LATENCY_BUCKETS - 1, Math.max(0, Math.floor(Math.log(ms / LATENCY_MIN_MS) / Math.log(LATENCY_BUCKET_RATIO))));
}

const correct = (op: number): boolean => op === OP.MATCH || op === OP.ALT;

/** Position flags of what is already counted (S1.8): an error, a correction. */
const ERRORED = 1;
const CORRECTED = 2;
/** Shift of the flags of the grams that end at a position; a transposition puts the char and the gram error on different positions. */
const GRAM_FLAGS_SHIFT = 2;

/**
 * Adds one committed position to a unit; `latency` is 0 when the position gives no sample. `counted` holds the flags of an earlier commit,
 * undefined at the first commit. Returns the flags after this commit.
 * A retype adds no attempt and no latency, and an error or a correction only if the position had none (S1.8).
 */
function addPosition(delta: UnitDelta, counted: number | undefined, type: ErrorType | undefined, erased: boolean, latency: number, weight: number, attempt: number): number {
	let flags = counted ?? 0;
	if (counted === undefined) {
		delta.attemptCounters.push(attempt);
		if (delta.attemptCounters.length > MIN_RECENT_ATTEMPTS) delta.attemptCounters.shift();
		delta.attempts++;
		delta.decayedAttempts += weight;
		if (latency > 0) {
			delta.latencyHistogram[latencyBucket(latency)]!++;
			delta.decayedLogLatencySum += weight * Math.log(latency);
			delta.decayedLatencySamples += weight;
		}
	}
	if ((type || erased) && !(flags & ERRORED)) {
		flags |= ERRORED;
		delta.errors++;
		delta.decayedErrors += weight;
		if (type) delta.errorsByType[type] = (delta.errorsByType[type] ?? 0) + 1;
	}
	if (!type && erased && !(flags & CORRECTED)) {
		flags |= CORRECTED;
		delta.corrected++;
	}
	return flags;
}

/**
 * Turns drained engine events into per-char, bigram and trigram deltas. A gram is counted at its last position and takes that position's error and latency;
 * a transposition ab to ba is an error of the grams ending at b. A gram latency needs every earlier position of the gram typed right. Keep one instance for the page: keys and their ops can arrive in different batches.
 * Pause markers (`MARKER`) among the keys make the next key give no latency.
 */
export class CharStats {
	private readonly idle = new IdleDetector();
	private lastKeyTime = -Infinity;
	private afterBackspace = false;
	// Latency (0 when excluded) and physical code ('' when unknown) of each committed-to-be key by its time; dropped once an op uses a key at or after it.
	private readonly keyByTime = new Map<number, { latency: number; code: string }>();
	private extra: { pos: number; space: boolean } | undefined;
	private afterError = false;
	private inTransposition = false;
	// Key time of the last op that named its key; ops without a key (omissions, keys of an earlier session) count at it.
	private lastOpTime: number | undefined;
	// Last committed positions, consecutive, for the grams that end at the next one.
	private recent: { pos: number; expected: string; clean: boolean }[] = [];
	// Counted flags by reference position, chars in the low bits and grams above GRAM_FLAGS_SHIFT; never cleared by a rewind (append-only, S1.8).
	// shortcut: one byte per position from the book start, a few MB for the longest books. Keep only the current chapter if memory matters.
	private positionFlags = new Uint8Array(0);
	// Word being committed; a gap, a skip or a rewind drops it, and a word with a retyped char is not counted.
	private word: { text: string; end: number; errored: boolean; retyped: boolean; firstLatency: number } | undefined;

	/** Counted flags of [start, end), to save with the chapter progress: the engine `emittedEnd` survives a reload, so these must too. */
	flags(start: number, end: number): Uint8Array {
		const result = new Uint8Array(end - start);
		result.set(this.positionFlags.subarray(start, end));
		return result;
	}

	/** Puts back flags saved by `flags`, from `start`. */
	restoreFlags(start: number, flags: Uint8Array): void {
		this.growFlags(start + flags.length);
		this.positionFlags.set(flags, start);
	}

	private growFlags(length: number): void {
		if (length <= this.positionFlags.length) return;
		const grown = new Uint8Array(Math.max(length, this.positionFlags.length * 2));
		grown.set(this.positionFlags);
		this.positionFlags = grown;
	}

	add({ ops, keys }: Batch): StatsDelta {
		for (const key of keys) {
			// A batch retried after a failed write comes again; its keys are already known.
			if (key.t <= this.lastKeyTime) continue;
			this.lastKeyTime = key.t;
			if (key.key === MARKER.RESUME) continue;
			// The key after a pause gives no latency.
			if (PAUSE_REASON_BY_MARKER.has(key.key)) {
				this.idle.pause();
				continue;
			}
			const active = this.idle.input(key.t);
			const erase = key.key === BACKSPACE || key.key === WORD_DELETE;
			if (!erase) this.keyByTime.set(key.t, { latency: this.afterBackspace ? 0 : active, code: key.physical?.code ?? '' });
			this.afterBackspace = erase;
		}
		const units = new Map<string, UnitDelta>();
		const unit = (gram: string): UnitDelta => {
			let delta = units.get(gram);
			if (!delta) {
				delta = {
					attemptCounters: [],
					attempts: 0,
					errors: 0,
					corrected: 0,
					errorsByType: {},
					latencyHistogram: new Array<number>(LATENCY_BUCKETS).fill(0),
					decayedAttempts: 0,
					decayedErrors: 0,
					decayedLogLatencySum: 0,
					decayedLatencySamples: 0,
				};
				units.set(gram, delta);
			}
			return delta;
		};
		const confusions = new Map<string, ConfusionDelta>();
		const physicalKeys = new Map<string, PhysicalKeyCounts>();
		const countsByKeyTime = new Map<number, { chars: number; errors: number }>();
		const words = new Map<string, WordCounts>();
		let attempts = 0;
		let matchedChars = 0;
		for (const event of ops) {
			if (event.type === 'rewind') {
				this.extra = undefined;
				this.inTransposition = false;
				// shortcut: positions before the rewind are known only if still in `recent`, so after a long wipe the first retyped grams get no error. Read them from the text if that matters.
				this.recent = this.recent.filter(({ pos }) => pos < event.pos);
				this.word = undefined;
				continue;
			}
			if (event.op === OP.INS) {
				// An extra char is an error of the next reference position; past the chapter end there is none.
				if (event.expected) this.extra = { pos: event.pos, space: event.typed === ' ' };
				this.afterError = true;
				continue;
			}
			const extra = this.extra?.pos === event.pos ? this.extra : undefined;
			this.extra = undefined;
			// Transposition ab to ba is one error, on a.
			const firstSwapped = event.op === OP.TRANS && !this.inTransposition;
			this.inTransposition = firstSwapped;
			let latency = 0;
			let code = '';
			if (event.t !== null) {
				this.lastOpTime = event.t;
				({ latency, code } = this.keyByTime.get(event.t) ?? { latency: 0, code: '' });
				for (const keyTime of this.keyByTime.keys()) {
					if (keyTime > event.t) break;
					this.keyByTime.delete(keyTime);
				}
			}
			if (event.op === OP.SKIP) {
				this.afterError = false;
				this.word = undefined;
				continue;
			}
			const type: ErrorType | undefined = event.op === OP.SUB ? 'substitution'
				: event.op === OP.DEL ? (event.expected === ' ' ? 'missedSpace' : 'omission')
					: firstSwapped ? 'transposition'
						: extra ? (extra.space ? 'extraSpace' : 'insertion')
							: undefined;
			const error = type !== undefined || event.erased;
			const afterError = this.afterError;
			this.afterError = error || !correct(event.op);
			this.growFlags(event.pos + 1);
			// A first commit overwrites flags left by an earlier engine on the same positions.
			const counted = event.retype ? this.positionFlags[event.pos]! : undefined;
			const countedError = error && !((counted ?? 0) & ERRORED);
			const matched = !event.retype && correct(event.op);
			if (!event.retype) attempts++;
			if (matched) matchedChars++;
			if (matched || countedError) {
				const keyTime = this.lastOpTime ?? this.lastKeyTime;
				const counts = countsByKeyTime.get(keyTime) ?? { chars: 0, errors: 0 };
				if (matched) counts.chars++;
				if (countedError) counts.errors++;
				countsByKeyTime.set(keyTime, counts);
			}
			// Weight relative to the batch start; scaled to the batch end below.
			const weight = 2 ** (attempts / HALF_LIFE);
			const latencySample = !event.retype && !error && !afterError && correct(event.op) ? latency : 0;
			const charFlags = addPosition(unit(event.expected), counted === undefined ? undefined : counted & (ERRORED | CORRECTED), type, event.erased, latencySample, weight, attempts);
			const word = this.word?.end === event.pos ? this.word : undefined;
			if (WORD_CHAR.test(event.expected) || (word && INNER_WORD_CHAR.test(event.expected))) {
				this.word = word ?? { text: '', end: event.pos, errored: false, retyped: false, firstLatency: latencySample };
				this.word.text += event.expected;
				this.word.end++;
				this.word.errored ||= error;
				this.word.retyped ||= event.retype;
			}
			else {
				if (word && !word.retyped) {
					const text = word.text.replace(/['’]+$/u, '').toLowerCase();
					const counts = words.get(text) ?? { attempts: 0, errors: 0, latencyHistogram: new Array<number>(LATENCY_BUCKETS).fill(0) };
					counts.attempts++;
					if (word.errored) counts.errors++;
					if (word.firstLatency > 0) counts.latencyHistogram[latencyBucket(word.firstLatency)]!++;
					words.set(text, counts);
				}
				this.word = undefined;
			}
			// Same rule as the error count: a position typed wrong again after a wipe is not a new error.
			// shortcut: a substitution fixed by backspace leaves no typed char in the ops, so it is not counted. Read it from the erased keys if corrected confusions matter.
			if (event.op === OP.SUB && event.typed !== null && countedError) {
				const pairKey = event.expected + event.typed;
				const confusion = confusions.get(pairKey) ?? { expected: event.expected, typed: event.typed, count: 0, decayedCount: 0 };
				confusion.count++;
				confusion.decayedCount += weight;
				confusions.set(pairKey, confusion);
			}
			// The key that produced the position: a substitution is an error of the key pressed, since the intended key is not known without a layout.
			// Omissions and keys without a code have no physical key.
			if (code) {
				const keyCounts = physicalKeys.get(code) ?? { code, attempts: 0, errors: 0, latencyHistogram: new Array<number>(LATENCY_BUCKETS).fill(0) };
				if (!event.retype) keyCounts.attempts++;
				if (countedError) keyCounts.errors++;
				if (latencySample > 0) keyCounts.latencyHistogram[latencyBucket(latencySample)]!++;
				physicalKeys.set(code, keyCounts);
			}
			// A skip or a rewind breaks the run of consecutive positions.
			if (this.recent.at(-1)?.pos !== event.pos - 1) this.recent = [];
			const gramType = firstSwapped ? undefined : event.op === OP.TRANS ? 'transposition' : type;
			const countedGrams = counted === undefined ? undefined : counted >> GRAM_FLAGS_SHIFT;
			let gramFlags = countedGrams ?? 0;
			for (let order = 2; order <= MAX_ORDER && order - 1 <= this.recent.length; order++) {
				const earlier = this.recent.slice(1 - order);
				const gram = earlier.map(({ expected }) => expected).join('') + event.expected;
				if (!GRAM_CHARS.test(gram)) continue;
				// Bigram and trigram at one position get the same error, so one flag set covers both.
				gramFlags |= addPosition(unit(gram), countedGrams, gramType, event.erased, earlier.every(({ clean }) => clean) ? latencySample : 0, weight, attempts);
			}
			this.positionFlags[event.pos] = charFlags | (gramFlags << GRAM_FLAGS_SHIFT);
			this.recent.push({ pos: event.pos, expected: event.expected, clean: !error && correct(event.op) });
			if (this.recent.length >= MAX_ORDER) this.recent.shift();
		}
		const scale = 2 ** (-attempts / HALF_LIFE);
		for (const delta of units.values()) {
			delta.attemptCounters = delta.attemptCounters.map(counter => counter - attempts);
			delta.decayedAttempts *= scale;
			delta.decayedErrors *= scale;
			delta.decayedLogLatencySum *= scale;
			delta.decayedLatencySamples *= scale;
		}
		for (const confusion of confusions.values()) confusion.decayedCount *= scale;
		// Single chars cover every reference position once, so their sum is the batch distribution.
		let errors = 0;
		const errorsByType: Partial<Record<ErrorType, number>> = {};
		const latencyHistogram = new Array<number>(LATENCY_BUCKETS).fill(0);
		for (const [gram, delta] of units) {
			if (gram.length !== 1) continue;
			errors += delta.errors;
			addErrorCounts(errorsByType, delta.errorsByType);
			delta.latencyHistogram.forEach((count, bucket) => { latencyHistogram[bucket]! += count; });
		}
		return { attempts, errors, matchedChars, errorsByType, latencyHistogram, units, confusions, physicalKeys, countsByKeyTime, words };
	}
}

export function mergePhysicalKey(record: PhysicalKeyCounts | undefined, delta: PhysicalKeyCounts): PhysicalKeyCounts {
	if (!record) return delta;
	return {
		code: record.code,
		attempts: record.attempts + delta.attempts,
		errors: record.errors + delta.errors,
		latencyHistogram: record.latencyHistogram.map((count, i) => count + delta.latencyHistogram[i]!),
	};
}

/** Adds a batch delta to the stored confusion record; `charCounter` is the global char counter after the batch. */
export function mergeConfusion(record: ConfusionRecord | undefined, delta: ConfusionDelta, charCounter: number): ConfusionRecord {
	if (!record) return { ...delta, charCounterAtUpdate: charCounter };
	const decay = 2 ** (-(charCounter - record.charCounterAtUpdate) / HALF_LIFE);
	return {
		...record,
		count: record.count + delta.count,
		decayedCount: record.decayedCount * decay + delta.decayedCount,
		charCounterAtUpdate: charCounter,
	};
}

/** Chars per minute and words (5 chars) per minute over active time only; 0 without active time. Pass the sessions or days of the range. */
export function speed(records: readonly { matchedChars: number; activeMs: number }[]): { cpm: number; wpm: number } {
	let matchedChars = 0;
	let activeMs = 0;
	for (const record of records) {
		matchedChars += record.matchedChars;
		activeMs += record.activeMs;
	}
	const cpm = activeMs > 0 ? 60_000 * matchedChars / activeMs : 0;
	return { cpm, wpm: cpm / 5 };
}

// shortcut: histogram centers approximate log intervals, keep raw samples if finer resolution is needed.
export function medianLogLatency(histogram: readonly number[]): number | undefined {
	const total = histogram.reduce((sum, count) => sum + count, 0);
	if (!total) return undefined;
	let seen = 0;
	for (const [bucket, count] of histogram.entries()) {
		if ((seen += count) * 2 >= total) return Math.log(LATENCY_MIN_MS) + (bucket + 0.5) * Math.log(LATENCY_BUCKET_RATIO);
	}
}

/** Rhythm: median absolute deviation of ln(inter-key interval) over the latency samples; lower is steadier; undefined without samples. */
export function rhythm(latencyHistogram: readonly number[]): number | undefined {
	const total = latencyHistogram.reduce((sum, count) => sum + count, 0);
	if (!total) return undefined;
	// Samples spread evenly over their bucket, so the result moves smoothly instead of in whole buckets (0.118).
	let seen = 0;
	let medianPosition = 0;
	for (const [bucket, count] of latencyHistogram.entries()) {
		if (count && (seen + count) * 2 >= total) {
			medianPosition = bucket + (total / 2 - seen) / count;
			break;
		}
		seen += count;
	}
	const samplesWithin = (deviation: number): number => latencyHistogram.reduce((sum, count, bucket) => sum + count * Math.max(0, Math.min(bucket + 1, medianPosition + deviation) - Math.max(bucket, medianPosition - deviation)), 0);
	let low = 0;
	let high = LATENCY_BUCKETS;
	for (let step = 0; step < 40; step++) {
		const middle = (low + high) / 2;
		if (samplesWithin(middle) * 2 >= total) high = middle;
		else low = middle;
	}
	// The even spread alone gives a quarter bucket; removing it in quadrature lets one-bucket typing reach 0.
	// Buckets are equal steps of ln(interval), so deviations in buckets scale to ln units.
	return Math.sqrt(Math.max(0, high ** 2 - 0.25 ** 2)) * Math.log(LATENCY_BUCKET_RATIO);
}

/** Consistency from 0 to 1, higher is steadier: Monkeytype's 1 − tanh(c + c³/3 + c⁵/5) of the rhythm spread; undefined without samples. */
export function consistency(latencyHistogram: readonly number[]): number | undefined {
	const deviation = rhythm(latencyHistogram);
	if (deviation === undefined) return undefined;
	const spread = deviation * 1.4826; // MAD to standard deviation of a normal distribution
	return 1 - Math.tanh(spread + spread ** 3 / 3 + spread ** 5 / 5);
}

/** Counts of one day on one device; accuracy = 1 - errors / attempts, speed via `speed()`. */
export interface DailyCounts {
	sessions: number; // sessions whose first save fell on this day
	activeMs: number;
	attempts: number; // committed chars
	errors: number;
	matchedChars: number;
	errorsByType: Partial<Record<ErrorType, number>>;
}

/** Record of the `daily` store, key [day, deviceId]. */
export interface DailyRecord extends DailyCounts {
	day: string; // local date YYYY-MM-DD
	deviceId: string;
}

export function mergeDaily(record: DailyRecord | undefined, day: string, deviceId: string, delta: DailyCounts): DailyRecord {
	if (!record) return { day, deviceId, ...delta, errorsByType: { ...delta.errorsByType } };
	return {
		...record,
		sessions: record.sessions + delta.sessions,
		activeMs: record.activeMs + delta.activeMs,
		attempts: record.attempts + delta.attempts,
		errors: record.errors + delta.errors,
		matchedChars: record.matchedChars + delta.matchedChars,
		errorsByType: addErrorCounts({ ...record.errorsByType }, delta.errorsByType),
	};
}

/** Counts of one chapter; accuracy = 1 - errors / attempts, speed via `speed()`. */
export interface ChapterCounts {
	attempts: number; // committed chars
	errors: number;
	matchedChars: number;
	activeMs: number;
	lastTypedDay: string; // local date YYYY-MM-DD of the last saved flush
}

/** Record of the `chapters` store, key [bookId, chapter] (S3.12). */
export interface ChapterRecord extends ChapterCounts {
	bookId: string;
	chapter: number;
}

export function mergeChapter(record: ChapterRecord | undefined, bookId: string, chapter: number, delta: ChapterCounts): ChapterRecord {
	if (!record) return { bookId, chapter, ...delta };
	return {
		...record,
		attempts: record.attempts + delta.attempts,
		errors: record.errors + delta.errors,
		matchedChars: record.matchedChars + delta.matchedChars,
		activeMs: record.activeMs + delta.activeMs,
		lastTypedDay: delta.lastTypedDay > record.lastTypedDay ? delta.lastTypedDay : record.lastTypedDay,
	};
}

/** `dayUnits` order of physical keys; their `gram` is the `KeyboardEvent.code`. */
export const PHYSICAL_KEY_ORDER = 0;
/** `dayUnits` order of words (S9.5); their `gram` is the lowercase word. Negative, since word lengths would collide with gram orders. */
export const WORD_ORDER = -1;
/** A finished day keeps only its most typed trigrams. */
export const DAY_TRIGRAM_CAP = 2000;

/** Record of the `dayUnits` store, key [day, order, gram] (S3.13): counts of one char, gram or physical key on one local day, so views filter by any date range. */
export interface DayUnitRecord {
	day: string; // local date YYYY-MM-DD
	order: number; // gram length, PHYSICAL_KEY_ORDER or WORD_ORDER
	gram: string;
	attempts: number;
	errors: number;
	latencyHistogram: number[];
}

/** Day records of one flush: chars, bigrams and trigrams of `units`, plus physical keys and words. */
// shortcut: words are not capped like trigrams; cap them per day if `dayUnits` grows too large.
export function dayUnitDeltas(stats: StatsDelta, day: string): DayUnitRecord[] {
	return [
		...Array.from(stats.units, ([gram, { attempts, errors, latencyHistogram }]) => ({ day, order: gram.length, gram, attempts, errors, latencyHistogram })),
		...Array.from(stats.physicalKeys.values(), ({ code, attempts, errors, latencyHistogram }) => ({ day, order: PHYSICAL_KEY_ORDER, gram: code, attempts, errors, latencyHistogram })),
		...Array.from(stats.words, ([word, { attempts, errors, latencyHistogram }]) => ({ day, order: WORD_ORDER, gram: word, attempts, errors, latencyHistogram })),
	];
}

export function mergeDayUnit(record: DayUnitRecord | undefined, delta: DayUnitRecord): DayUnitRecord {
	if (!record) return delta;
	return {
		...record,
		attempts: record.attempts + delta.attempts,
		errors: record.errors + delta.errors,
		latencyHistogram: record.latencyHistogram.map((count, i) => count + delta.latencyHistogram[i]!),
	};
}

/** Trigram records of one finished day beyond its DAY_TRIGRAM_CAP most typed ones; equal counts keep the lower gram, so live and rebuilt days match. */
export function trigramsOverCap(dayRecords: readonly DayUnitRecord[]): DayUnitRecord[] {
	return dayRecords
		.filter(({ order }) => order === MAX_ORDER)
		.toSorted((a, b) => b.attempts - a.attempts || (a.gram < b.gram ? -1 : a.gram > b.gram ? 1 : 0))
		.slice(DAY_TRIGRAM_CAP);
}

/** Adds `more` into `total` and returns `total`. */
export function addErrorCounts(total: Partial<Record<ErrorType, number>>, more: Partial<Record<ErrorType, number>>): Partial<Record<ErrorType, number>> {
	for (const [type, count] of Object.entries(more) as [ErrorType, number][]) total[type] = (total[type] ?? 0) + count;
	return total;
}

/** Adds a batch delta to the stored record; `charCounter` is the global char counter after the batch. */
export function mergeUnit(record: UnitRecord | undefined, gram: string, delta: UnitDelta, charCounter: number): UnitRecord {
	const attemptCounters = delta.attemptCounters.map(counter => charCounter + counter);
	if (!record) return { order: gram.length, gram, ...delta, attemptCounters, charCounterAtUpdate: charCounter };
	const decay = 2 ** (-(charCounter - record.charCounterAtUpdate) / HALF_LIFE);
	const errorsByType = addErrorCounts({ ...record.errorsByType }, delta.errorsByType);
	return {
		...record,
		attemptCounters: record.attemptCounters.concat(attemptCounters).slice(-MIN_RECENT_ATTEMPTS),
		attempts: record.attempts + delta.attempts,
		errors: record.errors + delta.errors,
		corrected: record.corrected + delta.corrected,
		errorsByType,
		latencyHistogram: record.latencyHistogram.map((count, i) => count + delta.latencyHistogram[i]!),
		decayedAttempts: record.decayedAttempts * decay + delta.decayedAttempts,
		decayedErrors: record.decayedErrors * decay + delta.decayedErrors,
		decayedLogLatencySum: record.decayedLogLatencySum * decay + delta.decayedLogLatencySum,
		decayedLatencySamples: record.decayedLatencySamples * decay + delta.decayedLatencySamples,
		charCounterAtUpdate: charCounter,
	};
}
