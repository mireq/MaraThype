import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Engine } from '../engine/engine.ts';
import { CharStats, DAY_TRIGRAM_CAP, PHYSICAL_KEY_ORDER, type ChapterRecord, type ConfusionRecord, type DailyRecord, type DayUnitRecord, type PhysicalKeyCounts, type UnitRecord } from './stats.ts';
import { decodeBackup } from './backup.ts';
import { CHAPTER_RESET_PREFIX, DB_VERSION, fromRecord, LAST_CHAPTER_PREFIX, listRecentBookIds, loadBookSessions, loadChapterResets, loadChapterStats, loadDayUnits, loadLastChapter, loadProgress, loadSessions, loadTrainingNeeds, mergeSnapshot, PROGRESS_CONTEXT_CHARS, resetChapter, saveFlush, saveLastChapter, SessionClock, syncSnapshot, toRecord, upgradeSnapshot, type SessionHeader } from './storage.ts';

const text = 'Title\nIt was the best of times, it was the worst of times, it was the age of wisdom.\nNext';
const chapter = [6, 88] as const;
const day = '2026-12-14';
const nextDay = '2026-12-15';

async function read<T>(store: string, key: IDBValidKey): Promise<T | undefined> {
	const database = await new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open('zen-type');
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
	try {
		return await new Promise<T | undefined>((resolve, reject) => {
			const request = database.transaction(store).objectStore(store).get(key);
			request.onsuccess = () => resolve(request.result as T | undefined);
			request.onerror = () => reject(request.error);
		});
	}
	finally {
		database.close();
	}
}

test('flushes merge daily, unit and confusion records once per saved batch', async () => {
	const engine = new Engine(text, { chapter });
	const clock = new SessionClock();
	const stats = new CharStats();
	let t = 1_000_000;
	const typeKeys = (typed: string): void => {
		for (const ch of typed) {
			clock.input(t += 100, 'book', 'hash', engine.cursor(), 1);
			engine.key(ch, t, { code: `Key${ch.toUpperCase()}`, shift: false, alt: false, repeat: false, composed: false });
		}
	};
	const flush = (session: SessionHeader, progress = toRecord('book', 0, 'hash', engine.state())): Promise<ChapterRecord> =>
		saveFlush(progress, { ...session }, undefined, stats.add(engine.drain()), day);

	typeKeys('It xas the best of times, ');
	const session = clock.current!;
	await flush(session);
	const first = (await read<DailyRecord>('daily', [day, (await read<{ value: string }>('meta', 'deviceId'))!.value]))!;
	assert.equal(first.sessions, 1);
	assert.equal(first.activeMs, session.activeMs);
	assert.equal(first.errors, 1);
	assert.equal(first.errorsByType.substitution, 1);
	assert.equal((await read<{ value: number }>('meta', 'globalCharCounter'))!.value, first.attempts);
	assert.equal((await read<ConfusionRecord>('confusion', ['w', 'x']))!.count, 1);
	assert.equal((await read<UnitRecord>('units', [1, 'w']))!.errors, 1);
	assert.equal((await read<PhysicalKeyCounts>('physKeys', 'KeyX'))!.errors, 1);

	// A failed write stores nothing; the retry counts the batch once.
	typeKeys('it was the worst of times, ');
	const batch = engine.drain();
	const delta = stats.add(batch);
	const badProgress = { ...toRecord('book', 0, 'hash', engine.state()), uncloneable: () => 0 };
	await assert.rejects(saveFlush(badProgress, { ...session }, undefined, delta, day));
	await saveFlush(toRecord('book', 0, 'hash', engine.state()), { ...session }, undefined, delta, day);
	const deviceId = (await read<{ value: string }>('meta', 'deviceId'))!.value;
	const second = (await read<DailyRecord>('daily', [day, deviceId]))!;
	assert.equal(second.sessions, 1, 'a session counts once');
	assert.equal(second.activeMs, session.activeMs);
	assert.equal(second.attempts, first.attempts + delta.attempts);

	// Active time of a batch without stats still reaches the day.
	clock.input(t += 100, 'book', 'hash', engine.cursor(), 1);
	await saveFlush(toRecord('book', 0, 'hash', engine.state()), { ...session }, undefined, undefined, day);
	const third = (await read<DailyRecord>('daily', [day, deviceId]))!;
	assert.equal(third.activeMs, session.activeMs);
	assert.equal(third.attempts, second.attempts);
	assert.equal((await read<{ value: string }>('meta', 'deviceId'))!.value, deviceId, 'device id is stable');

	// The chapter of the progress record gets the same counts as the day.
	const chapterRecord = (await read<ChapterRecord>('chapters', ['book', 0]))!;
	assert.deepEqual([chapterRecord.attempts, chapterRecord.errors, chapterRecord.matchedChars, chapterRecord.activeMs, chapterRecord.lastTypedDay], [third.attempts, third.errors, third.matchedChars, third.activeMs, day]);
	assert.equal((await read<DayUnitRecord>('dayUnits', [day, PHYSICAL_KEY_ORDER, 'KeyX']))!.errors, 1);
	assert.equal((await read<DayUnitRecord>('dayUnits', [day, 1, 'w']))!.errors, 1);

	// A write to the next day caps the trigrams of the finished day.
	const filler = Array.from({ length: DAY_TRIGRAM_CAP }, (_, i): DayUnitRecord => ({ day, order: 3, gram: `z${String(i).padStart(4, '0')}`, attempts: 100, errors: 0, latencyHistogram: [] }));
	await new Promise<void>((resolve, reject) => {
		const request = indexedDB.open('zen-type');
		request.onsuccess = () => {
			const transaction = request.result.transaction('dayUnits', 'readwrite');
			for (const record of filler) transaction.objectStore('dayUnits').put(record);
			transaction.oncomplete = () => { request.result.close(); resolve(); };
			transaction.onerror = () => reject(transaction.error);
		};
	});
	assert.ok(await read<DayUnitRecord>('dayUnits', [day, 3, 'the']), 'the newest day is not capped');
	typeKeys('it was the age of ');
	await saveFlush(toRecord('book', 0, 'hash', engine.state()), { ...session }, undefined, stats.add(engine.drain()), nextDay);
	assert.equal(await read<DayUnitRecord>('dayUnits', [day, 3, 'the']), undefined);
	assert.ok(await read<DayUnitRecord>('dayUnits', [day, 3, 'z0000']));
	assert.equal(await read<DayUnitRecord>('dayUnits', [nextDay, 3, 'z0000']), undefined);
	// Commits lag behind the keys, so this batch commits the end of the earlier text.
	assert.ok(await read<DayUnitRecord>('dayUnits', [nextDay, 3, 'rst']));
	assert.equal((await read<{ value: string }>('meta', 'lastUnitDay'))!.value, nextDay);
	assert.equal((await read<ChapterRecord>('chapters', ['book', 0]))!.lastTypedDay, nextDay);
});

test('finishing a short chapter includes the last keys in the saved totals', async () => {
	const engine = new Engine(text, { chapter: [0, 5] });
	const clock = new SessionClock();
	for (const [index, character] of [...'Txtle'].entries()) {
		const time = 1000 + index * 100;
		clock.input(time, 'short', 'hash', engine.cursor(), 1);
		engine.key(character, time);
	}
	engine.finishChapter();
	const progress = toRecord('short', 0, 'hash', engine.state());
	const totals = await saveFlush(progress, clock.current!, undefined, new CharStats().add(engine.drain()), day);
	assert.equal(totals.attempts, 5);
	assert.equal(totals.errors, 1);
	assert.equal(totals.matchedChars, 4);
	assert.equal(totals.activeMs, 400);
	assert.deepEqual(totals, await read('chapters', ['short', 0]));
});

test('each chapter saves and resumes at its own offset (B5.6)', async () => {
	const chapters = [[0, 5], [6, 88]] as const;
	const clock = new SessionClock();
	const typed: number[] = [];
	for (const [index, typedText] of [[0, 'Titl'], [1, 'It was the best of times, ']] as const) {
		const engine = new Engine(text, { chapter: chapters[index] });
		let t = 2_000_000;
		for (const ch of typedText) {
			clock.input(t += 100, 'chapters-book', 'hash', engine.cursor(), 1);
			engine.key(ch, t);
		}
		const offset = engine.cursor();
		typed.push(offset);
		const position = { offset, context: text.slice(offset, offset + PROGRESS_CONTEXT_CHARS), updatedAt: t, sessionId: clock.current!.sessionId };
		await saveFlush(toRecord('chapters-book', index, 'hash', engine.state(), undefined, position), { ...clock.current! }, undefined, undefined, day);
	}
	for (const [index, range] of chapters.entries()) {
		const record = await loadProgress('chapters-book', index);
		const state = fromRecord(record, 'hash', range[0], range[1]);
		assert.ok(state, `chapter ${index} has saved state`);
		assert.equal(new Engine(text, { chapter: range, state }).cursor(), typed[index]);
		assert.equal(record!.offset, typed[index]);
		assert.ok(text.startsWith(record!.context!, typed[index]!), 'context is the text at the offset');
	}
	// A record never resumes another chapter's range.
	assert.equal(fromRecord(await loadProgress('chapters-book', 1), 'hash', ...chapters[0]), null);
	assert.equal(await loadLastChapter('chapters-book'), undefined);
	await saveLastChapter('chapters-book', 1);
	assert.equal(await loadLastChapter('chapters-book'), 1);
});

test('recent books come from sessions, newest first and once each (U6.9)', async () => {
	// Far later than the other tests' sessions, so these are the newest.
	let t = 9_000_000_000_000;
	for (const bookId of ['recent-a', 'recent-b', 'recent-a', 'recent-c']) {
		const clock = new SessionClock();
		const engine = new Engine(text, { chapter });
		clock.input(t += 60_000, bookId, 'hash', engine.cursor(), 1);
		engine.key('I', t);
		await saveFlush(toRecord(bookId, 0, 'hash', engine.state()), { ...clock.current! }, undefined, undefined, day);
	}
	assert.deepEqual(await listRecentBookIds(2), ['recent-c', 'recent-a']);
	assert.deepEqual((await listRecentBookIds(10)).slice(0, 3), ['recent-c', 'recent-a', 'recent-b']);
});

test('training needs use committed positions across flushes and persist weak grams', async () => {
	const passage = 'abcq '.repeat(24);
	const engine = new Engine(passage, { chapter: [0, passage.length] });
	const clock = new SessionClock();
	const stats = new CharStats();
	let t = 100_000;
	for (const end of [60, passage.length]) {
		for (const letter of passage.slice(end - 60, end)) {
			t += letter === 'q' ? 500 : 100;
			clock.input(t, 'training', 'hash', engine.cursor(), 1);
			engine.key(letter, t);
		}
		if (end === passage.length) engine.finishChapter();
		await saveFlush(toRecord('training', 0, 'hash', engine.state()), { ...clock.current! }, undefined, stats.add(engine.drain()), day);
	}
	const training = await loadTrainingNeeds();
	assert.equal(training.chars[0]!.gram, 'q');
	assert.equal(training.chars[0]!.attempts, 24);
	assert.equal(training.bigrams[0]!.gram, 'cq');
	assert.equal(training.trigrams[0]!.gram, 'bcq');
	assert.ok((await read<{ value: string[] }>('meta', 'weakGrams'))!.value.includes('bcq'));
	assert.deepEqual(await loadTrainingNeeds(), training);
});

test('range loaders read sessions by day and one unit order per day (S9)', async () => {
	const unit = (unitDay: string, order: number, gram: string): DayUnitRecord => ({ day: unitDay, order, gram, attempts: 1, errors: 0, latencyHistogram: [] });
	const units = ['2100-01-01', '2100-01-02', '2100-01-03'].flatMap(unitDay => [unit(unitDay, 0, 'KeyA'), unit(unitDay, 0, 'KeyB'), unit(unitDay, 1, 'a'), unit(unitDay, 2, 'ab')]);
	await loadSessions('2100-01-01', '2100-01-01');
	await new Promise<void>((resolve, reject) => {
		const request = indexedDB.open('zen-type');
		request.onsuccess = () => {
			const transaction = request.result.transaction(['dayUnits', 'sessions'], 'readwrite');
			for (const record of units) transaction.objectStore('dayUnits').put(record);
			for (const sessionDay of ['2100-01-01', '2100-01-02', '2100-01-04']) transaction.objectStore('sessions').put({ sessionId: `range-${sessionDay}`, day: sessionDay, bookId: 'book', startedAt: 0 });
			transaction.oncomplete = () => { request.result.close(); resolve(); };
			transaction.onerror = () => reject(transaction.error);
		};
	});
	assert.deepEqual((await loadDayUnits('2100-01-02', '2100-01-03', 0)).map(({ day: unitDay, gram }) => `${unitDay} ${gram}`), ['2100-01-02 KeyA', '2100-01-02 KeyB', '2100-01-03 KeyA', '2100-01-03 KeyB']);
	assert.deepEqual((await loadDayUnits('2100-01-01', '2100-01-03', 1)).map(({ gram }) => gram), ['a', 'a', 'a']);
	assert.deepEqual((await loadDayUnits('2100-01-01', '2100-01-02', 2)).map(({ day: unitDay }) => unitDay), ['2100-01-01', '2100-01-02']);
	assert.deepEqual((await loadSessions('2100-01-01', '2100-01-03')).map(({ sessionId }) => sessionId), ['range-2100-01-01', 'range-2100-01-02']);
});

test('a chapter reset empties progress, keeps aggregates and syncs its sentinel', async () => {
	const clock = new SessionClock();
	const engine = new Engine(text, { chapter });
	let t = 3_000_000;
	for (const ch of 'It was') {
		clock.input(t += 100, 'reset-book', 'hash', engine.cursor(), 1);
		engine.key(ch, t);
	}
	const typedRecord = toRecord('reset-book', 0, 'hash', engine.state(), undefined, { offset: engine.cursor(), context: '', updatedAt: t, sessionId: clock.current!.sessionId });
	await saveFlush(typedRecord, { ...clock.current! }, undefined, undefined, day);
	const resetAt = t + 1000;
	await resetChapter('reset-book', 0, 'hash', ...chapter, resetAt);
	const record = await loadProgress('reset-book', 0);
	assert.equal(record!.updatedAt, resetAt);
	assert.equal(new Engine(text, { chapter, state: fromRecord(record, 'hash', ...chapter)! }).cursor(), chapter[0]);
	await resetChapter('reset-book:x', 3, 'hash', ...chapter, resetAt);
	assert.deepEqual(await loadChapterResets('reset-book'), new Map([[0, resetAt]]), 'a book id that extends this one stays out');
	assert.equal((await loadChapterStats('reset-book')).length, 1, 'aggregates keep the typing before the reset');
	assert.deepEqual((await loadBookSessions('reset-book', t - 10_000)).map(({ sessionId }) => sessionId), [clock.current!.sessionId]);
	assert.deepEqual(await loadBookSessions('reset-book', resetAt), []);
	// A remote copy of the old progress loses to the reset; a newer remote reset wins.
	const { stores } = await decodeBackup(await syncSnapshot(false), DB_VERSION);
	const resetKey = `${CHAPTER_RESET_PREFIX}reset-book:0`;
	assert.ok(stores.meta!.some(([key]) => key === resetKey), 'the sentinel syncs');
	stores.progress = [[['reset-book', 0], typedRecord]];
	stores.meta = [[resetKey, { name: resetKey, value: resetAt + 5, updatedAt: resetAt + 5 }]];
	// Other tests store partial sessions that sync would reject.
	Object.assign(stores, { sessions: [], rawChunks: [], daily: [] });
	await mergeSnapshot(stores, false);
	assert.equal((await loadProgress('reset-book', 0))!.updatedAt, resetAt);
	assert.equal((await loadChapterResets('reset-book')).get(0), resetAt + 5);
	await assert.rejects(mergeSnapshot({ ...stores, meta: [[`${CHAPTER_RESET_PREFIX}x:0`, { name: `${CHAPTER_RESET_PREFIX}x:0`, value: 'soon' }]] }, false), /Invalid chapter/);
});

test('sync snapshots from an older schema upgrade before they merge (S6.11)', async () => {
	// Version 5 had no `pdfs` store, so its book snapshot misses it.
	const oldBooks = await upgradeSnapshot({ books: [], covers: [] }, 5, true);
	assert.deepEqual(Object.keys(oldBooks).sort(), ['books', 'covers', 'pdfs']);
	assert.equal(await mergeSnapshot(oldBooks, true), false);
	const lastChapter = `${LAST_CHAPTER_PREFIX}old-book`;
	const oldHistory = await upgradeSnapshot({ progress: [], sessions: [], rawChunks: [], daily: [], meta: [[lastChapter, { name: lastChapter, value: 2, updatedAt: 1 }]] }, 5, false);
	assert.equal(await mergeSnapshot(oldHistory, false), true);
	assert.equal(await loadLastChapter('old-book'), 2);
	await assert.rejects(upgradeSnapshot({ books: [], covers: [], pdfs: [] }, 5, true), /unknown stores: pdfs/);
});
