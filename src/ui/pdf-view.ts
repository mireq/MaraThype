import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { boxScale } from '../book/pdf.ts';
import type { StoredPdf } from '../store/storage.ts';

/** pdf.js with its worker; loads only for PDF uploads and PDF books (U18.4). */
export async function pdfjs(): Promise<typeof import('pdfjs-dist')> {
	const [library, { default: workerSrc }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
	library.GlobalWorkerOptions.workerSrc = workerSrc;
	return library;
}

export interface PdfView {
	/** Shows the page of the char at `offset` with its paragraph and caret; the work runs in the next frame, off the keystroke (U18.5). */
	follow(offset: number): void;
	close(): void;
}

/** Last index whose value is at most `value` in an ascending array, or -1. */
function lastAtMost(values: Uint32Array, value: number): number {
	let low = 0;
	let high = values.length - 1;
	let found = -1;
	while (low <= high) {
		const middle = (low + high) >> 1;
		if (values[middle]! <= value) {
			found = middle;
			low = middle + 1;
		}
		else high = middle - 1;
	}
	return found;
}

const PANE_SIZE_KEY = 'zen-type:pdf-pane';
/** Pane height as a share of the viewport height. */
const defaultPaneSize = 0.45;
const maxPaneSize = 0.8;
/** Dragged below this share, the pane collapses to the handle. */
const collapseBelow = 0.08;
/** Arrow keys change the share by this step. */
const keyStep = 0.05;

/** Lets `handle` resize `pane` by drag or arrow keys, down to a full collapse; the size persists on this device. */
function resizable(pane: HTMLElement, handle: HTMLElement): () => void {
	const stored = localStorage.getItem(PANE_SIZE_KEY);
	let size = stored === null || !Number.isFinite(Number(stored)) ? defaultPaneSize : Math.min(maxPaneSize, Math.max(0, Number(stored)));
	let frame = 0;
	const apply = () => {
		frame = 0;
		pane.style.height = `${(size * 100).toFixed(2)}dvh`;
		handle.setAttribute('aria-valuenow', String(Math.round(size * 100)));
		handle.setAttribute('aria-valuetext', size ? `${Math.round(size * 100)}% of the screen` : 'Collapsed');
	};
	const set = (next: number, save: boolean) => {
		size = next < collapseBelow ? 0 : Math.min(maxPaneSize, next);
		frame ||= requestAnimationFrame(apply);
		if (save) localStorage.setItem(PANE_SIZE_KEY, String(size));
	};
	apply();
	handle.hidden = false;
	const pointerDown = (event: PointerEvent) => {
		// The typing area keeps focus, so a resize never pauses the session.
		event.preventDefault();
		handle.setPointerCapture(event.pointerId);
		const top = pane.getBoundingClientRect().top;
		const move = (moveEvent: PointerEvent) => set((moveEvent.clientY - top) / innerHeight, false);
		const end = () => {
			handle.removeEventListener('pointermove', move);
			localStorage.setItem(PANE_SIZE_KEY, String(size));
		};
		handle.addEventListener('pointermove', move);
		handle.addEventListener('pointerup', end, { once: true });
		handle.addEventListener('pointercancel', end, { once: true });
	};
	const keyDown = (event: KeyboardEvent) => {
		const next = { ArrowUp: size - keyStep, ArrowDown: Math.max(size, collapseBelow) + keyStep, Home: 0, End: maxPaneSize }[event.key];
		if (next === undefined) return;
		event.preventDefault();
		set(next, true);
	};
	handle.addEventListener('pointerdown', pointerDown);
	handle.addEventListener('keydown', keyDown);
	return () => {
		cancelAnimationFrame(frame);
		handle.removeEventListener('pointerdown', pointerDown);
		handle.removeEventListener('keydown', keyDown);
		handle.hidden = true;
	};
}

/** Top pane of a PDF book (U18.1): the page with the caret's paragraph highlighted and the caret marked (U18.2). */
export async function openPdfView(pane: HTMLElement, handle: HTMLElement, pdf: StoredPdf, text: string): Promise<PdfView> {
	const library = await pdfjs();
	const document: PDFDocumentProxy = await library.getDocument({ data: new Uint8Array(await pdf.file.arrayBuffer()) }).promise;
	const sheet = pane.ownerDocument.createElement('div');
	sheet.className = 'pdf-view__page';
	let canvas = pane.ownerDocument.createElement('canvas');
	const marks = pane.ownerDocument.createElement('div');
	marks.className = 'pdf-view__marks';
	const caret = pane.ownerDocument.createElement('span');
	caret.className = 'pdf-view__caret';
	sheet.append(canvas, marks);
	pane.replaceChildren(sheet);
	pane.hidden = false;
	const stopResizing = resizable(pane, handle);
	let shownPage = -1;
	let renderedWidth = 0;
	let rendering: RenderTask | undefined;
	let pendingOffset: number | undefined;
	let frame = 0;
	let paragraphKey = '';
	let closed = false;

	const percent = (value: number) => `${(value / boxScale * 100).toFixed(3)}%`;
	const place = (element: HTMLElement, left: number, top: number, right: number, bottom: number) => {
		element.style.left = percent(left);
		element.style.top = percent(top);
		element.style.width = percent(right - left);
		element.style.height = percent(bottom - top);
	};

	async function render(page: number): Promise<void> {
		const width = pane.clientWidth;
		if (!width || (page === shownPage && width === renderedWidth)) return;
		rendering?.cancel();
		shownPage = page;
		renderedWidth = width;
		const proxy = await document.getPage(page + 1);
		if (closed || page !== shownPage) return;
		const base = proxy.getViewport({ scale: 1 });
		// The canvas holds device pixels, so the page stays sharp on high-density screens.
		const viewport = proxy.getViewport({ scale: width / base.width * devicePixelRatio });
		sheet.style.aspectRatio = `${base.width} / ${base.height}`;
		const next = pane.ownerDocument.createElement('canvas');
		next.width = Math.round(viewport.width);
		next.height = Math.round(viewport.height);
		const task = proxy.render({ canvas: next, viewport });
		rendering = task;
		try {
			await task.promise;
		}
		catch {
			// A newer page or width cancelled this render.
			return;
		}
		if (closed || rendering !== task) return;
		// The old page stays until the new one is drawn, so turning a page never flashes blank.
		canvas.replaceWith(next);
		canvas = next;
		// The page height is known only now, so the paragraph scrolls into view again.
		paragraphKey = '';
		frame ||= requestAnimationFrame(update);
	}

	function update(): void {
		frame = 0;
		const offset = pendingOffset;
		if (offset === undefined || closed || !pdf.lineStarts.length) return;
		const line = Math.max(0, lastAtMost(pdf.lineStarts, offset));
		const page = pdf.linePages[line]!;
		void render(page);
		const start = text.lastIndexOf('\n', offset - 1) + 1;
		const newline = text.indexOf('\n', offset);
		const end = newline < 0 ? text.length : newline;
		const key = `${page}:${start}`;
		if (key !== paragraphKey) {
			paragraphKey = key;
			// One box per printed line of the paragraph on this page, from its first to its last glyph.
			const boxes: HTMLElement[] = [];
			for (let index = Math.max(0, lastAtMost(pdf.lineStarts, start)); index < pdf.lineStarts.length && pdf.lineStarts[index]! < end; index++) {
				if (pdf.linePages[index] !== page) continue;
				const from = Math.max(start, pdf.lineStarts[index]!);
				const to = Math.min(end, pdf.lineStarts[index + 1] ?? text.length);
				// Along the line: x for horizontal lines, y for rotated ones, where a glyph may end above its start.
				let low = boxScale;
				let high = 0;
				for (let i = from; i < to; i++) {
					if (!pdf.charBoxes[2 * i + 1]) continue;
					low = Math.min(low, pdf.charBoxes[2 * i]!, pdf.charBoxes[2 * i + 1]!);
					high = Math.max(high, pdf.charBoxes[2 * i]!, pdf.charBoxes[2 * i + 1]!);
				}
				if (high <= low) continue;
				const box = pane.ownerDocument.createElement('span');
				box.className = 'pdf-view__paragraph';
				if (pdf.lineVertical?.[index]) place(box, pdf.lineBoxes[2 * index]!, low, pdf.lineBoxes[2 * index + 1]!, high);
				else place(box, low, pdf.lineBoxes[2 * index]!, high, pdf.lineBoxes[2 * index + 1]!);
				boxes.push(box);
			}
			marks.replaceChildren(...boxes, caret);
			// Keep the paragraph in view: the pane shows part of the page when the page is taller than the pane.
			const first = boxes[0];
			if (first) {
				const top = first.offsetTop;
				if (top < pane.scrollTop || top > pane.scrollTop + pane.clientHeight * 0.6) pane.scrollTop = top - pane.clientHeight * 0.25;
			}
		}
		// The caret sits before the char to type; a char without a glyph uses the end of the previous glyph on the line.
		let along: number | undefined;
		if (pdf.charBoxes[2 * offset + 1]) along = pdf.charBoxes[2 * offset];
		else {
			for (let i = offset - 1; i >= pdf.lineStarts[line]! && along === undefined; i--) if (pdf.charBoxes[2 * i + 1]) along = pdf.charBoxes[2 * i + 1];
		}
		const vertical = !!pdf.lineVertical?.[line];
		caret.hidden = along === undefined;
		caret.classList.toggle('pdf-view__caret--across', vertical);
		if (along !== undefined) {
			if (vertical) place(caret, pdf.lineBoxes[2 * line]!, along, pdf.lineBoxes[2 * line + 1]!, along);
			else place(caret, along, pdf.lineBoxes[2 * line]!, along, pdf.lineBoxes[2 * line + 1]!);
			// Rotated or tall paragraphs can leave the caret outside the pane even when the paragraph start shows.
			const top = caret.offsetTop;
			if (top < pane.scrollTop || top > pane.scrollTop + pane.clientHeight) pane.scrollTop = top - pane.clientHeight * 0.4;
		}
	}

	const resize = new ResizeObserver(() => {
		if (shownPage >= 0) void render(shownPage).catch(console.error);
		// A taller or shorter pane may hide the paragraph, so it scrolls into view again.
		paragraphKey = '';
		frame ||= requestAnimationFrame(update);
	});
	resize.observe(pane);
	return {
		follow(offset) {
			pendingOffset = offset;
			frame ||= requestAnimationFrame(update);
		},
		close() {
			closed = true;
			cancelAnimationFrame(frame);
			resize.disconnect();
			stopResizing();
			rendering?.cancel();
			void document.loadingTask.destroy();
			pane.hidden = true;
			pane.replaceChildren();
		},
	};
}
