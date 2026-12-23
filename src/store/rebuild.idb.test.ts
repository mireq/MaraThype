import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CleanBook } from '../book/cleaner.ts';
import { BACKSPACE, Engine, type KeyEvent, OP } from '../engine/engine.ts';
import { MARKER } from './rawlog.ts';
import { replayChunks } from './rebuild.ts';
import { recordFlush, Recorder, type RawChunk } from './recorder.ts';
import { CharStats } from './stats.ts';
import { localDay, rebuildAggregates, saveFlush, SessionClock, SESSION_IDLE_MS, toRecord, type SessionHeader } from './storage.ts';

const text = 'Title\nIt was the best of times, it was the worst of times, it was the age of wisdom.\nNext';
const book = { title: 'Book', text, chapters: [{ title: 'One', start: 6, end: 88 }], marks: [], textHash: 'hash' } as unknown as CleanBook;
const statsStores = ['units', 'confusion', 'physKeys', 'daily', 'chapters', 'dayUnits', 'sessions', 'rawChunks', 'meta'];

async function readAll(): Promise<Record<string, unknown[]>> {
	const database = await new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open('zen-type');
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
	try {
		const transaction = database.transaction(statsStores);
		const entries = await Promise.all(statsStores.map((store) => new Promise<[string, unknown[]]>((resolve, reject) => {
			const request = transaction.objectStore(store).getAll();
			request.onsuccess = () => resolve([store, request.result]);
			request.onerror = () => reject(request.error);
		})));
		return Object.fromEntries(entries);
	}
	finally {
		database.close();
	}
}

/** Types like main.ts: one CharStats per page, a Recorder per session, header counts added per saved flush. */
async function typeTwoSessions(textHash: string): Promise<void> {
	const engine = new Engine(text, { chapter: [6, 88] });
	const clock = new SessionClock();
	let charStats = new CharStats();
	let recorder: Recorder | undefined;
	let t = new Date(2026, 11, 14, 10).getTime();
	const typeKeys = (typed: string[], gap = 120): void => {
		for (const key of typed) {
			const header = clock.input(t += gap, 'book', textHash, engine.cursor(), 1);
			if (header) recorder = new Recorder(header);
			const physical = { code: key === BACKSPACE ? 'Backspace' : key === ' ' ? 'Space' : key === ',' ? 'Comma' : `Key${key.toUpperCase()}`, shift: false, alt: false, repeat: false, composed: false };
			if (key === BACKSPACE) engine.backspace(t, physical);
			else engine.key(key, t, physical);
		}
	};
	// `markers` go before the drained keys, as main.ts adds them to the write buffer.
	const flush = async (markers: KeyEvent[] = []): Promise<void> => {
		const session = clock.current!;
		const batch = engine.drain();
		batch.keys.unshift(...markers);
		const flushed = recordFlush(batch, recorder!, charStats, session);
		await saveFlush(toRecord('book', 0, textHash, engine.state(), charStats.flags(6, 88)), flushed.session, flushed.chunk, flushed.stats, localDay(t));
		const { errorsByType, matchedChars, latencyHistogram, series } = flushed.session;
		Object.assign(session, { errorsByType, matchedChars, latencyHistogram, series });
	};
	// A substitution, a fixed mistake, an extra char and a missed space, across two flushes.
	typeKeys([...'It xas the bess', BACKSPACE, ...'t of  times,']);
	await flush();
	// A short blur, then focus back: the gap is below the idle threshold, so only the markers exclude the next latency, live and in the replay.
	clock.pause();
	await flush([{ t: t += 50, key: MARKER.PAUSE_BLUR, pos: engine.cursor(), verdict: OP.NONE }]);
	const resume: KeyEvent = { t: t += 50, key: MARKER.RESUME, pos: engine.cursor(), verdict: OP.NONE };
	typeKeys([...'it was theworst of times, '], 180);
	await flush([resume]);
	// A page load after a long break: a new session and fresh stats with the flags of the saved progress, as main.ts starts them.
	// Not a break on the same page: ops of the last word would then name keys of the previous session, which the raw log cannot (rebuild.ts shortcut).
	t += SESSION_IDLE_MS + 1;
	const saved = charStats.flags(6, 88);
	charStats = new CharStats();
	charStats.restoreFlags(6, saved);
	// Wipe back over the missed space and miss it again: a retype of a counted error, which must not count twice.
	const cursorBefore = engine.cursor();
	typeKeys(new Array<string>(22).fill(BACKSPACE));
	typeKeys([...text.slice(engine.cursor(), cursorBefore).replace('the worst', 'theworst'), ...'it was tje age']);
	await flush();
}

test.before(() => typeTwoSessions(book.textHash));

test('rebuild from raw gives the same aggregates as the live flushes', async () => {
	const live = await readAll();
	assert.equal((live.sessions as SessionHeader[]).length, 2);
	assert.ok(live.confusion!.length > 0);
	assert.equal(live.chapters!.length, 1);
	assert.ok(live.dayUnits!.length > 0);

	// A wrong record, as an aggregator bug would leave it, is dropped by the rebuild.
	const database = await new Promise<IDBDatabase>((resolve) => {
		const request = indexedDB.open('zen-type');
		request.onsuccess = () => resolve(request.result);
	});
	await new Promise<void>((resolve) => {
		const transaction = database.transaction('units', 'readwrite');
		transaction.objectStore('units').put({ order: 1, gram: 'Q', attempts: 99 });
		transaction.oncomplete = () => resolve();
	});
	database.close();

	assert.deepEqual(await rebuildAggregates(async () => book), { replayed: 2, skipped: [] });
	assert.deepEqual(await readAll(), live);
});

test('missing book text leaves every aggregate and raw chunk intact', async () => {
	const before = await readAll();
	const result = await rebuildAggregates(async () => ({ ...book, textHash: 'other' }));
	assert.equal(result.replayed, 0);
	assert.equal(result.skipped.length, 2);
	assert.deepEqual(await readAll(), before);
});

test('a session needs raw chunks from its own book version', async () => {
	const stored = await readAll();
	const sessions = stored.sessions as SessionHeader[];
	const chunks = stored.rawChunks as RawChunk[];
	const first = sessions[0]!;
	const wrongVersion = chunks.filter(chunk => chunk.sessionId === first.sessionId).map(chunk => ({ ...chunk, contentHash: 'other' }));
	const result = replayChunks(sessions, wrongVersion, () => book, 'device');
	assert.equal(result.sessions.length, 0);
	assert.deepEqual(result.skipped.map(entry => entry.sessionId), sessions.map(session => session.sessionId));
});

test('manual and sync rebuilds preserve counts across two versions of one book', async () => {
	const revised = { ...book, textHash: 'revised' };
	await typeTwoSessions(revised.textHash);
	const before = await readAll();
	for (const syncing of [false, true]) {
		const result = await rebuildAggregates(async () => revised, syncing);
		assert.equal(result.replayed, 0);
		assert.equal(result.skipped.length, 2);
		assert.deepEqual(await readAll(), before);
	}
});
