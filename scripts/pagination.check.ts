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
			document.querySelectorAll('link[rel="stylesheet"]').forEach(link => link.remove());
			await import(`${source}/style.css`);
			const { createReader } = await import(`${source}/reader/reader.ts`);
			const { InputAdapter } = await import(`${source}/reader/input.ts`);
			const { Engine } = await import(`${source}/engine/engine.ts`);
			const { SettingsStore } = await import(`${source}/settings/settings.ts`);
			document.body.innerHTML = `<div id="area"><div id="reader"><div id="text"></div>
				<div id="overlay"><span id="caret"></span></div><textarea id="input"></textarea></div></div>
				<span id="chapter-meter"></span><span id="chapter-progress"></span><span id="capslock"></span>`;
			const area = document.getElementById('area')!;
			area.className = 'book-page__body';
			area.style.cssText = 'width: 10ch; height: 80px; font: 16px monospace; --reader-font-family: monospace; --reader-font-size: 16px; --reader-line-height: 1.25';
			const reader = createReader({ inputAdapter: new InputAdapter(() => performance.now()), isShown: () => true, isReading: () => false,
				touchSession() {}, onBatch() {}, onCorrectKey() {} });
			const settings = new SettingsStore(document.documentElement);
			settings.subscribe(reader.refreshLayout);
			const start = 17;
			const line = 'a'.repeat(120);
			const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
			const opening = `${line}alpha\nbeta`;
			reader.openChapter({ start: 0, end: opening.length, html: `<p>${line}alpha</p>\n<p>beta</p>` },
				new Engine(opening, { chapter: [0, opening.length] }));
			const firstParagraph = document.querySelector<HTMLElement>('#text p')!;
			const paragraphRange = document.createRange();
			paragraphRange.selectNodeContents(firstParagraph);
			const returnOffset = document.querySelector('.whitespace')!.getBoundingClientRect().top - [...paragraphRange.getClientRects()].at(-1)!.top;
			// A skipped paragraph reserves four lines even when its text range spans more.
			firstParagraph.style.height = '4lh';
			reader.refreshLayout();
			await frame();
			const strayReturn = document.querySelector('.whitespace')!.checkVisibility();
			const end = start + line.length;
			const engine = new Engine(' '.repeat(start) + line, { chapter: [start, end] });
			for (let index = 0; index < 85; index++) engine.key('a', index);
			reader.openChapter({ start, end, html: `<p><em>${line.slice(0, 15)}</em>${line.slice(15)}</p>` }, engine);
			const original = reader.pagination();
			const boundary = reader.pagination(start + 40);
			settings.set('writingMode', 'pages');
			await frame();
			const pageLeft = () => document.getElementById('reader')!.getBoundingClientRect().left - area.getBoundingClientRect().left;
			const originalLeft = pageLeft();
			area.style.height = '160px';
			await frame();
			await frame();
			const taller = reader.pagination();
			const tallerLeft = pageLeft();
			area.style.setProperty('--reader-font-size', '20px');
			reader.refreshLayout();
			await frame();
			const caret = document.getElementById('caret')!.getBoundingClientRect();
			const bounds = area.getBoundingClientRect();
			const larger = reader.pagination();
			settings.set('writingMode', 'continuous');
			await frame();
			const continuous = document.getElementById('caret')!.getBoundingClientRect();
			const centered = Math.abs(continuous.top + continuous.bottom - bounds.top - bounds.bottom) < 1;
			settings.set('writingMode', 'pages');
			await frame();
			area.style.width = '20ch';
			const wider = reader.pagination();
			const cursor = engine.cursor();
			settings.set('writingMode', 'fragment');
			await frame();
			const visibleRows = () => {
				const range = document.createRange();
				const rows = new Set<number>();
				for (const block of document.querySelectorAll('#text p')) {
					range.selectNodeContents(block);
					for (const rect of range.getClientRects()) {
						if (document.elementFromPoint(rect.left + 1, rect.top + rect.height / 2)?.closest('p') === block) rows.add(rect.top);
					}
				}
				const caretTop = document.getElementById('caret')!.getBoundingClientRect().top;
				const lineHeight = parseFloat(getComputedStyle(document.getElementById('text')!).lineHeight);
				return [...rows].map(top => Math.round((top - caretTop) / lineHeight));
			};
			const wrapped = visibleRows();
			settings.set('fragmentLines', '5');
			await frame();
			const five = visibleRows();
			for (let index = 85; index < line.length; index++) engine.key('a', index);
			reader.render(true);
			await Promise.all(document.getElementById('caret')!.getAnimations().map(animation => animation.finished));
			const lastLine = visibleRows();
			const verses = Array.from('abcdefg', (letter, index) => ({
				start: index * 2, end: index * 2 + 1, html: `<p class="verse">${letter}</p>`
			}));
			const fragments = verses.map(verse => {
				reader.openChapter(verse, new Engine('a\nb\nc\nd\ne\nf\ng', { chapter: [verse.start, verse.end] }), verses);
				return visibleRows();
			});
			settings.set('writingMode', 'pages');
			await frame();
			const paragraph = line.slice(0, 96);
			const text = `${paragraph}\n${paragraph}`;
			reader.openChapter({ start: 0, end: text.length, html: `<p>${paragraph}</p>\n<p>${paragraph}</p>` },
				new Engine(text, { chapter: [0, text.length] }));
			reader.input.focus();
			return { returnOffset, strayReturn, original, boundary, taller, larger, wider, wrapped, five, lastLine, fragments, originalLeft, tallerLeft, centered, width: bounds.width, newline: reader.pagination(96),
				end: reader.pagination(text.length), cursor,
				visible: caret.top >= bounds.top && caret.bottom <= bounds.bottom };
		});
		assert.ok(Math.abs(result.returnOffset) < 1);
		assert.equal(result.strayReturn, false);
		assert.deepEqual(result.original, { starts: [17, 57, 97], index: 2 });
		assert.equal(result.boundary.index, 1);
		assert.deepEqual(result.taller, { starts: [17, 97], index: 1 });
		assert.deepEqual(result.larger, { starts: [17, 65, 113], index: 1 });
		assert.deepEqual(result.wider, { starts: [17, 113], index: 0 });
		assert.deepEqual(result.wrapped, [-1, 0, 1]);
		assert.deepEqual(result.five, [-2, -1, 0, 1, 2]);
		assert.deepEqual(result.lastLine, [-4, -3, -2, -1, 0]);
		assert.deepEqual(result.fragments[0], [0, 1, 2, 3, 4]);
		assert.deepEqual(result.fragments[3], [-2, -1, 0, 1, 2]);
		assert.deepEqual(result.fragments[6], [-4, -3, -2, -1, 0]);
		assert.deepEqual(result.newline, { starts: [0, 97], index: 0 });
		assert.equal(result.end.index, 1);
		assert.equal(result.cursor, 102);
		assert.ok(result.visible);
		assert.ok(result.centered);
		assert.equal(result.originalLeft, -4 * result.width);
		assert.equal(result.tallerLeft, -2 * result.width);
		const waitForPage = async (index: number) => {
			await page.waitForFunction(expected => {
				const area = document.getElementById('area')!.getBoundingClientRect();
				const reader = document.getElementById('reader')!.getBoundingClientRect();
				const caret = document.getElementById('caret')!.getBoundingClientRect();
				return reader.left === area.left - expected * 2 * area.width &&
					caret.left >= area.left && caret.right <= area.right && caret.top >= area.top && caret.bottom <= area.bottom;
			}, index, { timeout: 2000 });
		};
		await page.locator('#area').evaluate(area => area.style.height = '75px');
		await page.keyboard.type('a'.repeat(47));
		await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
		await waitForPage(0);
		await page.keyboard.press('a');
		await waitForPage(1);
		await page.locator('#area').evaluate(area => area.style.height = '160px');
		await waitForPage(0);
		await page.keyboard.type('a'.repeat(48));
		await page.keyboard.press('Enter');
		await waitForPage(1);
		await page.keyboard.press('Backspace');
		await waitForPage(0);

		await page.goto(server.resolvedUrls!.local[0]! + 'app/#/');
		const settingsLink = page.getByRole('link', { name: 'Settings' });
		await settingsLink.click();
		await page.waitForURL('**/#/book/pride-and-prejudice/1');
		assert.ok(await page.isVisible('#settings'));
		await page.click('#settings-close');
		await page.waitForSelector('#text p');
		await page.evaluate(() => document.fonts.ready);
		const twoTyped = () => [...CSS.highlights.get('correct') ?? []].join('').length === 2;
		await page.keyboard.type((await page.locator('#text').textContent())!.slice(0, 2));
		await page.waitForFunction(twoTyped, undefined, { timeout: 2000 });
		const reloaded = page.waitForEvent('load', { timeout: 5000 });
		server.ws.send({ type: 'full-reload', path: '*' });
		await reloaded;
		await page.waitForFunction(twoTyped, undefined, { timeout: 2000 });
		await page.evaluate(() => document.fonts.ready);
		assert.ok(await page.isHidden('#book-position'));
		await page.click('#settings-toggle');
		await page.locator('#lineWidth').press('ArrowRight');
		assert.equal(await page.inputValue('#lineWidth'), '67');
		await page.locator('#lineWidth').press('ArrowLeft');
		await page.click('[data-colors="custom"]');
		const background = await page.inputValue('#backgroundColor');
		await page.fill('#backgroundColor', '#123456');
		await page.click('[data-reset="backgroundColor"]');
		assert.equal(await page.inputValue('#backgroundColor'), background);
		await page.click('[data-colors="scheme"]');
		await page.locator('#tab-appearance').press('ArrowDown');
		assert.ok(await page.isVisible('#panel-typing'));
		await page.keyboard.press('ArrowDown');
		assert.ok(await page.isVisible('#hide-position[aria-pressed=true]'));
		await page.click('#show-position');
		assert.ok(await page.isVisible('#show-position[aria-pressed=true]'));
		await page.click('#settings-close');
		await page.waitForFunction(() => /\d/.test(document.querySelector('#page-number')!.textContent!));
		const position = () => page.locator('#page-number').evaluate(label => label.textContent!.match(/\d+/g)?.map(Number));
		const firstPage = await position();
		assert.equal(firstPage?.[0], 1);
		const firstTitle = await page.locator('#chapter-name').textContent();
		const preview = page.locator('.reader-pages.preview');
		const pagePosition = () => preview.evaluate(element => element.scrollLeft);
		const chapter = page.locator('#chapter-number');
		assert.ok(await page.isDisabled('#previous-page'));
		await page.click('#next-page');
		const secondPage = await pagePosition();
		assert.ok(secondPage > 0);
		assert.deepEqual(await position(), [2, firstPage![1]]);
		await page.click('#previous-page');
		assert.equal(await pagePosition(), 0);
		assert.ok(await page.isDisabled('#previous-page'));
		await chapter.click();
		assert.ok(await page.isDisabled('#previous-chapter'));
		await page.click('#next-chapter');
		assert.notEqual(await page.locator('#chapter-name').textContent(), firstTitle);
		const nextChapter = await preview.textContent();
		await page.click('#previous-page');
		assert.ok(await pagePosition() > 0);
		await page.click('#next-page');
		assert.equal(await preview.textContent(), nextChapter);
		await chapter.click();
		await page.selectOption('#contents', { index: 0 });
		await page.click('#open-chapter');
		assert.equal(await pagePosition(), 0);
		await chapter.click();
		const destination = page.locator('#destination');
		await page.waitForSelector('#navigation button[value=accept]:enabled');
		const total = Number(await destination.getAttribute('max'));
		assert.equal(total, firstPage![1]);
		assert.ok(total > 2);
		assert.equal(Number(await destination.getAttribute('placeholder')), 1);
		await destination.fill(String(total + 1));
		assert.ok(await destination.evaluate(input => (input as HTMLInputElement).validity.rangeOverflow));
		await page.fill('#destination', '2');
		await page.click('#navigation button[value=accept]');
		assert.equal(await pagePosition(), secondPage);
		await chapter.click();
		await page.waitForSelector('#navigation button[value=accept]:enabled');
		assert.equal(Number(await destination.getAttribute('placeholder')), 2);
		await destination.fill(String(total));
		await page.click('#navigation button[value=accept]');
		assert.deepEqual(await position(), [total, total]);
		assert.ok(await page.isDisabled('#next-page'));
		assert.ok(await page.isEnabled('#previous-page'));
		await chapter.click();
		assert.ok(await page.isDisabled('#next-chapter'));
		await page.selectOption('#unit', 'percent');
		assert.equal(await destination.getAttribute('max'), '100');
		await page.fill('#destination', '100');
		await page.click('#navigation button[value=accept]');
		assert.ok(await page.isDisabled('#next-page'));
		await chapter.click();
		assert.ok(await page.isDisabled('#next-chapter'));
		await page.keyboard.press('Escape');
		await page.click('#return-to-caret');
		assert.deepEqual(await position(), firstPage);
		assert.equal(await page.locator('#chapter-name').textContent(), firstTitle);
		assert.ok(await page.isDisabled('#previous-page'));
		assert.ok(await page.isEnabled('#next-page'));
		assert.equal(await preview.count(), 0);
		assert.ok(await page.evaluate(twoTyped));
		assert.ok(await page.locator('#input').evaluate(input => input === document.activeElement));
		await page.click('#settings-toggle');
		await page.click('#tab-progress');
		await page.click('#hide-position');
		assert.ok(await page.isHidden('#book-position'));
		assert.ok(await page.isVisible('#hide-position[aria-pressed=true]'));
		assert.ok(await page.isHidden('#live-aids'));
		await page.click('[data-visibility="showChapterProgress"][value="hidden"]');
		assert.ok(await page.isHidden('#chapter-progress'));
		assert.ok(await page.isVisible('#chapter-number'));
		assert.ok(await page.isHidden('[data-pace="ghostPace"]'));
		await page.click('[data-visibility="showLiveStats"][value="hidden"]');
		assert.ok(await page.isHidden('[data-choice="wpmWindow"]'));
		await page.click('#tab-appearance');
		await page.click('#font-face');
		const previews = page.locator('#fonts button span');
		assert.ok(await previews.first().isVisible());
		assert.notEqual(await previews.nth(0).evaluate(node => getComputedStyle(node).fontFamily),
			await previews.nth(1).evaluate(node => getComputedStyle(node).fontFamily));
		await page.click('#fonts [data-reader-font="mono"]');
		assert.equal(await page.getAttribute('html', 'data-reader-font'), 'mono');
		await page.click('#tab-progress');
		for (const key of ['showLiveStats', 'showLiveErrors', 'showGhost']) {
			await page.click(`[data-visibility="${key}"][value="shown"]`);
		}
		assert.ok(await page.isVisible('[data-pace="ghostPace"]'));
		await page.selectOption('[data-choice="wpmWindow"]', 'last-minute');
		await page.evaluate(() => {
			const start = AudioBufferSourceNode.prototype.start;
			AudioBufferSourceNode.prototype.start = function (...args) {
				const peak = this.buffer!.getChannelData(0).reduce((maximum, sample) => Math.max(maximum, sample), 0);
				if (this.loop) {
					document.body.dataset.beat = String(this.buffer!.duration);
					document.body.dataset.beatPeak = String(peak);
					this.onended = () => delete document.body.dataset.beat;
				} else document.body.dataset.keyPeak = String(peak);
				start.apply(this, args);
			};
		});
		await page.click('#tab-sound');
		await page.fill('[data-pace="metronomeTempo"]', '90');
		await page.click('[data-visibility="showMetronome"][value="shown"]');
		assert.ok(Number(await page.getAttribute('body', 'data-beat-peak')) > 0);
		assert.ok(await page.isHidden('#live-aids'));
		await page.click('[data-visibility="keySound"][value="shown"]');
		await page.click('#settings-close');
		await page.keyboard.type((await page.locator('#text').textContent())!.slice(2, 3));
		await page.keyboard.type('x');
		await page.waitForSelector('#ghost', { timeout: 2000 });
		const start = await page.locator('#ghost').evaluate(element => element.style.transform);
		await page.waitForFunction(initial => document.getElementById('ghost')!.style.transform !== initial, start, { timeout: 2000 });
		assert.ok(await page.isVisible('#live-wpm'));
		assert.ok(await page.isVisible('#live-accuracy'));
		assert.ok(await page.isVisible('#live-errors'));
		const keyPeak = Number(await page.getAttribute('body', 'data-key-peak'));
		assert.ok(keyPeak > 0 && keyPeak < Number(await page.getAttribute('body', 'data-beat-peak')));
		assert.ok(Math.abs(Number(await page.getAttribute('body', 'data-beat')) - 60 / 90) < 0.001);
		await page.click('#settings-toggle');
		assert.ok(await page.isHidden('#ghost'));
		await page.waitForSelector('body[data-beat]', { state: 'detached', timeout: 1000 });
		await page.reload();
		await page.waitForSelector('#text p');
		await page.click('#settings-toggle');
		assert.equal(await page.inputValue('[data-pace="metronomeTempo"]'), '90');
		assert.equal(await page.inputValue('[data-choice="wpmWindow"]'), 'last-minute');
		assert.ok(await page.isHidden('#chapter-progress'));
		await page.click('#settings-close');
		await page.goto(server.resolvedUrls!.local[0]! + 'app/#/book/alice-in-wonderland/3');
		await page.waitForFunction(() => localStorage.getItem('zen-type:resume') === '#/book/alice-in-wonderland/3');
		await page.click('.typing__menu a[href="#/library"]');
		await settingsLink.click();
		await page.waitForURL('**/#/book/alice-in-wonderland/3');
		assert.ok(await page.isVisible('#settings'));
		const backgroundOf = (selector: string) => page.locator(selector).evaluate(element => getComputedStyle(element).backgroundColor);
		await page.emulateMedia({ colorScheme: 'light' });
		const light = await backgroundOf('body');
		await page.click('[data-mode="dark"]');
		const dark = await backgroundOf('body');
		assert.notEqual(dark, light);
		await page.click('.typing__menu a[href="#/library"]');
		await page.waitForSelector('.app-page');
		await page.reload();
		assert.equal(await backgroundOf('.app-page'), dark);
		await settingsLink.click();
		await page.waitForSelector('[data-mode="dark"][aria-pressed="true"]');
		await page.emulateMedia({ colorScheme: 'dark' });
		await page.click('[data-mode="light"]');
		assert.equal(await backgroundOf('body'), light);
		await page.click('[data-mode="system"]');
		assert.equal(await backgroundOf('body'), dark);
		await page.emulateMedia({ colorScheme: 'light' });
		assert.equal(await backgroundOf('body'), light);
	} finally {
		await browser.close();
	}
} finally {
	await server.close();
}
