// Run npm run bench:reader with Chrome installed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DOMParser } from 'linkedom';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { parseBook } from '../src/book/html.ts';

const keyCount = 10_000;
const budgetMs = 16;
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
	ts: number;
	args: { data?: { type: string; duration: number } };
}

function p95(samples: number[]) {
	assert.equal(samples.length, keyCount);
	assert(samples.every(duration => Number.isFinite(duration) && duration >= 0), 'Invalid trace duration');
	return samples.sort((left, right) => left - right)[Math.ceil(samples.length * 0.95) - 1]!;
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
		let engineStart = 0;
		// Trace EventTiming includes fast keys and avoids the observer's 8 ms rounding.
		client.on('Tracing.dataCollected', ({ value }) => {
			for (const entry of value as unknown as TraceEntry[]) {
				if (entry.name === 'EventTiming' && entry.args.data?.type === 'keydown') {
					inputToPaint.push(entry.args.data.duration);
				}
				if (entry.name === 'reader:engine:start') engineStart = entry.ts;
				if (entry.name === 'reader:engine:end') engine.push((entry.ts - engineStart) / 1000);
			}
		});
		await page.goto(`${server.resolvedUrls!.local[0]}app/?perf#/book/${bookId}/${chapterIndex + 1}`);
		await page.waitForSelector('#input:focus:read-write');
		await page.evaluate(() => document.fonts.ready.then(() => undefined));
		console.log(`Chrome ${browser.version()}, ${bookId} chapter ${chapterIndex + 1}, ${keyCount} keys`);
		// Drain the trace in batches to keep Chromium's trace buffer bounded.
		for (let offset = 0; offset < keyCount; offset += batchSize) {
			await client.send('Tracing.start', { categories: 'devtools.timeline,blink.user_timing' });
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
			const typed = await page.locator('#chapter-meter').evaluate(element => Number(element.style.getPropertyValue('--value')));
			assert.equal(Math.round(typed * (chapter.end - chapter.start)), offset + batchSize, 'Reader cursor');
			assert.equal(inputToPaint.length, offset + batchSize, 'Keydown samples');
			assert.equal(engine.length, offset + batchSize, 'Engine samples');
		}
		const latency = p95(inputToPaint);
		console.log(`p95 input-to-paint ${latency} ms (budget ${budgetMs} ms), engine ${p95(engine)} ms`);
		if (latency > budgetMs) process.exitCode = 1;
	} finally {
		await browser.close();
	}
} finally {
	await server.close();
}
