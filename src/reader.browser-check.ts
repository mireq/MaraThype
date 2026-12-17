import { DB_VERSION, upgrade } from './store/storage.ts';
import { loadBook } from './book/books.ts';
import { parseChapter } from './book/html.ts';
import { loadSettings, serializeSettings, SETTINGS_STORAGE_KEY } from './settings/settings.ts';

const frame = document.querySelector<HTMLIFrameElement>('iframe')!;
const result = document.querySelector<HTMLElement>('#result')!;
const assert = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };

const until = async (condition: () => unknown): Promise<void> => {
	for (let i = 0; i < 100 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 50));
};
const loaded = async (): Promise<void> => {
	await new Promise<void>((resolve) => frame.addEventListener('load', () => resolve(), { once: true }));
	await until(() => frame.contentDocument!.querySelector('#text p'));
};

/** Runs `action` on the app's progress store, opened with the app's own schema. */
const progressStore = (mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest | void): Promise<unknown> => new Promise((resolve, reject) => {
	const open = indexedDB.open('zen-type', DB_VERSION);
	open.onupgradeneeded = (event) => upgrade(open, event.oldVersion);
	open.onerror = () => reject(open.error);
	open.onsuccess = () => {
		const transaction = open.result.transaction('progress', mode);
		const request = action(transaction.objectStore('progress'));
		transaction.oncomplete = () => { open.result.close(); resolve(request?.result); };
		transaction.onerror = () => reject(transaction.error);
	};
});

async function run(): Promise<void> {
	frame.srcdoc = `<div id="shell"></div><div id="app" hidden></div><p class="session-line"></p>
		<script>delete CSS.highlights; location.hash = '#/book/pride-and-prejudice/1';</script>
		<script type="module" src="./src/main.ts"></script>`;
	await until(() => frame.contentDocument!.querySelector('#app:not([hidden]) [role="alert"]'));
	const unsupported = frame.contentDocument!;
	assert(unsupported.querySelector('#app:not([hidden]) [role="alert"]') && !unsupported.querySelector('#input'), 'Missing browser upgrade notice or typing still enabled');
	frame.removeAttribute('srcdoc');

	// The app shares this origin's storage; keep the user's progress and test from a clean state.
	const backup = Object.entries(localStorage).filter(([key]) => key.startsWith('zen-type:'));
	for (const [key] of backup) localStorage.removeItem(key);
	const records = await progressStore('readwrite', (store) => { const request = store.getAll(); store.clear(); return request; }) as unknown[];
	try {
		frame.src = './app/#/book/pride-and-prejudice/1';
		await check();
	}
	finally {
		// Unload first, so the app's last save lands before the restore.
		document.querySelectorAll('iframe')[1]?.remove();
		await new Promise((resolve) => { frame.addEventListener('load', resolve, { once: true }); frame.src = 'about:blank'; });
		for (const key of Object.keys(localStorage)) if (key.startsWith('zen-type:')) localStorage.removeItem(key);
		for (const [key, value] of backup) localStorage.setItem(key, value);
		await progressStore('readwrite', (store) => { store.clear(); for (const record of records) store.put(record); });
	}
}

async function check(): Promise<void> {
	await loaded();
	let win = frame.contentWindow! as Window & typeof globalThis;
	let doc = frame.contentDocument!;
	const input = doc.querySelector<HTMLTextAreaElement>('#input')!;
	const chapterNumber = doc.querySelector<HTMLElement>('#chapter-number')!;
	const send = (inputType: string, data: string | null = null): boolean => input.dispatchEvent(new win.InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType, data }));
	const rendered = () => new Promise(resolve => win.requestAnimationFrame(resolve));
	const ranges = (name: string): string => [...win.CSS.highlights.get(name) ?? []].map((range) => range.toString()).join('');
	await until(() => doc.querySelector('#text p'));
	assert(/^Chapter 1 of [2-9]/.test(chapterNumber.textContent!), 'Book did not load');
	assert(doc.querySelector('#text em'), 'Book formatting missing');
	const highlights = ['correct', 'errors', 'skipped'].map((name) => [name, win.CSS.highlights.get(name)] as const);
	const openingBlock = doc.querySelector('#text > :first-child')!;
	const opening = openingBlock.textContent!;
	const dedication = opening === 'PREFACE.' ? '' : opening;
	const marks = () => doc.querySelector('#overlay')!.textContent!;
	const toggle = (key: string, value: string) => doc.querySelector<HTMLButtonElement>(`[data-visibility="${key}"][value="${value}"]`)!.click();
	assert(marks() === '↵'.repeat(doc.querySelectorAll('#text > :not(hr, .chapter-title)').length), 'Expected a return after each paragraph in the opening window');
	if (dedication) {
		const reader = doc.querySelector<HTMLElement>('#reader')!;
		const gap = dedication.indexOf('acknowledgment');
		const next = doc.createRange();
		next.setStart(openingBlock.firstChild!, gap);
		next.setEnd(openingBlock.firstChild!, gap + 1);
		const aligned = () => {
			const mark = reader.querySelector<HTMLElement>('.extra');
			const bounds = reader.getBoundingClientRect();
			const rect = next.getBoundingClientRect();
			return mark?.textContent === 'X' && Math.abs(mark.offsetLeft - (rect.left - bounds.left)) < 1
				&& Math.abs(mark.offsetTop - (rect.top - bounds.top)) < 1;
		};
		const height = openingBlock.getBoundingClientRect().height;
		toggle('showSpaces', 'shown');
		toggle('showReturns', 'hidden');
		await until(() => marks().includes('·') && !marks().includes('↵'));
		assert(marks() === '·'.repeat(doc.querySelector('#text')!.textContent!.split(' ').length - 1), 'Space marks missed a space or included a break');
		assert(openingBlock.getBoundingClientRect().height === height, 'Whitespace changed wrapping');
		send('insertText', dedication.slice(0, gap) + 'Xacknowledgment');
		await rendered();
		assert(reader.querySelector('.whitespace.correct'), 'Typed spaces stayed pending');
		toggle('showSpaces', 'hidden');
		toggle('showReturns', 'shown');
		assert(aligned() && openingBlock.getBoundingClientRect().height === height, 'Extra moved the text or missed its gap');
		reader.style.width = '16em';
		await until(aligned);
		assert(openingBlock.getBoundingClientRect().height > height && aligned(), 'Extra lost its gap after wrapping');
		reader.style.removeProperty('width');
		await until(aligned);
		assert(aligned(), 'Extra lost its gap after widening');
		// A translation changes character positions without notifying ResizeObserver.
		const text = reader.querySelector<HTMLElement>('#text')!;
		const caret = reader.querySelector<HTMLElement>('#caret')!;
		await Promise.all(caret.getAnimations().filter((animation) => animation instanceof win.CSSTransition).map((animation) => animation.finished));
		const left = caret.getBoundingClientRect().left;
		text.style.translate = '10px';
		assert(!aligned(), 'Translation did not move the gap');
		await new Promise((resolve) => setTimeout(resolve, 5_300));
		assert(aligned() && Math.abs(caret.getBoundingClientRect().left - left - 10) < 1, 'Periodic layout check missed the caret or extra');
		text.style.removeProperty('translate');
		send('deleteWordBackward');
		await rendered();
		assert(!reader.querySelector('.extra'), 'Deleted extra stayed visible');
		send('insertText', dedication.slice(gap));
		await rendered();
		const openingRange = [...win.CSS.highlights.get('correct')!][0]!;
		const lastWords = dedication.split(' ').slice(-3).join(' ');
		for (let index = 0; index < 3; index++) send('deleteWordBackward');
		await rendered();
		assert(openingRange.toString() === dedication.slice(0, -lastWords.length), 'Word deletion did not shrink the committed range');
		send('insertText', lastWords);
		send('insertParagraph');
		await rendered();
		assert(reader.querySelector('.whitespace.correct')?.textContent === '↵', 'Typed return stayed pending');
	}
	send('insertText', 'PREFACE');
	await rendered();
	const heading = [...win.CSS.highlights.get('correct')!].at(-1)!;
	send('insertText', '.');
	await rendered();
	assert(heading.toString() === 'PREFACE.', 'Typing did not extend the existing range');
	assert(ranges('correct') === dedication + 'PREFACE.', 'Typing did not highlight the heading');
	send('deleteContentBackward');
	await rendered();
	assert(heading.toString() === 'PREFACE', 'Backspace replaced the heading range');
	assert(ranges('correct') === dedication + 'PREFACE', 'Backspace did not undo typing');
	send('insertText', '.');
	send('insertParagraph');
	await rendered();
	assert(doc.querySelectorAll('#text > :not(hr)').length === (dedication ? 9 : 8), 'Paragraph window did not grow');
	send('insertText', 'Xal');
	await rendered();
	const error = [...win.CSS.highlights.get('errors')!][0]!;
	send('insertText', 't');
	await rendered();
	assert(win.CSS.highlights.get('errors')!.has(error), 'Unchanged error range was replaced');
	const preface = ranges('correct');
	assert(ranges('errors').includes('W'), 'Error was not highlighted');
	for (const [name, highlight] of highlights) {
		assert(highlight && win.CSS.highlights.get(name) === highlight, `Missing or replaced highlight: ${name}`);
	}
	assert(!send('insertFromPaste', 'paste'), 'Paste was not blocked');
	win.location.hash = '#/book/pride-and-prejudice/2';
	await until(() => ranges('correct') === '');
	input.dispatchEvent(new win.CompositionEvent('compositionstart', { bubbles: true }));
	send('insertText', 'ignored');
	input.dispatchEvent(new win.CompositionEvent('compositionend', { bubbles: true, data: 'Chapter' }));
	await rendered();
	assert(ranges('correct') === 'Chapter', 'Composition was not committed once');
	win.location.hash = '#/book/1984/1';
	await until(() => doc.querySelector('#text')!.textContent!.startsWith('PART ONE'));
	assert(doc.querySelector('#text > :first-child')?.textContent === 'PART ONE' && !doc.querySelector('.chapter-title'), 'Merged body headings were repeated');
	// A later paragraph repeats the navigation label by coincidence.
	const originalFetch = win.fetch;
	win.fetch = async (url, options) => url === '../books/title-test.html' ? new Response(`<article lang="en" data-title="Example" data-author="">
<section aria-label="Notes" data-title-source="metadata">
<p>First line.</p>
<p>Notes</p>
</section>
</article>`) : originalFetch.call(win, url, options);
	win.location.hash = '#/book/title-test/1';
	await until(() => doc.querySelector('.chapter-title'));
	win.fetch = originalFetch;
	const metadata = doc.querySelector('.chapter-title');
	assert(metadata && metadata.textContent === 'Notes', 'Missing metadata heading');
	send('insertText', 'First');
	await rendered();
	assert(ranges('correct') === 'First', 'Metadata heading consumed typing input');
	win.location.hash = '#/book/alice-in-wonderland/1';
	const data = await loadBook('alice-in-wonderland', './');
	await until(() => doc.querySelector('#text')!.textContent!.startsWith(data.text.slice(0, 20)));
	assert(chapterNumber.textContent === 'Chapter 1 of 12', 'Book switch failed');
	const split = parseChapter(data.chapters[0]!.html).paragraphs.find(paragraph => paragraph.html.endsWith('<hr>'))!.end;
	assert(doc.querySelector('#text h1, #text h2'), 'Missing chapter heading');
	assert(!doc.querySelector('.chapter-title'), 'Body heading was repeated');
	const saves = new BroadcastChannel('zen-type');
	let saved = false;
	saves.onmessage = ({ data }) => { if (data.type === 'progress' && data.bookId === 'alice-in-wonderland') saved = true; };
	const beforeSplit = data.text.lastIndexOf('\n', split - 1) + 1;
	send('insertText', data.text.slice(0, beforeSplit));
	await rendered();
	const correct = win.CSS.highlights.get('correct')!;
	const previous = doc.querySelector('#text .active')!.previousElementSibling!;
	const committed = [...correct].find(range => previous.contains(range.startContainer))!;
	assert(previous.querySelector('em') && committed.toString() === previous.textContent, 'Inline formatting split a correct range');
	// Each send flushes; wait, so the reload below cannot race an older flush.
	await until(() => saved);
	saved = false;
	const kept = doc.querySelector('#text > :last-child')!;
	const firstBefore = doc.querySelector('#text > :first-child')!;
	send('insertText', data.text.slice(beforeSplit, split + 1));
	await rendered();
	assert(kept.isConnected && !firstBefore.isConnected, 'Window shift rebuilt kept paragraphs');
	assert(correct.has(committed), 'Window shift replaced a committed range');
	assert([...correct].every(range => range.startContainer.isConnected && !range.collapsed), 'Evicted paragraph left a stale range');
	assert(doc.querySelector('#text hr'), 'Section break missing after window shift');
	assert(doc.querySelectorAll('#text p').length <= 10, 'Paragraph window exceeded its limit');
	assert(ranges('correct').length > 0, 'Typing state lost after window shift');
	const typed = ranges('correct');
	await until(() => saved);
	saves.close();
	assert(saved, 'Typing progress did not finish saving');
	const reloaded = loaded();
	win.location.reload();
	await reloaded;
	win = frame.contentWindow! as Window & typeof globalThis;
	doc = frame.contentDocument!;
	await until(() => ranges('correct') === typed);
	assert(win.location.hash === '#/book/alice-in-wonderland/1', 'Reload did not reopen the book and chapter');
	assert(ranges('correct') === typed, 'Reload did not resume the chapter');
	const readerAfterReload = doc.querySelector('#reader')!;
	const caretAfterReload = doc.querySelector('#caret')!;
	const assertResume = (target: DOMRect) => {
		const area = readerAfterReload.parentElement!.getBoundingClientRect();
		const caret = caretAfterReload.getBoundingClientRect();
		assert(Math.abs(caret.left - target.left) < 1 && Math.abs(caret.top - target.top) < 1, 'Caret missed the saved offset');
		assert(Math.abs(target.top + target.height / 2 - area.top - area.height / 2) < 1, 'Saved line was not centered');
	};
	const expected = doc.createRange();
	expected.setStart(doc.querySelector('#text hr + p')!.firstChild!, 0);
	expected.setEnd(expected.startContainer, 1);
	let animated = false;
	readerAfterReload.addEventListener('transitionrun', (event) => {
		if (event.target === readerAfterReload || event.target === caretAfterReload) animated = true;
	});
	await doc.fonts.ready;
	await new Promise(win.requestAnimationFrame.bind(win));
	assertResume(expected.getBoundingClientRect());
	// A font absent from the first render must move the caret when it reflows the saved chapter.
	localStorage.setItem(SETTINGS_STORAGE_KEY, serializeSettings({ ...loadSettings(localStorage), fontFace: 'lora', fontSize: 1.75 }));
	await until(() => doc.documentElement.dataset.readerFont === 'lora');
	assert(doc.documentElement.dataset.readerFont === 'lora', 'Reader font setting did not apply');
	await doc.fonts.ready;
	await new Promise(win.requestAnimationFrame.bind(win));
	assertResume(expected.getBoundingClientRect());
	win.location.hash = '#/book/pride-and-prejudice/2';
	await until(() => ranges('correct') === 'Chapter');
	assert(ranges('correct') === 'Chapter', 'Book switch did not resume the chapter');
	const resumedHeading = [...win.CSS.highlights.get('correct')!].at(-1)!;
	expected.setStart(resumedHeading.endContainer, resumedHeading.endOffset);
	expected.setEnd(resumedHeading.endContainer, resumedHeading.endOffset + 1);
	assertResume(expected.getBoundingClientRect());
	win.location.hash = '#/book/pride-and-prejudice/1';
	await until(() => ranges('correct') === preface);
	assert(ranges('correct') === preface, 'Other chapter did not resume its own progress');
	// Book page (U6.3): the last opened chapter is current and both typed chapters show progress.
	win.location.hash = '#/book/pride-and-prejudice';
	await until(() => doc.querySelector('.chapter-list__item--current'));
	const chapterLinks = [...doc.querySelectorAll<HTMLAnchorElement>('.chapter-list__item[href]')];
	assert(doc.querySelector('.chapter-list__item--current')?.getAttribute('href') === '#/book/pride-and-prejudice/1', 'Book page did not mark the last chapter');
	assert(chapterLinks.slice(0, 2).every(link => !link.textContent!.includes('Not started')) && chapterLinks[2]!.textContent!.includes('Not started'), 'Book page progress is wrong');
	chapterLinks[0]!.click();
	await until(() => !doc.querySelector<HTMLElement>('#app')!.hidden && ranges('correct') === preface);
	assert(ranges('correct') === preface, 'Chapter link did not resume the chapter');
	assert(!animated, 'Resuming animated the reader or caret');
	const second = document.createElement('iframe');
	second.width = '900';
	second.height = '600';
	const secondLoaded = new Promise((resolve) => second.addEventListener('load', resolve, { once: true }));
	second.src = win.location.href;
	document.body.append(second);
	await secondLoaded;
	const doc3 = second.contentDocument!;
	const win3 = second.contentWindow! as Window & typeof globalThis;
	const ranges3 = (name: string): string => [...win3.CSS.highlights.get(name) ?? []].map((range) => range.toString()).join('');
	await until(() => ranges3('correct') === preface);
	assert(doc3.querySelector<HTMLTextAreaElement>('#input')!.readOnly && !doc3.querySelector<HTMLElement>('#readonly')!.hidden, 'Second tab is not read-only');
	assert(!doc.querySelector<HTMLTextAreaElement>('#input')!.readOnly, 'First tab lost the writer lock');
	doc3.querySelector<HTMLButtonElement>('#takeover')!.click();
	await until(() => doc.querySelector<HTMLTextAreaElement>('#input')!.readOnly);
	assert(doc.querySelector<HTMLTextAreaElement>('#input')!.readOnly && !doc.querySelector<HTMLElement>('#readonly')!.hidden, 'Old tab did not go read-only after takeover');
	assert(!doc3.querySelector<HTMLTextAreaElement>('#input')!.readOnly && doc3.querySelector<HTMLElement>('#readonly')!.hidden, 'Takeover did not make the second tab the writer');
	assert(ranges3('correct') === preface, 'Takeover lost the saved progress');

	// A newer schema in another tab: both app tabs must close their connection and go read-only. Aborting the upgrade keeps the real DB version.
	await new Promise<void>((resolve, reject) => {
		const open = indexedDB.open('zen-type', DB_VERSION + 1);
		open.onupgradeneeded = () => open.transaction!.abort();
		open.onsuccess = () => reject(new Error('Aborted upgrade succeeded'));
		open.onerror = () => resolve();
	});
	for (const page of [doc, doc3]) {
		assert(!page.querySelector<HTMLElement>('#outdated')!.hidden, 'Outdated notice not shown');
		assert(page.querySelector<HTMLTextAreaElement>('#input')!.readOnly && page.querySelector<HTMLElement>('#readonly')!.hidden, 'Outdated tab is not read-only');
	}
	result.textContent = 'Reader tests passed';
}

run().catch((error: unknown) => { result.textContent = `Reader tests failed: ${String(error)}`; throw error; });
