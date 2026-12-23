// Run node scripts/offline.check.ts with Chrome installed.
import assert from 'node:assert/strict';
import { appendFile, mkdtemp, rm } from 'node:fs/promises';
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

			const manifest = await page.evaluate(async () => {
				const url = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href;
				const { display, icons } = await (await fetch(url)).json() as { display: string; icons: { src: string }[] };
				const statuses = await Promise.all(icons.map(async icon => (await fetch(new URL(icon.src, url))).status));
				return { display, statuses };
			});
			assert.deepEqual(manifest, { display: 'standalone', statuses: [200, 200, 200] });

			// A new build waits until the user reloads from the notice.
			await appendFile(join(outDir, 'app/sw.js'), '\n// next build\n');
			await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update());
			const reload = page.getByRole('button', { name: 'Reload' });
			await reload.waitFor();
			await Promise.all([page.waitForEvent('load'), reload.click()]);
			await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration())!.waiting === null);
			assert.equal(await reload.count(), 0);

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
			await page.evaluate(() => {
				const put = IDBObjectStore.prototype.put;
				let failures = 2;
				IDBObjectStore.prototype.put = function (value, key) {
					if (this.name === 'rawChunks' && failures-- > 0) throw new DOMException('Full', 'QuotaExceededError');
					return put.call(this, value, key);
				};
			});
			await page.keyboard.press('T');
			await page.waitForFunction(() => Number(document.querySelector<HTMLElement>('#chapter-meter')?.style.getPropertyValue('--value')) > 0);
			await page.keyboard.press('Escape');
			await page.locator('#status:not(:has(#book-title))').waitFor({ state: 'attached' });
			const counts = () => page.evaluate(async () => {
				const database = await new Promise<IDBDatabase>(resolve => {
					const request = indexedDB.open('zen-type');
					request.onsuccess = () => resolve(request.result);
				});
				const stores = ['progress', 'sessions', 'rawChunks', 'daily'];
				const transaction = database.transaction(stores);
				const result = await Promise.all(stores.map(name => new Promise<number>(resolve => {
					const request = transaction.objectStore(name).count();
					request.onsuccess = () => resolve(request.result);
				})));
				database.close();
				return result;
			});
			assert.deepEqual(await counts(), [1, 0, 0, 0]);
			await page.keyboard.press('Escape');
			await page.locator('#input:focus').waitFor({ state: 'attached' });
			await page.keyboard.press('o');
			await page.keyboard.press('Escape');
			await page.locator('#book-title').waitFor({ state: 'attached' });
			assert.deepEqual(await counts(), [1, 1, 2, 1]);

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
				const params = new URLSearchParams(location.search);
				const usage = Number(params.get('usage'));
				const quota = Number(params.get('quota'));
				navigator.storage.estimate = async () => ({ usage: usage * 1024 * 1024, quota: quota * 1024 * 1024 });
			});
			for (const [usage, quota, warn] of [[800, 1000, false], [801, 1000, true], [1, 99, true], [1, 100, false]] as const) {
				await page.goto(app + `?usage=${usage}&quota=${quota}#/library`);
				await page.locator('.book-card').first().waitFor();
				assert.equal(await page.locator('main > .notice[role="status"]').isVisible(), warn);
			}
			await page.addInitScript(() => {
				const params = new URLSearchParams(location.search);
				Object.defineProperty(navigator, 'vendor', { value: 'Apple Computer, Inc.' });
				Object.defineProperty(navigator, 'standalone', { value: params.has('installed') });
				navigator.storage.persisted = async () => params.has('persistent');
			});
			const notice = page.locator('main > .notice[role="status"]');
			for (const [days, flags, warn] of [[13, '', false], [14, 'installed&persistent', false], [14, 'installed', true], [14, 'persistent', true]] as const) {
				await page.clock.setFixedTime(new Date(Date.now() + days * 86_400_000));
				await page.goto(app + '?quota=1000&' + flags + '#/library');
				await page.locator('.book-card').first().waitFor();
				assert.equal(await notice.isVisible(), warn);
			}
			const exported = page.waitForEvent('download');
			await page.getByRole('button', { name: 'Export backup' }).click();
			assert.equal(await (await exported).failure(), null);
			await notice.waitFor({ state: 'detached' });
			assert.deepEqual(failedAssets, []);
			console.log('Manifest, update reload, network-first navigation, offline typing, EPUB import, offline reload, quota recovery, warnings and backup reminders passed.');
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
