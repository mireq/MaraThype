// Rebuild from raw (S3.10): replays stored raw chunks through the live aggregators, so aggregates come out right again after an aggregator bug fix.
// Pure: no DOM, no IndexedDB; storage reads the chunks and writes the result.

import type { BookText } from '../book/html.ts';
import { BACKSPACE, OP, WORD_DELETE, type KeyEvent, type OpEvent } from '../engine/engine.ts';
import { decodeKeys, decodeOps, KEY_CODES, KIND, MARKER, MARKER_BY_PAUSE_REASON, MOD, REWIND } from './rawlog.ts';
import { type RawChunk, withFlushCounts } from './recorder.ts';
import { addSeriesActiveTime, CharStats, dayUnitDeltas, LATENCY_BUCKETS, mergeChapter, mergeConfusion, mergeDaily, mergeDayUnit, mergePhysicalKey, mergeUnit, trigramsOverCap, type ChapterRecord, type ConfusionRecord, type DailyRecord, type DayUnitRecord, type PhysicalKeyCounts, type StatsDelta, type UnitRecord } from './stats.ts';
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
	chapters: Map<string, ChapterRecord>; // by JSON [bookId, chapter]
	dayUnits: Map<string, DayUnitRecord>; // by JSON [day, order, gram]
	lastUnitDay: string | undefined; // day of the last flush with units; the only day with uncapped trigrams
	charCounter: number; // global committed-char counter after the last chunk
}

interface ReplayedFlush {
	stats: StatsDelta;
	activeMs: number;
	day: string;
	chapter: number;
}

/**
 * Recomputes every aggregate from the raw chunks. `bookOf` gives the book the session typed, or undefined when its text with that hash is not available.
 * All chunks count for `deviceId`.
 */
// shortcut: assumes no raw chunk was pruned, so the chunks hold the whole history; start from lifetime counts of pruned days once S5.4 prunes raw.
// shortcut: chunks carry no device, so imported chunks would count for this device; store the device per session once S6.5 merges other devices.
export function replayChunks(sessions: readonly SessionHeader[], chunks: readonly RawChunk[], bookOf: (bookId: string, contentHash: string) => BookText | undefined, deviceId: string): RebuiltAggregates {
	const chunksBySession = new Map<string, RawChunk[]>();
	for (const chunk of chunks) {
		const list = chunksBySession.get(chunk.sessionId) ?? [];
		list.push(chunk);
		chunksBySession.set(chunk.sessionId, list);
	}
	const result: RebuiltAggregates = { sessions: [], skipped: [], daily: new Map(), units: new Map(), confusions: new Map(), physicalKeys: new Map(), chapters: new Map(), dayUnits: new Map(), lastUnitDay: undefined, charCounter: 0 };
	// CharStats counted flags by book text, carried across sessions as the progress record carries them across page loads.
	const flagsByText = new Map<string, Uint8Array>();
	// Decay depends on the order of attempts, so sessions replay in start order.
	for (const session of sessions.toSorted((a, b) => a.startedAt - b.startedAt)) {
		const sessionChunks = chunksBySession.get(session.sessionId)?.toSorted((a, b) => a.seq - b.seq);
		let replayed: { header: SessionHeader; flushes: ReplayedFlush[] };
		try {
			if (!sessionChunks?.length) throw new Error('No raw chunks for this session');
			const book = bookOf(session.bookId, session.contentHash);
			if (!book) throw new Error(`Book ${session.bookId} with hash ${session.contentHash} is not available`);
			const textKey = JSON.stringify([session.bookId, session.contentHash]);
			const flags = flagsByText.get(textKey) ?? new Uint8Array(book.text.length);
			flagsByText.set(textKey, flags);
			replayed = replaySession(session, sessionChunks, book, flags);
		}
		catch (error) {
			result.skipped.push({ sessionId: session.sessionId, reason: String(error) });
			continue;
		}
		result.sessions.push(replayed.header);
		replayed.flushes.forEach(({ stats, activeMs, day, chapter }, index) => {
			// Same counts as saveFlush: a session counts on the day of its first save.
			result.daily.set(day, mergeDaily(result.daily.get(day), day, deviceId, {
				sessions: index === 0 ? 1 : 0,
				activeMs,
				attempts: stats.attempts,
				errors: stats.errors,
				matchedChars: stats.matchedChars,
				errorsByType: stats.errorsByType,
			}));
			const chapterKey = JSON.stringify([session.bookId, chapter]);
			const { attempts, errors, matchedChars } = stats;
			result.chapters.set(chapterKey, mergeChapter(result.chapters.get(chapterKey), session.bookId, chapter, { attempts, errors, matchedChars, activeMs, lastTypedDay: day }));
			// Same as saveFlush: a flush without units leaves the counter and the key stats alone.
			if (!stats.units.size) return;
			for (const delta of stats.physicalKeys.values()) result.physicalKeys.set(delta.code, mergePhysicalKey(result.physicalKeys.get(delta.code), delta));
			for (const delta of dayUnitDeltas(stats, day)) {
				const dayUnitKey = JSON.stringify([day, delta.order, delta.gram]);
				result.dayUnits.set(dayUnitKey, mergeDayUnit(result.dayUnits.get(dayUnitKey), delta));
			}
			result.lastUnitDay = day;
			result.charCounter += stats.attempts;
			for (const [gram, delta] of stats.units) result.units.set(gram, mergeUnit(result.units.get(gram), gram, delta, result.charCounter));
			for (const [pairKey, delta] of stats.confusions) result.confusions.set(pairKey, mergeConfusion(result.confusions.get(pairKey), delta, result.charCounter));
		});
	}
	// Same as saveFlush: every day but the last one written is finished and capped.
	const recordsByDay = new Map<string, DayUnitRecord[]>();
	for (const record of result.dayUnits.values()) {
		if (record.day === result.lastUnitDay) continue;
		const dayRecords = recordsByDay.get(record.day) ?? [];
		dayRecords.push(record);
		recordsByDay.set(record.day, dayRecords);
	}
	for (const [day, dayRecords] of recordsByDay) {
		for (const { order, gram } of trigramsOverCap(dayRecords)) result.dayUnits.delete(JSON.stringify([day, order, gram]));
	}
	return result;
}

/**
 * Turns the chunks of one session back into engine batches and runs them through a fresh CharStats, as a page load starts one. Throws on a broken chunk.
 * `positionFlags` are the counted flags of the whole book text, updated in place once the session replays without error.
 */
// shortcut: an op whose key fell in the previous session of the same page has no ksIdx in the raw log, so it replays without latency and physical key; store a cross-session key reference if that matters.
function replaySession(session: SessionHeader, chunks: readonly RawChunk[], book: BookText, positionFlags: Uint8Array): { header: SessionHeader; flushes: ReplayedFlush[] } {
	const chapterEnds = new Set(book.chapters.map(({ end }) => end));
	const charStats = new CharStats();
	charStats.restoreFlags(0, positionFlags);
	const idle = new IdleDetector();
	// Key times by session key index, for the op ksIdx.
	const keyTimes: number[] = [];
	let time = session.startedAt;
	let header: SessionHeader = { ...session, activeMs: 0, errorsByType: {}, matchedChars: 0, latencyHistogram: new Array<number>(LATENCY_BUCKETS).fill(0), series: { chars: [], errors: [], activeMs: [] } };
	const flushes: ReplayedFlush[] = [];
	for (const chunk of chunks) {
		if (chunk.contentHash !== session.contentHash) throw new Error(`Chunk ${chunk.seq} belongs to another book version`);
		if (chunk.firstKey !== keyTimes.length) throw new Error(`Chunk ${chunk.seq} starts at key ${chunk.firstKey}, expected ${keyTimes.length}`);
		// The page flushes before it opens another chapter, so one chunk is one chapter.
		const chapter = book.chapters.findIndex(({ start, end }) => chunk.firstOffset >= start && chunk.firstOffset <= end);
		if (chapter < 0) throw new Error(`Chunk ${chunk.seq} starts at offset ${chunk.firstOffset}, outside every chapter`);
		let activeMs = 0;
		const keys: KeyEvent[] = decodeKeys(chunk.keys, chunk.firstOffset).map((record) => {
			// shortcut: dt is capped at DT_CAP, so times after a gap over 10 min come out early; only the day of a flush near midnight can change.
			if (keyTimes.length) time += Math.max(record.dt, MIN_KEY_GAP_MS);
			keyTimes.push(time);
			// Markers go to CharStats too: they keep its latency exclusion in step with the live run.
			if (record.kind === KIND.PAUSE || record.kind === KIND.RESUME) {
				const marker = record.kind === KIND.RESUME ? MARKER.RESUME : MARKER_BY_PAUSE_REASON.get(record.mods);
				if (!marker) throw new Error(`Bad pause reason ${record.mods} in chunk ${chunk.seq}`);
				// Same as the live SessionClock: the gap across a pause is idle.
				if (record.kind === KIND.PAUSE) idle.pause();
				return { t: time, key: marker, pos: record.offset, verdict: OP.NONE };
			}
			const active = idle.input(time);
			activeMs += active;
			addSeriesActiveTime(header.series, header.startedAt, time, active);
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
		header = withFlushCounts(header, stats);
		header.activeMs += activeMs;
		// shortcut: the live flush counts on the day it is saved, up to 5 s after its last key; the replay uses the last key.
		flushes.push({ stats, activeMs, day: localDay(time), chapter });
	}
	positionFlags.set(charStats.flags(0, positionFlags.length));
	return { header, flushes };
}
