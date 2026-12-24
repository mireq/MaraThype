// Data for the statistics views (S9): pure functions over stored aggregates, never raw chunks. Charts render them in U12.

import { addErrorCounts, medianLogLatency, rhythm, SERIES_BUCKET_MS, speed, type ChapterRecord, type DailyRecord, type DayUnitRecord, type ErrorType, type SessionSeries } from './stats.ts';
import { BEAT_PHASE_BUCKETS, localDay, type SessionHeader } from './storage.ts';
import type { TrainingNeeds } from './weakKeys.ts';
import { remapOffset, type Remap } from '../book/remap.ts';

/** Trailing window of the session chart speed. */
export const SPEED_WINDOW_MS = 30_000;
/** Progress trend: EWMA half-life in sessions. */
export const TREND_HALF_LIFE_SESSIONS = 10;
/** Keys with fewer samples get no shade (greyed). */
export const MIN_KEY_SAMPLES = 20;
export const DEFAULT_RANGE_DAYS = 365;
const SAMPLE_WORDS = 3;

/** Inclusive range of local days YYYY-MM-DD. */
export interface DayRange {
	from: string;
	to: string;
}

/** The last DEFAULT_RANGE_DAYS local days up to the day of `now`. */
export function defaultRange(now: number): DayRange {
	const start = new Date(now);
	start.setDate(start.getDate() - (DEFAULT_RANGE_DAYS - 1));
	return { from: localDay(start.getTime()), to: localDay(now) };
}

export interface SessionChartPoint {
	t0: number; // epoch ms of the bucket start
	wpm: number | null; // over the trailing SPEED_WINDOW_MS of active time; null without active time
	errors: number; // error positions in this bucket
}

/** Session chart (S9.1): smoothed speed and errors per SERIES_BUCKET_MS bucket. */
export function sessionChart(startedAt: number, series: SessionSeries): SessionChartPoint[] {
	const window = SPEED_WINDOW_MS / SERIES_BUCKET_MS;
	const length = Math.max(series.chars.length, series.errors.length, series.activeMs.length);
	const points: SessionChartPoint[] = [];
	let matchedChars = 0;
	let activeMs = 0;
	for (let i = 0; i < length; i++) {
		matchedChars += series.chars[i] ?? 0;
		activeMs += series.activeMs[i] ?? 0;
		if (i >= window) {
			matchedChars -= series.chars[i - window] ?? 0;
			activeMs -= series.activeMs[i - window] ?? 0;
		}
		points.push({ t0: startedAt + i * SERIES_BUCKET_MS, wpm: activeMs > 0 ? speed([{ matchedChars, activeMs }]).wpm : null, errors: series.errors[i] ?? 0 });
	}
	return points;
}

export interface ProgressPoint {
	sessionId: string;
	startedAt: number;
	day: string;
	wpm: number;
	accuracy: number; // 0 to 1
	activeMs: number;
	trendWpm: number; // EWMA over sessions up to this one
	trendAccuracy: number;
	rhythm: number | undefined; // MAD of ln inter-key interval; lower is steadier (S9.5 rhythm consistency)
}

/** Progress chart (S9.2): one point per session with active time, oldest first, with an EWMA trend. */
// shortcut: EWMA only; the spec allows LOESS over 30+ points, add it if the trend looks too jumpy.
export function progressPoints(sessions: readonly SessionHeader[]): ProgressPoint[] {
	const decay = 2 ** (-1 / TREND_HALF_LIFE_SESSIONS);
	let weightSum = 0;
	let wpmSum = 0;
	let accuracySum = 0;
	return sessions.filter(session => session.activeMs > 0).toSorted((a, b) => a.startedAt - b.startedAt).map(session => {
		const errors = session.series.errors.reduce((sum, count) => sum + count, 0);
		// shortcut: matched + errors stands in for attempts, so a retyped position that gains an error counts twice; store attempts in the header if that skews accuracy.
		const positions = session.matchedChars + errors;
		const accuracy = positions ? session.matchedChars / positions : 1;
		const { wpm } = speed([session]);
		weightSum = weightSum * decay + 1;
		wpmSum = wpmSum * decay + wpm;
		accuracySum = accuracySum * decay + accuracy;
		const { sessionId, startedAt, day, activeMs } = session;
		return { sessionId, startedAt, day, wpm, accuracy, activeMs, trendWpm: wpmSum / weightSum, trendAccuracy: accuracySum / weightSum, rhythm: rhythm(session.latencyHistogram) };
	});
}

export interface KeyboardKey {
	code: string; // KeyboardEvent.code; the label comes from the layout setting in the UI
	n: number; // attempts
	medianMs: number | undefined;
	errorRate: number;
	speedShade: number | undefined; // quantile 0 (fastest) to 1 (slowest) among shaded keys; undefined under MIN_KEY_SAMPLES
	errorShade: number | undefined; // quantile 0 (fewest errors) to 1
}

/** Quantile of each value among `values`: share of the others that are lower, so equal values share a shade. */
function quantiles(values: readonly number[]): number[] {
	const sorted = values.toSorted((a, b) => a - b);
	return values.map(value => values.length > 1 ? sorted.findIndex(other => other >= value) / (values.length - 1) : 0);
}

function keyMedianLogLatency(histogram: readonly number[]): number | undefined {
	const total = histogram.reduce((sum, count) => sum + count, 0);
	if (!total) return undefined;
	const percentileBucket = (fraction: number) => {
		let seen = 0;
		return histogram.findIndex(count => (seen += count) >= fraction * total);
	};
	// Tukey fences on log time account for the longer tail of slow presses.
	const lower = percentileBucket(0.25);
	const upper = percentileBucket(0.75);
	const margin = 1.5 * (upper - lower);
	return medianLogLatency(histogram.map((count, bucket) => bucket < lower - margin || bucket > upper + margin ? 0 : count));
}

/** Keyboard map (S9.3): physical key records of the range summed per key, shaded by quantiles within the range. */
export function keyboardMap(physicalKeyDays: readonly DayUnitRecord[]): KeyboardKey[] {
	const totals = new Map<string, { attempts: number; errors: number; latencyHistogram: number[] }>();
	for (const { gram, attempts, errors, latencyHistogram } of physicalKeyDays) {
		const total = totals.get(gram);
		if (!total) totals.set(gram, { attempts, errors, latencyHistogram: [...latencyHistogram] });
		else {
			total.attempts += attempts;
			total.errors += errors;
			latencyHistogram.forEach((count, bucket) => { total.latencyHistogram[bucket]! += count; });
		}
	}
	const keys = Array.from(totals, ([code, { attempts, errors, latencyHistogram }]) => {
		const logLatency = keyMedianLogLatency(latencyHistogram);
		return { code, n: attempts, medianMs: logLatency === undefined ? undefined : Math.exp(logLatency), errorRate: attempts ? errors / attempts : 0, speedShade: undefined as number | undefined, errorShade: undefined as number | undefined };
	}).sort((a, b) => a.code.localeCompare(b.code));
	const shaded = keys.filter(key => key.n >= MIN_KEY_SAMPLES);
	const timed = shaded.filter(key => key.medianMs !== undefined);
	quantiles(timed.map(key => key.medianMs!)).forEach((shade, i) => { timed[i]!.speedShade = shade; });
	quantiles(shaded.map(key => key.errorRate)).forEach((shade, i) => { shaded[i]!.errorShade = shade; });
	return keys;
}

/** Up to `limit` distinct words of `text` that contain `gram`; a gram with a space gives the words on both sides. */
export function sampleWords(text: string, gram: string, limit = SAMPLE_WORDS): string[] {
	const words = new Set<string>();
	for (let at = text.indexOf(gram); at >= 0 && words.size < limit; at = text.indexOf(gram, at + 1)) {
		let start = at;
		let end = at + gram.length;
		while (start > 0 && !/\s/.test(text[start - 1]!)) start--;
		while (end < text.length && !/\s/.test(text[end]!)) end++;
		words.add(text.slice(start, end));
	}
	return [...words];
}

export interface Combination {
	gram: string;
	n: number; // lifetime attempts
	errorRate: number; // lifetime
	medianMs: number | undefined;
	score: number; // S4 weakness
	examples: string[];
}

/** Bad combinations (S9.4): the weak bigrams and trigrams of S4, with sample words from the book text. */
export function combinations(training: TrainingNeeds, text: string): { bigrams: Combination[]; trigrams: Combination[] } {
	const withExamples = (units: TrainingNeeds['bigrams']): Combination[] => units.map(({ gram, attempts, errors, medianMs, weakness }) => (
		{ gram, n: attempts, errorRate: attempts ? errors / attempts : 0, medianMs, score: weakness, examples: sampleWords(text, gram) }
	));
	return { bigrams: withExamples(training.bigrams), trigrams: withExamples(training.trigrams) };
}

/** Chars of one standard manuscript page, for pages per day. */
export const PAGE_CHARS = 1800;

export interface DayTotal {
	day: string;
	sessions: number;
	activeMs: number;
	chars: number; // committed chars
	pages: number;
	wpm: number;
	accuracy: number; // 0 to 1
}

/** Calendar and time per day (S9.5): daily records summed over devices, oldest first; only days with typing appear. */
export function dayTotals(dailyRecords: readonly DailyRecord[]): DayTotal[] {
	const byDay = new Map<string, { sessions: number; activeMs: number; attempts: number; errors: number; matchedChars: number }>();
	for (const { day, sessions, activeMs, attempts, errors, matchedChars } of dailyRecords) {
		const total = byDay.get(day) ?? { sessions: 0, activeMs: 0, attempts: 0, errors: 0, matchedChars: 0 };
		byDay.set(day, { sessions: total.sessions + sessions, activeMs: total.activeMs + activeMs, attempts: total.attempts + attempts, errors: total.errors + errors, matchedChars: total.matchedChars + matchedChars });
	}
	return Array.from(byDay, ([day, total]) => ({
		day, sessions: total.sessions, activeMs: total.activeMs, chars: total.attempts, pages: total.attempts / PAGE_CHARS,
		wpm: speed([total]).wpm, accuracy: total.attempts ? 1 - total.errors / total.attempts : 1,
	})).filter(total => total.chars > 0 || total.activeMs > 0).sort((a, b) => a.day.localeCompare(b.day));
}

const ACTIVITY_LEVELS = 4;

export interface ActivityDay {
	day: string;
	weekday: number; // 0 Monday to 6 Sunday
	chars: number;
	level: number; // 0 without typing, then 1 to ACTIVITY_LEVELS relative to the busiest day
}

/** Every day of the range for the daily activity bar, oldest first, including days without typing. */
export function activityDays(totals: readonly DayTotal[], { from, to }: DayRange): ActivityDay[] {
	const chars = new Map(totals.map(total => [total.day, total.chars]));
	const busiest = Math.max(0, ...chars.values());
	const days: ActivityDay[] = [];
	for (const date = new Date(`${from}T00:00`); localDay(date.getTime()) <= to; date.setDate(date.getDate() + 1)) {
		const day = localDay(date.getTime());
		const dayChars = chars.get(day) ?? 0;
		days.push({ day, weekday: (date.getDay() + 6) % 7, chars: dayChars, level: dayChars > 0 ? Math.ceil(dayChars / busiest * ACTIVITY_LEVELS) : 0 });
	}
	return days;
}

/** Error-type breakdown (S9.5): counts per type over the daily records of the range, and each type's share of all typed errors. */
export function errorTypeBreakdown(dailyRecords: readonly Pick<DailyRecord, 'errorsByType'>[]):{ type: ErrorType; count: number; share: number }[] {
	const counts: Partial<Record<ErrorType, number>> = {};
	for (const record of dailyRecords) addErrorCounts(counts, record.errorsByType);
	const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
	return (Object.entries(counts) as [ErrorType, number][]).map(([type, count]) => ({ type, count, share: count / total })).sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}

/** Minutes of the warm-up curve. */
export const WARM_UP_MINUTES = 15;

/** Warm-up curve (S9.5): speed and accuracy by minute since session start, pooled over the sessions; minutes nobody typed are left out. */
export function warmUpCurve(sessions: readonly SessionHeader[]): { minute: number; sessions: number; wpm: number; accuracy: number }[] {
	const bucketsPerMinute = 60_000 / SERIES_BUCKET_MS;
	const minutes = Array.from({ length: WARM_UP_MINUTES }, () => ({ sessions: 0, matchedChars: 0, errors: 0, activeMs: 0 }));
	for (const { series } of sessions) {
		for (const [minute, total] of minutes.entries()) {
			const slice = (counts: number[]) => counts.slice(minute * bucketsPerMinute, (minute + 1) * bucketsPerMinute).reduce((sum, count) => sum + count, 0);
			const activeMs = slice(series.activeMs);
			if (!activeMs) continue;
			total.sessions++;
			total.activeMs += activeMs;
			total.matchedChars += slice(series.chars);
			total.errors += slice(series.errors);
		}
	}
	return minutes.flatMap((total, minute) => total.sessions ? [{
		minute, sessions: total.sessions, wpm: speed([total]).wpm,
		// shortcut: matched + errors stands in for attempts, as in progressPoints.
		accuracy: total.matchedChars + total.errors ? total.matchedChars / (total.matchedChars + total.errors) : 1,
	}] : []);
}

/** Words typed fewer times in the range are not ranked. */
export const MIN_WORD_ATTEMPTS = 5;
const TOP_WORDS = 10;

export interface WordStat {
	word: string;
	n: number; // typed occurrences
	errorRate: number; // share of occurrences with an error
	medianMs: number | undefined; // median latency of the first char: the hesitation before the word
}

/** Word records of the range summed per word; only words with MIN_WORD_ATTEMPTS. */
function wordTotals(wordDays: readonly DayUnitRecord[]): (WordStat & { latencyHistogram: number[] })[] {
	const totals = new Map<string, { attempts: number; errors: number; latencyHistogram: number[] }>();
	for (const { gram, attempts, errors, latencyHistogram } of wordDays) {
		const total = totals.get(gram) ?? { attempts: 0, errors: 0, latencyHistogram: new Array<number>(latencyHistogram.length).fill(0) };
		total.attempts += attempts;
		total.errors += errors;
		latencyHistogram.forEach((count, bucket) => { total.latencyHistogram[bucket]! += count; });
		totals.set(gram, total);
	}
	return Array.from(totals).filter(([, total]) => total.attempts >= MIN_WORD_ATTEMPTS).map(([word, { attempts, errors, latencyHistogram }]) => {
		const logLatency = medianLogLatency(latencyHistogram);
		return { word, n: attempts, errorRate: errors / attempts, medianMs: logLatency === undefined ? undefined : Math.exp(logLatency), latencyHistogram };
	});
}

const withoutHistogram = ({ word, n, errorRate, medianMs }: WordStat): WordStat => ({ word, n, errorRate, medianMs });

/** Problem words (S9.5): the words of the range with the highest error rate, more typed first on ties. */
export function problemWords(wordDays: readonly DayUnitRecord[]): WordStat[] {
	return wordTotals(wordDays).filter(word => word.errorRate > 0)
		.sort((a, b) => b.errorRate - a.errorRate || b.n - a.n || a.word.localeCompare(b.word)).slice(0, TOP_WORDS).map(withoutHistogram);
}

/** Hesitation points (S9.5): the words the user pauses before most, by median first-char latency, with `ratio` to the median over all words. */
export function hesitationPoints(wordDays: readonly DayUnitRecord[]): (WordStat & { ratio: number })[] {
	const words = wordTotals(wordDays).filter(word => word.medianMs !== undefined);
	const pooled = new Array<number>(words[0]?.latencyHistogram.length ?? 0).fill(0);
	for (const word of words) word.latencyHistogram.forEach((count, bucket) => { pooled[bucket]! += count; });
	const pooledLog = medianLogLatency(pooled);
	if (pooledLog === undefined) return [];
	const pooledMs = Math.exp(pooledLog);
	return words.filter(word => word.medianMs! > pooledMs)
		.sort((a, b) => b.medianMs! - a.medianMs! || b.n - a.n || a.word.localeCompare(b.word)).slice(0, TOP_WORDS)
		.map(word => ({ ...withoutHistogram(word), ratio: word.medianMs! / pooledMs }));
}

/** Inputs within this share of a beat count as on the beat. */
export const ON_BEAT_PHASE = 0.1;

/** Metronome accuracy (S9.5): inputs of the sessions by phase to the nearest beat; undefined when no session used the metronome. */
export function metronomeAccuracy(sessions: readonly SessionHeader[]): { inputs: number; onBeatShare: number; meanAbsolutePhase: number; phaseHistogram: number[] } | undefined {
	const phaseHistogram = new Array<number>(BEAT_PHASE_BUCKETS).fill(0);
	for (const { beatPhaseHistogram } of sessions) beatPhaseHistogram?.forEach((count, bucket) => { phaseHistogram[bucket]! += count; });
	const inputs = phaseHistogram.reduce((sum, count) => sum + count, 0);
	if (!inputs) return undefined;
	let onBeat = 0;
	let absolutePhaseSum = 0;
	phaseHistogram.forEach((count, bucket) => {
		const center = (bucket + 0.5) / BEAT_PHASE_BUCKETS - 0.5;
		if (Math.abs(center) < ON_BEAT_PHASE) onBeat += count;
		absolutePhaseSum += count * Math.abs(center);
	});
	return { inputs, onBeatShare: onBeat / inputs, meanAbsolutePhase: absolutePhaseSum / inputs, phaseHistogram };
}

// shortcut: a session belongs to the chapter it started in, so a session typed on into the next chapter counts there whole; store the chapter in the session header if that skews chapter views.
// A session typed in an older text counts where its start offset moves along the remap chain (B6); the stored session keeps its offset for replay.
export function sessionInChapter(session: SessionHeader, textHash: string, chapter: { start: number; end: number }, remaps: readonly Remap[] = []): boolean {
	const offset = session.contentHash === textHash ? session.startOffset : remapOffset(remaps, session.contentHash, textHash, session.startOffset);
	return session.activeMs > 0 && offset !== undefined && offset >= chapter.start && offset < chapter.end;
}

/**
 * Chapter `records` of one book where each chapter in `resets` (index to reset time) counts only `sessions` started after its reset.
 * The stored aggregates keep typing before a reset, because the typing statistics still count it.
 */
// shortcut: matched + errors stands in for attempts, as in `progressPoints`; store attempts in the header if that skews accuracy.
export function chapterRecordsSinceReset(records: readonly ChapterRecord[], resets: ReadonlyMap<number, number>, sessions: readonly SessionHeader[], book: { textHash: string; chapters: readonly { start: number; end: number }[] }, remaps: readonly Remap[] = []): ChapterRecord[] {
	const result = records.filter(record => !resets.has(record.chapter));
	for (const [index, resetAt] of resets) {
		const chapter = book.chapters[index];
		if (!chapter) continue;
		const typed = sessions.filter(session => session.startedAt > resetAt && sessionInChapter(session, book.textHash, chapter, remaps));
		if (!typed.length) continue;
		const record: ChapterRecord = { bookId: typed[0]!.bookId, chapter: index, attempts: 0, errors: 0, matchedChars: 0, activeMs: 0, lastTypedDay: '' };
		for (const session of typed) {
			const errors = session.series.errors.reduce((sum, count) => sum + count, 0);
			record.attempts += session.matchedChars + errors;
			record.errors += errors;
			record.matchedChars += session.matchedChars;
			record.activeMs += session.activeMs;
			if (session.day > record.lastTypedDay) record.lastTypedDay = session.day;
		}
		result.push(record);
	}
	return result;
}

/**
 * One header for the chapter report (U6.18): `sessions` back to back in start order, summed, with series buckets joined end to end.
 * The joined series skips the time between sessions; the metronome histogram is left out.
 */
export function joinSessions(sessions: readonly SessionHeader[]): SessionHeader | undefined {
	const sorted = sessions.toSorted((a, b) => a.startedAt - b.startedAt);
	const first = sorted[0];
	if (!first) return undefined;
	const joined: SessionHeader = { ...first, activeMs: 0, errorsByType: {}, matchedChars: 0, latencyHistogram: [], series: { chars: [], errors: [], activeMs: [] } };
	delete joined.beatPhaseHistogram;
	for (const session of sorted) {
		joined.activeMs += session.activeMs;
		joined.matchedChars += session.matchedChars;
		addErrorCounts(joined.errorsByType, session.errorsByType);
		session.latencyHistogram.forEach((count, index) => joined.latencyHistogram[index] = (joined.latencyHistogram[index] ?? 0) + count);
		const { chars, errors, activeMs } = session.series;
		const length = Math.max(chars.length, errors.length, activeMs.length);
		for (let i = 0; i < length; i++) {
			joined.series.chars.push(chars[i] ?? 0);
			joined.series.errors.push(errors[i] ?? 0);
			joined.series.activeMs.push(activeMs[i] ?? 0);
		}
	}
	return joined;
}
