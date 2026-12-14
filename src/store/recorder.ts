// Turns drained engine events into packed raw chunks (S1.6). Pure: no DOM, no IndexedDB.
// Aggregate deltas join the output with the aggregators (S3).

import { BACKSPACE, OP } from '../engine/engine.ts';
import { encodeKeys, encodeOps, KIND, type KeyRecord, type OpRecord, REWIND, UNKNOWN_CODE } from './rawlog.ts';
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
			const backspace = event.key === BACKSPACE;
			if (!backspace) this.keyByTime.set(event.t, this.nextKey);
			this.nextKey++;
			const dt = this.lastTime === undefined ? 0 : event.t - this.lastTime;
			this.lastTime = event.t;
			// shortcut: no physical key, modifiers or composition yet; S1.3 adds them from the DOM event.
			return { dt, kind: backspace ? KIND.BACKSPACE : KIND.CHAR, key: backspace ? 0 : event.key.charCodeAt(0), code: UNKNOWN_CODE, mods: 0, offset: event.pos };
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
