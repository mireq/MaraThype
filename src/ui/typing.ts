import { loadBook as fetchBook, uploadPrefix } from '../book/books.ts';
import { Engine, ENGINE_VERSION, OP } from '../engine/engine.ts';
import { parseBook, type ReaderBook } from '../book/html.ts';
import { coverQuality, coverSize } from '../book/cover.ts';
import type { LintIssue, LintReport } from '../book/lint.ts';
import { databaseEvents, flagsFromRecord, fromRecord, listStoredBooks, loadChapterStats, loadLastChapter, loadProgress, localDay, mirrorJson, PROGRESS_CONTEXT_CHARS, PROGRESS_MIRROR_KEY, rebuildAggregates, saveFlush, saveLastChapter, saveStoredBook, saveStoredCover, SessionClock, stateFromMirror, toRecord, WriteBuffer, type ProgressRecord } from '../store/storage.ts';
import { MARKER, PAUSE_REASON_BY_MARKER, type PauseMarker } from '../store/rawlog.ts';
import { recordFlush, Recorder } from '../store/recorder.ts';
import { CharStats, speed } from '../store/stats.ts';
import typingMap from '../engine/typing-map.json';
import { InputAdapter } from '../reader/input.ts';
import { createReader } from '../reader/reader.ts';
import { sessionSummary } from './session.ts';
import { KeySound } from '../reader/sound.ts';
import { loadSettings, saveSettings, SETTINGS, SETTINGS_STORAGE_KEY, SettingsStore, type SettingsStorage } from '../settings/settings.ts';
import { routeHash, type Route } from './router.ts';
// Inlined, not an image, so the logo follows the theme colors.
import logo from '../../presentation/assets/logo.svg?raw';

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('Missing #app element');
// shortcut: book and chapter selects and the EPUB upload sit in the settings panel until the library (U6.1) and book page (U6.3) exist.
app.innerHTML = `<div class="typing"><header class="typing__bar"><a class="brand typing__brand" href="#/" aria-label="Zen-type home"><span class="brand__logo" aria-hidden="true">${logo}</span></a>
<nav class="typing__menu" aria-label="Menu"><a class="app-bar__link" href="#/library">Books</a><a class="app-bar__link" id="chapters-link" href="#/library">Chapters</a>
<button class="app-bar__link typing__settings-toggle" id="settings-toggle" type="button" aria-expanded="false" aria-controls="settings"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>Settings</button>
<a class="app-bar__link" href="../?home">Intro</a></nav></header>
<aside class="settings-panel" id="settings" aria-labelledby="settings-title" hidden><header class="settings-panel__head"><h2 class="settings-panel__title" id="settings-title">Settings</h2><button class="button button--ghost button--small" id="settings-close" type="button" aria-label="Close settings">✕</button></header>
<section class="settings-group"><h3 class="settings-group__title">Text</h3>
<div class="field"><span class="field__label" id="font-size-label">Text size</span><div class="field__control"><span class="segmented" role="group" aria-labelledby="font-size-label"><button class="segmented__option" type="button" data-setting="fontSize" data-step="-0.125" aria-label="Smaller text">A−</button><button class="segmented__option" type="button" data-setting="fontSize" data-step="0.125" aria-label="Larger text">A+</button></span></div></div>
<div class="field"><span class="field__label" id="line-width-label">Line width</span><div class="field__control"><span class="segmented" role="group" aria-labelledby="line-width-label"><button class="segmented__option" type="button" data-setting="lineWidth" data-step="-4">Narrower</button><button class="segmented__option" type="button" data-setting="lineWidth" data-step="4">Wider</button></span></div></div></section>
<section class="settings-group"><h3 class="settings-group__title">Book</h3>
<div class="field field--stacked"><label class="field__label" for="book">Book</label><div class="field__control"><select id="book"><option value="pride-and-prejudice">Pride and Prejudice</option><option value="alice-in-wonderland">Alice's Adventures in Wonderland</option><option value="1984">Nineteen Eighty-Four</option></select></div></div>
<div class="field field--stacked"><label class="field__label" for="chapter">Chapter</label><div class="field__control"><select id="chapter"></select></div></div>
<div class="field"><span class="field__label">Your own book</span><div class="field__control"><label class="button button--quiet button--small typing__upload">Open EPUB<input class="visually-hidden" id="upload" type="file" accept=".epub,application/epub+zip"></label></div></div></section></aside>
<dialog id="review" aria-labelledby="review-title"><h2 id="review-title"></h2><div id="review-body"></div>
<form method="dialog"><button value="cancel">Cancel</button><button value="accept">Add book</button></form></dialog>
<main class="typing__page"><p id="readonly" hidden>This book is open for typing in another tab. <button id="takeover" type="button">Continue here</button></p><p id="outdated" hidden>Zen-type was updated in another tab. <button id="reload" type="button">Reload</button></p>
<article class="book-page"><header class="book-page__head"><span id="status" role="status">Loading book…</span></header>
<div class="book-page__body"><div id="reader" aria-label="Book text"><div id="text"></div><div id="overlay" aria-hidden="true"><span id="caret"></span></div><textarea id="input" aria-label="Type the book text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="next"></textarea></div></div>
<footer class="book-page__foot"><span id="chapter-number"></span><span class="meter" aria-hidden="true"><span class="meter__fill" id="chapter-meter"></span></span><span id="chapter-progress"></span></footer></article><p id="capslock" class="hint" role="status" hidden>Caps Lock is on.</p><p class="hint">Click the text to type. Press Enter at the end of each paragraph.</p></main></div>`;

const menuBar = document.querySelector<HTMLElement>('.typing__bar')!;
const menuEntry = menuBar.querySelector<HTMLElement>('.typing__menu a')!;
const chaptersLink = document.querySelector<HTMLAnchorElement>('#chapters-link')!;
const settingsPanel = document.querySelector<HTMLElement>('#settings')!;
const settingsToggle = document.querySelector<HTMLButtonElement>('#settings-toggle')!;
const bookSelect = document.querySelector<HTMLSelectElement>('#book')!;
const chapterSelect = document.querySelector<HTMLSelectElement>('#chapter')!;
const upload = document.querySelector<HTMLInputElement>('#upload')!;
const reviewDialog = document.querySelector<HTMLDialogElement>('#review')!;
const reviewTitle = document.querySelector<HTMLElement>('#review-title')!;
const reviewBody = document.querySelector<HTMLElement>('#review-body')!;
const status = document.querySelector<HTMLElement>('#status')!;
const sessionLine = document.querySelector<HTMLElement>('.session-line')!;
const chapterNumber = document.querySelector<HTMLElement>('#chapter-number')!;
const readonlyNotice = document.querySelector<HTMLElement>('#readonly')!;
const takeover = document.querySelector<HTMLButtonElement>('#takeover')!;
const outdatedNotice = document.querySelector<HTMLElement>('#outdated')!;
// Hoisted functions do not see the null check on `app`; this copy keeps its narrowed type.
const typingPage = app;
let typingShown = false;
let outdated = false;
let book: ReaderBook;
let bookId = '';
let chapterIndex = 0;
let engine: Engine;
let loadVersion = 0;
let openVersion = 0;
// Epoch milliseconds keep key times ordered across reloads.
let lastTime = 0;
// Strictly increasing, so an op's `t` names exactly one keystroke (recorder); coarse browser timers repeat values.
const now = (): number => (lastTime = Math.max(performance.timeOrigin + performance.now(), lastTime + 0.001));
const inputAdapter = new InputAdapter(now);
const keySound = new KeySound();
// Reading `localStorage` throws when the browser blocks site storage; settings then live for this page load only.
let settingsStorage: SettingsStorage = { getItem: () => null, setItem: () => {} };
try {
	settingsStorage = localStorage;
}
catch (error) {
	console.error(error);
}
const settings = new SettingsStore(document.documentElement, loadSettings(settingsStorage));
settings.subscribe((values) => {
	inputAdapter.allowRepeat = values.allowRepeat;
	inputAdapter.allowWordDelete = values.allowWordDelete;
	keySound.enabled = values.keySound;
});
settings.subscribe((values) => saveSettings(settingsStorage, values));
// A-/A+ and line width buttons (U5.8): `set` clamps to the registry range; a button at its limit is disabled.
const stepButtons = [...settingsPanel.querySelectorAll<HTMLButtonElement>('button[data-step]')];
const stepKey = (button: HTMLButtonElement) => button.dataset.setting as 'fontSize' | 'lineWidth';
for (const button of stepButtons) {
	button.addEventListener('click', () => settings.set(stepKey(button), settings.values[stepKey(button)] + Number(button.dataset.step)));
}
settings.subscribe((values) => {
	for (const button of stepButtons) {
		const definition = SETTINGS[stepKey(button)];
		button.disabled = Number(button.dataset.step) < 0 ? values[stepKey(button)] <= definition.min : values[stepKey(button)] >= definition.max;
	}
});
// Fires only in other tabs; their re-save writes the same JSON, which fires no further event.
addEventListener('storage', (event) => {
	// `key` is null after `localStorage.clear()`.
	if (event.key === SETTINGS_STORAGE_KEY || event.key === null) settings.replaceAll(loadSettings(settingsStorage));
});

const sessions = new SessionClock();
let recorder: Recorder | undefined;
const charStats = new CharStats();
// Input always starts a session first, so a non-empty batch has a session and a recorder.
const buffer = new WriteBuffer(
	(batch) => {
		const session = sessions.current!;
		const flushed = recordFlush(batch, recorder!, charStats, session);
		const state = engine.state();
		const offset = engine.cursor();
		const position = { offset, context: book.text.slice(offset, offset + PROGRESS_CONTEXT_CHARS), updatedAt: now(), sessionId: session.sessionId };
		const record = toRecord(bookId, chapterIndex, book.textHash, state, charStats.flags(state.start, state.end), position);
		// Synchronous, so it survives a page close that cuts the IndexedDB write short.
		try {
			// A pause alone must not supersede saved typing if unload cuts its transaction short.
			if (batch.ops.length || batch.keys.some(event => !PAUSE_REASON_BY_MARKER.has(event.key))) {
				localStorage.setItem(PROGRESS_MIRROR_KEY, mirrorJson(record));
			}
		}
		catch (error) {
			console.error(error);
		}
		return saveFlush(record, flushed.session, flushed.chunk, flushed.stats, localDay(now()))
			.then(() => {
				// The clock adds active time to `session` meanwhile, so take only the flush counts.
				const { errorsByType, matchedChars, latencyHistogram, series } = flushed.session;
				Object.assign(session, { errorsByType, matchedChars, latencyHistogram, series });
				void labelChapters();
				tabs.postMessage({ type: 'progress', bookId: record.bookId, chapter: record.chapter } satisfies TabMessage);
			});
	},
	(error) => { status.textContent = `Could not save progress: ${String(error)}`; },
);
const save = (): void => buffer.flush();
const reader = createReader({ inputAdapter, menuEntry, isShown: () => typingShown, touchSession, onBatch: batch => buffer.add(batch), onCorrectKey: () => keySound.play() });
const { input } = reader;
// Font settings move the text; the caret and error marks follow it.
settings.subscribe(reader.refreshLayout);

/** Messages on the `zen-type` channel (S2.8); a flush saves progress and stats together, so `progress` covers both. */
type TabMessage = { type: 'progress'; bookId: string; chapter: number } | { type: 'stats-updated' };
const tabs = new BroadcastChannel('zen-type');
tabs.addEventListener('message', (event: MessageEvent<TabMessage>) => {
	const message = event.data;
	if (!engine || (message.type === 'progress' && message.bookId !== bookId)) return;
	void labelChapters();
	// A read-only tab follows the writer; a writer never reopens, which would drop its unsaved keys.
	if (message.type === 'progress' && input.readOnly && message.chapter === chapterIndex) void openChapter(book, bookId, chapterIndex);
});

// Pause markers (S1.4): one pause per typing stretch, so blur and hidden together give one; focus regained after it is written as a resume before the next input.
let typedSincePause = false;
let sessionStartKeys: number | undefined;
let pauseWritten = false;
let resumedAt: number | undefined;

/** Call before each input; starts a session and its recorder when the input opens one. */
function touchSession(): void {
	const header = sessions.input(now(), bookId, book.textHash, engine.cursor(), ENGINE_VERSION);
	if (header || sessionStartKeys === undefined) {
		const { keys, open } = engine.state();
		sessionStartKeys = keys.code.length + open.code.length;
	}
	if (!typedSincePause) sessionLine.textContent = '';
	if (header) recorder = new Recorder(header);
	// A new session starts at its first key; a resume before it would shift its replayed key times.
	else if (resumedAt !== undefined) buffer.add({ ops: [], keys: [{ t: resumedAt, key: MARKER.RESUME, pos: engine.cursor(), verdict: OP.NONE }] });
	typedSincePause = true;
	pauseWritten = false;
	resumedAt = undefined;
}

/** Only the tab holding the writer lock types and saves; other tabs are read-only. */
function setWriter(value: boolean): void {
	// A tab that lost the lock saves its pending progress once before going read-only.
	if (!value) save();
	// An outdated tab runs the old schema and stays read-only until reloaded.
	input.readOnly = !value || outdated;
	readonlyNotice.hidden = value || outdated;
}

/** Requests the writer lock and holds it until the page closes or another tab steals it; resolves whether this tab got it. */
function claimWriter(steal: boolean): Promise<boolean> {
	return new Promise((resolve) => {
		navigator.locks.request('zen-type-writer', steal ? { steal } : { ifAvailable: true }, (lock) => {
			resolve(lock !== null);
			return lock && new Promise(() => {});
		}).catch(() => {
			// The held request rejects with AbortError when another tab steals the lock.
			setWriter(false);
		});
	});
}

/** Opens the selected book at `chapter`, or at its last opened chapter. */
async function loadBook(chapter?: number): Promise<void> {
	const version = ++loadVersion;
	status.textContent = 'Loading book…';
	try {
		const id = bookSelect.value;
		const loaded = await fetchBook(id);
		const lastChapter = await loadLastChapter(id);
		if (version !== loadVersion) return;
		chaptersLink.href = routeHash({ screen: 'book', bookId: id });
		chapterSelect.replaceChildren(...loaded.chapters.map((chapter, index) => new Option(chapter.title, String(index))));
		// Books opened before S2.5 kept the last chapter in localStorage.
		chapterSelect.value = String(chapter ?? lastChapter ?? localStorage.getItem(`zen-type:chapter:${id}`) ?? 0);
		if (chapterSelect.selectedIndex < 0) chapterSelect.selectedIndex = 0;
		await openChapter(loaded, id, chapterSelect.selectedIndex);
		void labelChapters();
	}
	catch (error) {
		if (version === loadVersion) status.textContent = `Could not load book: ${String(error)}`;
	}
}

/** Adds speed, accuracy and the last typed day to each typed chapter in the chapter list (S3.12). */
async function labelChapters(): Promise<void> {
	const labeledId = bookId;
	const labeledBook = book;
	let records;
	try {
		records = await loadChapterStats(labeledId);
	}
	catch (error) {
		// The list keeps plain titles.
		console.error(error);
		return;
	}
	// A book switch in progress has already refilled the list.
	if (labeledId !== bookId || labeledId !== bookSelect.value) return;
	for (const record of records) {
		const option = chapterSelect.options[record.chapter];
		const title = labeledBook.chapters[record.chapter]?.title;
		if (!option || title === undefined || !record.attempts) continue;
		const accuracy = Math.round(100 * (1 - record.errors / record.attempts));
		option.text = `${title} · ${Math.round(speed([record]).wpm)} WPM · ${accuracy}% · ${record.lastTypedDay}`;
	}
}

async function uploadBook(file: File): Promise<void> {
	const version = ++loadVersion;
	status.textContent = `Cleaning ${file.name}…`;
	try {
		// The cleaner and its zip library load only when a user opens a file.
		const [{ cleanEpub, epubCover }, { lintBook }] = await Promise.all([import('../book/cleaner.ts'), import('../book/lint.ts')]);
		const bytes = new Uint8Array(await file.arrayBuffer());
		const html = cleanEpub(bytes, new DOMParser());
		const cleaned = await parseBook(html);
		if (!cleaned.text) throw new Error('No text found');
		const report = await lintBook(cleaned);
		if (version !== loadVersion) return;
		status.textContent = `Reviewing ${file.name}…`;
		if (!await review(file, cleaned, report)) {
			if (version === loadVersion) status.textContent = `Did not add ${file.name}.`;
			return;
		}
		// The same text reuses its id, so saved progress still applies after a re-upload.
		const id = `${uploadPrefix}${cleaned.textHash}`;
		const cover = await resizeCover(epubCover(bytes, new DOMParser()));
		// Cover first: a failed book save leaves only an unused cover, never a book that lost its cover.
		if (cover) await saveStoredCover(id, cover);
		await saveStoredBook(id, { title: cleaned.title, html });
		if (version !== loadVersion) return;
		if (!bookSelect.querySelector(`option[value="${id}"]`)) bookSelect.add(new Option(cleaned.title || file.name, id));
		bookSelect.value = id;
		await loadBook();
	}
	catch (error) {
		if (version === loadVersion) status.textContent = `Could not open ${file.name}: ${error instanceof Error ? error.message : String(error)}`;
	}
}

/** JPEG of the EPUB cover within `coverSize`, never enlarged; undefined without a cover the browser can decode. */
async function resizeCover(cover: { type: string; bytes: Uint8Array } | undefined): Promise<Blob | undefined> {
	if (!cover) return undefined;
	let bitmap: ImageBitmap;
	try {
		bitmap = await createImageBitmap(new Blob([cover.bytes as Uint8Array<ArrayBuffer>], { type: cover.type }));
	}
	catch {
		// SVG or a broken image: the library falls back to a generated cover.
		return undefined;
	}
	const scale = Math.min(1, coverSize.width / bitmap.width, coverSize.height / bitmap.height);
	const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
	const context = canvas.getContext('2d')!;
	// JPEG has no alpha; transparent areas become white.
	context.fillStyle = '#fff';
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.imageSmoothingQuality = 'high';
	context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	return canvas.convertToBlob({ type: 'image/jpeg', quality: coverQuality / 100 });
}

/** Shows the lint report of a cleaned upload; resolves true when the user adds the book. */
function review(file: File, cleaned: ReaderBook, report: LintReport): Promise<boolean> {
	// Book text is untrusted, so the report is built with textContent only.
	const element = (tag: string, text: string, ...children: Node[]): HTMLElement => {
		const node = document.createElement(tag);
		node.textContent = text;
		node.append(...children);
		return node;
	};
	const section = (title: string, items: HTMLElement[]): HTMLElement[] => (items.length ? [element('h3', `${title} (${items.length})`), element('ul', '', ...items)] : []);
	const issues = (list: LintIssue[]): HTMLElement[] => list.map((issue) => element('li', `${issue.rule} ×${issue.count}`,
		element('ul', '', ...issue.contexts.map((context) => element('li', context.replace(/\n/g, ' ¶ '))))));
	const alternatives: Record<string, string[]> = typingMap;
	const replaced = report.histogram.filter(([char]) => Object.hasOwn(alternatives, char))
		.map(([char, count]) => element('li', `${char} ×${count} typed as ${alternatives[char]!.join(' or ')}`));
	reviewTitle.textContent = [cleaned.title || file.name, cleaned.author].filter(Boolean).join(' · ');
	reviewBody.replaceChildren(
		element('p', `${cleaned.chapters.length} chapters, ${cleaned.text.length.toLocaleString()} characters. Review the report, then add the book or cancel.`),
		...section('Errors', issues(report.errors)),
		...section('Warnings', issues(report.warnings)),
		...section('Typed with alternatives', replaced),
		...section('Chapters', report.chapters.map((chapter) => element('li', `${chapter.title} · ${chapter.chars.toLocaleString()} characters`))),
	);
	// Escape closes without a button value, which counts as cancel.
	reviewDialog.returnValue = '';
	reviewDialog.showModal();
	return new Promise((resolve) => reviewDialog.addEventListener('close', () => resolve(reviewDialog.returnValue === 'accept'), { once: true }));
}

async function openChapter(next: ReaderBook, nextId: string, index: number): Promise<void> {
	const version = ++openVersion;
	const chapter = next.chapters[index]!;
	let record: ProgressRecord | undefined;
	try {
		record = await loadProgress(nextId, index);
	}
	catch (error) {
		// Opening fresh here would overwrite the saved progress on the next save.
		if (version === openVersion) status.textContent = `Could not load progress: ${String(error)}`;
		return;
	}
	if (version !== openVersion) return;
	save();
	// A marker after a book change would land in the old book's session at an offset of the new book.
	typedSincePause = false;
	sessionStartKeys = undefined;
	sessionLine.textContent = '';
	pauseWritten = false;
	book = next;
	bookId = nextId;
	chapterIndex = index;
	localStorage.setItem('zen-type:book', bookId);
	// replaceState fires no hashchange, so the shell does not route again.
	if (typingShown) {
		const hash = routeHash({ screen: 'typing', bookId, chapter: chapterIndex });
		history.replaceState(null, '', hash);
		// The landing page reads this to send a returning typist back here.
		localStorage.setItem('zen-type:resume', hash);
	}
	// Only the writer tab stores; losing this only reopens another chapter, so a failed write is just logged.
	if (!input.readOnly) saveLastChapter(bookId, chapterIndex).catch(console.error);
	let mirror = null;
	try {
		mirror = localStorage.getItem(PROGRESS_MIRROR_KEY);
	}
	catch (error) {
		console.error(error);
	}
	const state = stateFromMirror(mirror, record, bookId, chapterIndex, book.textHash, chapter.start, chapter.end) ?? fromRecord(record, book.textHash, chapter.start, chapter.end);
	try {
		engine = new Engine(book.text, { chapter: [chapter.start, chapter.end], alternatives: typingMap, ...(state && { state }) });
	}
	catch {
		// Saved state the engine rejects starts the chapter fresh; the next save replaces it.
		engine = new Engine(book.text, { chapter: [chapter.start, chapter.end], alternatives: typingMap });
	}
	// A fresh engine emits no retype, so flags saved with a rejected state do no harm.
	charStats.restoreFlags(chapter.start, flagsFromRecord(record, chapter.start, chapter.end));
	status.textContent = `${book.title} · ${book.author}`;
	// The chapter text starts with its own heading, so the title shows only in the foot.
	chapterNumber.textContent = `Chapter ${chapterIndex + 1} of ${book.chapters.length}`;
	reader.openChapter(chapter, engine, book.chapters);
	input.focus({ preventScroll: true });
}

input.addEventListener('focus', () => {
	sessionLine.textContent = '';
	if (pauseWritten) resumedAt = now();
});
input.addEventListener('blur', () => {
	pause(MARKER.PAUSE_BLUR);
});
// Escape in the menu goes back to typing, so the key toggles between text and menu.
menuBar.addEventListener('keydown', (event) => { if (event.key === 'Escape') input.focus(); });
// The panel is not modal: the book stays visible and takes each change live (U6.6).
function showSettings(shown: boolean): void {
	settingsPanel.hidden = !shown;
	settingsToggle.setAttribute('aria-expanded', String(shown));
}
settingsToggle.addEventListener('click', () => showSettings(settingsToggle.getAttribute('aria-expanded') !== 'true'));
document.querySelector<HTMLButtonElement>('#settings-close')!.addEventListener('click', () => {
	showSettings(false);
	input.focus();
});
settingsPanel.addEventListener('keydown', (event) => {
	if (event.key !== 'Escape') return;
	showSettings(false);
	input.focus();
});
bookSelect.addEventListener('change', () => { void loadBook(); });
// While another book loads, the list may belong to it; skip until it has opened.
chapterSelect.addEventListener('change', () => { if (bookId === bookSelect.value) void openChapter(book, bookId, chapterSelect.selectedIndex); });

/** Focus loss pauses the session; the next input resumes it. */
function pause(reason: PauseMarker): void {
	sessions.pause();
	const startKeys = typedSincePause ? sessionStartKeys : undefined;
	// The marker sits after the keys before the pause, so stats and replay exclude the next latency.
	if (typedSincePause) {
		buffer.add({ ops: [], keys: [{ t: now(), key: reason, pos: engine.cursor(), verdict: OP.NONE }] });
		pauseWritten = true;
	}
	typedSincePause = false;
	resumedAt = undefined;
	save();
	if (startKeys !== undefined) sessionLine.textContent = sessionSummary(engine.state(), startKeys, chapterIndex);
}
document.addEventListener('visibilitychange', () => {
	if (document.visibilityState === 'hidden') pause(MARKER.PAUSE_HIDDEN);
});
window.addEventListener('pagehide', save);
// Switching to another window saves first, so a takeover there finds current progress.
window.addEventListener('blur', () => pause(MARKER.PAUSE_BLUR));
takeover.addEventListener('click', async () => {
	if (!await claimWriter(true)) return;
	setWriter(true);
	// shortcut: the old writer's last unsaved second may land after this reload and be lost; confirm the handoff over BroadcastChannel in S2.8.
	if (engine) await openChapter(book, bookId, chapterIndex);
});
databaseEvents.addEventListener('versionchange', () => {
	outdated = true;
	// Saves pending progress before storage closes the connection.
	setWriter(false);
	outdatedNotice.hidden = false;
});
databaseEvents.addEventListener('blocked', () => {
	status.textContent = 'Close other Zen-type tabs to finish the update.';
});
document.querySelector<HTMLButtonElement>('#reload')!.addEventListener('click', () => location.reload());
upload.addEventListener('change', () => {
	const file = upload.files?.[0];
	upload.value = '';
	if (file) void uploadBook(file);
});
try {
	for (const stored of await listStoredBooks()) bookSelect.add(new Option(stored.title, stored.id));
}
catch (error) {
	// Prebuilt books still work without storage.
	console.error(error);
}
if (CSS.highlights) {
	// Web Locks exist only in secure contexts; without them every tab writes, as before.
	setWriter(!('locks' in navigator) || await claimWriter(false));
}
else {
	typingPage.innerHTML = `<main class="wrap"><div class="empty-state" role="alert">
	<h1 class="empty-state__title">Update your browser to type</h1>
	<p class="empty-state__text">This browser can’t highlight typed text. Update it or open Zen-type in a recent version of Chrome, Firefox, Safari or Edge.</p>
	<a class="button" href="#/">Back to home</a></div></main>`;
}
export function showRoute(route: Route): void {
	if (!typingShown || route.screen === 'typing') sessionLine.textContent = '';
	typingShown = route.screen === 'typing' && !!CSS.highlights;
	// Blur pauses the session before the typing page hides.
	if (!typingShown) input.blur();
	typingPage.hidden = route.screen !== 'typing';
	if (route.screen !== 'typing' || !typingShown) return;
	bookSelect.value = route.bookId;
	// An unknown book opens the first one.
	if (bookSelect.selectedIndex < 0) bookSelect.selectedIndex = 0;
	if (engine && bookId === bookSelect.value && chapterSelect.options[route.chapter]) {
		if (route.chapter !== chapterIndex) void openChapter(book, bookId, route.chapter);
		else {
			reader.render();
			input.focus({ preventScroll: true });
		}
	}
	else void loadBook(route.chapter);
}

// Rebuild from raw (S3.10), run from the browser console after an aggregator fix: `await zenTypeRebuildStats()`.
// shortcut: console only; add a button once the statistics screen (U12) exists.
Object.assign(globalThis, {
	zenTypeRebuildStats: async () => {
		if (input.readOnly) throw new Error('Only the writer tab may rebuild statistics');
		save();
		const result = await rebuildAggregates(fetchBook);
		tabs.postMessage({ type: 'stats-updated' } satisfies TabMessage);
		void labelChapters();
		return result;
	},
});
