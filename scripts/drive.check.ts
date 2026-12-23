import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer as createHttpServer } from 'node:http';
import { buffer } from 'node:stream/consumers';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';
import { decodeBackup } from '../src/store/backup.ts';
import { DB_VERSION } from '../src/store/storage.ts';

const files = new Map<string, { id: string; name: string; version: string; data: Buffer }>();
const names = new Map<string, string>();
let expired = false;
let emailAddress = 'reader@example.org';

function multipart(body: Buffer, contentType: string) {
	const boundary = contentType.split('boundary=')[1]!;
	const parts = body.toString('latin1').split('--' + boundary);
	const metadata = JSON.parse(parts[1]!.split('\r\n\r\n')[1]!);
	assert.deepEqual(metadata.parents, ['appDataFolder']);
	const data = Buffer.from(parts[2]!.slice(parts[2]!.indexOf('\r\n\r\n') + 4, -2), 'latin1');
	const id = crypto.randomUUID();
	names.set(id, metadata.name);
	const file = { id, version: '1', name: metadata.name, data };
	files.set(id, file);
	return file;
}

async function device(page: Page, url: string, seed = true) {
	page.setDefaultTimeout(6000);
	page.on('pageerror', error => console.error(error));
	await page.route('**/api/oauth/login', async route => {
		await page.context().addCookies([{ url, name: 'session', value: 'active', httpOnly: true, expires: Date.now() / 1000 + 86400 }]);
		await route.fulfill({ status: 302, headers: { Location: '/app/?drive=connected' } });
	});
	await page.route('**/api/oauth/token*', async route => {
		assert.equal(route.request().method(), 'POST');
		const cookies = await page.context().cookies(url);
		if (expired || !cookies.some(cookie => cookie.name === 'session')) return route.fulfill({ status: 401 });
		await route.fulfill({ json: { access_token: 'test', expires_in: 3600 } });
	});
	await page.route('**/api/oauth/logout', async route => {
		assert.equal(route.request().method(), 'POST');
		await page.context().clearCookies({ name: 'session' });
		await route.fulfill({ status: 204 });
	});
	await page.route('https://www.googleapis.com/**', async route => {
		const request = route.request();
		const path = new URL(request.url()).pathname;
		assert.equal(request.headers().authorization, 'Bearer test');
		if (expired) return route.fulfill({ status: 401 });
		if (path.endsWith('/about')) return route.fulfill({ json: { user: { emailAddress, displayName: emailAddress === 'reader@example.org' ? 'Alex Morgan' : undefined } } });
		const uploadType = new URL(request.url()).searchParams.get('uploadType');
		if (uploadType === 'multipart') {
			const { id, version } = multipart(request.postDataBuffer()!, request.headers()['content-type']!);
			return route.fulfill({ json: { id, version } });
		}
		if (uploadType === 'resumable') {
			const id = request.method() === 'POST' ? crypto.randomUUID() : path.split('/').at(-1)!;
			if (request.method() === 'POST') {
				const metadata = request.postDataJSON();
				assert.deepEqual(metadata.parents, ['appDataFolder']);
				names.set(id, metadata.name);
			}
			return route.fulfill({ headers: { Location: 'https://www.googleapis.com/session/' + id, 'Access-Control-Expose-Headers': 'Location' } });
		}
		if (path.endsWith('/files')) return route.fulfill({ json: { files: Array.from(files.values(), ({ id, version, name }) => ({ id, version, name })) } });
		const id = path.split('/').at(-1)!;
		if (request.method() === 'PUT' || uploadType === 'media') {
			const version = String(Number(files.get(id)?.version ?? 0) + 1);
			files.set(id, { id, version, name: names.get(id)!, data: request.postDataBuffer()! });
			return route.fulfill({ json: { id, version } });
		}
		return route.fulfill({ body: files.get(id)!.data });
	});
	await page.goto(url + 'app/');
	await page.locator('.login').waitFor();
	if (!seed) return '';
	return page.evaluate(async () => {
		const source = '/src';
		const { bookHtml, sha256 } = await import(source + '/book/html.ts');
		const { saveStoredBook, saveStoredCover } = await import(source + '/store/storage.ts');
		const text = 'Where the trees stand beside the river.';
		const html = bookHtml({ text, title: 'Private book', author: '', language: 'en', marks: [], splits: [], chapters: [{ title: 'First', start: 0, end: text.length }] });
		const id = 'upload:' + await sha256(text);
		await saveStoredBook(id, { title: 'Private book', html });
		await saveStoredCover(id, new Blob(['cover']));
		return id;
	});
}

async function focusTyping(page: Page) {
	await page.waitForSelector('#input:focus, #typing-setup[open]', { state: 'attached' });
	if (await page.isVisible('#typing-setup')) await page.keyboard.press('Escape');
	await page.waitForSelector('#input:focus', { state: 'attached' });
}

async function practice(page: Page, book: string, keys: string) {
	await page.evaluate(id => { location.hash = '#/book/' + encodeURIComponent(id) + '/1'; }, book);
	await focusTyping(page);
	await page.keyboard.type(keys, { delay: 30 });
	await page.evaluate(() => { location.hash = '#/'; });
	await page.waitForFunction(() => localStorage.getItem('zen-type:progress'));
}

async function login(page: Page, missingBook = false) {
	await page.locator('.login').click();
	await page.getByRole('button', { name: 'Log in with Google' }).click();
	await page.locator('dialog[open] .status:not(.failed)').filter({ hasText: missingBook ? 'History saved' : 'Last synced' }).waitFor();
}

async function history(page: Page) {
	return page.evaluate(async () => {
		const source = '/src/store';
		const { exportBackup, DB_VERSION } = await import(source + '/storage.ts');
		const { decodeBackup } = await import(source + '/backup.ts');
		const { stores } = await decodeBackup(await exportBackup(), DB_VERSION);
		return [stores.sessions.length, stores.daily.length, stores.progress[0][1].offset, stores.chapters[0][1].attempts];
	});
}

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
try {
	await server.listen();
	const browser = await chromium.launch({ channel: 'chrome' });
	try {
		const first = await browser.newPage();
		const second = await browser.newPage({ viewport: { width: 375, height: 760 }, colorScheme: 'dark' });
		await second.clock.install();
		const url = server.resolvedUrls!.local[0]!;
		const book = await device(first, url);
		await device(second, url);
		await first.evaluate(async () => {
			const source = '/src/settings';
			const { loadSettings, saveSettings } = await import(source + '/settings.ts');
			saveSettings(localStorage, { ...loadSettings(localStorage), fontSize: 1.75 });
		});
		await Promise.all([first, second].map(page => page.context().setOffline(true)));
		await practice(first, book, 'Where ');
		await practice(second, book, 'Where the ');
		await Promise.all([first, second].map(page => page.context().setOffline(false)));
		await login(first);
		await first.locator('.login').filter({ hasText: 'Alex Morgan' }).waitFor();
		const snapshot = await decodeBackup(new Blob([new Uint8Array([...files.values()][0]!.data)]), DB_VERSION);
		assert.equal(snapshot.stores.books, undefined);
		assert.equal(snapshot.stores.covers, undefined);
		assert.ok(!('context' in (snapshot.stores.progress![0]![1] as object)));
		await login(second);
		assert.equal(await second.evaluate(() => JSON.parse(localStorage.getItem('zen-type:settings')!).values.fontSize), 1.75);
		for (const [route, fontSize, shown] of [['#/', 1.5, 'main .book-card'], ['#/book/' + encodeURIComponent(book), 1.25, 'main a[href*="#/book/"]']] as const) {
			await second.evaluate(hash => { location.hash = hash; }, route);
			await second.locator(shown).first().waitFor();
			await second.evaluate(() => {
				const counter = globalThis as unknown as { loadingFlashes: number };
				counter.loadingFlashes = 0;
				new MutationObserver(() => {
					if (document.querySelector('main [role=status]')?.textContent?.startsWith('Loading')) counter.loadingFlashes++;
				}).observe(document.querySelector('main')!, { childList: true, subtree: true, characterData: true });
			});
			await first.evaluate(async size => {
				const source = '/src/settings';
				const { loadSettings, saveSettings } = await import(source + '/settings.ts');
				saveSettings(localStorage, { ...loadSettings(localStorage), fontSize: size });
			}, fontSize);
			await first.getByRole('button', { name: 'Sync now' }).click();
			await first.locator('dialog[open] .status').filter({ hasText: 'Last synced' }).waitFor();
			await second.getByRole('button', { name: 'Sync now' }).click();
			await second.locator('dialog[open] .status').filter({ hasText: 'Last synced' }).waitFor();
			await second.waitForTimeout(300);
			assert.equal(await second.evaluate(() => JSON.parse(localStorage.getItem('zen-type:settings')!).values.fontSize), fontSize);
			// Incoming merges reload the open page in place; a remount would flash its loading state.
			assert.equal(await second.evaluate(() => (globalThis as unknown as { loadingFlashes: number }).loadingFlashes), 0, 'Sync flashed the loading state on ' + route);
			assert.ok(await second.locator(shown).count() > 0);
		}
		await second.evaluate(() => { location.hash = '#/'; });
		assert.equal(files.size, 2);
		await first.getByRole('button', { name: 'Sync now' }).click();
		await first.getByRole('button', { name: 'Sync now' }).click();
		await first.locator('dialog[open] .status').filter({ hasText: 'Last synced' }).waitFor();
		const totals = await history(first);
		assert.deepEqual(totals, await history(second));
		assert.deepEqual(totals.slice(0, 3), [2, 2, 10]);
		await first.getByRole('button', { name: 'Progress + books' }).click();
		await first.locator('dialog[open] .status').filter({ hasText: 'Last synced' }).waitFor();
		assert.equal(files.size, 3);
		await first.reload();
		await first.locator('.login').filter({ hasText: 'Alex Morgan' }).waitFor();
		await first.locator('.login').click();
		await first.getByRole('button', { name: 'Log out' }).waitFor();
		await first.getByRole('button', { name: 'Progress + books', pressed: true }).waitFor();
		await first.locator('dialog[open] .status').filter({ hasText: 'Last synced' }).waitFor();
		const third = await browser.newPage();
		await device(third, url, false);
		await login(third, true);
		assert.equal(await third.locator('.book-card__title').filter({ hasText: 'Private book' }).count(), 0);
		await third.getByRole('button', { name: 'Progress + books' }).click();
		await third.locator('dialog[open] .status').filter({ hasText: 'Last synced' }).waitFor();
		await third.locator('.book-card__title').filter({ hasText: 'Private book' }).waitFor();
		assert.deepEqual(await history(third), totals);
		const uploads = Array.from(files.values(), file => file.version);
		await third.context().setOffline(true);
		await third.evaluate(async () => {
			const source = '/src/store';
			const { saveLastChapter } = await import(source + '/storage.ts');
			await saveLastChapter('offline-book', 3);
		});
		await third.getByRole('button', { name: 'Sync now' }).click();
		await third.locator('dialog[open] .status').filter({ hasText: 'Offline' }).waitFor();
		assert.deepEqual(Array.from(files.values(), file => file.version), uploads);
		await third.context().setOffline(false);
		await third.locator('dialog[open] .status').filter({ hasText: 'Last synced' }).waitFor();
		await second.getByRole('button', { name: 'Sync now' }).click();
		await second.locator('dialog[open] .status').filter({ hasText: 'Last synced' }).waitFor();
		assert.equal(await second.evaluate(async () => {
			const source = '/src/store';
			const { loadLastChapter } = await import(source + '/storage.ts');
			return loadLastChapter('offline-book');
		}), 3);
		await third.getByRole('button', { name: 'Log out' }).click();
		await third.getByRole('button', { name: 'Continue offline' }).waitFor();
		assert.equal((await third.context().cookies(url)).length, 0);
		await third.reload();
		await third.getByRole('button', { name: 'Log in', exact: true }).waitFor();
		assert.deepEqual(await history(third), totals);
		const renewal = second.waitForRequest('**/api/oauth/token');
		await second.clock.fastForward(3_601_000);
		await renewal;
		await second.locator('dialog[open] .status').filter({ hasText: 'Last synced' }).waitFor();
		await second.reload();
		await second.locator('.login').click();
		await second.locator('dialog[open] .status').filter({ hasText: 'Last synced' }).waitFor();
		expired = true;
		const bypass = first.waitForRequest('**/api/oauth/token?refresh=1');
		await first.getByRole('button', { name: 'Sync now' }).click();
		await bypass;
		await first.getByRole('button', { name: 'Reconnect Google Drive' }).waitFor();
		await first.reload();
		await first.locator('.login').click();
		await first.getByRole('button', { name: 'Reconnect Google Drive' }).waitFor();
		await first.getByRole('button', { name: 'Progress + books', pressed: true }).waitFor();
		assert.deepEqual(await history(first), totals);
		expired = false;
		emailAddress = 'another@example.org';
		await first.getByRole('button', { name: 'Reconnect Google Drive' }).click();
		await first.locator('.login').filter({ hasText: emailAddress }).waitFor();
		await first.getByRole('button', { name: 'Progress', exact: true, pressed: true }).waitFor();
		await first.locator('dialog[open] .status').filter({ hasText: 'Last synced' }).waitFor();
		const profile = await mkdtemp(join(tmpdir(), 'zen-type-drive-'));
		try {
			for (const restart of [false, true]) {
				const context = await chromium.launchPersistentContext(profile, { channel: 'chrome' });
				try {
					const page = context.pages()[0]!;
					await device(page, url, false);
					if (!restart) {
						await login(page, true);
						await page.getByRole('button', { name: 'Progress + books' }).click();
					}
					else {
						await page.locator('.login').click();
						await page.getByRole('button', { name: 'Progress + books', pressed: true }).waitFor();
						await page.getByRole('button', { name: 'Progress', exact: true }).click();
						await page.getByRole('button', { name: 'Progress', exact: true, pressed: true }).waitFor();
					}
					await page.locator('dialog[open] .status').filter({ hasText: 'Last synced' }).waitFor();
				}
				finally {
					await context.close();
				}
			}
		}
		finally {
			await rm(profile, { recursive: true, force: true });
		}
		await Promise.all([first.close(), second.close(), third.close()]);
		files.clear();
		const sendingBrowser = await browser.newContext();
		const sender = await sendingBrowser.newPage();
		const receivingBrowser = await browser.newContext();
		const receiver = await receivingBrowser.newPage();
		await device(sender, url);
		await device(receiver, url);
		await login(sender);
		await login(receiver);
		const reader = url + 'app/#/book/' + encodeURIComponent(book) + '/1';
		await sender.keyboard.press('Escape');
		await sender.goto(reader);
		await focusTyping(sender);
		await sender.keyboard.type('Where the ', { delay: 30 });
		await sender.waitForTimeout(1500);
		await sender.close();
		const sent = await Promise.all([...files.values()].map(file => decodeBackup(new Blob([new Uint8Array(file.data)]), DB_VERSION)));
		assert.ok(sent.some(snapshot => snapshot.stores.progress?.length), 'The sender closed without uploading progress');
		await receiver.goto(reader);
		await receiver.reload();
		await focusTyping(receiver);
		await receiver.waitForFunction(() => CSS.highlights.get('correct')?.size);
		assert.equal(await receiver.evaluate(async bookId => {
			const source = '/src/store';
			const { loadProgress } = await import(source + '/storage.ts');
			return (await loadProgress(bookId, 0)).offset;
		}, book), 10);
		await receiver.keyboard.type('trees ', { delay: 30 });
		await receiver.goto(url + 'app/#/');
		await receiver.waitForFunction(() => localStorage.getItem('zen-type:progress'));
		assert.equal((await history(receiver))[2], 16);
		await receiver.goto(reader);
		await focusTyping(receiver);
		await receiver.keyboard.type('stand ', { delay: 30 });
		// Chrome can deliver keepalive requests after the page and its Playwright routes are gone.
		const endpoint = createHttpServer(async (request, response) => {
			response.setHeader('Access-Control-Allow-Origin', new URL(url).origin);
			response.setHeader('Access-Control-Allow-Headers', 'authorization,content-type');
			if (request.method === 'OPTIONS') return response.end();
			const { id, version, data } = multipart(await buffer(request), request.headers['content-type']!);
			endpoint.emit('position', new Blob([new Uint8Array(data)]));
			response.end(JSON.stringify({ id, version }));
		});
		endpoint.listen(0, '127.0.0.1');
		try {
			await once(endpoint, 'listening');
			const address = endpoint.address();
			assert.ok(address && typeof address !== 'string');
			await receiver.evaluate(port => {
				const send = window.fetch;
				window.fetch = (_url, options) => send('http://127.0.0.1:' + port, options);
			}, address.port);
			await receiver.unrouteAll();
			const received = once(endpoint, 'position', { signal: AbortSignal.timeout(3000) });
			await receiver.close({ runBeforeUnload: true });
			const latest = await decodeBackup((await received)[0], DB_VERSION);
			assert.equal((latest.stores.progress![0]![1] as { offset: number }).offset, 22);
			assert.ok(!('context' in (latest.stores.progress![0]![1] as object)));
			const reopened = await sendingBrowser.newPage();
			await device(reopened, url, false);
			await reopened.goto(reader);
			await reopened.waitForFunction(() => {
				const ranges = CSS.highlights.get('correct');
				return ranges && Array.from(ranges, range => range.toString()).join('').length === 22;
			});
			await reopened.keyboard.type('beside ', { delay: 30 });
			await reopened.goto(url + 'app/#/');
			await reopened.waitForFunction(async bookId => {
				const source = '/src/store';
				const { loadProgress } = await import(source + '/storage.ts');
				return (await loadProgress(bookId, 0))?.offset === 29;
			}, book);
			assert.equal((await history(reopened))[2], 29);
		}
		finally {
			endpoint.close();
			await receivingBrowser.close();
			await sendingBrowser.close();
		}
		console.log('Cross-browser typing and close, offline practice, sync, settings, book opt-in, restart, refresh, reconnect, account change, logout and expiry passed.');
	}
	finally {
		await browser.close();
	}
}
finally {
	await server.close();
}
