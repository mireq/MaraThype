/** Screen addressed by the location hash. `chapter` is a 0-based index; the URL shows it 1-based. */
export type Route =
	| { screen: 'home' }
	| { screen: 'library' }
	| { screen: 'book'; bookId: string }
	// `read` opens the chapter as pages to read; typing progress stays where it was (U11).
	| { screen: 'typing'; bookId: string; chapter: number; settings?: true; read?: true }
	| { screen: 'typing'; bookId: string; settings: true; chapter?: undefined }
	| { screen: 'stats'; scope?: { bookId: string; chapter: number } }
	| { screen: 'about' }
	| { screen: 'missing' };

// Settings are a panel beside the book, not a screen.
const SINGLE_SCREENS = new Set(['library', 'stats', 'about']);

export function parseRoute(hash: string): Route {
	let parts: string[];
	try {
		parts = hash.replace(/^#/, '').split('?')[0]!.split('/').filter(Boolean).map(decodeURIComponent);
	}
	catch {
		return { screen: 'missing' };
	}
	const [first, bookId, chapter, ...rest] = parts;
	if (first === undefined) return { screen: 'home' };
	if (SINGLE_SCREENS.has(first) && bookId === undefined) return { screen: first as 'library' | 'stats' | 'about' };
	if (first === 'stats' && chapter !== undefined && /^[1-9]\d*$/.test(chapter) && !rest.length) return { screen: 'stats', scope: { bookId: bookId!, chapter: Number(chapter) - 1 } };
	if (first !== 'book' || bookId === undefined || rest.length) return { screen: 'missing' };
	const query = new URLSearchParams(hash.split('?')[1]);
	const panel = query.has('settings') ? { settings: true as const } : {};
	if (chapter === undefined) return panel.settings ? { screen: 'typing', bookId, settings: true } : { screen: 'book', bookId };
	if (!/^[1-9]\d*$/.test(chapter)) return { screen: 'missing' };
	return { screen: 'typing', bookId, chapter: Number(chapter) - 1, ...panel, ...(query.has('read') && { read: true as const }) };
}

export function routeHash(route: Route): string {
	switch (route.screen) {
		case 'home': case 'missing': return '#/';
		case 'book': return `#/book/${encodeURIComponent(route.bookId)}`;
		case 'typing': {
			const chapter = route.chapter === undefined ? '' : `/${route.chapter + 1}`;
			const query = [route.settings && 'settings', route.chapter !== undefined && route.read && 'read'].filter(Boolean).join('&');
			return `#/book/${encodeURIComponent(route.bookId)}${chapter}${query ? `?${query}` : ''}`;
		}
		case 'stats': return route.scope ? `#/stats/${encodeURIComponent(route.scope.bookId)}/${route.scope.chapter + 1}` : '#/stats';
		default: return `#/${route.screen}`;
	}
}
