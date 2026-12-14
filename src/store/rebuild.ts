// Rebuild from raw (S3.10): replays stored raw chunks through the live aggregators, so aggregates come out right again after an aggregator bug fix.
// Pure: no DOM, no IndexedDB; storage reads the chunks and writes the result.

import type { CleanBook } from '../book/cleaner.ts';
import { BACKSPACE, OP, WORD_DELETE, type KeyEvent, type OpEvent } from '../engine/engine.ts';
import { decodeKeys, decodeOps, KEY_CODES, KIND, MOD, REWIND } from './rawlog.ts';
import type { RawChunk } from './recorder.ts';
import { addErrorCounts, CharStats, LATENCY_BUCKETS, mergeConfusion, mergeDaily, mergePhysicalKey, mergeUnit, type ConfusionRecord, type DailyRecord, type PhysicalKeyCounts, type StatsDelta, type UnitRecord } from './stats.ts';
import { IdleDetector, localDay, type SessionHeader } from './storage.ts';

/** Smallest gap between replayed keys: stored dt is whole ms, and CharStats drops a key that is not later than the one before. */
const MIN_KEY_GAP_MS = 0.001;

export interface RebuiltAggregates {
	sessions: SessionHeader[]; // replayed sessions with recomputed summary fields
	skipped: { sessionId: string; reason: string }[]; // sessions whose chunks could not be replayed; their counts are missing
	daily: Map<string, DailyRecord>; // by day
	units: Map<string, UnitRecord>; // by gram
	confusions: Map<string, ConfusionRecord>; // by expected + typed
	physicalKeys: Map<string, PhysicalKeyCounts>; // by code
	charCounter: number; // global committed-char counter after the last chunk
}

interface ReplayedFlush {
	stats: StatsDelta;
	activeMs: number;
	day: string;
}

/**
 * Recomputes every aggregate from the raw chunks. `bookOf` gives the book the session typed, or undefined when its text with that hash is not available.
 * All chunks count for `deviceId`.
 */
// shortcut: assumes no raw chunk was pruned, so the chunks hold the whole history; start from lifetime counts of pruned days once S5.4 prunes raw.
// shortcut: chunks carry no device, so imported chunks would count for this device; store the device per session once S6.5 merges other devices.
export function replayChunks(sessions: readonly SessionHeader[], chunks: readonly RawChunk[], bookOf: (bookId: string, contentHash: string) => CleanBook | undefined, deviceId: string): RebuiltAggregates {
	const chunksBySession = new Map<string, RawChunk[]>();
	for (const chunk of chunks) {
		const list = chunksBySession.get(chunk.sessionId) ?? [];
		list.push(chunk);
		chunksBySession.set(chunk.sessionId, list);
	}
	const result: RebuiltAggregates = { sessions: [], skipped: [], daily: new Map(), units: new Map(), confusions: new Map(), physicalKeys: new Map(), charCounter: 0 };
	// Decay depends on the order of attempts, so sessions replay in start order.
	for (const session of sessions.toSorted((a, b) => a.startedAt - b.startedAt)) {
		const sessionChunks = chunksBySession.get(session.sessionId)?.toSorted((a, b) => a.seq - b.seq);
		if (!sessionChunks?.length) continue;
		let replayed: { header: SessionHeader; flushes: ReplayedFlush[] };
		try {
			const book = bookOf(session.bookId, session.contentHash);
			if (!book) throw new Error(`Book ${session.bookId} with hash ${session.contentHash} is not available`);
			replayed = replaySession(session, sessionChunks, book);
		}
		catch (error) {
			result.skipped.push({ sessionId: session.sessionId, reason: String(error) });
			continue;
		}
		result.sessions.push(replayed.header);
		replayed.flushes.forEach(({ stats, activeMs, day }, index) => {
			// Same counts as saveFlush: a session counts on the day of its first save.
			result.daily.set(day, mergeDaily(result.daily.get(day), day, deviceId, {
				sessions: index === 0 ? 1 : 0,
				activeMs,
				attempts: stats.attempts,
				errors: stats.errors,
				matchedChars: stats.matchedChars,
				errorsByType: stats.errorsByType,
			}));
			// Same as saveFlush: a flush without units leaves the counter and the key stats alone.
			if (!stats.units.size) return;
			for (const delta of stats.physicalKeys.values()) result.physicalKeys.set(delta.code, mergePhysicalKey(result.physicalKeys.get(delta.code), delta));
			result.charCounter += stats.attempts;
			for (const [gram, delta] of stats.units) result.units.set(gram, mergeUnit(result.units.get(gram), gram, delta, result.charCounter));
			for (const [pairKey, delta] of stats.confusions) result.confusions.set(pairKey, mergeConfusion(result.confusions.get(pairKey), delta, result.charCounter));
		});
	}
	return result;
}

/** Turns the chunks of one session back into engine batches and runs them through a fresh CharStats, as a page load starts one. Throws on a broken chunk. */
// shortcut: an op whose key fell in the previous session of the same page has no ksIdx in the raw log, so it replays without latency and physical key; store a cross-session key reference if that matters.
function replaySession(session: SessionHeader, chunks: readonly RawChunk[], book: CleanBook): { header: SessionHeader; flushes: ReplayedFlush[] } {
	const chapterEnds = new Set(book.chapters.map(({ end }) => end));
	const charStats = new CharStats();
	const idle = new IdleDetector();
	// Key times by session key index, for the op ksIdx.
	const keyTimes: number[] = [];
	let time = session.startedAt;
	const header: SessionHeader = { ...session, activeMs: 0, errorsByType: {}, matchedChars: 0, latencyHistogram: new Array<number>(LATENCY_BUCKETS).fill(0) };
	const flushes: ReplayedFlush[] = [];
	for (const chunk of chunks) {
		if (chunk.firstKey !== keyTimes.length) throw new Error(`Chunk ${chunk.seq} starts at key ${chunk.firstKey}, expected ${keyTimes.length}`);
		let activeMs = 0;
		// shortcut: pause records (S1.4) are not written yet, so a key after a hidden page may give a latency the live run dropped; call charStats.pause() for them once S1.4 writes them.
		const keys: KeyEvent[] = decodeKeys(chunk.keys, chunk.firstOffset).map((record) => {
			// shortcut: dt is capped at DT_CAP, so times after a gap over 10 min come out early; only the day of a flush near midnight can change.
			if (keyTimes.length) time += Math.max(record.dt, MIN_KEY_GAP_MS);
			keyTimes.push(time);
			activeMs += idle.input(time);
			const key = record.kind === KIND.BACKSPACE ? BACKSPACE : record.kind === KIND.WORD_DELETE ? WORD_DELETE : String.fromCharCode(record.key);
			const physical = { code: KEY_CODES[record.code] ?? '', shift: (record.mods & MOD.SHIFT) !== 0, alt: (record.mods & MOD.ALT) !== 0, repeat: (record.mods & MOD.REPEAT) !== 0, composed: record.kind === KIND.COMPOSITION };
			// The engine verdict is not stored and CharStats does not read it.
			return { t: time, key, pos: record.offset, verdict: OP.NONE, physical };
		});
		const ops: OpEvent[] = decodeOps(chunk.ops, chunk.firstOffset, chunk.firstKey).map((record) => record.op === REWIND
			? { type: 'rewind', pos: record.pos }
			: {
					type: 'op',
					op: record.op,
					pos: record.pos,
					// The engine gives an extra char at the chapter end no expected char.
					expected: record.op === OP.INS && chapterEnds.has(record.pos) ? '' : book.text.charAt(record.pos),
					typed: record.typed ? String.fromCharCode(record.typed) : null,
					t: record.ksIdx === null ? null : keyTimes[record.ksIdx] ?? null,
					erased: record.corrected,
					retype: record.retype,
				});
		const stats = charStats.add({ ops, keys });
		header.activeMs += activeMs;
		addErrorCounts(header.errorsByType, stats.errorsByType);
		header.matchedChars += stats.matchedChars;
		stats.latencyHistogram.forEach((count, bucket) => { header.latencyHistogram[bucket]! += count; });
		// shortcut: the live flush counts on the day it is saved, up to 5 s after its last key; the replay uses the last key.
		flushes.push({ stats, activeMs, day: localDay(time) });
	}
	return { header, flushes };
}
