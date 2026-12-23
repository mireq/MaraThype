import 'fake-indexeddb/auto';
import { DOMParser } from 'linkedom';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import type { CleanBook } from '../book/cleaner.ts';
import { bookHtml } from '../book/html.ts';
import { Engine } from '../engine/engine.ts';
import { decodeBackup, encodeBackup } from './backup.ts';
import { recordFlush, Recorder } from './recorder.ts';
import { CharStats } from './stats.ts';
import { DB_VERSION, exportBackup, importBackup, loadLastChapter, loadProgress, loadStoredCover, localDay, pruneRawChunks, rebuildAggregates, recordBackupExport, removeStoredBook, requestPersistence, saveFlush, saveLastChapter, saveStoredBook, saveStoredCover, saveStoredPdf, SessionClock, storageHistory, toRecord } from './storage.ts';

const text = 'Title\naaaa\nNext';
const chapter = [6, 10] as const;
const book = { title: 'Book', text, chapters: [{ title: 'One', start: chapter[0], end: chapter[1] }], marks: [], textHash: 'hash' } as unknown as CleanBook;
const fixtures = new URL('./backup-fixtures/', import.meta.url);
Object.assign(globalThis, { document: new DOMParser().parseFromString('', 'text/html') });

async function readStores(): Promise<Record<string, [IDBValidKey, unknown][]>> {
	const database = await new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open('zen-type');
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
	try {
		const names = Array.from(database.objectStoreNames);
		const transaction = database.transaction(names);
		const entries = await Promise.all(names.map((name) => new Promise<[string, [IDBValidKey, unknown][]]>((resolve, reject) => {
			const store = transaction.objectStore(name);
			const keys = store.getAllKeys();
			const values = store.getAll();
			values.onsuccess = () => resolve([name, keys.result.map((key, i) => [key, values.result[i]])]);
			values.onerror = () => reject(values.error);
		})));
		return Object.fromEntries(entries);
	}
	finally {
		database.close();
	}
}

/** One typed session with a raw chunk, an uploaded book with a cover and a last chapter: a record in every store. */
async function seed(start = new Date(2026, 11, 14, 10).getTime()): Promise<void> {
	const engine = new Engine(text, { chapter });
	const clock = new SessionClock();
	const charStats = new CharStats();
	let recorder: Recorder | undefined;
	let t = start;
	for (const key of 'aaax') {
		const header = clock.input(t += 120, 'book', 'hash', engine.cursor(), 1);
		if (header) recorder = new Recorder(header);
		engine.key(key, t, { code: key === ' ' ? 'Space' : `Key${key.toUpperCase()}`, shift: false, alt: false, repeat: false, composed: false });
	}
	engine.finishChapter();
	const flushed = recordFlush(engine.drain(), recorder!, charStats, clock.current!);
	await saveFlush(toRecord('book', 0, 'hash', engine.state(), charStats.flags(...chapter)), flushed.session, flushed.chunk, flushed.stats, localDay(t));
	await saveStoredBook('book', book);
	await saveStoredCover('book', new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' }));
	await saveStoredPdf('book', { file: new Blob(['%PDF-1.4'], { type: 'application/pdf' }), textHash: 'hash', lineStarts: new Uint32Array([0]), linePages: new Uint16Array([0]), lineBoxes: new Uint16Array([10, 20]), charBoxes: new Uint16Array([1, 2, 0, 0]) });
	await saveLastChapter('book', 0);
}

async function setDeviceId(value: string): Promise<void> {
	const database = await new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open('zen-type');
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
	const transaction = database.transaction('meta', 'readwrite');
	transaction.objectStore('meta').put({ name: 'deviceId', value });
	await new Promise((resolve) => { transaction.oncomplete = resolve; });
	database.close();
}

test('export then import restores every store, binary values included, and keeps this device id', async () => {
	await seed();
	const exported = await readStores();
	for (const [name, records] of Object.entries(exported)) assert.ok(records.length, `seed leaves ${name} empty`);
	const settings = JSON.stringify({ version: 4, values: { theme: 'dark' } });
	const backup = await exportBackup(settings);
	assert.equal(backup.type, 'application/gzip');

	await saveLastChapter('book', 5);
	await saveStoredBook('other', { title: 'Other', html: '<p>x</p>' });
	await setDeviceId('local');
	const before = await readStores();
	const { header } = await decodeBackup(backup, DB_VERSION);
	assert.equal(await importBackup(backup, preview => {
		assert.deepEqual(preview, {
			exportedAt: header.exportedAt, books: exported.books!.length, chapters: exported.progress!.length,
			sessions: exported.sessions!.length, hasSettings: true,
		});
		return false;
	}), false);
	assert.deepEqual(await readStores(), before);
	assert.equal(await importBackup(backup, () => true), settings);
	assert.equal(await importBackup(await exportBackup()), undefined);
	await importBackup(backup);

	const imported = await readStores();
	const deviceRecord = (records: [IDBValidKey, unknown][]) => records.find(([key]) => key === 'deviceId');
	assert.deepEqual(deviceRecord(imported.meta!), ['deviceId', { name: 'deviceId', value: 'local' }]);
	const withoutDevice = (stores: typeof exported) => ({ ...stores, meta: stores.meta!.filter(([key]) => key !== 'deviceId') });
	assert.deepEqual(withoutDevice(imported), withoutDevice(exported));
	assert.equal(await loadLastChapter('book'), 0);
	const progress = imported.progress![0]![1] as { keys: { t: unknown } };
	assert.ok(progress.keys.t instanceof Float64Array);
	const cover = await loadStoredCover('book');
	assert.deepEqual(new Uint8Array(await cover!.arrayBuffer()), new Uint8Array([0xff, 0xd8, 0xff]));
	assert.equal(cover!.type, 'image/jpeg');

	// Run with WRITE_BACKUP_FIXTURE=1 after a schema change to add the fixture of the new version.
	if (process.env.WRITE_BACKUP_FIXTURE) {
		const json = await new Response(backup.stream().pipeThrough(new DecompressionStream('gzip'))).text();
		writeFileSync(new URL(`v${DB_VERSION}.json`, fixtures), json + '\n');
	}
});

test('backups of every shipped schema version import', async () => {
	assert.ok(existsSync(new URL(`v${DB_VERSION}.json`, fixtures)), `No backup fixture for schema ${DB_VERSION}: run this test with WRITE_BACKUP_FIXTURE=1, and keep the old fixtures importing`);
	for (const file of readdirSync(fixtures)) {
		const json = readFileSync(new URL(file, fixtures), 'utf8');
		await importBackup(new Blob([json]));
		const stores = await readStores();
		assert.equal(Object.keys(stores).length, 13, file);
		const { header, stores: saved } = await decodeBackup(new Blob([json]), DB_VERSION);
		for (const [, unit] of stores.units!) {
			const { attemptCounters } = unit as { attemptCounters: number[] };
			assert.ok(Array.isArray(attemptCounters));
			if (header.schemaVersion < 5) assert.deepEqual(attemptCounters, []);
		}
		for (const [name, records] of Object.entries(saved)) {
			if (name === 'meta') continue;
			assert.equal(stores[name]!.length, records.length, `${file} ${name} (schema ${header.schemaVersion})`);
		}
	}
});

test('a newer, damaged or foreign file is rejected and changes nothing', async () => {
	await seed();
	const before = await readStores();
	const header = { format: 'zen-type-backup', formatVersion: 1, schemaVersion: DB_VERSION, exportedAt: 0, deviceId: null };
	const file = (value: unknown) => new Blob([JSON.stringify(value)]);
	await assert.rejects(importBackup(file({ header: { ...header, schemaVersion: DB_VERSION + 1 }, stores: {} })), /newer version/);
	await assert.rejects(importBackup(file({ header: { ...header, formatVersion: 2 }, stores: {} })), /newer version/);
	await assert.rejects(importBackup(new Blob(['PK\u0003\u0004'])), /not a Zen Type backup/);
	await assert.rejects(importBackup(file({ header, stores: { songs: [] } })), /unknown stores: songs/);
	await assert.rejects(importBackup(file({ header, stores: { progress: [[1, { bookId: 'book' }]] } })), /damaged record/);
	assert.deepEqual(await readStores(), before);
});

test('damaged records never reach the restore prompt or replace local data', async () => {
	const before = await readStores();
	const original = await decodeBackup(new Blob([readFileSync(new URL('v6.json', fixtures), 'utf8')]), DB_VERSION);
	const corruptions: Record<string, (value: Record<string, unknown>) => void> = {
		books: record => { record.chapters = [null]; },
		chapters: record => { record.activeMs = null; },
		confusion: record => { record.count = '1'; },
		daily: record => { record.errorsByType = []; },
		dayUnits: record => { record.latencyHistogram = []; },
		meta: record => { record.value = {}; },
		physKeys: record => { record.attempts = -1; },
		progress: record => { record.keys = {}; },
		rawChunks: record => { record.nEvents = -1; },
		sessions: record => { record.series = {}; },
		units: record => { record.attemptCounters = [null]; },
	};
	let prompts = 0;
	const rejectDamaged = async (change: (backup: typeof original) => void) => {
		const backup = structuredClone(original);
		change(backup);
		await assert.rejects(importBackup(await encodeBackup(backup), () => { prompts++; return false; }));
	};
	for (const [name, corrupt] of Object.entries(corruptions)) {
		await rejectDamaged(({ stores }) => corrupt(stores[name]![0]![1] as Record<string, unknown>));
	}
	await rejectDamaged(({ stores }) => { stores.covers![0]![1] = {}; });
	await rejectDamaged(({ stores }) => { (stores.pdfs![0]![1] as { linePages: Uint16Array }).linePages = new Uint16Array(2); });
	await rejectDamaged(({ stores }) => { stores.books![0]![1] = { title: 'Broken', html: '<p>Incomplete</p>' }; });
	await rejectDamaged(({ stores }) => { stores.progress![0]![1] = { $bytes: 'AA==', type: 'Uint16Array' }; });
	await rejectDamaged(({ stores }) => { delete stores.daily; });
	await rejectDamaged(({ stores }) => { stores.books!.push(stores.books![0]!); });
	await rejectDamaged(({ stores }) => { stores.progress![0]![0] = ['other', 0]; });
	await rejectDamaged(({ header }) => { header.exportedAt = NaN; });
	assert.equal(prompts, 0);
	assert.deepEqual(await readStores(), before);
});

test('a current HTML upload restores without replacing settings from a damaged envelope', async () => {
	const upload = { title: book.title, html: bookHtml({ ...book, author: '', language: 'en', splits: [] }) };
	await saveStoredBook('upload:book', upload);
	const backup = await exportBackup(JSON.stringify({ version: 4, values: null }));
	assert.equal(await importBackup(backup), undefined);
	assert.deepEqual((await readStores()).books!.find(([key]) => key === 'upload:book')?.[1], upload);
});

test('merge unions history once, keeps newer progress and preserves device days across rebuilds', async () => {
	await importBackup(new Blob([readFileSync(new URL('v1.json', fixtures), 'utf8')]));
	await setDeviceId('local');
	await seed();
	await saveStoredBook('local', book);
	const backup = await decodeBackup(new Blob([readFileSync(new URL('v5.json', fixtures), 'utf8')]), DB_VERSION);
	backup.settings = JSON.stringify({ version: 4, values: { theme: 'dark' } });
	backup.stores.books!.push(['remote', book]);
	const progress = backup.stores.progress![0]![1] as { updatedAt: number };
	progress.updatedAt = 200;
	const merge = () => ({ merge: async () => assert.fail('the backup contains the book') });
	const file = await encodeBackup(backup);
	assert.equal(await importBackup(file, merge), undefined);
	const combined = await readStores();
	assert.equal(combined.sessions!.length, 2);
	assert.equal(combined.rawChunks!.length, 2);
	assert.equal(combined.daily!.length, 2);
	assert.equal(combined.books!.length, 3);
	assert.ok(combined.meta!.some(([key, value]) => key === 'deviceId' && (value as { value: string }).value === 'local'));
	assert.equal((combined.units![0]![1] as { attempts: number }).attempts, 8);
	assert.equal((await loadProgress('book', 0))?.updatedAt, 200);
	await importBackup(file, merge);
	assert.deepEqual(await readStores(), combined);
	progress.updatedAt = 100;
	await importBackup(await encodeBackup(backup), merge);
	assert.deepEqual(await readStores(), combined);
	await rebuildAggregates(async () => book);
	assert.deepEqual((await readStores()).daily, combined.daily);
});

test('merge rolls back books, progress and history if replay needs an unavailable version', async () => {
	await importBackup(new Blob([readFileSync(new URL('v1.json', fixtures), 'utf8')]));
	const before = await readStores();
	const backup = await decodeBackup(new Blob([readFileSync(new URL('v5.json', fixtures), 'utf8')]), DB_VERSION);
	backup.stores.books = [];
	await assert.rejects(importBackup(await encodeBackup(backup), () => ({ merge: async () => ({ ...book, textHash: 'changed' }) })), /Merge cancelled/);
	assert.deepEqual(await readStores(), before);
});

test('removing an upload deletes only its book, cover and PDF, keeping progress and statistics', async () => {
	await seed();
	await saveStoredBook('other', book);
	const before = await readStores();
	await removeStoredBook('book');
	assert.deepEqual(await readStores(), {
		...before,
		books: before.books!.filter(([id]) => id !== 'book'),
		covers: before.covers!.filter(([id]) => id !== 'book'),
		pdfs: [],
	});
});

test('persistence needs 500 saved characters in one session and keeps a denial local across restore', async t => {
	const persist = t.mock.fn(async () => false);
	Object.assign(navigator, { storage: { persist } });
	t.after(() => { Reflect.deleteProperty(navigator, 'storage'); });
	const backup = await exportBackup();
	const engine = new Engine(text, { chapter });
	const progress = toRecord('book', 0, 'hash', engine.state());
	const stats = new CharStats().add(engine.drain());
	const clock = new SessionClock();
	const first = clock.input(1000, 'book', 'hash', 0, 1)!;
	const second = new SessionClock().input(2000, 'book', 'hash', 0, 1)!;
	const flush = (session: typeof first, attempts: number) =>
		saveFlush(progress, session, undefined, { ...stats, attempts }, localDay(session.startedAt));
	await flush(first, 499);
	await flush(second, 1);
	await flush(second, 498);
	await requestPersistence();
	assert.equal(persist.mock.callCount(), 0);
	await flush(second, 1);
	await Promise.all([requestPersistence(), requestPersistence()]);
	assert.equal(persist.mock.callCount(), 1);
	const exported = await decodeBackup(await exportBackup(), DB_VERSION);
	assert.ok(!exported.stores.meta!.some(([key]) => key === 'persistGranted'));
	await importBackup(backup);
	await requestPersistence();
	assert.equal(persist.mock.callCount(), 1);
	assert.deepEqual((await readStores()).meta!.find(([key]) => key === 'persistGranted')?.[1], { name: 'persistGranted', value: false });
});

test('retention needs a completed daily rollup and never replaces totals with partial replay', async () => {
	await importBackup(new Blob([readFileSync(new URL('v1.json', fixtures), 'utf8')]));
	await seed();
	const backup = await exportBackup();
	const withoutDaily = await decodeBackup(backup, DB_VERSION);
	withoutDaily.stores.daily = [];
	await importBackup(await encodeBackup(withoutDaily));
	const expired = new Date(2027, 11, 15).getTime();
	await pruneRawChunks(expired);
	assert.equal((await readStores()).rawChunks!.length, 1);
	await importBackup(backup);
	const before = await readStores();
	await pruneRawChunks(new Date(2027, 11, 14).getTime());
	assert.deepEqual(await readStores(), before);
	await pruneRawChunks(expired);
	const retained = { ...before, rawChunks: [] };
	assert.deepEqual(await readStores(), retained);
	for (const syncing of [true, false]) {
		assert.equal((await rebuildAggregates(async () => book, syncing)).replayed, 0);
		assert.deepEqual(await readStores(), retained);
	}
	await recordBackupExport();
	const history = await storageHistory();
	assert.ok(history.firstSessionAt && history.lastExportAt);
	const exported = await decodeBackup(await exportBackup(), DB_VERSION);
	assert.ok(!exported.stores.meta!.some(([key]) => key === 'lastExportAt'));
	await importBackup(backup);
	assert.deepEqual(await storageHistory(), history);
});

test('a quota failure prunes expired raw chunks and retries the same flush exactly once', async t => {
	await importBackup(new Blob([readFileSync(new URL('v1.json', fixtures), 'utf8')]));
	await seed();
	const today = new Date(2027, 11, 15, 10).getTime();
	t.mock.method(Date, 'now', () => today);
	const put = IDBObjectStore.prototype.put;
	let attempts = 0;
	t.mock.method(IDBObjectStore.prototype, 'put', function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
		if (this.name === 'rawChunks' && ++attempts === 1) throw new DOMException('Full', 'QuotaExceededError');
		return put.call(this, value, key);
	});
	await seed(today);
	const stores = await readStores();
	assert.equal(attempts, 2);
	assert.deepEqual(stores.rawChunks!.map(([, chunk]) => (chunk as { day: string }).day), [localDay(today)]);
	assert.equal(stores.sessions!.length, 2);
	assert.equal(stores.daily!.length, 2);
	assert.equal((stores.chapters![0]![1] as { attempts: number }).attempts, 8);
});
