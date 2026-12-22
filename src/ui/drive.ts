import { loadBook, uploadPrefix } from '../book/books.ts';
import { bookHtml, parseBook, type CleanBook } from '../book/html.ts';
import { loadSettings, parseSettings, serializeSettings, SETTINGS_STORAGE_KEY, SETTINGS_UPDATED_KEY } from '../settings/settings.ts';
import { BACKUP_FORMAT, BACKUP_FORMAT_VERSION, decodeBackup, toJsonValue } from '../store/backup.ts';
import { DB_VERSION, LAST_CHAPTER_PREFIX, mergeSnapshot, needsSyncRebuild, rebuildAggregates, syncSnapshot, type ProgressRecord } from '../store/storage.ts';
import { gzipSync } from 'fflate';

const GOOGLE_API = 'https://www.googleapis.com';
const DRIVE = GOOGLE_API + '/drive/v3';
const FOLDER = 'appDataFolder';
const HISTORY = 'zen-type-history-';
const POSITION = 'zen-type-position-';
const KEEPALIVE_LIMIT = 64 * 1024;
const SIMPLE_UPLOAD_LIMIT = 5_000_000;
const UPLOAD = GOOGLE_API + '/upload/drive/v3/files';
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
	private positionFile: DriveFile | undefined;
	private historyFile: DriveFile | undefined;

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

	// A closing tab cannot wait for IndexedDB, a file listing and a resumable upload.
	async savePosition(record: ProgressRecord): Promise<void> {
		const { context, ...progress } = record;
		const header = { format: BACKUP_FORMAT, formatVersion: BACKUP_FORMAT_VERSION, schemaVersion: DB_VERSION, exportedAt: Date.now(), deviceId: null };
		const chapter = { name: LAST_CHAPTER_PREFIX + record.bookId, value: record.chapter, updatedAt: record.updatedAt };
		const stores = { progress: [[[record.bookId, record.chapter], await toJsonValue(progress)]], sessions: [], rawChunks: [], daily: [], meta: [[chapter.name, chapter]] };
		const bytes = gzipSync(new TextEncoder().encode(JSON.stringify({ header, stores })));
		const data = new Blob([new Uint8Array(bytes)], { type: 'application/gzip' });
		this.positionFile = await this.upload(POSITION + this.installation, this.positionFile, data, true);
	}

	private async upload(name: string, file: DriveFile | undefined, data: Blob, leaving = false): Promise<DriveFile> {
		const path = file ? '/' + encodeURIComponent(file.id) : '';
		const metadata = JSON.stringify(file ? {} : { name, parents: [FOLDER] });
		let response: Response;
		if (data.size <= SIMPLE_UPLOAD_LIMIT) {
			const boundary = crypto.randomUUID();
			const body = file ? data : new Blob([
				`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${data.type}\r\n\r\n`,
				data, `\r\n--${boundary}--\r\n`,
			], { type: 'multipart/related; boundary=' + boundary });
			const type = file ? 'media' : 'multipart';
			response = await this.request(UPLOAD + path + '?uploadType=' + type + '&fields=id,version', {
				method: file ? 'PATCH' : 'POST', body, keepalive: leaving && body.size <= KEEPALIVE_LIMIT,
			});
		}
		else {
			const session = await this.request(UPLOAD + path + '?uploadType=resumable&fields=id,version', {
				method: file ? 'PATCH' : 'POST',
				headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': data.type },
				body: metadata,
			});
			const location = session.headers.get('Location');
			if (!location || new URL(location).origin !== GOOGLE_API) throw new Error('Invalid Drive upload address.');
			response = await this.request(location, { method: 'PUT', body: data });
		}
		const result: DriveFile = await response.json();
		this.versions.set(result.id, result.version);
		return result;
	}

	async sync(options: { includeBooks: boolean; upload: boolean; uploadBooks: boolean; canMerge: () => boolean; refresh: () => void }): Promise<boolean> {
		const { includeBooks, upload, uploadBooks, canMerge, refresh } = options;
		// During active typing the writer only needs its own upload target.
		const listing = canMerge() || !this.historyFile || uploadBooks;
		const files = listing ? await this.list() : [];
		if (listing) {
			this.positionFile = files.find(file => file.name === POSITION + this.installation);
			this.historyFile = files.find(file => file.name === HISTORY + this.installation);
			files.sort((left, right) => Number(right.name.startsWith(POSITION)) - Number(left.name.startsWith(POSITION)));
		}
		for (const file of files) {
			const books = file.name.startsWith(BOOKS);
			if (books ? !includeBooks : !file.name.startsWith(HISTORY) && !file.name.startsWith(POSITION)) continue;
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
			this.historyFile = await this.upload(HISTORY + this.installation, this.historyFile, await syncSnapshot(false, settings));
			if (includeBooks && uploadBooks) {
				const name = BOOKS + this.installation;
				await this.upload(name, files.find(file => file.name === name), await syncSnapshot(true));
			}
		}
		return needsSyncRebuild();
	}
}
