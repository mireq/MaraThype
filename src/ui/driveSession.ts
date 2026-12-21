const DATABASE = 'zen-type:drive';
const TOKENS = 'tokens';
const CIPHER = 'AES-GCM';

interface StoredToken {
	account: string;
	expiresAt: number;
	key: CryptoKey;
	iv: Uint8Array<ArrayBuffer>;
	ciphertext: ArrayBuffer;
}

// Credentials must never enter book backups or sync snapshots.
async function tokenStore(clientId: string, value?: StoredToken | null): Promise<StoredToken | undefined> {
	const database = await new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open(DATABASE, 1);
		request.onupgradeneeded = () => request.result.createObjectStore(TOKENS);
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
	try {
		return await new Promise<StoredToken | undefined>((resolve, reject) => {
			const transaction = database.transaction(TOKENS, value === undefined ? 'readonly' : 'readwrite');
			const store = transaction.objectStore(TOKENS);
			const read = value === undefined ? store.get(clientId) : undefined;
			if (value === null) store.delete(clientId);
			else if (value) store.put(value, clientId);
			transaction.oncomplete = () => resolve(read?.result);
			transaction.onabort = () => reject(transaction.error);
		});
	}
	finally {
		database.close();
	}
}

export async function clearToken(clientId: string): Promise<void> {
	await tokenStore(clientId, null);
}

export async function saveToken(clientId: string, account: string, expiresAt: number, token: string): Promise<void> {
	const key = await crypto.subtle.generateKey({ name: CIPHER, length: 256 }, false, ['encrypt', 'decrypt']);
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const ciphertext = await crypto.subtle.encrypt({ name: CIPHER, iv }, key, new TextEncoder().encode(token));
	await tokenStore(clientId, { account, expiresAt, key, iv, ciphertext });
}

export async function loadToken(clientId: string, account: string, expiresAt: number): Promise<string | undefined> {
	const stored = await tokenStore(clientId);
	if (!stored || stored.account !== account || stored.expiresAt !== expiresAt) return;
	const { key, iv, ciphertext } = stored;
	const data = await crypto.subtle.decrypt({ name: CIPHER, iv }, key, ciphertext);
	return new TextDecoder().decode(data);
}
