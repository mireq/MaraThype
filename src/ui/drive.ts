import { loadBook, uploadPrefix } from '../book/books.ts';
import { bookHtml, parseBook, type CleanBook } from '../book/html.ts';
import { loadSettings, parseSettings, serializeSettings, SETTINGS_STORAGE_KEY, SETTINGS_UPDATED_KEY } from '../settings/settings.ts';
import { decodeBackup } from '../store/backup.ts';
import { DB_VERSION, mergeSnapshot, needsSyncRebuild, rebuildAggregates, syncSnapshot } from '../store/storage.ts';

const GOOGLE_API = 'https://www.googleapis.com';
const DRIVE = GOOGLE_API + '/drive/v3';
const FOLDER = 'appDataFolder';
const HISTORY = 'zen-type-history-';
const BOOKS = 'zen-type-books-';
const INSTALLATION = 'zen-type:drive-installation';

interface DriveFile {
	id: string;
	name: string;
	version: string;
}

export class AuthorizationExpired extends Error {}

export class Drive {
	private readonly token: string;
	private readonly versions = new Map<string, string>();
	private readonly installation: string;

	constructor(token: string) {
		this.token = token;
		this.installation = localStorage.getItem(INSTALLATION) ?? crypto.randomUUID();
		localStorage.setItem(INSTALLATION, this.installation);
	}

	private async request(url: string, options: RequestInit = {}): Promise<Response> {
		const response = await fetch(url, {
			...options,
			headers: { ...options.headers, Authorization: 'Bearer ' + this.token },
			signal: AbortSignal.timeout(60_000),
		});
		if (response.status === 401) throw new AuthorizationExpired();
		if (!response.ok) throw new Error(`Google Drive returned HTTP ${response.status}. Your local data is safe.`);
		return response;
	}

	async account(): Promise<{ emailAddress?: string; displayName?: string }> {
		const response = await this.request(DRIVE + '/about?fields=user(emailAddress,displayName)');
		const { user } = await response.json();
		return user;
	}

	private async list(): Promise<DriveFile[]> {
		const files: DriveFile[] = [];
		const query = new URLSearchParams({ spaces: FOLDER, q: 'trashed = false', fields: 'nextPageToken,files(id,name,version)' });
		do {
			const response = await this.request(DRIVE + '/files?' + query);
			const page = await response.json();
			files.push(...page.files);
			if (!page.nextPageToken) break;
			query.set('pageToken', page.nextPageToken);
		} while (true);
		return files;
	}

	private async upload(name: string, file: DriveFile | undefined, data: Blob): Promise<void> {
		const path = file ? '/' + encodeURIComponent(file.id) : '';
		const response = await this.request(GOOGLE_API + '/upload/drive/v3/files' + path + '?uploadType=resumable&fields=id,version', {
			method: file ? 'PATCH' : 'POST',
			headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': data.type },
			body: JSON.stringify(file ? {} : { name, parents: [FOLDER] }),
		});
		const location = response.headers.get('Location');
		if (!location || new URL(location).origin !== GOOGLE_API) throw new Error('Invalid Drive upload address.');
		const uploaded = await this.request(location, { method: 'PUT', body: data });
		const result: DriveFile = await uploaded.json();
		this.versions.set(result.id, result.version);
	}

	async sync(options: { includeBooks: boolean; upload: boolean; uploadBooks: boolean; canMerge: () => boolean; refresh: () => void }): Promise<boolean> {
		const { includeBooks, upload, uploadBooks, canMerge, refresh } = options;
		const files = await this.list();
		for (const file of files) {
			const books = file.name.startsWith(BOOKS);
			if (books ? !includeBooks : !file.name.startsWith(HISTORY)) continue;
			if (!canMerge() || this.versions.get(file.id) === file.version) continue;
			const response = await this.request(DRIVE + '/files/' + encodeURIComponent(file.id) + '?alt=media');
			const snapshot = await decodeBackup(await response.blob(), DB_VERSION);
			if (snapshot.header.schemaVersion !== DB_VERSION) throw new Error('Drive data needs a schema upgrade.');
			if (books) {
				for (const [key, record] of snapshot.stores.books ?? []) {
					const book = record as CleanBook | { title: string; html: string };
					const parsed = await parseBook('html' in book ? book.html : bookHtml(book));
					if (typeof book.title !== 'string' || key !== uploadPrefix + parsed.textHash) throw new Error('Invalid Drive book.');
				}
			}
			let remoteSettings: { updatedAt: number; text: string } | undefined;
			if (!books && snapshot.settings) {
				const { updatedAt, text } = JSON.parse(snapshot.settings);
				const settings = typeof text === 'string' && parseSettings(text);
				if (!settings || !Number.isFinite(updatedAt)) throw new Error('Invalid Drive settings.');
				remoteSettings = { updatedAt, text: serializeSettings(settings) };
			}
			if (!canMerge()) break;
			let changed = await mergeSnapshot(snapshot.stores, books);
			if (remoteSettings && remoteSettings.updatedAt > Number(localStorage.getItem(SETTINGS_UPDATED_KEY))) {
				localStorage.setItem(SETTINGS_STORAGE_KEY, remoteSettings.text);
				localStorage.setItem(SETTINGS_UPDATED_KEY, String(remoteSettings.updatedAt));
				changed = true;
			}
			if (changed) refresh();
			this.versions.set(file.id, file.version);
		}
		if (canMerge() && await needsSyncRebuild()) {
			await rebuildAggregates(id => loadBook(id), true);
			refresh();
		}
		// shortcut: upload full history per installation, split into chunks if snapshots outgrow browser memory.
		if (upload) {
			const settings = JSON.stringify({
				updatedAt: Number(localStorage.getItem(SETTINGS_UPDATED_KEY)),
				text: serializeSettings(loadSettings(localStorage)),
			});
			for (const prefix of includeBooks && uploadBooks ? [HISTORY, BOOKS] : [HISTORY]) {
				const name = prefix + this.installation;
				const data = await syncSnapshot(prefix === BOOKS, prefix === HISTORY ? settings : undefined);
				await this.upload(name, files.find(file => file.name === name), data);
			}
		}
		return needsSyncRebuild();
	}
}
