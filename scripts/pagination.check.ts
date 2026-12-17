// Run node scripts/pagination.check.ts with Chrome installed.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
try {
	await server.listen();
	const browser = await chromium.launch({ channel: 'chrome' });
	try {
		const page = await browser.newPage();
		await page.goto(server.resolvedUrls!.local[0]!);
		const result = await page.evaluate(async () => {
			const source = '/src';
			await import(`${source}/style.css`);
			const { createReader } = await import(`${source}/reader/reader.ts`);
			const { InputAdapter } = await import(`${source}/reader/input.ts`);
			const { Engine } = await import(`${source}/engine/engine.ts`);
			document.body.innerHTML = `<div id="area"><div id="reader"><div id="text"></div>
				<div id="overlay"><span id="caret"></span></div><textarea id="input"></textarea></div></div>
				<span id="chapter-meter"></span><span id="chapter-progress"></span><span id="capslock"></span>`;
			const area = document.getElementById('area')!;
			area.style.cssText = 'width: 10ch; height: 80px; font: 16px monospace; --reader-font-family: monospace; --reader-font-size: 16px; --reader-line-height: 1.25';
			const reader = createReader({ inputAdapter: new InputAdapter(() => performance.now()), isShown: () => true });
			const start = 17;
			const line = 'a'.repeat(120);
			const end = start + line.length;
			const engine = new Engine(' '.repeat(start) + line, { chapter: [start, end] });
			for (let index = 0; index < 85; index++) engine.key('a', index);
			reader.openChapter({ start, end, html: `<p><em>${line.slice(0, 15)}</em>${line.slice(15)}</p>` }, engine);
			const original = reader.pagination();
			const boundary = reader.pagination(start + 40);
			area.style.height = '160px';
			const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
			await frame();
			await frame();
			const taller = reader.pagination();
			area.style.setProperty('--reader-font-size', '20px');
			reader.refreshLayout();
			await frame();
			const caret = document.getElementById('caret')!.getBoundingClientRect();
			const bounds = area.getBoundingClientRect();
			const larger = reader.pagination();
			area.style.width = '20ch';
			const wider = reader.pagination();
			const paragraph = line.slice(0, 96);
			const text = `${paragraph}\n${paragraph}`;
			reader.openChapter({ start: 0, end: text.length, html: `<p>${paragraph}</p>\n<p>${paragraph}</p>` },
				new Engine(text, { chapter: [0, text.length] }));
			return { original, boundary, taller, larger, wider, newline: reader.pagination(96),
				end: reader.pagination(text.length), cursor: engine.cursor(),
				visible: caret.top >= bounds.top && caret.bottom <= bounds.bottom };
		});
		assert.deepEqual(result.original, { starts: [17, 57, 97], index: 2 });
		assert.equal(result.boundary.index, 1);
		assert.deepEqual(result.taller, { starts: [17, 97], index: 1 });
		assert.deepEqual(result.larger, { starts: [17, 65, 113], index: 1 });
		assert.deepEqual(result.wider, { starts: [17, 113], index: 0 });
		assert.deepEqual(result.newline, { starts: [0, 97], index: 0 });
		assert.equal(result.end.index, 1);
		assert.equal(result.cursor, 102);
		assert.ok(result.visible);
	} finally {
		await browser.close();
	}
} finally {
	await server.close();
}
