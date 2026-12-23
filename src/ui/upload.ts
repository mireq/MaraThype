import { uploadPrefix } from '../book/books.ts';
import { parseBook, type ReaderBook } from '../book/html.ts';
import { coverQuality, coverSize } from '../book/cover.ts';
import type { LintIssue, LintReport } from '../book/lint.ts';
import type { PdfSource } from '../book/pdf.ts';
import { saveStoredBook, saveStoredCover, saveStoredPdf } from '../store/storage.ts';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import typingMap from '../engine/typing-map.json';

/** Cleans an EPUB, PDF, TXT or Markdown file, shows its lint report and stores it when the user accepts; resolves the new book id, or undefined when the user cancels. */
export async function addBook(file: File, onStatus: (text: string) => void): Promise<string | undefined> {
	onStatus(`Cleaning ${file.name}…`);
	// The cleaner and its zip library load only when a user opens a file.
	const [{ cleanEpub, epubCover }, { lintBook }, { textEpub }] = await Promise.all([import('../book/cleaner.ts'), import('../book/lint.ts'), import('../book/text.ts')]);
	const [, name = file.name, extension = ''] = /^(.*?)(?:\.([^.]*))?$/.exec(file.name) ?? [];
	const markdown = /^(?:md|markdown)$/i.test(extension) || file.type === 'text/markdown';
	const plain = !markdown && (/^(?:txt|text)$/i.test(extension) || file.type === 'text/plain');
	const pdf = /^pdf$/i.test(extension) || file.type === 'application/pdf';
	let bytes: Uint8Array = new Uint8Array(await file.arrayBuffer());
	let pdfSource: PdfSource | undefined;
	if (pdf) {
		pdfSource = await readPdfFile(bytes);
		bytes = (await import('../book/pdf.ts')).pdfEpub(pdfSource, name);
	}
	else if (plain || markdown) {
		let source: string;
		try {
			source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
		}
		catch {
			throw new Error('The file is not UTF-8 text');
		}
		bytes = textEpub(source, name, markdown);
	}
	const html = cleanEpub(bytes, new DOMParser());
	const cleaned = await parseBook(html);
	if (!cleaned.text) throw new Error('No text found');
	const report = await lintBook(cleaned);
	onStatus(`Reviewing ${file.name}…`);
	if (!await review(file, cleaned, report)) {
		onStatus(`Did not add ${file.name}.`);
		return undefined;
	}
	// The same text reuses its id, so saved progress still applies after a re-upload.
	const id = `${uploadPrefix}${cleaned.textHash}`;
	const cover = await resizeCover(epubCover(bytes, new DOMParser()));
	// Cover and PDF first: a failed book save leaves only unused records, never a book that lost them.
	if (cover) await saveStoredCover(id, cover);
	if (pdfSource) await saveStoredPdf(id, { file, ...(await import('../book/pdf.ts')).pdfPageMap(cleaned.text, cleaned.textHash, pdfSource) });
	await saveStoredBook(id, { title: cleaned.title, html });
	onStatus(`Added ${cleaned.title || file.name}.`);
	return id;
}

/** Text layer of a PDF; pdf.js and its worker load only for PDF uploads. */
async function readPdfFile(bytes: Uint8Array): Promise<PdfSource> {
	const [pdfjs, { default: workerSrc }, { readPdf }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url'), import('../book/pdf.ts')]);
	pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
	const task = pdfjs.getDocument({ data: bytes });
	try {
		let document: PDFDocumentProxy;
		try {
			document = await task.promise;
		}
		catch (error) {
			throw new Error(error instanceof Error && error.name === 'PasswordException' ? 'The PDF is password protected' : 'The file is not a readable PDF');
		}
		return await readPdf(document);
	}
	finally {
		await task.destroy();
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

let reviewDialog: HTMLDialogElement | undefined;

/** Shows the lint report of a cleaned upload; resolves true when the user adds the book. */
function review(file: File, cleaned: ReaderBook, report: LintReport): Promise<boolean> {
	// Lives on the body, so it shows from any screen; the typing page and the shell hide their own parts.
	if (!reviewDialog) {
		reviewDialog = document.createElement('dialog');
		reviewDialog.id = 'review';
		reviewDialog.setAttribute('aria-labelledby', 'review-title');
		reviewDialog.innerHTML = `<h2 id="review-title"></h2><div id="review-body"></div>
<form method="dialog"><button value="cancel">Cancel</button><button value="accept">Add book</button></form>`;
		document.body.append(reviewDialog);
	}
	const dialog = reviewDialog;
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
	dialog.querySelector('#review-title')!.textContent = [cleaned.title || file.name, cleaned.author].filter(Boolean).join(' · ');
	dialog.querySelector('#review-body')!.replaceChildren(
		element('p', `${cleaned.chapters.length} chapters, ${cleaned.text.length.toLocaleString()} characters. Review the report, then add the book or cancel.`),
		...section('Errors', issues(report.errors)),
		...section('Warnings', issues(report.warnings)),
		...section('Typed with alternatives', replaced),
		...section('Chapters', report.chapters.map((chapter) => element('li', `${chapter.title} · ${chapter.chars.toLocaleString()} characters`))),
	);
	// Escape closes without a button value, which counts as cancel.
	dialog.returnValue = '';
	dialog.showModal();
	return new Promise((resolve) => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'accept'), { once: true }));
}
