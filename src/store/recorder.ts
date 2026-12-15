// Turns drained engine events into packed raw chunks and aggregate deltas (S1.6). Pure: no DOM, no IndexedDB.

import { BACKSPACE, OP, WORD_DELETE } from '../engine/engine.ts';
import { codeIndex, encodeKeys, encodeOps, KIND, type KeyRecord, MARKER, MOD, type OpRecord, PAUSE_REASON_BY_MARKER, REWIND, UNKNOWN_CODE } from './rawlog.ts';
import { addErrorCounts, type CharStats, type StatsDelta, withSeriesCounts } from './stats.ts';
import type { Batch, SessionHeader } from './storage.ts';

/** One record of the `rawChunks` store, key [sessionId, seq]. */
export interface RawChunk {
	sessionId: string;
	seq: number;
	day: string;
	contentHash: string;
	firstOffset: number; // start of the op and key offset deltas
	firstKey: number; // session index of the first key in `keys`; start of the ksIdx deltas
	nEvents: number; // keys in `keys`
	keys: Uint8Array; // encodeKeys
	ops: Uint8Array; // encodeOps
}

/**
 * Packs the events of one session; start a new Recorder for each session.
 * Op events name their key by time `t`, so key times must be strictly increasing within the session.
 */
export class Recorder {
	private readonly session: SessionHeader;
	private seq = 0;
	private nextKey = 0;
	private lastTime: number | undefined;
	// shortcut: holds one entry per key of the session (about 50 B each); prune keys far behind the anchor if sessions grow past 1M keys.
	private readonly keyByTime = new Map<number, number>();

	constructor(session: SessionHeader) {
		this.session = session;
	}

	/** Chunk of one flush; undefined when the batch is empty. */
	chunk({ ops, keys }: Batch): RawChunk | undefined {
		if (!ops.length && !keys.length) return undefined;
		const firstKey = this.nextKey;
		const keyRecords: KeyRecord[] = keys.map((event) => {
			const pauseReason = PAUSE_REASON_BY_MARKER.get(event.key);
			const kind = pauseReason ? KIND.PAUSE : event.key === MARKER.RESUME ? KIND.RESUME : event.key === BACKSPACE ? KIND.BACKSPACE : event.key === WORD_DELETE ? KIND.WORD_DELETE : event.physical?.composed ? KIND.COMPOSITION : KIND.CHAR;
			const isChar = kind === KIND.CHAR || kind === KIND.COMPOSITION;
			if (isChar) this.keyByTime.set(event.t, this.nextKey);
			this.nextKey++;
			const dt = this.lastTime === undefined ? 0 : event.t - this.lastTime;
			this.lastTime = event.t;
			const physical = event.physical;
			const code = physical ? codeIndex(physical.code) : UNKNOWN_CODE;
			const mods = physical ? (physical.shift ? MOD.SHIFT : 0) | (physical.alt ? MOD.ALT : 0) | (physical.repeat ? MOD.REPEAT : 0) : 0;
			return { dt, kind, key: isChar ? event.key.charCodeAt(0) : 0, code, mods: pauseReason ?? mods, offset: event.pos };
		});
		const opRecords: OpRecord[] = ops.map((event) => event.type === 'rewind'
			? { op: REWIND, pos: event.pos, retype: false, corrected: false, ksIdx: null, typed: 0 }
			: {
					op: event.op,
					pos: event.pos,
					retype: event.retype,
					corrected: event.erased,
					// Keys typed before this session (resumed open keys) are not in its log.
					ksIdx: event.t === null ? null : this.keyByTime.get(event.t) ?? null,
					typed: (event.op === OP.SUB || event.op === OP.INS) && event.typed ? event.typed.charCodeAt(0) : 0,
				});
		const firstOffset = ops[0]?.pos ?? keys[0]!.pos;
		return {
			sessionId: this.session.sessionId,
			seq: this.seq++,
			day: this.session.day,
			contentHash: this.session.contentHash,
			firstOffset,
			firstKey,
			nEvents: keys.length,
			keys: encodeKeys(keyRecords, firstOffset),
			ops: encodeOps(opRecords, firstOffset, firstKey),
		};
	}
}

/** Copy of `session` with the counts of one flush added; `series.activeMs` stays shared, as in `withSeriesCounts`. */
export function withFlushCounts(session: SessionHeader, stats: StatsDelta): SessionHeader {
	return {
		...session,
		errorsByType: addErrorCounts({ ...session.errorsByType }, stats.errorsByType),
		matchedChars: session.matchedChars + stats.matchedChars,
		latencyHistogram: session.latencyHistogram.map((count, bucket) => count + stats.latencyHistogram[bucket]!),
		series: withSeriesCounts(session.series, session.startedAt, stats.countsByKeyTime),
	};
}

/**
 * Everything one flush saves besides progress: the raw chunk, the aggregate deltas and the session header with the flush counts.
 * `session` is not changed: a failed write comes again with the same batch, so the caller takes the new counts only once saved.
 */
export function recordFlush(batch: Batch, recorder: Recorder, charStats: CharStats, session: SessionHeader): { chunk: RawChunk | undefined; stats: StatsDelta | undefined; session: SessionHeader } {
	let chunk;
	try {
		chunk = recorder.chunk(batch);
	}
	catch (error) {
		// A recorder bug loses these raw events but must never block the progress save.
		console.error(error);
	}
	let stats;
	try {
		stats = charStats.add(batch);
	}
	catch (error) {
		// Same as the recorder: a stats bug must never block the progress save.
		console.error(error);
	}
	return { chunk, stats, session: stats ? withFlushCounts(session, stats) : session };
}
