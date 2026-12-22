// Credentials must never enter book backups or sync snapshots.
export async function renewAccess(rejected: boolean): Promise<{ access_token: string; expires_in: number } | undefined> {
	const url = rejected ? '/api/oauth/token?refresh=1' : '/api/oauth/token';
	const response = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(20_000) });
	if (response.status === 401) return;
	if (!response.ok) throw new Error('Could not renew Google Drive access. Sync will retry.');
	const token = await response.json();
	if (typeof token.access_token !== 'string' || !token.access_token || !Number.isFinite(token.expires_in) || token.expires_in <= 0) {
		throw new Error('Invalid Google Drive authorization response.');
	}
	return token;
}

export async function logout(): Promise<void> {
	const response = await fetch('/api/oauth/logout', { method: 'POST', signal: AbortSignal.timeout(20_000) });
	if (response.status !== 204) throw new Error('Could not log out. Try again when online.');
}
