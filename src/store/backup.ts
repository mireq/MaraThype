/**
 * Backup file (S6): every IndexedDB store as JSON, gzipped when the browser can.
 * The header's `schemaVersion` is the database version the records were read at; import runs the same `migrations` in `storage.ts` on them, so every schema step must also upgrade imported data.
 */

export const BACKUP_FORMAT = 'zen-type-backup';
/** Version of the file layout and value encoding below, apart from the database schema. A layout change appends a conversion of old files in `decodeBackup` and bumps it. */
export const BACKUP_FORMAT_VERSION = 1;

export interface BackupHeader {
	format: typeof BACKUP_FORMAT;
	formatVersion: number;
	schemaVersion: number;
	exportedAt: number;
	deviceId: string | null;
}

/** Records of one store as [key, value] pairs; keys of stores with a key path repeat the key inside the value. */
export type StoreRecords = [key: IDBValidKey, value: unknown][];

export interface Backup {
	header: BackupHeader;
	stores: Record<string, StoreRecords>;
	/** `serializeSettings` text (U10.7); stored as its JSON object in the file. Optional, so old files and old apps still read the file without a format bump. */
	settings: string | undefined;
}

// Persisted tag names: never rename.
const TYPED_ARRAYS = { Uint8Array, Uint16Array, Uint32Array, Float64Array } as const;
type TypedArrayName = keyof typeof TYPED_ARRAYS;
const BYTES_TAG = '$bytes';
const BLOB_TAG = '$blob';

/** JSON-safe copy of an IndexedDB value: typed arrays and Blobs become tagged base64 objects. */
export async function toJsonValue(value: unknown): Promise<unknown> {
	if (value instanceof Blob) return { [BLOB_TAG]: toBase64(new Uint8Array(await value.arrayBuffer())), type: value.type };
	if (ArrayBuffer.isView(value)) {
		const name = value.constructor.name;
		if (!(name in TYPED_ARRAYS)) throw new Error(`Cannot back up a ${name}`);
		// shortcut: multi-byte arrays keep the platform byte order, little-endian on every browser platform; write big-endian explicitly if one appears.
		return { [BYTES_TAG]: toBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)), type: name };
	}
	if (Array.isArray(value)) return Promise.all(value.map(toJsonValue));
	if (value !== null && typeof value === 'object') {
		const result: Record<string, unknown> = {};
		for (const [key, item] of Object.entries(value)) result[key] = await toJsonValue(item);
		return result;
	}
	return value;
}

/** Reverse of `toJsonValue`. */
export function fromJsonValue(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(fromJsonValue);
	if (value === null || typeof value !== 'object') return value;
	const record = value as Record<string, unknown>;
	if (typeof record[BLOB_TAG] === 'string') return new Blob([fromBase64(record[BLOB_TAG])], { type: String(record.type ?? '') });
	if (typeof record[BYTES_TAG] === 'string') {
		const name = record.type as TypedArrayName;
		if (!Object.hasOwn(TYPED_ARRAYS, name)) throw new Error(`Unknown array type ${String(name)} in backup`);
		const bytes = fromBase64(record[BYTES_TAG]);
		if (bytes.byteLength % TYPED_ARRAYS[name].BYTES_PER_ELEMENT) throw new Error('The backup contains a truncated array.');
		return name === 'Uint8Array' ? bytes : new TYPED_ARRAYS[name](bytes.buffer, 0, bytes.byteLength / TYPED_ARRAYS[name].BYTES_PER_ELEMENT);
	}
	return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, fromJsonValue(item)]));
}

function toBase64(bytes: Uint8Array): string {
	let binary = '';
	// Chunks keep `fromCharCode` under the argument limit.
	for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(binary);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
	return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}

/** Backup file: gzip when `CompressionStream` exists, else plain JSON (S6.7); the Blob type tells which. */
export async function encodeBackup(backup: Backup): Promise<Blob> {
	const stores: Record<string, unknown> = {};
	for (const [name, records] of Object.entries(backup.stores)) stores[name] = await toJsonValue(records);
	const settings = backup.settings === undefined ? undefined : JSON.parse(backup.settings) as unknown;
	const json = new Blob([JSON.stringify({ header: backup.header, stores, settings })], { type: 'application/json' });
	if (typeof CompressionStream === 'undefined') return json;
	return new Response(json.stream().pipeThrough(new CompressionStream('gzip')), { headers: { 'Content-Type': 'application/gzip' } }).blob();
}

/** Reads a backup file, gzipped or plain; throws a message for the user when the file is not a backup or is newer than the app. */
export async function decodeBackup(file: Blob, appSchemaVersion: number): Promise<Backup> {
	const magic = new Uint8Array(await file.slice(0, 2).arrayBuffer());
	const gzipped = magic[0] === 0x1f && magic[1] === 0x8b;
	if (gzipped && typeof DecompressionStream === 'undefined') throw new Error('This browser cannot unpack gzipped backups.');
	let parsed: unknown;
	try {
		parsed = JSON.parse(await (gzipped ? new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text() : file.text()));
	}
	catch {
		throw new Error('The file is not a Zen Type backup.');
	}
	const { header, stores, settings } = (parsed ?? {}) as Partial<Omit<Backup, 'settings'>> & { settings?: unknown };
	if (header?.format !== BACKUP_FORMAT || !stores || typeof stores !== 'object' || Array.isArray(stores)) throw new Error('The file is not a Zen Type backup.');
	const { formatVersion, schemaVersion } = header;
	if (!Number.isInteger(formatVersion) || !Number.isInteger(schemaVersion) || formatVersion < 1 || schemaVersion < 1) throw new Error('The backup header is damaged.');
	if (formatVersion > BACKUP_FORMAT_VERSION || schemaVersion > appSchemaVersion) throw new Error('The backup comes from a newer version of Zen Type. Update the app, then import it again.');
	if (!Number.isFinite(header.exportedAt) || !Number.isFinite(new Date(header.exportedAt).getTime()) || (header.deviceId !== null && typeof header.deviceId !== 'string')) throw new Error('The backup header is damaged.');
	const decoded: Record<string, StoreRecords> = Object.create(null);
	for (const [name, records] of Object.entries(stores)) {
		if (!Array.isArray(records) || !records.every((record) => Array.isArray(record) && record.length === 2)) throw new Error(`The backup store ${name} is damaged.`);
		decoded[name] = fromJsonValue(records) as StoreRecords;
	}
	return { header, stores: decoded, settings: settings === undefined ? undefined : JSON.stringify(settings) };
}
