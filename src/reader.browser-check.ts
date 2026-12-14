import { DB_VERSION, upgrade } from './store/storage.ts';

const frame = document.querySelector<HTMLIFrameElement>('iframe')!;
const result = document.querySelector<HTMLElement>('#result')!;
const assert = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };

const until = async (condition: () => unknown): Promise<void> => {
	for (let i = 0; i < 100 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 50));
};
const loaded = async (): Promise<void> => {
	await new Promise<void>((resolve) => frame.addEventListener('load', () => resolve(), { once: true }));
	await until(() => frame.contentDocument!.querySelector('#chapter option'));
};

/** Runs `action` on the app's progress store, opened with the app's own schema. */
const progressStore = (mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest | void): Promise<unknown> => new Promise((resolve, reject) => {
	const open = indexedDB.open('marathype', DB_VERSION);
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
	// The app shares this origin's storage; keep the user's progress and test from a clean state.
	const backup = Object.entries(localStorage).filter(([key]) => key.startsWith('marathype:'));
	for (const [key] of backup) localStorage.removeItem(key);
	const records = await progressStore('readwrite', (store) => { const request = store.getAll(); store.clear(); return request; }) as unknown[];
	try {
		frame.src = './';
		await check();
	}
	finally {
		// Unload first, so the app's last save lands before the restore.
		document.querySelectorAll('iframe')[1]?.remove();
		await new Promise((resolve) => { frame.addEventListener('load', resolve, { once: true }); frame.src = 'about:blank'; });
		for (const key of Object.keys(localStorage)) if (key.startsWith('marathype:')) localStorage.removeItem(key);
		for (const [key, value] of backup) localStorage.setItem(key, value);
		await progressStore('readwrite', (store) => { store.clear(); for (const record of records) store.put(record); });
	}
}

async function check(): Promise<void> {
	await loaded();
	let win = frame.contentWindow! as Window & typeof globalThis;
	let doc = frame.contentDocument!;
	const input = doc.querySelector<HTMLTextAreaElement>('#input')!;
	const book = doc.querySelector<HTMLSelectElement>('#book')!;
	const chapter = doc.querySelector<HTMLSelectElement>('#chapter')!;
	const send = (inputType: string, data: string | null = null): boolean => input.dispatchEvent(new win.InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType, data }));
	const ranges = (name: string): string => [...win.CSS.highlights.get(name) ?? []].map((range) => range.toString()).join('');
	await until(() => doc.querySelector('#text p'));
	assert(chapter.options.length > 1, 'Book did not load');
	assert(doc.querySelector('#text em'), 'Book formatting missing');
	send('insertText', 'PREFACE.');
	assert(ranges('correct') === 'PREFACE.', 'Typing did not highlight the heading');
	send('deleteContentBackward');
	assert(ranges('correct') === 'PREFACE', 'Backspace did not undo typing');
	send('insertText', '.');
	send('insertParagraph');
	assert(doc.querySelectorAll('#text p').length === 8, 'Paragraph window did not grow');
	send('insertText', 'Xalt');
	const preface = ranges('correct');
	assert(ranges('errors').includes('W'), 'Error was not highlighted');
	assert(!send('insertFromPaste', 'paste'), 'Paste was not blocked');
	chapter.value = '1';
	chapter.dispatchEvent(new win.Event('change'));
	await until(() => ranges('correct') === '');
	input.dispatchEvent(new win.CompositionEvent('compositionstart', { bubbles: true }));
	send('insertText', 'ignored');
	input.dispatchEvent(new win.CompositionEvent('compositionend', { bubbles: true, data: 'Chapter' }));
	assert(ranges('correct') === 'Chapter', 'Composition was not committed once');
	book.value = 'alice-in-wonderland';
	book.dispatchEvent(new win.Event('change'));
	const response = await fetch('./books/alice-in-wonderland.json');
	const data = await response.json() as { text: string; splits: number[] };
	await until(() => doc.querySelector('#text')!.textContent!.startsWith(data.text.slice(0, 20)));
	assert(chapter.options.length === 12, 'Book switch failed');
	const split = data.splits[0]!;
	send('insertText', data.text.slice(0, split + 1));
	assert(doc.querySelector('#text hr'), 'Section break missing after window shift');
	assert(doc.querySelectorAll('#text p').length <= 10, 'Paragraph window exceeded its limit');
	assert(ranges('correct').length > 0, 'Typing state lost after window shift');
	const typed = ranges('correct');
	const reloaded = loaded();
	win.location.reload();
	await reloaded;
	win = frame.contentWindow! as Window & typeof globalThis;
	doc = frame.contentDocument!;
	const book2 = doc.querySelector<HTMLSelectElement>('#book')!;
	const chapter2 = doc.querySelector<HTMLSelectElement>('#chapter')!;
	await until(() => ranges('correct') === typed);
	assert(book2.value === 'alice-in-wonderland' && chapter2.value === '0', 'Reload did not reopen the last book and chapter');
	assert(ranges('correct') === typed, 'Reload did not resume the chapter');
	book2.value = 'pride-and-prejudice';
	book2.dispatchEvent(new win.Event('change'));
	await until(() => ranges('correct') === 'Chapter');
	assert(chapter2.value === '1' && ranges('correct') === 'Chapter', 'Book switch did not resume its last chapter');
	chapter2.value = '0';
	chapter2.dispatchEvent(new win.Event('change'));
	await until(() => ranges('correct') === preface);
	assert(ranges('correct') === preface, 'Other chapter did not resume its own progress');
	const second = document.createElement('iframe');
	second.width = '900';
	second.height = '600';
	const secondLoaded = new Promise((resolve) => second.addEventListener('load', resolve, { once: true }));
	second.src = './';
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
		const open = indexedDB.open('marathype', DB_VERSION + 1);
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
