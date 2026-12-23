// Run node scripts/offline.check.ts with Chrome installed.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { chromium } from 'playwright-core';
import { build, preview } from 'vite';

const outDir = await mkdtemp(join(tmpdir(), 'zen-type-offline-'));
try {
	await build({ build: { outDir }, logLevel: 'error' });
	const server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
	try {
		const browser = await chromium.launch({ channel: 'chrome' });
		try {
			const page = await browser.newPage();
			const failedAssets: string[] = [];
			page.on('requestfailed', request => {
				if (new URL(request.url()).pathname.startsWith('/assets/')) failedAssets.push(request.url());
			});
			page.setDefaultTimeout(10000);
			const app = server.resolvedUrls!.local[0]! + 'app/';
			await page.goto(server.resolvedUrls!.local[0]!);
			const oldShell = 'zen-type:shell:' + app + ':old';
			await page.evaluate(async name => {
				await caches.open(name);
				await caches.open('zen-type:books');
			}, oldShell);
			await page.goto(app + '#/book/pride-and-prejudice');
			await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
			assert.equal(await page.evaluate(name => caches.has(name), oldShell), false);
			assert.equal(await page.evaluate(() => caches.has('zen-type:books')), true);
			await page.getByRole('button', { name: 'Download', exact: true }).click();
			await page.getByRole('button', { name: 'Download again' }).waitFor();

			// Only network responses after install have this header.
			server.httpServer.prependListener('request', (_, response) => response.setHeader('X-Online', 'yes'));
			const online = await page.goto(app + 'index.html');
			assert.ok(online && online.fromServiceWorker());
			assert.equal(await online.headerValue('X-Online'), 'yes');
			const client = await page.context().newCDPSession(page);
			await client.send('Network.clearBrowserCache');
			await page.context().setOffline(true);
			const offline = await page.goto(app + '?offline#/book/pride-and-prejudice/1');
			assert.ok(offline && offline.fromServiceWorker());
			assert.equal(await offline.headerValue('X-Online'), null);
			await page.locator('#typing-setup header button').click();
			await page.locator('#input:focus:read-write').waitFor({ state: 'attached' });
			await page.keyboard.press('T');
			await page.waitForFunction(() => Number(document.querySelector<HTMLElement>('#chapter-meter')?.style.getPropertyValue('--value')) > 0);

			// The importer and lint modules have not loaded before going offline.
			await page.goto(app + 'index.html#/library');
			const epub = zipSync({
				'META-INF/container.xml': strToU8('<container><rootfile full-path="book.opf"/></container>'),
				'book.opf': strToU8('<package><manifest><item id="page" href="page.xhtml"/></manifest><spine><itemref idref="page"/></spine></package>'),
				'page.xhtml': strToU8('<html><body><h1>Offline</h1><p>Read this without a connection.</p></body></html>'),
			});
			await page.locator('input[accept*=".epub"]').first().setInputFiles({ name: 'offline.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(epub) });
			await page.getByRole('button', { name: 'Add book' }).click();
			await page.getByRole('link', { name: 'Start typing', exact: true }).click();
			await page.waitForURL(/upload.*\/1$/);
			await page.reload();
			await page.locator('#input:focus:read-write').waitFor({ state: 'attached' });
			await page.evaluate(() => document.fonts.ready.then(() => undefined));
			await page.addInitScript(() => {
				const usage = Number(new URLSearchParams(location.search).get('usage'));
				navigator.storage.estimate = async () => ({ usage, quota: 1000 });
			});
			for (const usage of [800, 801]) {
				await page.goto(app + '?usage=' + usage + '#/library');
				await page.locator('.book-card').first().waitFor();
				assert.equal(await page.locator('main > .notice[role="status"]').isVisible(), usage > 800);
			}
			assert.deepEqual(failedAssets, []);
			console.log('Network-first navigation, offline typing with a downloaded book, EPUB import, offline reload and quota warnings passed.');
		}
		finally {
			await browser.close();
		}
	}
	finally {
		await server.close();
	}
}
finally {
	await rm(outDir, { recursive: true, force: true });
}
