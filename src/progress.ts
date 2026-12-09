import type { ChapterState } from './engine.ts';

/** Stored progress of one chapter; the store key is [bookId, chapter]. Key logs are binary to keep about 15 bytes per key. */
export interface ProgressRecord {
	bookId: string;
	chapter: number;
	textHash: string;
	start: number;
	end: number;
	anchor: number;
	emittedEnd: number;
	ops: Uint8Array;
	keys: { code: Uint16Array; t: Float64Array; pos: Uint32Array; op: Uint8Array };
	open: { code: Uint16Array; t: Float64Array };
}

export function toRecord(bookId: string, chapter: number, textHash: string, state: ChapterState): ProgressRecord {
	const { start, end, anchor, emittedEnd, ops, keys, open } = state;
	return {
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

/** Engine state of chapter [start, end), or null when missing, malformed, or saved for another text or range. */
export function fromRecord(record: ProgressRecord | undefined, textHash: string, start: number, end: number): ChapterState | null {
	if (!record || record.textHash !== textHash || record.start !== start || record.end !== end) return null;
	const { anchor, emittedEnd, ops, keys, open } = record;
	if (!Number.isInteger(anchor) || !Number.isInteger(emittedEnd) || anchor < start || anchor > end || emittedEnd < start || emittedEnd > end) return null;
	const n = keys?.code?.length;
	if (!(ops instanceof Uint8Array) || ops.length !== end - start || keys.t?.length !== n || keys.pos?.length !== n || keys.op?.length !== n || open?.t?.length !== open?.code?.length) return null;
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

let database: Promise<IDBDatabase> | undefined;

function db(): Promise<IDBDatabase> {
	database ??= new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open('marathype', 1);
		request.onupgradeneeded = () => request.result.createObjectStore('progress', { keyPath: ['bookId', 'chapter'] });
		request.onsuccess = () => resolve(request.result);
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

export async function saveProgress(record: ProgressRecord): Promise<void> {
	const transaction = (await db()).transaction('progress', 'readwrite');
	transaction.objectStore('progress').put(record);
	transaction.commit();
	return new Promise((resolve, reject) => {
		transaction.oncomplete = () => resolve();
		transaction.onerror = () => reject(transaction.error);
		transaction.onabort = () => reject(transaction.error);
	});
}
