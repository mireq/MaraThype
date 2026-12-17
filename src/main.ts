import { loadBook as fetchBook, uploadPrefix } from './book/books.ts';
import { Engine, ENGINE_VERSION, OP, OP_MASK, type View } from './engine/engine.ts';
import { parseBook, parseChapter, type Paragraph, type ReaderBook } from './book/html.ts';
import { coverQuality, coverSize } from './book/cover.ts';
import type { LintIssue, LintReport } from './book/lint.ts';
import { databaseEvents, flagsFromRecord, fromRecord, listStoredBooks, loadChapterStats, loadLastChapter, loadProgress, localDay, mirrorJson, PROGRESS_CONTEXT_CHARS, PROGRESS_MIRROR_KEY, rebuildAggregates, saveFlush, saveLastChapter, saveStoredBook, saveStoredCover, SessionClock, stateFromMirror, toRecord, WriteBuffer, type ProgressRecord } from './store/storage.ts';
import { MARKER, PAUSE_REASON_BY_MARKER, type PauseMarker } from './store/rawlog.ts';
import { recordFlush, Recorder } from './store/recorder.ts';
import { CharStats, speed } from './store/stats.ts';
import typingMap from './engine/typing-map.json';
import { CapsLockHint, InputAdapter, SINK_SENTINEL, type TypedInput } from './reader/input.ts';
import { loadSettings, saveSettings, SETTINGS_STORAGE_KEY, SettingsStore, type SettingsStorage } from './settings/settings.ts';
import { mount } from 'svelte';
import App from './ui/App.svelte';
import { routeHash, type Route } from './ui/router.ts';
import './style.css';

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('Missing #app element');
// shortcut: book and chapter selects and the EPUB upload stay in the bar until the library (U6.1) and book page (U6.3) exist.
app.innerHTML = `<div class="typing"><header class="typing__bar"><a class="button button--ghost button--small" href="#/library">Library</a>
<label class="typing__field"><span class="visually-hidden">Book</span><select id="book"><option value="pride-and-prejudice">Pride and Prejudice</option><option value="alice-in-wonderland">Alice's Adventures in Wonderland</option><option value="1984">Nineteen Eighty-Four</option></select></label>
<label class="typing__field"><span class="visually-hidden">Chapter</span><select id="chapter"></select></label>
<nav class="typing__menu" aria-label="Menu"><label class="button button--ghost button--small typing__upload">Open EPUB<input class="visually-hidden" id="upload" type="file" accept=".epub,application/epub+zip"></label><a class="button button--ghost button--small" href="#/settings">Settings</a></nav></header>
<dialog id="review" aria-labelledby="review-title"><h2 id="review-title"></h2><div id="review-body"></div>
<form method="dialog"><button value="cancel">Cancel</button><button value="accept">Add book</button></form></dialog>
<main class="typing__page"><p id="readonly" hidden>This book is open for typing in another tab. <button id="takeover" type="button">Continue here</button></p><p id="outdated" hidden>Zen-type was updated in another tab. <button id="reload" type="button">Reload</button></p>
<article class="book-page"><header class="book-page__head"><span id="status" role="status">Loading book…</span></header>
<div class="book-page__body"><div id="reader" aria-label="Book text"><div id="text"></div><div id="overlay" aria-hidden="true"><span id="caret"></span></div><textarea id="input" aria-label="Type the book text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="next"></textarea></div></div>
<footer class="book-page__foot"><span id="chapter-number"></span><span class="meter" aria-hidden="true"><span class="meter__fill" id="chapter-meter"></span></span><span id="chapter-progress"></span></footer></article><p id="capslock" class="hint" role="status" hidden>Caps Lock is on.</p><p class="hint">Click the text to type. Press Enter at the end of each paragraph.</p></main></div>`;

const menuBar = document.querySelector<HTMLElement>('.typing__bar')!;
const menuEntry = menuBar.querySelector<HTMLElement>('a')!;
const bookSelect = document.querySelector<HTMLSelectElement>('#book')!;
const chapterSelect = document.querySelector<HTMLSelectElement>('#chapter')!;
const upload = document.querySelector<HTMLInputElement>('#upload')!;
const reviewDialog = document.querySelector<HTMLDialogElement>('#review')!;
const reviewTitle = document.querySelector<HTMLElement>('#review-title')!;
const reviewBody = document.querySelector<HTMLElement>('#review-body')!;
const reader = document.querySelector<HTMLElement>('#reader')!;
const writingArea = reader.parentElement!;
const text = document.querySelector<HTMLElement>('#text')!;
const overlay = document.querySelector<HTMLElement>('#overlay')!;
const extraMarks: HTMLSpanElement[] = [];
let extras: View['extras'] = [];
const caret = document.querySelector<HTMLElement>('#caret')!;
const input = document.querySelector<HTMLTextAreaElement>('#input')!;
const capsLockNote = document.querySelector<HTMLElement>('#capslock')!;
const status = document.querySelector<HTMLElement>('#status')!;
const chapterNumber = document.querySelector<HTMLElement>('#chapter-number')!;
const chapterMeter = document.querySelector<HTMLElement>('#chapter-meter')!;
const chapterProgress = document.querySelector<HTMLElement>('#chapter-progress')!;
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
let paragraphs: Paragraph[] = [];
type TextRun = { start: number; end: number; node: Text };
let nodes: TextRun[] = [];
type PaintedRange = { start: number; end: number; highlight: Highlight; range: Range };
type RenderedParagraph = { blocks: ChildNode[]; nodes: TextRun[]; ranges: PaintedRange[]; previousView?: View };
/** Paragraphs in the window, in order; `blocks` are its top-level nodes (a `<p>` and its trailing `<hr>`). */
let rendered: RenderedParagraph[] = [];
let windowStart = -1;
let windowEnd = -1;
let loadVersion = 0;
let openVersion = 0;
// Epoch milliseconds keep key times ordered across reloads.
let lastTime = 0;
// Strictly increasing, so an op's `t` names exactly one keystroke (recorder); coarse browser timers repeat values.
const now = (): number => (lastTime = Math.max(performance.timeOrigin + performance.now(), lastTime + 0.001));
const inputAdapter = new InputAdapter(now);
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
});
settings.subscribe((values) => saveSettings(settingsStorage, values));
// Fires only in other tabs; their re-save writes the same JSON, which fires no further event.
addEventListener('storage', (event) => {
	// `key` is null after `localStorage.clear()`.
	if (event.key === SETTINGS_STORAGE_KEY || event.key === null) settings.replaceAll(loadSettings(settingsStorage));
});
const capsLockHint = new CapsLockHint();
let capsLock = false;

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
let pauseWritten = false;
let resumedAt: number | undefined;

/** Call before each input; starts a session and its recorder when the input opens one. */
function touchSession(): void {
	const header = sessions.input(now(), bookId, book.textHash, engine.cursor(), ENGINE_VERSION);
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
		const [{ cleanEpub, epubCover }, { lintBook }] = await Promise.all([import('./book/cleaner.ts'), import('./book/lint.ts')]);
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
	paragraphs = parseChapter(chapter.html, chapter.start).paragraphs;
	windowStart = -1;
	windowEnd = -1;
	status.textContent = `${book.title} · ${book.author}`;
	// The chapter text starts with its own heading, so the title shows only in the foot.
	chapterNumber.textContent = `Chapter ${chapterIndex + 1} of ${book.chapters.length}`;
	render();
	input.focus({ preventScroll: true });
}

function point(pos: number): DOMRect | null {
	const item = nodes.find((node, i) => pos >= node.start && (pos <= node.end || i === nodes.length - 1));
	if (!item) return null;
	const range = document.createRange();
	range.setStart(item.node, Math.min(Math.max(pos - item.start, 0), item.node.length));
	range.collapse(true);
	return range.getBoundingClientRect();
}

function characterRect(pos: number): DOMRect | null {
	const item = nodes.find((node) => pos >= node.start && pos < node.end);
	if (!item) return null;
	const range = document.createRange();
	range.setStart(item.node, pos - item.start);
	range.setEnd(item.node, pos - item.start + 1);
	return range.getBoundingClientRect();
}

function positionExtras(bounds: DOMRect): void {
	while (extraMarks.length > extras.length) extraMarks.pop()!.remove();
	if (!extras.length || !typingShown) return;
	// A collapsed range can land on the previous line at a soft wrap.
	const gaps = extras.map(({ pos }) => characterRect(pos) ?? point(pos));
	extras.forEach(({ text }, index) => {
		let element = extraMarks[index];
		if (!element) {
			element = document.createElement('span');
			element.className = 'extra';
			extraMarks.push(element);
			overlay.append(element);
		}
		const rect = gaps[index];
		element.hidden = !rect;
		if (!rect) return;
		if (element.textContent !== text) element.textContent = text;
		element.style.left = `${rect.left - bounds.left}px`;
		element.style.top = `${rect.top - bounds.top}px`;
	});
}

function paragraphNodes(paragraph: Paragraph): RenderedParagraph {
	const template = document.createElement('template');
	template.innerHTML = paragraph.html;
	template.content.querySelector('hr')?.setAttribute('aria-label', 'Section break');
	const runs: TextRun[] = [];
	const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
	let start = paragraph.start;
	while (walker.nextNode()) {
		const node = walker.currentNode as Text;
		const end = start + node.length;
		runs.push({ start, end, node });
		start = end;
	}
	const chapter = book.chapters[chapterIndex]!;
	if (paragraph === paragraphs[0] && chapter.metadataTitle) {
		const heading = document.createElement('h2');
		heading.className = 'chapter-title';
		heading.textContent = chapter.title;
		template.content.prepend(heading);
	}
	return { blocks: [...template.content.childNodes], nodes: runs, ranges: [] };
}

function removeParagraph(paragraph: RenderedParagraph): void {
	for (const { highlight, range } of paragraph.ranges) highlight.delete(range);
	for (const block of paragraph.blocks) block.remove();
}

function readerHighlight(name: string): Highlight {
	const highlight = CSS.highlights.get(name);
	if (highlight) return highlight;
	const created = new Highlight();
	CSS.highlights.set(name, created);
	return created;
}

function updateHighlights(view: View, cursor: number): void {
	const correct = readerHighlight('correct');
	const errors = readerHighlight('errors');
	const skipped = readerHighlight('skipped');
	const stateAt = (position: number, source = view) => {
		const op = source.ops[position - source.from]! & OP_MASK;
		return op === OP.MATCH || op === OP.ALT ? correct : op === OP.SKIP ? skipped : op === OP.NONE ? null : errors;
	};
	for (const paragraph of rendered) {
		const { nodes, ranges, previousView } = paragraph;
		paragraph.previousView = view;
		const limit = Math.min(cursor, nodes.at(-1)!.end);
		let from = nodes[0]!.start;
		if (previousView) {
			// Backspace can rewind the anchor. Forward commits can change the old open alignment.
			from = Math.max(from, Math.min(previousView.anchor, view.anchor));
			while (from < limit && stateAt(from, previousView) === stateAt(from)) from++;
			if (from >= limit && (ranges.at(-1)?.end ?? 0) <= limit) continue;
		}
		let index = ranges.length;
		while (index && ranges[index - 1]!.end >= from) index--;
		// A run may straddle the first change. Keep its start and skip its unchanged prefix.
		let start = Math.min(from, ranges[index]?.start ?? from);
		while (start < limit) {
			const highlight = stateAt(start);
			let end = Math.max(start + 1, from);
			while (end < limit && stateAt(end) === highlight) end++;
			const previous = ranges[index];
			if (previous && previous.start === start && previous.highlight === highlight) {
				if (previous.end !== end) {
					const last = nodes.find(node => node.end >= end)!;
					previous.range.setEnd(last.node, end - last.start);
					previous.end = end;
				}
				index++;
			}
			else if (highlight) {
				const first = nodes.find(node => node.end > start)!;
				const last = nodes.find(node => node.end >= end)!;
				const range = document.createRange();
				range.setStart(first.node, start - first.start);
				range.setEnd(last.node, end - last.start);
				highlight.add(range);
				ranges.splice(index++, 0, { start, end, highlight, range });
			}
			while (index < ranges.length && ranges[index]!.start < end) {
				const removed = ranges.splice(index, 1)[0]!;
				removed.highlight.delete(removed.range);
			}
			start = end;
		}
		while (ranges.length > index) {
			const removed = ranges.pop()!;
			removed.highlight.delete(removed.range);
		}
	}
}

function render(animate = false): void {
	reader.classList.toggle('resuming', !animate);
	const cursor = engine.cursor();
	// shortcut: always shown; becomes a U10 setting with the other typing-page items.
	const chapter = book.chapters[chapterIndex]!;
	const progress = chapter.end > chapter.start ? (cursor - chapter.start) / (chapter.end - chapter.start) : 1;
	chapterMeter.style.setProperty('--value', String(progress));
	chapterProgress.textContent = `${Math.floor(progress * 100)}%`;
	let current = paragraphs.findIndex((paragraph) => cursor <= paragraph.end);
	if (current < 0) current = paragraphs.length - 1;
	const first = Math.max(0, current - 3);
	const last = Math.min(paragraphs.length, current + 7);
	const opening = windowStart === -1;
	if (first !== windowStart || last !== windowEnd) {
		const previousTop = opening ? undefined : point(cursor)?.top;
		if (opening) text.style.top = '';
		// No overlap (new chapter or a jump): start an empty window at `first`.
		if (first >= windowEnd || last <= windowStart) {
			rendered.forEach(removeParagraph);
			rendered = [];
			windowStart = windowEnd = first;
		}
		// Kept paragraphs stay the same DOM nodes; only the edges change.
		for (; windowStart < first; windowStart++) removeParagraph(rendered.shift()!);
		for (; windowEnd > last; windowEnd--) removeParagraph(rendered.pop()!);
		const above = paragraphs.slice(first, windowStart).map(paragraphNodes);
		const below = paragraphs.slice(windowEnd, last).map(paragraphNodes);
		text.prepend(...above.flatMap((paragraph) => paragraph.blocks));
		text.append(...below.flatMap((paragraph) => paragraph.blocks));
		rendered = [...above, ...rendered, ...below];
		windowStart = first;
		windowEnd = last;
		nodes = rendered.flatMap((paragraph) => paragraph.nodes);
		// The caret top before and after is the measured height change above it.
		const nextTop = point(cursor)?.top;
		if (previousTop !== undefined && nextTop !== undefined) {
			text.style.top = `${parseFloat(text.style.top || '0') + previousTop - nextTop}px`;
		}
	}
	// The typed paragraph always keeps layout, so caret and extra-char measurements never hit skipped content.
	rendered.forEach((paragraph, index) => paragraph.blocks.forEach((block) => (block as Element).classList?.toggle('active', index === current - windowStart)));
	const firstNode = nodes[0];
	const lastNode = nodes.at(-1);
	if (!firstNode || !lastNode) return;
	const view = engine.view(firstNode.start, lastNode.end);
	updateHighlights(view, cursor);
	extras = view.extras;
	positionOverlay(cursor);
	// Restart the blink on each move, so the caret stays visible while typing.
	for (const animation of caret.getAnimations()) if (animation instanceof CSSAnimation) animation.currentTime = 0;
}

function positionOverlay(cursor: number): void {
	const bounds = overlay.getBoundingClientRect();
	const character = characterRect(cursor);
	const rect = character ?? point(cursor);
	if (rect) {
		const left = rect.left - bounds.left;
		const top = rect.top - bounds.top;
		reader.style.transform = `translateY(${(writingArea.getBoundingClientRect().height - rect.height) / 2 - top}px)`;
		caret.style.transform = `translate(${left}px, ${top}px)`;
		caret.style.height = `${rect.height}px`;
		/** Width of the char at `pos` for block and underline carets; 0 at a node end or line break, where CSS falls back. */
		const width = character?.width ?? 0;
		if (width > 0) caret.style.setProperty('--caret-char-width', `${width}px`);
		else caret.style.removeProperty('--caret-char-width');
		input.style.transform = `translate(${left}px, ${top}px)`;
	}
	positionExtras(bounds);
}

function resetSink(): void {
	if (!inputAdapter.canReset()) return;
	input.value = SINK_SENTINEL;
	input.setSelectionRange(SINK_SENTINEL.length, SINK_SENTINEL.length);
}

function commit(events: TypedInput[]): void {
	if (events.length) {
		touchSession();
		for (const event of events) {
			if ('cmd' in event) {
				if (event.cmd === 'deleteWord') engine.deleteWord(event.t, event.physical);
				else engine.backspace(event.t, event.physical);
			}
			else {
				capsLockNote.hidden = !capsLockHint.observe(event.char, book.text[engine.cursor()], capsLock);
				engine.key(event.char, event.t, event.physical);
			}
		}
		buffer.add(engine.drain());
		render(true);
	}
	resetSink();
}
input.addEventListener('keydown', (event) => {
	// Escape opens the reader menu; the focus move blurs the sink, which pauses. During composition Escape cancels the IME instead.
	if (event.key === 'Escape' && !event.isComposing) {
		event.preventDefault();
		menuEntry.focus();
		return;
	}
	// Tab leaves the sink by default; recording it would pair code Tab with the first char typed after return.
	if (event.key === 'Tab') return;
	capsLock = event.getModifierState('CapsLock');
	if (!capsLock) capsLockNote.hidden = true;
	const altGraph = event.getModifierState('AltGraph');
	if (inputAdapter.keyDown({ code: event.code, key: event.key, repeat: event.repeat, shiftKey: event.shiftKey, altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altGraph })) event.preventDefault();
});
input.addEventListener('beforeinput', (event) => {
	const { prevent, events } = inputAdapter.beforeInput(event);
	if (prevent) event.preventDefault();
	commit(events);
});
input.addEventListener('compositionstart', () => inputAdapter.compositionStart());
input.addEventListener('compositionend', (event) => commit(inputAdapter.compositionEnd(event.data)));
resetSink();
writingArea.addEventListener('click', () => input.focus());
input.addEventListener('focus', () => {
	reader.classList.add('focused');
	if (pauseWritten) resumedAt = now();
});
input.addEventListener('blur', () => {
	reader.classList.remove('focused');
	pause(MARKER.PAUSE_BLUR);
});
// Any plain key on the bare page returns to typing; keys on controls and shortcuts keep their own meaning.
document.addEventListener('keydown', (event) => {
	if (!typingShown || event.target !== document.body || event.ctrlKey || event.metaKey || event.altKey || event.key === 'Tab' || event.key === 'Escape') return;
	input.focus();
});
// Escape in the menu goes back to typing, so the key toggles between text and menu.
menuBar.addEventListener('keydown', (event) => { if (event.key === 'Escape') input.focus(); });
bookSelect.addEventListener('change', () => { void loadBook(); });
// While another book loads, the list may belong to it; skip until it has opened.
chapterSelect.addEventListener('change', () => { if (bookId === bookSelect.value) void openChapter(book, bookId, chapterSelect.selectedIndex); });
let layoutPending = false;
function refreshLayout(): void {
	if (layoutPending || !typingShown || !engine) return;
	layoutPending = true;
	requestAnimationFrame(() => {
		layoutPending = false;
		if (typingShown) positionOverlay(engine.cursor());
	});
}

window.addEventListener('resize', refreshLayout);
const layoutObserver = new ResizeObserver(refreshLayout);
layoutObserver.observe(text);
layoutObserver.observe(writingArea);
// Font settings move the text; the caret and error marks follow it.
settings.subscribe(refreshLayout);
// A web font can rewrap earlier paragraphs after the first caret measurement.
document.fonts.addEventListener('loadingdone', refreshLayout);
const LAYOUT_CHECK_INTERVAL_MS = 5_000;
setInterval(refreshLayout, LAYOUT_CHECK_INTERVAL_MS);
/** Focus loss pauses the session; the next input resumes it. */
function pause(reason: PauseMarker): void {
	sessions.pause();
	// The marker sits after the keys before the pause, so stats and replay exclude the next latency.
	if (typedSincePause) {
		buffer.add({ ops: [], keys: [{ t: now(), key: reason, pos: engine.cursor(), verdict: OP.NONE }] });
		pauseWritten = true;
	}
	typedSincePause = false;
	resumedAt = undefined;
	save();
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
function showRoute(route: Route): void {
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
			render();
			input.focus({ preventScroll: true });
		}
	}
	else void loadBook(route.chapter);
}
mount(App, { target: document.querySelector('#shell')!, props: { onroute: showRoute } });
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
