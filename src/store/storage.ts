import type { CleanBook } from '../book/cleaner.ts';
import { headerLanguage, parseBook, type BookText } from '../book/html.ts';
import type { PdfPageMap } from '../book/pdf.ts';
import { type ChapterState, type KeyEvent, OP, OP_MASK, type OpEvent } from '../engine/engine.ts';
import { BACKUP_FORMAT, BACKUP_FORMAT_VERSION, decodeBackup, encodeBackup, type StoreRecords } from './backup.ts';
import type { RawChunk } from './recorder.ts';
import { decodeKeys, decodeOps } from './rawlog.ts';
import { scoreWeakKeys, type TrainingNeeds } from './weakKeys.ts';
import { replayChunks, type RebuiltAggregates } from './rebuild.ts';
import { addSeriesActiveTime, dayUnitDeltas, LATENCY_BUCKETS, mergeChapter, mergeConfusion, mergeDaily, mergeDayUnit, mergePhysicalKey, mergeUnit, trigramsOverCap, type ChapterRecord, type ConfusionRecord, type DailyCounts, type DailyRecord, type DayUnitRecord, type ErrorType, type PhysicalKeyCounts, type SessionSeries, type StatsDelta, type UnitRecord } from './stats.ts';

/** `meta` record name of the global committed-char counter that drives decay. */
const CHAR_COUNTER_NAME = 'globalCharCounter';
const WEAK_GRAMS_NAME = 'weakGrams';
const DEVICE_ID_NAME = 'deviceId';
const PERSIST_GRANTED = 'persistGranted';
const PERSIST_AFTER_CHARS = 500;
const LAST_EXPORT_AT = 'lastExportAt';
const RAW_RETENTION_DAYS = 365;
const SYNC_REBUILD = 'syncRebuild';
/** `meta` record name of the day the last `dayUnits` write went to; its trigrams are capped once a write goes to another day. */
const LAST_UNIT_DAY_NAME = 'lastUnitDay';
/** `meta` record name prefix of the last opened chapter of a book; the book id follows. */
export const LAST_CHAPTER_PREFIX = 'lastChapter:';
/** `meta` record name prefix of a chapter reset; `${bookId}:${chapter}` follows, the value is the reset time. The chapter view counts only sessions started after it; raw logs and aggregates stay. */
export const CHAPTER_RESET_PREFIX = 'chapterReset:';
const SYNCED_META_PREFIXES = [LAST_CHAPTER_PREFIX, CHAPTER_RESET_PREFIX];
/** Book text saved from the cursor on, so a remap can find the position again in a changed text (S7.3). */
export const PROGRESS_CONTEXT_CHARS = 64;

/** Where the reader stands in a chapter when progress is saved. */
export interface ProgressPosition {
	offset: number; // engine cursor, index into the book text
	context: string; // book text from `offset`, up to PROGRESS_CONTEXT_CHARS chars
	updatedAt: number;
	sessionId: string;
}

/** Stored progress of one chapter; the store key is [bookId, chapter]. Key logs are binary to keep about 15 bytes per key. Position fields are missing in records saved before S2.5. */
export interface ProgressRecord extends Partial<ProgressPosition> {
	bookId: string;
	chapter: number;
	textHash: string; // the spec's contentHash
	start: number;
	end: number;
	anchor: number;
	emittedEnd: number;
	ops: Uint8Array;
	keys: { code: Uint16Array; t: Float64Array; pos: Uint32Array; op: Uint8Array };
	open: { code: Uint16Array; t: Float64Array };
	positionFlags?: Uint8Array; // `CharStats` counted flags of [start, end) (S1.8); missing in records saved before them
}

export function toRecord(bookId: string, chapter: number, textHash: string, state: ChapterState, positionFlags?: Uint8Array, position?: ProgressPosition): ProgressRecord {
	const { start, end, anchor, emittedEnd, ops, keys, open } = state;
	return {
		...(positionFlags && { positionFlags }),
		...position,
		bookId,
		chapter,
		textHash,
		start,
		end,
		anchor,
		emittedEnd,
		ops: ops.slice(),
		keys: { code: Uint16Array.from(keys.code), t: Float64Array.from(keys.t), pos: Uint32Array.from(keys.pos), op: Uint8Array.from(keys.op) },
		open: { code: Uint16Array.from(open.code), t: Float64Array.from(open.t) },
	};
}

function validSnapshot({ start, end, anchor, emittedEnd, ops, keys, open }: ProgressRecord): boolean {
	return Number.isInteger(anchor) && anchor >= start && anchor <= end && Number.isInteger(emittedEnd) && emittedEnd >= start && emittedEnd <= end
		&& ops instanceof Uint8Array && ops.length === end - start
		&& keys?.code instanceof Uint16Array && keys.t instanceof Float64Array && keys.pos instanceof Uint32Array && keys.op instanceof Uint8Array
		&& keys.t.length === keys.code.length && keys.pos.length === keys.code.length && keys.op.length === keys.code.length
		&& open?.code instanceof Uint16Array && open.t instanceof Float64Array && open.t.length === open.code.length;
}

/** Engine state of chapter [start, end), or null when missing, malformed, or saved for another text or range. */
export function fromRecord(record: ProgressRecord | undefined, textHash: string, start: number, end: number): ChapterState | null {
	if (!record || record.textHash !== textHash || record.start !== start || record.end !== end || !validSnapshot(record)) return null;
	const { anchor, emittedEnd, ops, keys, open } = record;
	return {
		start,
		end,
		anchor,
		emittedEnd,
		ops,
		keys: { code: Array.from(keys.code), t: Array.from(keys.t), pos: Array.from(keys.pos), op: Array.from(keys.op) },
		open: { code: Array.from(open.code), t: Array.from(open.t) },
	};
}

/** localStorage key of the progress mirror (S2.6): the last flushed position, written before the IndexedDB flush, so a lost write keeps the position. */
export const PROGRESS_MIRROR_KEY = 'zen-type:progress';

/** Progress mirror JSON of `record`, under 1 KB: the committed position only, never the key logs. */
export function mirrorJson(record: ProgressRecord): string {
	const { bookId, chapter, textHash, start, end, anchor, updatedAt } = record;
	return JSON.stringify({ bookId, chapter, textHash, start, end, anchor, updatedAt });
}

/**
 * Engine state at the mirror's committed position when the mirror `json` is newer than `record` for the same chapter and text, else null.
 * The ops before it were lost with the write, so they show as skipped and are not emitted again.
 */
export function stateFromMirror(json: string | null, record: ProgressRecord | undefined, bookId: string, chapter: number, textHash: string, start: number, end: number): ChapterState | null {
	let mirror: Partial<ProgressRecord> | null;
	try {
		mirror = JSON.parse(json ?? 'null') as Partial<ProgressRecord> | null;
	}
	catch {
		return null;
	}
	if (!mirror || mirror.bookId !== bookId || mirror.chapter !== chapter || mirror.textHash !== textHash || mirror.start !== start || mirror.end !== end) return null;
	const { anchor, updatedAt } = mirror;
	if (!Number.isInteger(anchor) || anchor! < start || anchor! > end || typeof updatedAt !== 'number' || updatedAt <= (record?.updatedAt ?? -Infinity)) return null;
	return skippedState(start, end, anchor!);
}

/** Engine state of chapter [start, end) at `anchor` with no saved ops: the chars before it show as skipped and are not emitted again. */
export function skippedState(start: number, end: number, anchor: number): ChapterState {
	const ops = new Uint8Array(end - start);
	ops.fill(OP.SKIP, 0, anchor - start);
	return { start, end, anchor, emittedEnd: anchor, ops, keys: { code: [], t: [], pos: [], op: [] }, open: { code: [], t: [] } };
}

/**
 * `state` of chapter [start, end) moved to `anchor` (U11.2): typing before it stays, untyped chars before it show as skipped, and chars from it on show as untyped.
 * Ops from `anchor` on are emitted again, so retyping counts in the statistics again.
 */
export function restartedState(state: ChapterState | null, start: number, end: number, anchor: number): ChapterState {
	const restarted = skippedState(start, end, anchor);
	if (!state) return restarted;
	for (let index = 0; index < anchor - start; index++) {
		if ((state.ops[index]! & OP_MASK) !== OP.NONE) restarted.ops[index] = state.ops[index]!;
	}
	const kept = state.keys.pos.filter(pos => pos < anchor).length;
	const { code, t, pos, op } = state.keys;
	restarted.keys = { code: code.slice(0, kept), t: t.slice(0, kept), pos: pos.slice(0, kept), op: op.slice(0, kept) };
	return restarted;
}

/**
 * Cursor in chapter [start, end) of `text` for a `record` saved for another text (S7.2, S7.3), or null when the record has no position.
 * `exact` at `chained`, the saved offset moved along the book's remap chain (B6), when it falls in the chapter.
 * Else `exact` when the saved context, or its first half, is found in the chapter; the match nearest the old chapter-relative offset wins.
 * Otherwise the start of the paragraph at the same share of the chapter, which the caller must confirm with the user.
 */
// shortcut: progress is keyed by chapter index, so a chained offset in another chapter is ignored; move the record to the chapter it lands in if republished books add or remove chapters.
export function remapProgress(record: ProgressRecord, text: string, start: number, end: number, chained?: number): { offset: number; exact: boolean } | null {
	const { context, offset } = record;
	if (typeof context !== 'string' || !Number.isInteger(offset)) return null;
	// The context of a finished chapter is the next chapter's text, so a finished chapter stays finished.
	if (offset === record.end) return { offset: end, exact: true };
	if (chained !== undefined && chained >= start && chained <= end) return { offset: chained, exact: true };
	const oldDistance = offset! - record.start;
	for (const needle of [context, context.slice(0, PROGRESS_CONTEXT_CHARS / 2)]) {
		if (!needle) break;
		let best: number | undefined;
		for (let index = text.indexOf(needle, start); index !== -1 && index <= end; index = text.indexOf(needle, index + 1)) {
			if (best === undefined || Math.abs(index - start - oldDistance) < Math.abs(best - start - oldDistance)) best = index;
		}
		if (best !== undefined) return { offset: best, exact: true };
	}
	const share = record.end > record.start ? Math.min(Math.max(oldDistance / (record.end - record.start), 0), 1) : 0;
	const estimate = start + Math.round(share * (end - start));
	return { offset: Math.max(start, text.lastIndexOf('\n', estimate - 1) + 1), exact: false };
}

/** Saved `CharStats` flags of chapter [start, end); all clear when missing or malformed. Read it only with a state `fromRecord` accepted. */
// shortcut: a record saved before the flags gives none, so a retype of an earlier error counts it again once; fine for the few records typed before S1.8.
export function flagsFromRecord(record: ProgressRecord | undefined, start: number, end: number): Uint8Array {
	const flags = record?.positionFlags;
	return flags instanceof Uint8Array && flags.length === end - start ? flags : new Uint8Array(end - start);
}

export interface Batch {
	ops: OpEvent[];
	keys: KeyEvent[];
}

/**
 * Collects drained engine events and hands them to `write` after `maxCommits` committed ops,
 * or `idleMs` after the last input. The caller also flushes on `visibilitychange` hidden and `pagehide`.
 * `write` must read the engine snapshot synchronously, before its first await.
 */
export class WriteBuffer {
	private batch: Batch = { ops: [], keys: [] };
	private commits = 0;
	private timer: ReturnType<typeof setTimeout> | undefined;
	private readonly write: (batch: Batch) => () => Promise<void>;
	private readonly pending: (() => Promise<void>)[] = [];
	private writing = false;
	private readonly onError: (error: unknown) => void | Promise<void>;
	private readonly maxCommits: number;
	private readonly idleMs: number;

	constructor(write: (batch: Batch) => () => Promise<void>, onError: (error: unknown) => void | Promise<void>, maxCommits = 200, idleMs = 5000) {
		this.write = write;
		this.onError = onError;
		this.maxCommits = maxCommits;
		this.idleMs = idleMs;
	}

	add({ ops, keys }: Batch): void {
		if (!ops.length && !keys.length) return;
		this.batch.ops.push(...ops);
		this.batch.keys.push(...keys);
		this.commits += ops.filter((event) => event.type === 'op').length;
		clearTimeout(this.timer);
		// Backspace-only input commits nothing but changes the snapshot, so any input restarts the idle timer.
		if (this.commits >= this.maxCommits) this.flush();
		else this.timer = setTimeout(() => this.flush(), this.idleMs);
	}

	flush(): void {
		clearTimeout(this.timer);
		this.timer = undefined;
		const batch = this.batch;
		if (batch.ops.length || batch.keys.length) {
			// The recorder advances its key and chunk indices during preparation, so retries reuse the snapshot.
			this.pending.push(this.write(batch));
			this.batch = { ops: [], keys: [] };
			this.commits = 0;
		}
		if (!this.writing && this.pending.length) void this.drain();
	}

	private async drain(): Promise<void> {
		this.writing = true;
		try {
			while (this.pending.length) {
				await this.pending[0]!();
				this.pending.shift();
			}
		}
		catch (error) {
			// Failed events go back in front of newer ones, so the next flush retries them in order.
			await this.onError(error);
		}
		finally {
			this.writing = false;
		}
	}
}

/** Input after this gap starts a new session. */
export const SESSION_IDLE_MS = 30 * 60_000;

/** Session header in the `sessions` store; S3 adds the summary fields. */
export interface SessionHeader {
	sessionId: string; // ULID, sorts by start time
	bookId: string;
	contentHash: string;
	startedAt: number; // epoch ms of the first input
	day: string; // local date YYYY-MM-DD of startedAt
	startOffset: number; // book offset of the cursor before the first input
	engineVersion: number;
	activeMs: number; // input gaps that were not idle (S3.1); 0 at the first input
	errorsByType: Partial<Record<ErrorType, number>>; // error-type distribution of the saved flushes (S3.5)
	matchedChars: number; // matched chars of the saved flushes; speed over activeMs (S3.6)
	latencyHistogram: number[]; // char latency samples of the saved flushes; rhythm (S3.7)
	series: SessionSeries; // 5 s buckets for the session chart; kept after raw pruning (S3.14)
	beatPhaseHistogram?: number[]; // inputs by phase to the nearest metronome beat; absent in sessions without the metronome (S9.5)
}

/** Buckets of `beatPhaseHistogram`: equal steps of phase from -0.5 to 0.5 beat. */
export const BEAT_PHASE_BUCKETS = 20;

/** Shortest gap that counts as idle. */
export const IDLE_MIN_MS = 2000;
const IDLE_IKI_FACTOR = 6;
const IKI_WINDOW = 50;

/** Idle gap: longer than max(IDLE_MIN_MS, 6 x median of the last 50 active gaps), or across a pause (page hidden or blurred). */
export class IdleDetector {
	private last: number | undefined;
	private readonly gaps: number[] = [];

	/** Records input at epoch ms `t`; returns the active ms since the previous input, 0 when the gap was idle. */
	input(t: number): number {
		const gap = this.last === undefined ? undefined : t - this.last;
		this.last = t;
		if (gap === undefined || gap > this.threshold()) return 0;
		this.gaps.push(gap);
		if (this.gaps.length > IKI_WINDOW) this.gaps.shift();
		return gap;
	}

	/** Makes the gap to the next input idle. */
	pause(): void {
		this.last = undefined;
	}

	threshold(): number {
		if (!this.gaps.length) return IDLE_MIN_MS;
		const sorted = this.gaps.toSorted((a, b) => a - b);
		const mid = sorted.length >> 1;
		const median = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
		return Math.max(IDLE_MIN_MS, IDLE_IKI_FACTOR * median);
	}
}

/** Starts a session at the first input after page load, after a book change, or after SESSION_IDLE_MS without input. The typing screen also ends it on a chapter change. */
export class SessionClock {
	get idleThreshold(): number {
		return this.idle.threshold();
	}

	current: SessionHeader | undefined;
	private last = 0;
	private readonly idle = new IdleDetector();

	/** Records input at epoch ms `t`; returns the new header when this input starts a session. */
	input(t: number, bookId: string, contentHash: string, offset: number, engineVersion: number): SessionHeader | undefined {
		const fresh = !this.current || this.current.bookId !== bookId || t - this.last > SESSION_IDLE_MS;
		this.last = t;
		const active = this.idle.input(t);
		if (!fresh) {
			this.current!.activeMs += active;
			addSeriesActiveTime(this.current!.series, this.current!.startedAt, t, active);
			return undefined;
		}
		// The session timer starts at its first input.
		this.current = { sessionId: ulid(t), bookId, contentHash, startedAt: t, day: localDay(t), startOffset: offset, engineVersion, activeMs: 0, errorsByType: {}, matchedChars: 0, latencyHistogram: new Array<number>(LATENCY_BUCKETS).fill(0), series: { chars: [], errors: [], activeMs: [] } };
		return this.current;
	}

	/** Page hidden or blurred: the timer stops until the next input. */
	pause(): void {
		this.idle.pause();
	}

	/** Counts the current input at `phase` beats from the nearest metronome beat, from -0.5 to 0.5. Raw chunks hold no beat, so this is saved only in the header. */
	beat(phase: number): void {
		const histogram = this.current!.beatPhaseHistogram ??= new Array<number>(BEAT_PHASE_BUCKETS).fill(0);
		histogram[Math.min(BEAT_PHASE_BUCKETS - 1, Math.max(0, Math.floor((phase + 0.5) * BEAT_PHASE_BUCKETS)))]!++;
	}
}

/** Local date YYYY-MM-DD of epoch ms `t`. */
export function localDay(t: number): string {
	const date = new Date(t);
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const CROCKFORD ='0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 26-char ULID: 48-bit ms time then 80 random bits, Crockford base32. */
export function ulid(t: number): string {
	let time = '';
	for (let i = 0, rest = Math.floor(t); i < 10; i++, rest = Math.floor(rest / 32)) time = CROCKFORD[rest % 32]! + time;
	// Each byte gives one char of 5 bits: 16 chars = 80 random bits.
	return time + Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => CROCKFORD[byte % 32]).join('');
}

type Migration =(db: IDBDatabase, transaction: IDBTransaction) => void;

/**
 * Schema changes in order: the step at index N upgrades the database from version N to N + 1.
 * Append new steps at the end; never change a step that has shipped.
 * Imported backups run through these steps too (`importBackup`): a step that changes record shapes must convert the records, and a new version needs a `backup-fixtures/v<N>.json`.
 */
const migrations: Migration[] = [
	// Version 1: reading progress per chapter.
	(db) => {
		db.createObjectStore('progress', { keyPath: ['bookId', 'chapter'] });
	},
	// Version 2: uploaded books, cleaned on the device; the key is the app's book id.
	(db) => {
		db.createObjectStore('books');
	},
	// Version 3: resized JPEG covers of uploaded books as Blobs, apart from `books` so listing books never reads images.
	(db) => {
		db.createObjectStore('covers');
	},
	// Version 4: statistics stores per the IndexedDB schema in the statistics spec.
	(db, transaction) => {
		transaction.objectStore('progress').createIndex('bookId', 'bookId');
		db.createObjectStore('meta', { keyPath: 'name' });
		db.createObjectStore('chapters', { keyPath: ['bookId', 'chapter'] }).createIndex('bookId', 'bookId');
		db.createObjectStore('dayUnits', { keyPath: ['day', 'order', 'gram'] }).createIndex('day', 'day');
		const sessions = db.createObjectStore('sessions', { keyPath: 'sessionId' });
		sessions.createIndex('bookStarted', ['bookId', 'startedAt']);
		sessions.createIndex('day', 'day');
		db.createObjectStore('rawChunks', { keyPath: ['sessionId', 'seq'] }).createIndex('day', 'day');
		db.createObjectStore('daily', { keyPath: ['day', 'deviceId'] }).createIndex('day', 'day');
		db.createObjectStore('units', { keyPath: ['order', 'gram'] });
		db.createObjectStore('confusion', { keyPath: ['expected', 'typed'] }).createIndex('expected', 'expected');
		db.createObjectStore('physKeys', { keyPath: 'code' });
	},
	// Version 5: lifetime counts cannot date individual attempts.
	(_database, transaction) => {
		const request = transaction.objectStore('units').openCursor();
		request.onsuccess = () => {
			const cursor = request.result;
			if (!cursor) return;
			cursor.update({ ...cursor.value, attemptCounters: [] });
			cursor.continue();
		};
	},
	// Version 6: original files of uploaded PDFs with their page maps (B12.5, B12.6), apart from `books` so listing books never reads them.
	(db) => {
		db.createObjectStore('pdfs');
	},
];

export const DB_VERSION = migrations.length;

/** Runs every step from `oldVersion` up to `newVersion`, oldest first; runs inside `onupgradeneeded`. */
export function upgrade(request: IDBOpenDBRequest, oldVersion: number, newVersion = DB_VERSION): void {
	for (const migrate of migrations.slice(oldVersion, newVersion)) migrate(request.result, request.transaction!);
}

let database: Promise<IDBDatabase> | undefined;

/** Fires `versionchange` when a newer tab upgrades the schema (this tab must stop writing and reload), and `blocked` when an older tab holds up this tab's upgrade. */
export const databaseEvents = new EventTarget();

function db(): Promise<IDBDatabase> {
	database ??= new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open('zen-type', DB_VERSION);
		request.onupgradeneeded = (event) => upgrade(request, event.oldVersion);
		request.onblocked = () => databaseEvents.dispatchEvent(new Event('blocked'));
		request.onsuccess = () => {
			request.result.onversionchange = () => {
				databaseEvents.dispatchEvent(new Event('versionchange'));
				// Close in a later task, so a save started by the listener still opens its transaction; close() lets it finish.
				setTimeout(() => request.result.close());
			};
			resolve(request.result);
		};
		request.onerror = () => reject(request.error);
	}).catch((error: unknown) => {
		database = undefined;
		throw error;
	});
	return database;
}

export async function loadProgress(bookId: string, chapter: number): Promise<ProgressRecord | undefined> {
	const request = (await db()).transaction('progress').objectStore('progress').get([bookId, chapter]);
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result as ProgressRecord | undefined);
		request.onerror = () => reject(request.error);
	});
}

/** Index of the last opened chapter of a book, or undefined when none is saved. */
export async function loadLastChapter(bookId: string): Promise<number | undefined> {
	const request = (await db()).transaction('meta').objectStore('meta').get(LAST_CHAPTER_PREFIX + bookId);
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve((request.result as { value: number } | undefined)?.value);
		request.onerror = () => reject(request.error);
	});
}

export async function saveLastChapter(bookId: string, chapter: number): Promise<void> {
	return put([['meta', { name: LAST_CHAPTER_PREFIX + bookId, value: chapter, updatedAt: Date.now() }]]);
}

/** Last reset time by chapter index of one book. */
export async function loadChapterResets(bookId: string): Promise<Map<number, number>> {
	const prefix = `${CHAPTER_RESET_PREFIX}${bookId}:`;
	const request = (await db()).transaction('meta').objectStore('meta').getAll(IDBKeyRange.bound(prefix, prefix + '￿'));
	const records = await requestResult<{ name: string; value: number }[]>(request);
	// The range also holds books whose id continues past the colon, such as `a:b` for book `a`.
	return new Map(records.map(({ name, value }) => [name.slice(prefix.length), value] as const).filter(([chapter]) => /^\d+$/.test(chapter)).map(([chapter, value]) => [Number(chapter), value]));
}

/** Sessions of one book started after epoch ms `after`. */
export async function loadBookSessions(bookId: string, after: number): Promise<SessionHeader[]> {
	const request = (await db()).transaction('sessions').objectStore('sessions').index('bookStarted').getAll(IDBKeyRange.bound([bookId, after], [bookId, Infinity], true));
	return requestResult<SessionHeader[]>(request);
}

/**
 * Starts chapter [start, end) over: an empty progress record and a reset sentinel, in one transaction.
 * The empty record is newer than every saved one, so sync spreads it instead of restoring the old position.
 */
export async function resetChapter(bookId: string, chapter: number, textHash: string, start: number, end: number, now = Date.now()): Promise<void> {
	const progress: ProgressRecord = { ...toRecord(bookId, chapter, textHash, skippedState(start, end, start)), updatedAt: now };
	return put([['progress', progress], ['meta', { name: `${CHAPTER_RESET_PREFIX}${bookId}:${chapter}`, value: now, updatedAt: now }]]);
}

/** Saves `state` restarted at `anchor` (U11.2). Unlike `resetChapter`, chapter statistics keep the earlier typing; `flags` of [start, end) are cleared from `anchor`, so retyped chars count again. */
export async function restartChapterAt(bookId: string, chapter: number, textHash: string, state: ChapterState | null, flags: Uint8Array, start: number, end: number, anchor: number, context: string, now = Date.now()): Promise<void> {
	const positionFlags = flags.slice();
	positionFlags.fill(0, anchor - start);
	const progress: ProgressRecord = { ...toRecord(bookId, chapter, textHash, restartedState(state, start, end, anchor), positionFlags), offset: anchor, context, updatedAt: now };
	return put([['progress', progress]]);
}

export async function loadTrainingNeeds(): Promise<TrainingNeeds> {
	let training!: TrainingNeeds;
	await put([], ['meta', 'units', 'confusion'], transaction => {
		const meta = transaction.objectStore('meta');
		const counter = meta.get(CHAR_COUNTER_NAME);
		const previous = meta.get(WEAK_GRAMS_NAME);
		const units = transaction.objectStore('units').getAll();
		const confusion = transaction.objectStore('confusion').getAll();
		confusion.onsuccess = () => {
			const result = scoreWeakKeys(units.result, confusion.result, counter.result?.value ?? 0, new Set(previous.result?.value));
			meta.put({ name: WEAK_GRAMS_NAME, value: result.weakGrams });
			training = result.training;
		};
	});
	return training;
}

/** Per-chapter aggregates of one book (S3.12). */
export async function loadChapterStats(bookId: string): Promise<ChapterRecord[]> {
	const request = (await db()).transaction('chapters').objectStore('chapters').index('bookId').getAll(bookId);
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result as ChapterRecord[]);
		request.onerror = () => reject(request.error);
	});
}

/** Sessions that started on local days `from` to `to`, inclusive (S9.2). */
export async function loadSessions(from: string, to: string): Promise<SessionHeader[]> {
	const request = (await db()).transaction('sessions').objectStore('sessions').index('day').getAll(IDBKeyRange.bound(from, to));
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result as SessionHeader[]);
		request.onerror = () => reject(request.error);
	});
}

/** One session by id, or the newest one without an id; undefined when there is none. */
export async function loadSession(sessionId?: string): Promise<SessionHeader | undefined> {
	const store = (await db()).transaction('sessions').objectStore('sessions');
	// Session ids are ULIDs, so the last key is the newest session.
	if (sessionId === undefined) return (await requestResult<IDBCursorWithValue | null>(store.openCursor(null, 'prev')))?.value as SessionHeader | undefined;
	return requestResult<SessionHeader | undefined>(store.get(sessionId));
}

/** Daily records of every device on local days `from` to `to`, inclusive (S9.5). */
export async function loadDaily(from: string, to: string): Promise<DailyRecord[]> {
	const request = (await db()).transaction('daily').objectStore('daily').index('day').getAll(IDBKeyRange.bound(from, to));
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result as DailyRecord[]);
		request.onerror = () => reject(request.error);
	});
}

/** Day records of one unit order on local days `from` to `to`, inclusive (S9.3); the cursor skips the other orders of each day. */
export async function loadDayUnits(from: string, to: string, order: number): Promise<DayUnitRecord[]> {
	const request = (await db()).transaction('dayUnits').objectStore('dayUnits').openCursor(IDBKeyRange.bound([from, order], [to, Infinity]));
	const records: DayUnitRecord[] = [];
	return new Promise((resolve, reject) => {
		request.onsuccess = () => {
			const cursor = request.result;
			if (!cursor) return resolve(records);
			const [day, recordOrder] = cursor.key as [string, number];
			if (recordOrder === order) {
				records.push(cursor.value as DayUnitRecord);
				cursor.continue();
			}
			// [day, Infinity] sorts after every record of that day.
			else cursor.continue(recordOrder < order ? [day, order] : [day, Infinity]);
		};
		request.onerror = () => reject(request.error);
	});
}

/** Saved cursor of each chapter of a book, for the book page (U6.3). */
// shortcut: reads whole records with their key logs; keep offsets in a small store if the book page gets slow on long books.
export async function loadChapterOffsets(bookId: string): Promise<Pick<ProgressRecord, 'chapter' | 'textHash' | 'offset'>[]> {
	const request = (await db()).transaction('progress').objectStore('progress').index('bookId').getAll(bookId);
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve((request.result as ProgressRecord[]).map(({ chapter, textHash, offset }) => ({ chapter, textHash, ...(offset !== undefined && { offset }) })));
		request.onerror = () => reject(request.error);
	});
}

let requestingPersistence = false;

export async function storageHistory() {
	const transaction = (await db()).transaction(['meta', 'sessions']);
	const meta = transaction.objectStore('meta');
	const [permission, lastExport, first] = await Promise.all([
		requestResult<{ value?: boolean } | undefined>(meta.get(PERSIST_GRANTED)),
		requestResult<{ value: number } | undefined>(meta.get(LAST_EXPORT_AT)),
		requestResult<IDBCursorWithValue | null>(transaction.objectStore('sessions').openCursor()),
	]);
	return { granted: permission?.value, lastExportAt: lastExport?.value, firstSessionAt: (first?.value as SessionHeader | undefined)?.startedAt };
}

export async function recordBackupExport(): Promise<void> {
	await put([], ['meta'], transaction => transaction.objectStore('meta').put({ name: LAST_EXPORT_AT, value: Date.now() }));
	databaseEvents.dispatchEvent(new Event('storage-status'));
}

export async function requestPersistence(): Promise<void> {
	if (requestingPersistence || !navigator.storage?.persist) return;
	requestingPersistence = true;
	try {
		const request = (await db()).transaction('meta').objectStore('meta').get(PERSIST_GRANTED);
		const pending = await requestResult<{ committed?: number } | undefined>(request);
		if ((pending?.committed ?? 0) < PERSIST_AFTER_CHARS) return;
		const value = await navigator.storage.persist();
		await put([], ['meta'], transaction => transaction.objectStore('meta').put({ name: PERSIST_GRANTED, value }));
		databaseEvents.dispatchEvent(new Event('storage-status'));
	}
	finally {
		requestingPersistence = false;
	}
}

export async function pruneRawChunks(now = Date.now()): Promise<void> {
	const cutoff = new Date(now);
	cutoff.setDate(cutoff.getDate() - RAW_RETENTION_DAYS);
	const expired = IDBKeyRange.upperBound(localDay(cutoff.getTime()), true);
	await put([], ['rawChunks', 'daily'], transaction => {
		const chunks = transaction.objectStore('rawChunks');
		const days = transaction.objectStore('daily').index('day').getAllKeys(expired);
		days.onsuccess = () => {
			const rolledUp = new Set(days.result.map(key => (key as IDBValidKey[])[0]));
			if (!rolledUp.size) return;
			const request = chunks.index('day').openKeyCursor(expired);
			request.onsuccess = () => {
				const cursor = request.result;
				if (!cursor) return;
				if (rolledUp.has(cursor.key)) chunks.delete(cursor.primaryKey);
				cursor.continue();
			};
		};
	});
}

export function quotaExceeded(error: unknown): boolean {
	return error instanceof Error && error.name === 'QuotaExceededError';
}

export async function saveProgressOnly(progress: ProgressRecord): Promise<void> {
	await put([['progress', progress]]);
}

/** One flush, all or nothing: chapter progress, the session header, the raw chunk, the daily and chapter counts, and the per-char, per-key and per-day unit stats of the flushed events (S2.4). */
export async function saveFlush(progress: ProgressRecord, session: SessionHeader, chunk: RawChunk | undefined, stats: StatsDelta | undefined, day: string): Promise<ChapterRecord> {
	const writes: Write[] = [['progress', progress], ...(chunk ? [['rawChunks', chunk] as Write] : [])];
	let chapter!: ChapterRecord;
	const commit = () => put(writes, ['meta', 'sessions', 'daily', 'chapters', 'units', 'confusion', 'physKeys', 'dayUnits'], (transaction) => {
		const meta = transaction.objectStore('meta');
		const sessions = transaction.objectStore('sessions');
		const daily = transaction.objectStore('daily');
		const chapters = transaction.objectStore('chapters');
		// The stored header holds the active time earlier flushes already counted; read it before the put.
		const savedRequest = sessions.get(session.sessionId);
		// Keep eligibility across tab closure without counting failed flushes or combining sessions.
		if (stats?.attempts) {
			const persistence = meta.get(PERSIST_GRANTED);
			persistence.onsuccess = () => {
				const previous = persistence.result;
				if (previous?.value !== undefined || previous?.committed >= PERSIST_AFTER_CHARS) return;
				const committed = (previous?.sessionId === session.sessionId ? previous.committed : 0) + stats.attempts;
				meta.put({ name: PERSIST_GRANTED, sessionId: session.sessionId, committed });
			};
		}
		const updatedAt = progress.updatedAt ?? Date.now();
		sessions.put({ ...session, updatedAt });
		const deviceRequest = meta.get(DEVICE_ID_NAME);
		// Requests run in order, so `savedRequest` is done here.
		deviceRequest.onsuccess = () => {
			let deviceId = (deviceRequest.result as { value: string } | undefined)?.value;
			if (deviceId === undefined) {
				deviceId = crypto.randomUUID();
				meta.put({ name: DEVICE_ID_NAME, value: deviceId });
			}
			const saved = savedRequest.result as SessionHeader | undefined;
			const counts: DailyCounts = {
				sessions: saved ? 0 : 1,
				activeMs: session.activeMs - (saved?.activeMs ?? 0),
				attempts: stats?.attempts ?? 0,
				errors: stats?.errors ?? 0,
				matchedChars: stats?.matchedChars ?? 0,
				errorsByType: stats?.errorsByType ?? {},
			};
			const recordRequest = daily.get([day, deviceId]);
			recordRequest.onsuccess = () => daily.put(mergeDaily(recordRequest.result as DailyRecord | undefined, day, deviceId, counts));
			const { attempts, errors, matchedChars, activeMs } = counts;
			const chapterRequest = chapters.get([progress.bookId, progress.chapter]);
			chapterRequest.onsuccess = () => {
				chapter = mergeChapter(chapterRequest.result as ChapterRecord | undefined, progress.bookId, progress.chapter, { attempts, errors, matchedChars, activeMs, lastTypedDay: day });
				chapters.put(chapter);
			};
		};
		if (!stats?.units.size) return;
		const physicalKeys = transaction.objectStore('physKeys');
		for (const delta of stats.physicalKeys.values()) {
			const recordRequest = physicalKeys.get(delta.code);
			recordRequest.onsuccess = () => physicalKeys.put(mergePhysicalKey(recordRequest.result as PhysicalKeyCounts | undefined, delta));
		}
		const dayUnits = transaction.objectStore('dayUnits');
		for (const delta of dayUnitDeltas(stats, day)) {
			const recordRequest = dayUnits.get([day, delta.order, delta.gram]);
			recordRequest.onsuccess = () => dayUnits.put(mergeDayUnit(recordRequest.result as DayUnitRecord | undefined, delta));
		}
		const lastDayRequest = meta.get(LAST_UNIT_DAY_NAME);
		lastDayRequest.onsuccess = () => {
			const lastDay = (lastDayRequest.result as { value: string } | undefined)?.value;
			if (lastDay === day) return;
			meta.put({ name: LAST_UNIT_DAY_NAME, value: day });
			if (lastDay === undefined) return;
			// The last day is finished, so its trigram set no longer grows. The newest day stays uncapped, so at most one day is over the cap.
			const dayRecordsRequest = dayUnits.index('day').getAll(lastDay);
			dayRecordsRequest.onsuccess = () => {
				for (const { order, gram } of trigramsOverCap(dayRecordsRequest.result as DayUnitRecord[])) dayUnits.delete([lastDay, order, gram]);
			};
		};
		const units = transaction.objectStore('units');
		const confusion = transaction.objectStore('confusion');
		const counterRequest = meta.get(CHAR_COUNTER_NAME);
		counterRequest.onsuccess = () => {
			const charCounter = ((counterRequest.result as { value: number } | undefined)?.value ?? 0) + stats.attempts;
			meta.put({ name: CHAR_COUNTER_NAME, value: charCounter });
			for (const [gram, delta] of stats.units) {
				const recordRequest = units.get([gram.length, gram]);
				recordRequest.onsuccess = () => units.put(mergeUnit(recordRequest.result as UnitRecord | undefined, gram, delta, charCounter));
			}
			for (const delta of stats.confusions.values()) {
				const recordRequest = confusion.get([delta.expected, delta.typed]);
				recordRequest.onsuccess = () => confusion.put(mergeConfusion(recordRequest.result as ConfusionRecord | undefined, delta, charCounter));
			}
		};
	});
	try {
		await commit();
	}
	catch (error) {
		if (!quotaExceeded(error)) throw error;
		await pruneRawChunks().catch(console.error);
		await commit();
	}
	return chapter;
}

type LoadBook = (bookId: string) => Promise<BookText>;

async function loadReplayBooks(loadBook: LoadBook, syncing: boolean, incoming: StoreRecords = []) {
	const listed = await requestResult<SessionHeader[]>((await db()).transaction('sessions').objectStore('sessions').getAll());
	const ids = new Set(listed.map(session => session.bookId));
	for (const [, session] of incoming) ids.add((session as SessionHeader).bookId);
	// Books load before the transaction, which would commit while awaiting a fetch.
	const books = new Map<string, BookText>();
	for (const bookId of ids) {
		try {
			books.set(bookId, await loadBook(bookId));
		}
		catch (error) {
			// Its sessions come back as skipped.
			if (!syncing) console.error(error);
		}
	}
	return (bookId: string, contentHash: string) => {
		const book = books.get(bookId);
		return book?.textHash === contentHash ? book : undefined;
	};
}

function writeAggregates(transaction: IDBTransaction, result: RebuiltAggregates, keepDaily: boolean): void {
	for (const [name, records] of [['units', result.units], ['confusion', result.confusions], ['physKeys', result.physicalKeys], ['daily', result.daily], ['chapters', result.chapters], ['dayUnits', result.dayUnits]] as const) {
		if (keepDaily && name === 'daily') continue;
		const store = transaction.objectStore(name);
		store.clear();
		for (const record of records.values()) store.put(record);
	}
	const meta = transaction.objectStore('meta');
	meta.put({ name: CHAR_COUNTER_NAME, value: result.charCounter });
	meta.delete(WEAK_GRAMS_NAME);
	if (result.lastUnitDay === undefined) meta.delete(LAST_UNIT_DAY_NAME);
	else meta.put({ name: LAST_UNIT_DAY_NAME, value: result.lastUnitDay });
}

/**
 * Rebuild from raw (S3.10): replaces `units`, `confusion`, `physKeys`, `daily`, `chapters`, `dayUnits`, the global char counter and the session summaries with a replay of `rawChunks`, in one transaction.
 * Run it in the writer tab before typing: the open session's header in memory still holds the old summary. Returns the sessions that could not be replayed.
 */
export async function rebuildAggregates(loadBook: LoadBook, syncing = false): Promise<{ replayed: number; skipped: RebuiltAggregates['skipped'] }> {
	const bookOf = await loadReplayBooks(loadBook, syncing);
	const summary: { replayed: number; skipped: RebuiltAggregates['skipped'] } = { replayed: 0, skipped: [] };
	await put([], ['meta', 'sessions', 'rawChunks', 'daily', 'chapters', 'units', 'confusion', 'physKeys', 'dayUnits'], (transaction) => {
		const meta = transaction.objectStore('meta');
		const sessions = transaction.objectStore('sessions');
		// Read again inside the transaction, so a flush saved after the first read is not lost.
		const sessionsRequest = sessions.getAll();
		const chunksRequest = transaction.objectStore('rawChunks').getAll();
		const countedChapters = syncing ? transaction.objectStore('chapters').getAllKeys() : undefined;
		const dailyKeys = syncing ? undefined : transaction.objectStore('daily').getAllKeys();
		const deviceRequest = meta.get(DEVICE_ID_NAME);
		// Requests run in order, so the sessions and chunks are read here.
		deviceRequest.onsuccess = () => {
			const deviceId = deviceRequest.result?.value ?? crypto.randomUUID();
			const result = replayChunks(sessionsRequest.result as SessionHeader[], chunksRequest.result as RawChunk[], bookOf, deviceId);
			summary.skipped = result.skipped;
			// Never replace locally counted sessions with an incomplete replay.
			if (result.skipped.length) {
				if (!countedChapters) return;
				const countedBooks = new Set(countedChapters.result.map(key => (key as IDBValidKey[])[0]));
				const replayed = new Set(result.sessions.map(session => session.sessionId));
				if (sessionsRequest.result.some(session => !replayed.has(session.sessionId) && countedBooks.has(session.bookId))) return;
			}
			else meta.delete(SYNC_REBUILD);
			summary.replayed = result.sessions.length;
			if (!deviceRequest.result) meta.put({ name: DEVICE_ID_NAME, value: deviceId });
			// Raw chunks have no device ID, so rebuilding merged days would credit every device's typing to this device.
			const foreignDays = dailyKeys?.result.some(key => (key as IDBValidKey[])[1] !== deviceId);
			writeAggregates(transaction, result, syncing || !!foreignDays);
			if (!syncing) for (const header of result.sessions) sessions.put(header);
		};
	});
	return summary;
}

type StoredBook = CleanBook | { title: string; html: string };

export async function loadStoredBook(id: string): Promise<StoredBook | undefined> {
	const request = (await db()).transaction('books').objectStore('books').get(id);
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result as StoredBook | undefined);
		request.onerror = () => reject(request.error);
	});
}

/** Ids and titles of uploaded books. */
export async function listStoredBooks(includeSizes = false): Promise<{ id: string; title: string; language: string; bytes?: number }[]> {
	// shortcut: reads every stored book text to list titles; keep a separate index store once the library (B4.3) lists many books.
	const store = (await db()).transaction('books').objectStore('books');
	const keys = store.getAllKeys();
	const values = store.getAll();
	return new Promise((resolve, reject) => {
		values.onsuccess = () => resolve((values.result as StoredBook[]).map((book, i) => ({
			id: String(keys.result[i]),
			title: book.title,
			language: 'html' in book ? headerLanguage(book.html) : book.language,
			...(includeSizes && { bytes: new Blob(['html' in book ? book.html : JSON.stringify(book)]).size }),
		})));
		values.onerror = () => reject(values.error);
		keys.onerror = () => reject(keys.error);
	});
}

export async function saveStoredBook(id: string, book: StoredBook): Promise<void> {
	return put([['books', book, id]]);
}

export async function removeStoredBook(id: string): Promise<void> {
	await put([], BOOK_STORES, transaction => {
		for (const name of BOOK_STORES) transaction.objectStore(name).delete(id);
	});
}

export async function loadStoredCover(id: string): Promise<Blob | undefined> {
	const request = (await db()).transaction('covers').objectStore('covers').get(id);
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result as Blob | undefined);
		request.onerror = () => reject(request.error);
	});
}

/** Ids of books with saved progress in any chapter; reads keys only, not the key logs. */
export async function listProgressBookIds(): Promise<string[]> {
	const request = (await db()).transaction('progress').objectStore('progress').getAllKeys();
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve([...new Set((request.result as [string, number][]).map(([bookId]) => bookId))]);
		request.onerror = () => reject(request.error);
	});
}

/** Ids of books with recorded typing, most recently typed first (U6.9). */
export async function listRecentBookIds(limit: number): Promise<string[]> {
	// Session ids are ULIDs, so walking the store backwards visits the newest sessions first.
	const request = (await db()).transaction('sessions').objectStore('sessions').openCursor(null, 'prev');
	const ids = new Set<string>();
	return new Promise((resolve, reject) => {
		request.onsuccess = () => {
			const cursor = request.result;
			if (cursor) ids.add((cursor.value as SessionHeader).bookId);
			if (!cursor || ids.size >= limit) resolve([...ids]);
			else cursor.continue();
		};
		request.onerror = () => reject(request.error);
	});
}

export async function saveStoredCover(id: string, cover: Blob): Promise<void> {
	return put([['covers', cover, id]]);
}

export type StoredPdf = PdfPageMap & { file: Blob };

export async function loadStoredPdf(id: string): Promise<StoredPdf | undefined> {
	return requestResult((await db()).transaction('pdfs').objectStore('pdfs').get(id));
}

export async function saveStoredPdf(id: string, pdf: StoredPdf): Promise<void> {
	return put([['pdfs', pdf, id]]);
}

function validPdf(value: unknown): boolean {
	const pdf = value as StoredPdf;
	const lines = pdf.lineStarts?.length;
	return pdf.file instanceof Blob && typeof pdf.textHash === 'string' && pdf.lineStarts instanceof Uint32Array
		&& pdf.linePages instanceof Uint16Array && pdf.linePages.length === lines && pdf.lineBoxes instanceof Uint16Array && pdf.lineBoxes.length === lines * 2
		&& pdf.charBoxes instanceof Uint16Array && pdf.charBoxes.length % 2 === 0
		&& (pdf.lineVertical === undefined || (pdf.lineVertical instanceof Uint8Array && pdf.lineVertical.length === lines))
		&& pdf.lineStarts.every((start, i) => start < pdf.charBoxes.length / 2 && (!i || start > pdf.lineStarts[i - 1]!));
}

const HISTORY_STORES = ['progress', 'sessions', 'rawChunks', 'daily', 'meta'];
const BOOK_STORES = ['books', 'covers', 'pdfs'];

export async function needsSyncRebuild(): Promise<boolean> {
	const request = (await db()).transaction('meta').objectStore('meta').getKey(SYNC_REBUILD);
	return await requestResult(request) !== undefined;
}

export async function syncSnapshot(books: boolean, settings?: string): Promise<Blob> {
	const stores = await readStores(await db(), books ? BOOK_STORES : HISTORY_STORES);
	if (stores.meta) stores.meta = stores.meta.filter(([key]) => SYNCED_META_PREFIXES.some(prefix => String(key).startsWith(prefix)));
	if (!books) {
		// The remapping context contains a verbatim excerpt.
		for (const [, record] of stores.progress!) delete (record as ProgressRecord).context;
	}
	return encodeBackup({ header: { format: BACKUP_FORMAT, formatVersion: BACKUP_FORMAT_VERSION, schemaVersion: DB_VERSION, exportedAt: Date.now(), deviceId: null }, stores, settings });
}

function mergeRecord(store: IDBObjectStore, key: IDBValidKey, value: object, onWrite: () => void): void {
	const request = store.get(key);
	request.onsuccess = () => {
		const current = request.result;
		if (current && store.name === 'daily') {
			// Only the owning device advances this day's counters.
			const day = value as DailyRecord;
			if (day.sessions <= current.sessions && day.activeMs <= current.activeMs && day.attempts <= current.attempts) return;
		}
		else if (current) {
			if (BOOK_STORES.includes(store.name) || store.name === 'rawChunks') return;
			const updatedAt = Reflect.get(value, 'updatedAt');
			if (!Number.isFinite(updatedAt) || updatedAt <= (current.updatedAt ?? 0)) return;
		}
		onWrite();
		if (store.keyPath === null) store.put(value, key);
		else store.put(value);
	};
}

/** Sync stores saved at `schemaVersion`, upgraded to `DB_VERSION`, so data an older app uploaded still syncs (S6.11). */
export async function upgradeSnapshot(stores: Record<string, StoreRecords>, schemaVersion: number, books: boolean): Promise<Record<string, StoreRecords>> {
	if (schemaVersion === DB_VERSION) return stores;
	const upgraded = await upgradeStores(stores, schemaVersion, false);
	const names = books ? BOOK_STORES : HISTORY_STORES;
	const picked = Object.fromEntries(names.map(name => [name, upgraded[name]!]));
	// Migrations may add device-local meta records, which sync must not carry.
	if (picked.meta) picked.meta = picked.meta.filter(([key]) => SYNCED_META_PREFIXES.some(prefix => String(key).startsWith(prefix)));
	return picked;
}

export async function mergeSnapshot(stores: Record<string, StoreRecords>, books: boolean): Promise<boolean> {
	const names = books ? BOOK_STORES : HISTORY_STORES;
	if (Object.keys(stores).length !== names.length || names.some(name => !Array.isArray(stores[name]))) throw new Error('Invalid sync stores.');
	let changed = false;
	await put([], names, transaction => {
		let rebuild = false;
		for (const name of names) {
			const store = transaction.objectStore(name);
			for (const [key, value] of stores[name]!) {
				if (!value || typeof value !== 'object') throw new Error('Invalid sync record.');
				const updatedAt = Reflect.get(value, 'updatedAt');
				if (updatedAt !== undefined && !Number.isFinite(updatedAt)) throw new Error('Invalid sync time.');
				if (Array.isArray(store.keyPath)) {
					const fields = store.keyPath.map(field => Reflect.get(value, field));
					if (indexedDB.cmp(key, fields)) throw new Error('Invalid sync key.');
				}
				else if (store.keyPath && Reflect.get(value, store.keyPath) !== key) throw new Error('Invalid sync key.');
				if (name === 'meta') {
					const metaValue = Reflect.get(value, 'value');
					if (typeof key !== 'string' || !(key.startsWith(LAST_CHAPTER_PREFIX) ? Number.isInteger(metaValue) : key.startsWith(CHAPTER_RESET_PREFIX) && Number.isFinite(metaValue))) throw new Error('Invalid chapter.');
				}
				if (name === 'sessions') {
					const session = value as SessionHeader;
					if (typeof session.bookId !== 'string' || typeof session.sessionId !== 'string' || !Number.isFinite(session.startedAt) || !Number.isFinite(session.activeMs)) throw new Error('Invalid session.');
				}
				if (name === 'daily') {
					const day = value as DailyRecord;
					if (![day.attempts, day.errors, day.sessions, day.activeMs, day.matchedChars].every(Number.isFinite)) throw new Error('Invalid daily totals.');
				}
				if (name === 'progress') {
					const record = value as ProgressRecord;
					if (!fromRecord(record, record.textHash, record.start, record.end)) throw new Error('Invalid progress.');
				}
				if (name === 'rawChunks' && !((value as RawChunk).keys instanceof Uint8Array && (value as RawChunk).ops instanceof Uint8Array)) throw new Error('Invalid typing history.');
				if (name === 'covers' && !(value instanceof Blob)) throw new Error('Invalid cover.');
				if (name === 'pdfs' && !validPdf(value)) throw new Error('Invalid PDF.');
				mergeRecord(store, key, value, () => {
					if (!rebuild && (name === 'rawChunks' || name === 'sessions')) {
						transaction.objectStore('meta').put({ name: SYNC_REBUILD });
						rebuild = true;
					}
					changed = true;
				});
			}
		}
	});
	return changed;
}

/** Every store of this device as a backup file (S6.1, S6.2), with the `serializeSettings` text when given (U10.7). */
export async function exportBackup(settings?: string): Promise<Blob> {
	// shortcut: holds the whole database in memory twice (records and JSON); stream store by store if backups pass about 100 MB.
	const stores = await readStores(await db());
	if (stores.meta) stores.meta = stores.meta.filter(([key]) => key !== PERSIST_GRANTED && key !== LAST_EXPORT_AT);
	const device = stores.meta?.find(([key]) => key === DEVICE_ID_NAME)?.[1] as { value: string } | undefined;
	return encodeBackup({ header: { format: BACKUP_FORMAT, formatVersion: BACKUP_FORMAT_VERSION, schemaVersion: DB_VERSION, exportedAt: Date.now(), deviceId: device?.value ?? null }, stores, settings });
}

function count(value: unknown): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function counts(values: unknown, length?: number): boolean {
	return Array.isArray(values) && (length === undefined || values.length === length) && values.every(count);
}

function errorCounts(value: unknown): boolean {
	return !!value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype && Object.values(value).every(count);
}

function validDay(value: unknown): boolean {
	if (typeof value !== 'string' || value.length !== 10) return false;
	const date = new Date(value);
	return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validBackupRecord(name: string, key: IDBValidKey, value: unknown): boolean {
	if (!value || typeof value !== 'object') return false;
	if (name === 'covers') return typeof key === 'string' && value instanceof Blob;
	if (name === 'pdfs') return typeof key === 'string' && validPdf(value);
	if (Object.getPrototypeOf(value) !== Object.prototype) return false;
	const record = value as Record<string, unknown>;
	if (record.updatedAt !== undefined && !Number.isFinite(record.updatedAt)) return false;
	switch (name) {
		case 'books': {
			const book = value as StoredBook;
			if (typeof key !== 'string' || typeof book.title !== 'string') return false;
			if ('html' in book) return typeof book.html === 'string' && book.html.length > 0;
			return typeof book.text === 'string' && typeof book.textHash === 'string'
				&& Array.isArray(book.chapters) && book.chapters.length > 0 && book.chapters.every(chapter =>
					typeof chapter?.title === 'string' && count(chapter.start) && count(chapter.end) && chapter.start <= chapter.end && chapter.end <= book.text.length)
				&& Array.isArray(book.marks) && book.marks.every(mark => count(mark?.start) && count(mark.end) && mark.start < mark.end && mark.end <= book.text.length && ['italic', 'bold', 'verse'].includes(mark.type))
				&& (book.splits === undefined || counts(book.splits));
		}
		case 'progress': {
			const progress = value as ProgressRecord;
			return typeof progress.bookId === 'string' && count(progress.chapter) && typeof progress.textHash === 'string'
				&& count(progress.start) && count(progress.end) && validSnapshot(progress)
				&& (progress.positionFlags === undefined || (progress.positionFlags instanceof Uint8Array && progress.positionFlags.length === progress.ops.length))
				&& (progress.offset === undefined || (count(progress.offset) && progress.offset >= progress.start && progress.offset <= progress.end))
				&& (progress.context === undefined || typeof progress.context === 'string') && (progress.sessionId === undefined || typeof progress.sessionId === 'string');
		}
		case 'meta':
			if (typeof key !== 'string') return false;
			if (key === DEVICE_ID_NAME) return typeof record.value === 'string';
			if (key === LAST_UNIT_DAY_NAME) return validDay(record.value);
			if (key === WEAK_GRAMS_NAME) return Array.isArray(record.value) && record.value.every(gram => typeof gram === 'string');
			if (key === CHAR_COUNTER_NAME || key.startsWith(LAST_CHAPTER_PREFIX)) return count(record.value);
			if (key.startsWith(CHAPTER_RESET_PREFIX)) return Number.isFinite(record.value);
			return key === SYNC_REBUILD;
		case 'rawChunks': {
			const chunk = value as RawChunk;
			if (typeof chunk.sessionId !== 'string' || typeof chunk.contentHash !== 'string' || !validDay(chunk.day)
				|| !count(chunk.seq) || !count(chunk.firstOffset) || !count(chunk.firstKey) || !(chunk.keys instanceof Uint8Array) || !(chunk.ops instanceof Uint8Array)) return false;
			decodeOps(chunk.ops, chunk.firstOffset, chunk.firstKey);
			return decodeKeys(chunk.keys, chunk.firstOffset).length === chunk.nEvents;
		}
		case 'sessions': {
			const session = value as SessionHeader;
			return typeof session.sessionId === 'string' && typeof session.bookId === 'string' && typeof session.contentHash === 'string'
				&& validDay(session.day) && Number.isFinite(session.startedAt) && count(session.startOffset) && count(session.engineVersion)
				&& Number.isFinite(session.activeMs) && count(session.matchedChars) && errorCounts(session.errorsByType)
				&& counts(session.latencyHistogram, LATENCY_BUCKETS) && (session.beatPhaseHistogram === undefined || counts(session.beatPhaseHistogram, BEAT_PHASE_BUCKETS))
				&& counts(session.series?.chars) && counts(session.series.errors, session.series.chars.length)
				&& Array.isArray(session.series.activeMs) && session.series.activeMs.every(Number.isFinite);
		}
		case 'daily':
		case 'chapters':
			return count(record.attempts) && count(record.errors) && count(record.matchedChars) && Number.isFinite(record.activeMs)
				&& (name === 'daily'
					? validDay(record.day) && typeof record.deviceId === 'string' && count(record.sessions) && errorCounts(record.errorsByType)
					: typeof record.bookId === 'string' && count(record.chapter) && validDay(record.lastTypedDay));
		case 'confusion':
			return typeof record.expected === 'string' && typeof record.typed === 'string' && count(record.count)
				&& Number.isFinite(record.decayedCount) && count(record.charCounterAtUpdate);
		case 'physKeys':
		case 'dayUnits':
		case 'units':
			if (!count(record.attempts) || !count(record.errors) || !counts(record.latencyHistogram, LATENCY_BUCKETS)) return false;
			if (name === 'physKeys') return typeof record.code === 'string';
			if (typeof record.gram !== 'string' || !Number.isInteger(record.order)) return false;
			if (name === 'dayUnits') return validDay(record.day);
			return count(record.corrected) && errorCounts(record.errorsByType) && counts(record.attemptCounters) && count(record.charCounterAtUpdate)
				&& [record.decayedAttempts, record.decayedErrors, record.decayedLogLatencySum, record.decayedLatencySamples].every(Number.isFinite);
		default:
			return false;
	}
}

/** Staging database where an imported backup is written at its own schema version and upgraded by `migrations`. */
const IMPORT_DATABASE = 'zen-type-import';

export interface BackupPreview {
	exportedAt: number;
	books: number;
	chapters: number;
	sessions: number;
	hasSettings: boolean;
}

type BackupDecision = boolean | { merge: LoadBook };

async function mergeBackup(records: Record<string, StoreRecords>, uploads: Map<string, BookText>, loadBook: LoadBook): Promise<void> {
	const bookOf = await loadReplayBooks(async id => uploads.get(id) ?? loadBook(id), true, records.sessions);
	let failure: Error | undefined;
	try {
		await put([], Array.from((await db()).objectStoreNames), transaction => {
			let historyChanged = false;
			for (const name of [...BOOK_STORES, ...HISTORY_STORES]) {
				const store = transaction.objectStore(name);
				for (const [key, value] of records[name]!) {
					if (name === 'meta' && !SYNCED_META_PREFIXES.some(prefix => String(key).startsWith(prefix))) continue;
					mergeRecord(store, key, value as object, () => {
						if (name === 'sessions' || name === 'rawChunks') historyChanged = true;
					});
				}
			}
			const meta = transaction.objectStore('meta');
			// Queue the replay reads after every merge lookup has queued its writes.
			const device = meta.get(DEVICE_ID_NAME);
			device.onsuccess = () => {
				if (!historyChanged) return;
				const sessions = transaction.objectStore('sessions').getAll();
				const chunks = transaction.objectStore('rawChunks').getAll();
				chunks.onsuccess = () => {
					const result = replayChunks(sessions.result, chunks.result, bookOf, device.result?.value ?? crypto.randomUUID());
					if (result.skipped.length) {
						failure = new Error(`Merge cancelled. No data changed. ${result.skipped[0]!.reason}`);
						transaction.abort();
						return;
					}
					writeAggregates(transaction, result, true);
					meta.delete(SYNC_REBUILD);
				};
			};
		});
	}
	catch (error) {
		throw failure ?? error;
	}
}

/**
 * By default, replaces every store with the backup `file` (S6.3, S6.4, S6.6) in one transaction. This device keeps its device id.
 * A merge replays the combined history before committing and keeps local settings.
 * Throws a message for the user when the file is damaged or newer than the app; then nothing changes.
 * Reload the page afterwards: open screens hold the old progress.
 * Returns the backup's settings text for the caller to apply; settings live outside IndexedDB.
 */
export async function importBackup(file: Blob, confirmRestore?: (preview: BackupPreview) => BackupDecision | Promise<BackupDecision>): Promise<string | undefined | false> {
	const { header, stores, settings: savedSettings } = await decodeBackup(file, DB_VERSION);
	const values = savedSettings === undefined ? undefined : JSON.parse(savedSettings)?.values;
	const settings = values && typeof values === 'object' && !Array.isArray(values) ? savedSettings : undefined;
	const records = await upgradeStores(stores, header.schemaVersion, true);
	const uploads = new Map<string, BookText>();
	for (const [name, entries] of Object.entries(records)) {
		for (const [key, value] of entries) {
			if (!validBackupRecord(name, key, value)) throw new Error(`The backup has a damaged record in ${name}.`);
			if (name === 'books') {
				const book = value as StoredBook;
				uploads.set(key as string, 'html' in book ? await parseBook(book.html) : book);
			}
		}
	}
	const decision = confirmRestore ? await confirmRestore({
		exportedAt: header.exportedAt,
		books: records.books!.length,
		chapters: records.progress!.length,
		sessions: records.sessions!.length,
		hasSettings: settings !== undefined,
	}) : true;
	if (!decision) return false;
	if (decision !== true) {
		await mergeBackup(records, uploads, decision.merge);
		return undefined;
	}
	const database = await db();
	await put([], Array.from(database.objectStoreNames), (transaction) => {
		const meta = transaction.objectStore('meta');
		const persistence = meta.get(PERSIST_GRANTED);
		const lastExport = meta.get(LAST_EXPORT_AT);
		const deviceRequest = meta.get(DEVICE_ID_NAME);
		deviceRequest.onsuccess = () => {
			for (const name of Array.from(transaction.objectStoreNames)) transaction.objectStore(name).clear();
			putRecords(transaction, records);
			if (persistence.result) meta.put(persistence.result);
			if (lastExport.result) meta.put(lastExport.result);
			// Daily records are keyed by device, so this device must not take over the exporting device's id.
			if (deviceRequest.result) meta.put(deviceRequest.result);
		};
	});
	return settings;
}

/** Every store at `DB_VERSION`, after `migrations` upgraded `stores` saved at `schemaVersion`; stores absent from `stores` come back empty unless `complete` rejects them. */
async function upgradeStores(stores: Record<string, StoreRecords>, schemaVersion: number, complete: boolean): Promise<Record<string, StoreRecords>> {
	// Concurrent restores in different tabs must never share staged records.
	const stagingName = `${IMPORT_DATABASE}-${ulid(Date.now())}`;
	try {
		const staging = await openImportDatabase(stagingName, schemaVersion);
		try {
			const unknown = Object.keys(stores).filter((name) => !staging.objectStoreNames.contains(name));
			if (unknown.length) throw new Error(`The backup has unknown stores: ${unknown.join(', ')}.`);
			await commitWrites(staging, stores);
			const missing = Array.from(staging.objectStoreNames).filter(name => !Object.hasOwn(stores, name));
			if (complete && missing.length) throw new Error(`The backup is missing stores: ${missing.join(', ')}.`);
		}
		finally {
			staging.close();
		}
		const upgraded = await openImportDatabase(stagingName, DB_VERSION);
		try {
			return await readStores(upgraded);
		}
		finally {
			upgraded.close();
		}
	}
	finally {
		await requestResult(indexedDB.deleteDatabase(stagingName));
	}
}

function openImportDatabase(name: string, version: number): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(name, version);
		request.onupgradeneeded = (event) => upgrade(request, event.oldVersion, version);
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

/** Every record of every store of `database`, read in one transaction. */
async function readStores(database: IDBDatabase, names = Array.from(database.objectStoreNames), metaRange?: IDBKeyRange): Promise<Record<string, StoreRecords>> {
	const transaction = database.transaction(names);
	const read = await Promise.all(names.map((name) => {
		const store = transaction.objectStore(name);
		const range = name === 'meta' ? metaRange : undefined;
		return Promise.all([requestResult<IDBValidKey[]>(store.getAllKeys(range)), requestResult<unknown[]>(store.getAll(range))]);
	}));
	return Object.fromEntries(names.map((name, i) => [name, read[i]![0].map((key, j): StoreRecords[number] => [key, read[i]![1][j]])]));
}

function putRecords(transaction: IDBTransaction, stores: Record<string, StoreRecords>): void {
	for (const [name, records] of Object.entries(stores)) {
		const store = transaction.objectStore(name);
		// Stores with a key path take the key from the value and reject an explicit one.
		for (const [key, value] of records) {
			if (store.keyPath === null) store.add(value, key);
			else {
				if (!value || typeof value !== 'object') throw new Error(`Invalid value in ${name}.`);
				const fields = Array.isArray(store.keyPath) ? store.keyPath.map(field => Reflect.get(value, field)) : Reflect.get(value, store.keyPath);
				if (indexedDB.cmp(key, fields)) throw new Error(`Mismatched key in ${name}.`);
				store.add(value);
			}
		}
	}
}

function commitWrites(database: IDBDatabase, stores: Record<string, StoreRecords>): Promise<void> {
	const transaction = database.transaction(Array.from(database.objectStoreNames), 'readwrite');
	return new Promise((resolve, reject) => {
		transaction.oncomplete = () => resolve();
		transaction.onabort = () => reject(transaction.error?.name === 'ConstraintError' ? new Error('The backup contains duplicate records.') : transaction.error);
		try {
			putRecords(transaction, stores);
		}
		catch (error) {
			transaction.abort();
			reject(error instanceof Error ? new Error(`The backup has a damaged record: ${error.message}`) : error);
		}
	});
}

function requestResult<T>(request: IDBRequest<T> | IDBOpenDBRequest): Promise<T> {
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result as T);
		request.onerror = () => reject(request.error);
	});
}

type Write = [store: string, value: unknown, key?: IDBValidKey];

/** Puts every write in one readwrite transaction; if one fails, none is stored. `update` adds read-modify-write requests on `updateStores`. */
async function put(writes: Write[], updateStores: string[] = [], update?: (transaction: IDBTransaction) => void): Promise<void> {
	const transaction = (await db()).transaction([...writes.map(([store]) => store), ...updateStores], 'readwrite');
	try {
		for (const [store, value, key] of writes) {
			const target = transaction.objectStore(store);
			// A delayed retry must not roll back a newer fallback save or chapter reset.
			if (store === 'progress' && (value as ProgressRecord).sessionId) {
				const progress = value as ProgressRecord;
				mergeRecord(target, [progress.bookId, progress.chapter], progress, () => {});
			}
			else target.put(value, key);
		}
		update?.(transaction);
	}
	catch (error) {
		// A put that throws (bad key, uncloneable value) would otherwise let the earlier puts auto-commit.
		transaction.abort();
		throw error;
	}
	// Requests made in `update` callbacks need an open transaction; then it commits on its own. A throwing callback aborts it.
	if (!update && !writes.some(([store]) => store === 'progress')) transaction.commit();
	return new Promise((resolve, reject) => {
		transaction.oncomplete = () => {
			if (writes.length) databaseEvents.dispatchEvent(new Event(writes.some(([name]) => BOOK_STORES.includes(name)) ? 'book-saved' : 'saved'));
			resolve();
		};
		transaction.onerror = event => reject((event.target as IDBRequest).error ?? transaction.error);
		transaction.onabort = () => reject(transaction.error);
	});
}
