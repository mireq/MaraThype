import assert from 'node:assert/strict';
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
		if (path.startsWith('/upload/')) {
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
		if (request.method() === 'PUT') {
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

async function practice(page: Page, book: string, keys: string) {
	await page.evaluate(id => { location.hash = '#/book/' + encodeURIComponent(id) + '/1'; }, book);
	await page.waitForFunction(() => document.activeElement?.closest('#app'));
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
		console.log('Offline practice, sync, settings, book opt-in, browser restart, refresh, reconnect, account change, logout and expiry passed.');
	}
	finally {
		await browser.close();
	}
}
finally {
	await server.close();
}
