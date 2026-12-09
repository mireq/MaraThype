const frame = document.querySelector<HTMLIFrameElement>('iframe')!;
const result = document.querySelector<HTMLElement>('#result')!;
const assert = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };

async function run(): Promise<void> {
	await new Promise<void>((resolve) => frame.addEventListener('load', () => resolve(), { once: true }));
	const win = frame.contentWindow! as Window & typeof globalThis;
	const doc = frame.contentDocument!;
	for (let i = 0; i < 100 && !doc.querySelector('#chapter option'); i++) await new Promise((resolve) => setTimeout(resolve, 50));
	const input = doc.querySelector<HTMLTextAreaElement>('#input')!;
	const book = doc.querySelector<HTMLSelectElement>('#book')!;
	const chapter = doc.querySelector<HTMLSelectElement>('#chapter')!;
	const send = (inputType: string, data: string | null = null): boolean => input.dispatchEvent(new win.InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType, data }));
	const ranges = (name: string): string => [...win.CSS.highlights.get(name)!].map((range) => range.toString()).join('');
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
	assert(ranges('errors').includes('W'), 'Error was not highlighted');
	assert(!send('insertFromPaste', 'paste'), 'Paste was not blocked');
	chapter.value = '1';
	chapter.dispatchEvent(new win.Event('change'));
	input.dispatchEvent(new win.CompositionEvent('compositionstart', { bubbles: true }));
	send('insertText', 'ignored');
	input.dispatchEvent(new win.CompositionEvent('compositionend', { bubbles: true, data: 'Chapter' }));
	assert(ranges('correct') === 'Chapter', 'Composition was not committed once');
	book.value = 'alice-in-wonderland';
	book.dispatchEvent(new win.Event('change'));
	for (let i = 0; i < 100 && chapter.options.length !== 12; i++) await new Promise((resolve) => setTimeout(resolve, 50));
	assert(chapter.options.length === 12, 'Book switch failed');
	const response = await fetch('./books/alice-in-wonderland.json');
	const data = await response.json() as { text: string; splits: number[] };
	const split = data.splits[0]!;
	send('insertText', data.text.slice(0, split + 1));
	assert(doc.querySelector('#text hr'), 'Section break missing after window shift');
	assert(doc.querySelectorAll('#text p').length <= 10, 'Paragraph window exceeded its limit');
	assert(ranges('correct').length > 0, 'Typing state lost after window shift');
	result.textContent = 'Reader tests passed';
}

run().catch((error: unknown) => { result.textContent = `Reader tests failed: ${String(error)}`; throw error; });
