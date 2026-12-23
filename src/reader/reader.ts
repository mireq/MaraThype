import { parseChapter, type Paragraph, type ReaderBook } from '../book/html.ts';
import { OP, OP_MASK, type Engine, type View } from '../engine/engine.ts';
import { SETTINGS } from '../settings/settings.ts';
import { CapsLockHint, SINK_SENTINEL, type InputAdapter, type TypedInput } from './input.ts';
import { trackPerformance } from './performance.ts';
import { WordSpeed, type WordPraise } from './wordSpeed.ts';

type Chapter = ReaderBook['chapters'][number];
const FRAGMENT_CONTEXT = Math.max(...SETTINGS.fragmentLines.choices.map(Number)) - 1;
const PAGINATION_FRAME_MS = 12;
type TextRun = { start: number; end: number; node: Text };
type PaintedRange = { start: number; end: number; highlight: Highlight; range: Range };
type RenderedParagraph = { blocks: ChildNode[]; nodes: TextRun[]; ranges: PaintedRange[]; previousView?: View };

interface ReaderOptions {
	inputAdapter: InputAdapter;
	menuEntry: HTMLElement;
	isShown: () => boolean;
	/** Reader mode (U11): clicks and keys on the page do not start typing. */
	isReading: () => boolean;
	touchSession: () => void;
	onBatch: (batch: ReturnType<Engine['drain']>) => void;
	onCorrectKey: () => void;
	onPaginationChange?: () => void;
	onPageChange?: () => void;
	/** Saved ops of chapter `index` for the browsed pages, or undefined when the chapter has no valid progress. */
	loadOps?: (index: number) => Promise<Uint8Array | undefined>;
}

export function sentenceAt(text: string, offset: number): string {
	const start = text.lastIndexOf('\n', offset - 1) + 1;
	const newline = text.indexOf('\n', offset);
	const paragraph = text.slice(start, newline === -1 ? text.length : newline);
	const segments = new Intl.Segmenter(document.documentElement.lang || undefined, { granularity: 'sentence' }).segment(paragraph);
	return (segments.containing(Math.min(offset - start, paragraph.length - 1))?.segment ?? '').trim();
}

export function announce(message: string): void {
	const announcer = document.querySelector<HTMLElement>('#announcer')!;
	announcer.textContent = '';
	// A repeated message must change the region twice, or screen readers skip it.
	requestAnimationFrame(() => announcer.textContent = message);
}

export function createReader({ inputAdapter, menuEntry, isShown, isReading, touchSession, onBatch, onCorrectKey, onPaginationChange, onPageChange, loadOps }: ReaderOptions) {
	const reader = document.querySelector<HTMLElement>('#reader')!;
	const writingArea = reader.parentElement!;
	const text = document.querySelector<HTMLElement>('#text')!;
	const overlay = document.querySelector<HTMLElement>('#overlay')!;
	const extraMarks: HTMLSpanElement[] = [];
	const mistypedMarks: HTMLSpanElement[] = [];
	const whitespace = document.createElement('span');
	overlay.prepend(whitespace);
	const marks: { position: number; element: HTMLSpanElement }[] = [];
	const wordSpeed = new WordSpeed();
	/** Praise labels of this chapter; they stay once shown (U15.4). `placed` is false until checked for overlap. */
	const praiseLabels: { pos: number; end: number; element: HTMLSpanElement; placed: boolean }[] = [];
	let measureWhitespace = true;
	let currentView: View;
	/** Start of the word before the one being typed; the recent error display hides errors before it (U13.8). */
	let recentErrorsStart = 0;
	const caret = document.querySelector<HTMLElement>('#caret')!;
	const ghost = document.createElement('span');
	ghost.id = 'ghost';
	ghost.hidden = true;
	caret.after(ghost);
	const input = document.querySelector<HTMLTextAreaElement>('#input')!;
	const timings = import.meta.env.DEV && new URLSearchParams(location.search).has('perf') ? trackPerformance(input) : undefined;
	const capsLockNote = document.querySelector<HTMLElement>('#capslock')!;
	const chapterMeter = document.querySelector<HTMLElement>('#chapter-meter')!;
	const chapterProgress = document.querySelector<HTMLElement>('#chapter-progress')!;
	const capsLockHint = new CapsLockHint();
	let capsLock = false;
	let engine: Engine;
	let chapter: Chapter;
	let chapters: readonly Chapter[];
	let chapterParagraphs: Paragraph[];
	let paragraphs: Paragraph[] = [];
	let nodes: TextRun[] = [];
	/** Paragraphs in the window, in order; `blocks` are its top-level nodes (a `<p>` and its trailing `<hr>`). */
	let rendered: RenderedParagraph[] = [];
	let windowStart = -1;
	let windowEnd = -1;
	let writingMode: string | undefined;
	let pages: ReturnType<typeof measurePages> | undefined;
	let preview: { chapter: Chapter; offset: number } | undefined;
	let pageStarts: number[] = [];
	let previewRanges: { highlight: Highlight; range: Range }[] = [];
	// Bumped on each paint and close, so a slow ops load never paints a closed or replaced preview.
	let previewPaint = 0;

	function openChapter(next: Chapter, nextEngine: Engine, bookChapters: readonly Chapter[] = [next]): void {
		closePreview();
		chapter = next;
		chapters = bookChapters;
		pageStarts = [];
		pages = undefined;
		engine = nextEngine;
		wordSpeed.restart();
		praiseLabels.splice(0).forEach(label => label.element.remove());
		chapterParagraphs = parseChapter(chapter.html, chapter.start).paragraphs;
		windowStart = -1;
		windowEnd = -1;
		render();
		onPaginationChange?.();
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

	function positionGhost(offset?: number): void {
		const rect = offset === undefined || offset >= chapter.end ? null : characterRect(offset);
		ghost.hidden = !rect;
		if (!rect) return;
		const bounds = overlay.getBoundingClientRect();
		ghost.style.transform = `translate(${rect.left - bounds.left}px, ${rect.top - bounds.top}px)`;
		ghost.style.height = `${rect.height}px`;
	}

	/** Extra keys sit in the gap before `pos`; mistyped keys center over the wrong character (U13.6). */
	function positionMarks(items: View['extras'], elements: HTMLSpanElement[], className: 'extra' | 'mistyped', bounds: DOMRect): void {
		while (elements.length > items.length) elements.pop()!.remove();
		if (!items.length || !isShown()) return;
		// A collapsed range can land on the previous line at a soft wrap.
		const gaps = items.map(({ pos }) => characterRect(pos) ?? point(pos));
		items.forEach(({ pos, text }, index) => {
			let element = elements[index];
			if (!element) {
				element = document.createElement('span');
				element.className = className;
				elements.push(element);
				overlay.append(element);
			}
			element.classList.toggle('old', pos < recentErrorsStart);
			const rect = gaps[index];
			element.hidden = !rect;
			if (!rect) return;
			const shown = className === 'mistyped' ? (text === ' ' ? '·' : text === '\n' ? '↵' : text) : text;
			if (element.textContent !== shown) element.textContent = shown;
			element.style.left = `${rect.left - bounds.left + (className === 'mistyped' ? rect.width / 2 : 0)}px`;
			element.style.top = `${rect.top - bounds.top}px`;
		});
	}

	function addPraise({ pos, end, wpm, stars }: WordPraise): void {
		const element = document.createElement('span');
		element.className = `praise praise--${stars}`;
		const starMarks = document.createElement('span');
		starMarks.className = 'praise__stars';
		starMarks.textContent = '★'.repeat(stars);
		element.append(`${Math.round(wpm)}`, starMarks);
		overlay.append(element);
		praiseLabels.push({ pos, end, element, placed: false });
	}

	/** Range over rendered text `start` to `end`; null when part of it is outside the rendered window. */
	function textRange(start: number, end: number): Range | null {
		const first = nodes.find(node => start >= node.start && start < node.end);
		const last = nodes.find(node => end > node.start && end <= node.end);
		if (!first || !last) return null;
		const range = document.createRange();
		range.setStart(first.node, start - first.start);
		range.setEnd(last.node, end - last.start);
		return range;
	}

	/** Labels sit centered above the word and tint it; a new label that would overlap a shown one is dropped (U15.5). */
	function positionPraise(bounds: DOMRect): void {
		const highlight = readerHighlight('praised');
		// Above `correct`, which also colors typed text.
		highlight.priority = 1;
		highlight.clear();
		if (!praiseLabels.length || !isShown()) return;
		if (document.documentElement.dataset.wordPraise === 'last') {
			const cursor = engine.cursor();
			for (let i = praiseLabels.length - 1; i >= 0; i--) {
				const { end, element } = praiseLabels[i]!;
				if (cursor > end && !/\S/.test(engine.text.slice(end + 1, cursor))) continue;
				praiseLabels.splice(i, 1);
				element.classList.add('praise--fading');
				void Promise.allSettled(element.getAnimations().map(animation => animation.finished)).then(() => element.remove());
			}
		}
		const words = praiseLabels.map(({ pos, end }) => textRange(pos, end));
		praiseLabels.forEach(({ element }, index) => {
			const word = words[index];
			// A word split by a line break: the label stays over its first part.
			const rect = word?.getClientRects()[0];
			element.hidden = !rect;
			if (!word || !rect) return;
			highlight.add(word);
			element.style.left = `${rect.left + rect.width / 2 - bounds.left}px`;
			element.style.top = `${rect.top - bounds.top}px`;
		});
		const shown = praiseLabels.filter(label => label.placed && !label.element.hidden).map(label => label.element.getBoundingClientRect());
		for (const label of praiseLabels.filter(label => !label.placed)) {
			const rect = label.element.getBoundingClientRect();
			const overlaps = shown.some(other => rect.left < other.right && other.left < rect.right && rect.top < other.bottom && other.top < rect.bottom);
			if (label.element.hidden || overlaps) {
				label.element.remove();
				praiseLabels.splice(praiseLabels.indexOf(label), 1);
				continue;
			}
			label.placed = true;
			shown.push(rect);
		}
	}

	function paragraphNodes(paragraph: Paragraph, source: Chapter = chapter): RenderedParagraph {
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
		if (paragraph.start === source.start && source.metadataTitle) {
			const heading = document.createElement('h2');
			heading.className = 'chapter-title';
			heading.textContent = source.title;
			template.content.prepend(heading);
		}
		return { blocks: [...template.content.childNodes], nodes: runs, ranges: [] };
	}

	function columnIndex(left: number, width: number): number {
		return Math.round((left - width / 2) / (2 * width));
	}

	function measurePages(source: Chapter, width: number, height: number) {
		const columns = document.createElement('div');
		columns.className = 'reader-pages';
		columns.style.height = `${height}px`;
		const blocks = source === chapter ? chapterParagraphs : parseChapter(source.html, source.start).paragraphs;
		const content = blocks.map(block => paragraphNodes(block, source));
		for (const paragraph of content) columns.append(...paragraph.blocks);
		writingArea.append(columns);
		try {
			const origin = columns.getBoundingClientRect().left;
			const range = document.createRange();
			const starts = [source.start];
			const positions = [0];
			let column = 0;
			for (const { nodes } of content) {
				for (const { start, node } of nodes) {
					const columnAt = (offset: number) => {
						range.setStart(node, offset);
						range.setEnd(node, offset + 1);
						const left = range.getBoundingClientRect().left - origin;
						return columnIndex(left, width);
					};
					const lastColumn = columnAt(node.length - 1);
					let first = 0;
					while (column < lastColumn) {
						let last = node.length - 1;
						while (first < last) {
							const middle = Math.floor((first + last) / 2);
							if (columnAt(middle) <= column) first = middle + 1;
							else last = middle;
						}
						// A title or section break can occupy a column without a typable character.
						column = columnAt(first);
						if (start + first > source.start) {
							starts.push(start + first);
							positions.push(column);
						}
					}
				}
			}
			return { source, width, height, starts, positions, columns, content };
		} finally {
			columns.remove();
		}
	}

	function layout(source: Chapter) {
		const { width, height } = writingArea.getBoundingClientRect();
		if (!width || !height) return null;
		if (pages?.source !== source || pages.width !== width || pages.height !== height) pages = measurePages(source, width, height);
		return pages;
	}

	function pagination(offset = preview?.offset ?? engine.cursor()) {
		const measured = layout(preview?.chapter ?? chapter);
		if (!measured) return null;
		const { starts } = measured;
		return { starts, index: starts.findLastIndex(start => start <= offset) };
	}

	function closePreview(): void {
		if (!preview) return;
		preview = undefined;
		previewPaint++;
		for (const { highlight, range } of previewRanges) highlight.delete(range);
		previewRanges = [];
		writingArea.querySelector('.preview')?.remove();
	}

	/** Marks typed text and errors on browsed pages, from the engine for the open chapter and from saved progress for others. */
	async function paintPreview(source: Chapter, content: RenderedParagraph[]): Promise<void> {
		const paint = ++previewPaint;
		const ops = source === chapter ? engine.view(source.start, source.end).ops : await loadOps?.(chapters.indexOf(source));
		if (!ops || paint !== previewPaint) return;
		const highlights = { correct: readerHighlight('correct'), errors: readerHighlight('errors'), skipped: readerHighlight('skipped') };
		const stateAt = (position: number) => opState(ops[position - source.start]!);
		for (const { nodes: runs } of content) {
			for (const { start, end, node } of runs) {
				for (let from = start, to = start; from < end; from = to) {
					const state = stateAt(from);
					for (to = from + 1; to < end && stateAt(to) === state;) to++;
					if (!state) continue;
					const range = document.createRange();
					range.setStart(node, from - start);
					range.setEnd(node, to - start);
					highlights[state].add(range);
					previewRanges.push({ highlight: highlights[state], range });
				}
			}
		}
	}

	function browse(source: Chapter, offset = source.start): void {
		const measured = layout(source);
		if (!measured) return;
		const { starts, columns, positions, width, content } = measured;
		const index = starts.findLastIndex(start => start <= offset);
		if (columns.parentElement !== writingArea) {
			closePreview();
			columns.classList.add('preview');
			writingArea.append(columns);
			paintPreview(source, content).catch(console.error);
		}
		preview = { chapter: source, offset };
		columns.scrollLeft = positions[index]! * 2 * width;
		onPageChange?.();
	}

	function turnPage(direction: number): void {
		const current = pagination();
		if (!current) return;
		const source = preview?.chapter ?? chapter;
		const offset = current.starts[current.index + direction];
		if (offset !== undefined) return browse(source, offset);
		const adjacent = chapters[chapters.indexOf(source) + direction];
		if (adjacent) browse(adjacent, direction < 0 ? adjacent.end : adjacent.start);
	}

	async function bookPagination(active: () => boolean) {
		const starts = pageStarts;
		let deadline = performance.now() + PAGINATION_FRAME_MS;
		for (const source of chapters) {
			if (source.start <= (starts.at(-1) ?? -1)) continue;
			if (performance.now() >= deadline) {
				await new Promise(requestAnimationFrame);
				if (!active() || starts !== pageStarts) return;
				deadline = performance.now() + PAGINATION_FRAME_MS;
			}
			const { width, height } = writingArea.getBoundingClientRect();
			if (!width || !height) return;
			const measured = pages?.source === source ? pages : measurePages(source, width, height);
			starts.push(...measured.starts);
		}
		return starts.length;
	}

	function currentPage(): number {
		const offset = preview?.offset ?? engine.cursor();
		return pageStarts.findLastIndex(start => start <= offset) + 1;
	}

	/** Start of the first paragraph that begins on the browsed page, else of the paragraph the page continues. */
	function pageParagraphStart(): number | undefined {
		const current = pagination();
		if (!preview || !current || !pages) return;
		const pageStart = current.starts[current.index]!;
		const pageEnd = current.starts[current.index + 1] ?? preview.chapter.end;
		const starts = pages.content.flatMap(({ nodes }) => nodes.length ? [nodes[0]!.start] : []);
		return starts.find(start => start >= pageStart && start < pageEnd) ?? starts.findLast(start => start <= pageStart);
	}

	function goToPage(number: number): void {
		const offset = pageStarts[number - 1];
		if (offset !== undefined) browse(chapters.findLast(source => source.start <= offset)!, offset);
	}

	function goToPercent(percent: number): void {
		const offset = Math.floor(chapters.at(-1)!.end * percent / 100);
		const source = chapters.findLast(item => item.start <= offset) ?? chapters[0]!;
		browse(source, Math.max(source.start, offset));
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

	function characterState(view: View, position: number) {
		return opState(view.ops[position - view.from]!);
	}

	function opState(value: number) {
		const op = value & OP_MASK;
		return op === OP.MATCH || op === OP.ALT ? 'correct' : op === OP.SKIP ? 'skipped' : op === OP.NONE ? null : 'errors';
	}

	function updateHighlights(view: View, cursor: number): void {
		const highlights = { correct: readerHighlight('correct'), errors: readerHighlight('errors'), skipped: readerHighlight('skipped') };
		const stateAt = (position: number, source = view) => {
			const state = characterState(source, position);
			return state && highlights[state];
		};
		for (const paragraph of rendered) {
			const { nodes, ranges, previousView } = paragraph;
			if (nodes[0]!.start < chapter.start || nodes[0]!.start >= chapter.end) continue;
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

	/** Highlights the word after the one at `cursor`, so the eye can read ahead (U13.7). */
	function updateNextWord(cursor: number): void {
		const highlight = readerHighlight('next-word');
		highlight.clear();
		const limit = Math.min(chapter.end, nodes.at(-1)?.end ?? 0);
		// A position between paragraphs has no text node and reads as a space.
		const isWord = (position: number) => {
			const node = position < limit && nodes.find(item => position >= item.start && position < item.end);
			return !!node && /\S/.test(node.node.data[position - node.start]!);
		};
		let start = cursor;
		while (isWord(start)) start++;
		while (start < limit && !isWord(start)) start++;
		let end = start;
		while (isWord(end)) end++;
		if (end === start) return;
		const first = nodes.find(node => node.end > start)!;
		const last = nodes.find(node => node.end >= end)!;
		const range = document.createRange();
		range.setStart(first.node, start - first.start);
		range.setEnd(last.node, end - last.start);
		highlight.add(range);
	}

	/** Marks errors in the current and previous word, for the error display that hides older ones (U13.8). */
	function updateRecentErrors(cursor: number): void {
		const isWord = (position: number) => /\S/.test(engine.text[position]!);
		let start = cursor;
		while (start > chapter.start && isWord(start - 1)) start--;
		while (start > chapter.start && !isWord(start - 1)) start--;
		while (start > chapter.start && isWord(start - 1)) start--;
		recentErrorsStart = start;
		const highlight = readerHighlight('recent-errors');
		// Paints over the plain `errors` highlight wherever both apply.
		highlight.priority = 1;
		highlight.clear();
		for (const node of nodes) {
			const end = Math.min(node.end, cursor);
			for (let position = Math.max(node.start, start); position < end; position++) {
				if (characterState(currentView, position) !== 'errors') continue;
				let runEnd = position + 1;
				while (runEnd < end && characterState(currentView, runEnd) === 'errors') runEnd++;
				const range = document.createRange();
				range.setStart(node.node, position - node.start);
				range.setEnd(node.node, runEnd - node.start);
				highlight.add(range);
				position = runEnd;
			}
		}
	}

	function fragmentParagraphs(): Paragraph[] {
		const index = chapters.indexOf(chapter);
		const before: Paragraph[] = [];
		const after: Paragraph[] = [];
		// At either end of the book a five-line fragment can need four lines on one side.
		for (let i = index - 1; i >= 0 && before.length < FRAGMENT_CONTEXT; i--) {
			const previous = chapters[i]!;
			before.unshift(...parseChapter(previous.html, previous.start).paragraphs.slice(-FRAGMENT_CONTEXT));
		}
		for (let i = index + 1; i < chapters.length && after.length < FRAGMENT_CONTEXT; i++) {
			const next = chapters[i]!;
			after.push(...parseChapter(next.html, next.start).paragraphs.slice(0, FRAGMENT_CONTEXT));
		}
		return [...before, ...chapterParagraphs, ...after];
	}

	function render(animate = false): void {
		reader.classList.toggle('resuming', !animate);
		const cursor = engine.cursor();
		// shortcut: always shown; becomes a U10 setting with the other typing-page items.
		const progress = chapter.end > chapter.start ? (cursor - chapter.start) / (chapter.end - chapter.start) : 1;
		chapterMeter.style.setProperty('--value', String(progress));
		const percent = `${Math.floor(progress * 100)}%`;
		// Any DOM write under `.typing` invalidates its `:has()` rules, so skip unchanged writes.
		if (chapterProgress.textContent !== percent) chapterProgress.textContent = percent;
		const mode = document.documentElement.dataset.writingMode;
		if (windowStart === -1 || mode !== writingMode) {
			writingMode = mode;
			paragraphs = mode === 'fragment' ? fragmentParagraphs() : chapterParagraphs;
			windowStart = windowEnd = -1;
		}
		let current = paragraphs.findIndex((paragraph) => cursor <= paragraph.end);
		if (current < 0) current = paragraphs.length - 1;
		const paged = writingMode === 'pages';
		const fragment = writingMode === 'fragment';
		// Earlier paragraphs determine the column breaks, even when they are off screen.
		const first = paged ? 0 : Math.max(0, current - (fragment ? FRAGMENT_CONTEXT : 3));
		const last = paged ? paragraphs.length : Math.min(paragraphs.length, current + 7);
		if (paged || fragment) text.style.top = '';
		const opening = windowStart === -1;
		if (first !== windowStart || last !== windowEnd) {
			const previousTop = opening || paged || fragment ? undefined : point(cursor)?.top;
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
			const above = paragraphs.slice(first, windowStart).map(block => paragraphNodes(block));
			const below = paragraphs.slice(windowEnd, last).map(block => paragraphNodes(block));
			text.prepend(...above.flatMap((paragraph) => paragraph.blocks));
			text.append(...below.flatMap((paragraph) => paragraph.blocks));
			rendered = [...above, ...rendered, ...below];
			windowStart = first;
			windowEnd = last;
			nodes = rendered.flatMap((paragraph) => paragraph.nodes);
			measureWhitespace = true;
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
		currentView = engine.view(firstNode.start, lastNode.end);
		updateHighlights(currentView, cursor);
		updateNextWord(cursor);
		updateRecentErrors(cursor);
		positionOverlay(cursor);
		onPageChange?.();
		// Restart the blink on each move, so the caret stays visible while typing.
		for (const animation of caret.getAnimations()) if (animation instanceof CSSAnimation) animation.currentTime = 0;
	}

	function positionFragment(caretRect: DOMRect, bounds: DOMRect): void {
		const lines: { top: number; bottom: number }[] = [];
		const range = document.createRange();
		// Inline formatting can split a single visual line into several text runs.
		for (const { node } of nodes) {
			range.selectNodeContents(node);
			for (const rect of range.getClientRects()) {
				const last = lines.at(-1);
				if (last && rect.top + rect.height / 2 < last.bottom) {
					last.top = Math.min(last.top, rect.top);
					last.bottom = Math.max(last.bottom, rect.bottom);
				} else lines.push({ top: rect.top, bottom: rect.bottom });
			}
		}
		if (!lines.length) return;
		const count = Number(document.documentElement.dataset.fragmentLines ?? SETTINGS.fragmentLines.default);
		const current = lines.findIndex(line => line.bottom > caretRect.top + caretRect.height / 2);
		const first = Math.max(0, Math.min(current - Math.floor(count / 2), lines.length - count));
		const top = lines[first]!.top;
		const bottom = lines[Math.min(first + count, lines.length) - 1]!.bottom;
		const height = writingArea.getBoundingClientRect().height;
		const center = bottom - top <= height ? (top + bottom) / 2 : caretRect.top + caretRect.height / 2;
		reader.style.clipPath = `inset(${top - bounds.top}px 0 ${bounds.bottom - bottom}px)`;
		const shift = `translateY(${height / 2 - (center - bounds.top)}px)`;
		if (reader.style.transform !== shift) reader.classList.add('resuming');
		reader.style.transform = shift;
	}

	function positionWhitespace(bounds: DOMRect, cursor: number): void {
		if (measureWhitespace) {
			measureWhitespace = false;
			marks.length = 0;
			const { showReturns, showSpaces } = document.documentElement.dataset;
			const range = document.createRange();
			for (const { start, end, node } of nodes) {
				if (start < chapter.start || start >= chapter.end) continue;
				let paragraphBottom: number | undefined;
				const addMark = (position: number, symbol: string) => {
					range.setStart(node, position - start);
					range.setEnd(node, Math.min(position + 1, end) - start);
					const rect = range.getBoundingClientRect();
					const element = document.createElement('span');
					// Offscreen text ranges can extend past the height reserved by content-visibility.
					if (writingMode === 'continuous') {
						paragraphBottom ??= node.parentElement!.closest('#text > *')!.getBoundingClientRect().bottom;
						if (rect.top >= paragraphBottom) element.style.display = 'none';
					}
					element.textContent = symbol;
					const left = rect.left - bounds.left;
					const column = writingMode === 'pages' && bounds.width ? columnIndex(left, bounds.width) : 0;
					const right = (2 * column + 1) * bounds.width;
					element.style.left = `${left}px`;
					element.style.top = `${rect.top - bounds.top}px`;
					element.style.height = `${rect.height}px`;
					if (position < end) element.style.width = `${rect.width}px`;
					// Lift hanging marks clear of the last letter when the line fills the column.
					if (left + (rect.width || rect.height / 2) > right) {
						element.style.left = `${right}px`;
						element.style.transform = 'translate(-100%, -45%)';
					}
					marks.push({ position, element });
				};
				if (showSpaces === 'true') {
					for (const space of node.data.matchAll(/ /g)) addMark(start + space.index, '·');
				}
				if (showReturns === 'true' && end < chapter.end && engine.text[end] === '\n') addMark(end, '↵');
			}
			whitespace.replaceChildren(...marks.map(mark => mark.element));
		}
		for (const { position, element } of marks) {
			const state = position < cursor ? characterState(currentView, position) : null;
			const old = state === 'errors' && position < recentErrorsStart ? ' old' : '';
			const className = state ? `whitespace ${state}${old}` : 'whitespace';
			if (element.className !== className) element.className = className;
		}
	}

	function positionOverlay(cursor: number): void {
		if (writingMode !== 'fragment') reader.style.clipPath = '';
		const bounds = overlay.getBoundingClientRect();
		const character = characterRect(cursor);
		const rect = character ?? point(cursor);
		// Moving the reader changes range coordinates relative to the captured bounds.
		positionWhitespace(bounds, cursor);
		positionMarks(currentView.extras, extraMarks, 'extra', bounds);
		positionMarks(currentView.substitutions, mistypedMarks, 'mistyped', bounds);
		positionPraise(bounds);
		if (rect) {
			const left = rect.left - bounds.left;
			let caretLeft = `${left}px`;
			const top = rect.top - bounds.top;
			if (writingMode === 'fragment') {
				positionFragment(rect, bounds);
				caretLeft = `min(${left}px, calc(${bounds.width}px - 100%))`;
			} else if (writingMode === 'pages' && bounds.width) {
				const pageLeft = columnIndex(left, bounds.width) * 2 * bounds.width;
				const shift = `translateX(${-pageLeft}px)`;
				if (reader.style.transform !== shift) reader.classList.add('resuming');
				reader.style.transform = shift;
				// A paragraph break can sit exactly at the clipped right edge.
				caretLeft = `min(${left}px, calc(${pageLeft + bounds.width}px - 100%))`;
			} else {
				reader.style.transform = `translateY(${(writingArea.getBoundingClientRect().height - rect.height) / 2 - top}px)`;
			}
			caret.style.transform = `translate(${caretLeft}, ${top}px)`;
			caret.style.height = `${rect.height}px`;
			/** Width of the char at `pos` for block and underline carets; 0 at a node end or line break, where CSS falls back. */
			const width = character?.width ?? 0;
			if (width > 0) caret.style.setProperty('--caret-char-width', `${width}px`);
			else caret.style.removeProperty('--caret-char-width');
			input.style.transform = `translate(${left}px, ${top}px)`;
		}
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
					timings?.start('engine');
					if (event.cmd === 'deleteWord') engine.deleteWord(event.t, event.physical);
					else engine.backspace(event.t, event.physical);
					timings?.end('engine');
					wordSpeed.edit(event.t);
				}
				else {
					const hidden = !capsLockHint.observe(event.char, engine.text[engine.cursor()], capsLock);
					if (capsLockNote.hidden !== hidden) capsLockNote.hidden = hidden;
					timings?.start('engine');
					const { op, cursor } = engine.key(event.char, event.t, event.physical);
					timings?.end('engine');
					const correct = op === OP.MATCH || op === OP.ALT;
					if (correct) onCorrectKey();
					const praise = wordSpeed.key(engine.text, cursor, correct, event.t);
					// Off: no labels made, so switching on later shows none from the hidden time.
					if (praise && document.documentElement.dataset.wordPraise !== 'hidden') addPraise(praise);
					if (cursor === engine.chapterEnd) {
						engine.finishChapter();
						break;
					}
				}
			}
			onBatch(engine.drain());
			scheduleRender();
		}
		resetSink();
	}

	let renderPending = false;
	/** Keys faster than frames (key repeat, IME commits) share one render and one forced layout. */
	function scheduleRender(): void {
		if (renderPending) return;
		renderPending = true;
		requestAnimationFrame(() => {
			renderPending = false;
			timings?.start('render');
			render(true);
			timings?.end('render');
		});
	}
	input.addEventListener('keydown', (event) => {
		// Escape opens the reader menu; the focus move blurs the sink, which pauses. During composition Escape cancels the IME instead.
		if (event.key === 'Escape' && !event.isComposing) {
			event.preventDefault();
			menuEntry.focus();
			return;
		}
		// F2 types nothing on any layout, so it can read the sentence to screen readers without taking a user shortcut.
		if (event.key === 'F2') {
			event.preventDefault();
			announce(sentenceAt(engine.text, engine.cursor()));
			return;
		}
		// Tab leaves the sink by default; recording it would pair code Tab with the first char typed after return.
		if (event.key === 'Tab') return;
		capsLock = event.getModifierState('CapsLock');
		if (!capsLock && !capsLockNote.hidden) capsLockNote.hidden = true;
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
	writingArea.addEventListener('click', () => { if (!isReading()) input.focus(); });
	input.addEventListener('focus', () => {
		resetSink();
		if (preview) {
			closePreview();
			onPageChange?.();
		}
		reader.classList.add('focused');
	});
	input.addEventListener('blur', () => {
		reader.classList.remove('focused');
	});
	// Any plain key on the bare page returns to typing; keys on controls and shortcuts keep their own meaning.
	document.addEventListener('keydown', (event) => {
		if (!isShown() || isReading() || event.target !== document.body || event.ctrlKey || event.metaKey || event.altKey || event.key === 'Tab' || event.key === 'Escape') return;
		input.focus();
	});

	let layoutPending = false;
	function refreshLayout(): void {
		pageStarts = [];
		pages = undefined;
		refreshPosition();
		onPaginationChange?.();
	}

	function refreshPosition(): void {
		measureWhitespace = true;
		if (layoutPending || !isShown() || !engine) return;
		layoutPending = true;
		requestAnimationFrame(() => {
			layoutPending = false;
			if (!isShown()) return;
			if (preview) browse(preview.chapter, preview.offset);
			if (writingMode !== document.documentElement.dataset.writingMode) render();
			else {
				positionOverlay(engine.cursor());
				if (!preview) onPageChange?.();
			}
		});
	}

	window.addEventListener('resize', refreshLayout);
	const layoutObserver = new ResizeObserver(refreshLayout);
	// The continuous text window changes height as paragraphs enter and leave it.
	new ResizeObserver(refreshPosition).observe(text);
	layoutObserver.observe(writingArea);
	// A web font can rewrap earlier paragraphs after the first caret measurement.
	document.fonts.addEventListener('loadingdone', refreshLayout);
	const LAYOUT_CHECK_INTERVAL_MS = 5_000;
	setInterval(() => { if (!preview) refreshPosition(); }, LAYOUT_CHECK_INTERVAL_MS);

	return { input, openChapter, render, refreshLayout, positionGhost, pagination, bookPagination, currentPage, pageParagraphStart, browse, turnPage, goToPage, goToPercent,
		get previewChapter() { return preview?.chapter; } };
}
