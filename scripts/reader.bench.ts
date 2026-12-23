// Run npm run bench:reader with Chrome installed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DOMParser } from 'linkedom';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { parseBook } from '../src/book/html.ts';

const keyCount = 10_000;
// Half a 60 Hz frame leaves the rest for the browser's own work on the same thread.
const mainThreadBudgetMs = 8;
// Event Timing waits for the next vsync (p95 15.9 ms at 60 Hz); a bare textarea already measures 17 to 19 ms p95.
const inputToPaintLimitMs = 33;
const batchSize = 500;
const traceDrainMs = 150;
const bookId = 'pride-and-prejudice';
const source = readFileSync(new URL(`../public/books/${bookId}.html`, import.meta.url), 'utf8');
const book = await parseBook(source, new DOMParser() as unknown as globalThis.DOMParser);
const chapterIndex = book.chapters.findIndex(chapter => chapter.end - chapter.start >= keyCount);
const chapter = book.chapters[chapterIndex];
assert(chapter, 'No chapter long enough for replay');
const text = book.text.slice(chapter.start, chapter.start + keyCount);

interface TraceEntry {
	name: string;
	ph: string;
	ts: number;
	dur?: number;
	tid: number;
	args: { name?: string; data?: { type: string; duration: number } };
}

type MainTask = { start: number; end: number; keys: number; renders: number };

/**
 * Main-thread time per key: the input task that handled it, plus an equal share of the frame task that rendered it.
 * Keys faster than frames share one render, so a burst costs its input tasks plus one frame.
 */
function mainThreadWork(entries: TraceEntry[]): number[] {
	const mainThread = entries.find(entry => entry.ph === 'M' && entry.name === 'thread_name' && entry.args.name === 'CrRendererMain')?.tid;
	assert(mainThread !== undefined, 'No renderer main thread in trace');
	const tasks: MainTask[] = [];
	for (const entry of entries.filter(entry => entry.tid === mainThread && entry.name === 'RunTask' && entry.ph === 'X').sort((left, right) => left.ts - right.ts)) {
		// Nested tasks belong to the outer one.
		if (tasks.length && entry.ts < tasks.at(-1)!.end) continue;
		tasks.push({ start: entry.ts, end: entry.ts + entry.dur!, keys: 0, renders: 0 });
	}
	for (const entry of entries) {
		if (entry.tid !== mainThread || (entry.name !== 'reader:engine:start' && entry.name !== 'reader:render:start')) continue;
		const task = tasks.find(task => task.start <= entry.ts && entry.ts <= task.end);
		assert(task, `${entry.name} outside a main-thread task`);
		if (entry.name === 'reader:engine:start') task.keys++;
		else task.renders++;
	}
	const work: number[] = [];
	let pendingInput: number[] = [];
	for (const task of tasks) {
		const duration = (task.end - task.start) / 1000;
		if (task.renders) {
			const keys = pendingInput.length + task.keys;
			pendingInput.push(...Array<number>(task.keys).fill(0));
			for (const input of pendingInput) work.push(input + duration / keys);
			pendingInput = [];
		}
		else if (task.keys) pendingInput.push(...Array<number>(task.keys).fill(duration / task.keys));
	}
	assert.equal(pendingInput.length, 0, 'Keys without a render');
	return work;
}

function p95(samples: number[]) {
	assert.equal(samples.length, keyCount);
	assert(samples.every(duration => Number.isFinite(duration) && duration >= 0), 'Invalid trace duration');
	return samples.sort((left, right) => left - right)[Math.ceil(samples.length * 0.95) - 1]!;
}

{
	// Self-check: one key in its own frame (1 + 2 ms), then two keys sharing one 2 ms frame (0.5 + 1 ms each).
	const task = (ts: number, dur: number): TraceEntry => ({ name: 'RunTask', ph: 'X', ts, dur, tid: 1, args: {} });
	const mark = (name: string, ts: number): TraceEntry => ({ name, ph: 'R', ts, tid: 1, args: {} });
	const entries = [
		{ name: 'thread_name', ph: 'M', ts: 0, tid: 1, args: { name: 'CrRendererMain' } },
		task(0, 1000), mark('reader:engine:start', 10), task(2000, 2000), mark('reader:render:start', 2100),
		task(5000, 500), mark('reader:engine:start', 5010), task(6000, 500), mark('reader:engine:start', 6010),
		task(7000, 2000), mark('reader:render:start', 7100),
	];
	assert.deepEqual(mainThreadWork(entries), [3, 1.5, 1.5]);
}

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
try {
	await server.listen();
	const browser = await chromium.launch({ channel: 'chrome' });
	try {
		const page = await browser.newPage();
		const client = await page.context().newCDPSession(page);
		const inputToPaint: number[] = [];
		const engine: number[] = [];
		const mainThread: number[] = [];
		let batchEntries: TraceEntry[] = [];
		let engineStart = 0;
		// Trace EventTiming includes fast keys and avoids the observer's 8 ms rounding.
		client.on('Tracing.dataCollected', ({ value }) => {
			for (const entry of value as unknown as TraceEntry[]) {
				batchEntries.push(entry);
				if (entry.name === 'EventTiming' && entry.args.data?.type === 'keydown') {
					inputToPaint.push(entry.args.data.duration);
				}
				if (entry.name === 'reader:engine:start') engineStart = entry.ts;
				if (entry.name === 'reader:engine:end') engine.push((entry.ts - engineStart) / 1000);
			}
		});
		await page.goto(`${server.resolvedUrls!.local[0]}app/?perf#/book/${bookId}/${chapterIndex + 1}`);
		await page.locator('.setup-presets [value="shown"]').click();
		await page.locator('#typing-setup header button').click();
		await page.waitForSelector('#input:focus:read-write');
		await page.evaluate(() => document.fonts.ready.then(() => undefined));
		console.log(`Chrome ${browser.version()}, ${bookId} chapter ${chapterIndex + 1}, ${keyCount} keys`);
		// Drain the trace in batches to keep Chromium's trace buffer bounded.
		for (let offset = 0; offset < keyCount; offset += batchSize) {
			batchEntries = [];
			// The disabled-by-default category adds the RunTask events that bound main-thread work.
			await client.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,blink.user_timing' });
			for (const character of text.slice(offset, offset + batchSize)) {
				// Playwright keyboard.type bypasses keydown for characters outside the US layout.
				const enter = character === '\n';
				const key = enter ? 'Enter' : character;
				await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key, text: enter ? '\r' : character });
				await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key });
			}
			// Presentation feedback can arrive after the next animation frame.
			await page.waitForTimeout(traceDrainMs);
			const complete = new Promise<void>(resolve => client.once('Tracing.tracingComplete', () => resolve()));
			await client.send('Tracing.end');
			await complete;
			mainThread.push(...mainThreadWork(batchEntries));
			const typed = await page.locator('#chapter-meter').evaluate(element => Number(element.style.getPropertyValue('--value')));
			assert.equal(Math.round(typed * (chapter.end - chapter.start)), offset + batchSize, 'Reader cursor');
			assert.equal(inputToPaint.length, offset + batchSize, 'Keydown samples');
			assert.equal(engine.length, offset + batchSize, 'Engine samples');
			assert.equal(mainThread.length, offset + batchSize, 'Main-thread samples');
		}
		const work = p95(mainThread);
		const latency = p95(inputToPaint);
		console.log(`p95 main-thread work ${work.toFixed(3)} ms (budget ${mainThreadBudgetMs} ms), input-to-paint ${latency} ms (limit ${inputToPaintLimitMs} ms), engine ${p95(engine)} ms`);
		if (work > mainThreadBudgetMs || latency > inputToPaintLimitMs) process.exitCode = 1;
	} finally {
		await browser.close();
	}
} finally {
	await server.close();
}
