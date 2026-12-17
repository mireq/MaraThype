/** Screen addressed by the location hash. `chapter` is a 0-based index; the URL shows it 1-based. */
export type Route =
	| { screen: 'home' }
	| { screen: 'library' }
	| { screen: 'book'; bookId: string }
	| { screen: 'typing'; bookId: string; chapter: number }
	| { screen: 'about' }
	| { screen: 'missing' };

// Settings are a panel beside the book, not a screen.
const SINGLE_SCREENS = new Set(['library', 'about']);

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
	if (SINGLE_SCREENS.has(first) && bookId === undefined) return { screen: first as 'library' | 'about' };
	if (first !== 'book' || bookId === undefined || rest.length) return { screen: 'missing' };
	if (chapter === undefined) return { screen: 'book', bookId };
	if (!/^[1-9]\d*$/.test(chapter)) return { screen: 'missing' };
	return { screen: 'typing', bookId, chapter: Number(chapter) - 1 };
}

export function routeHash(route: Route): string {
	switch (route.screen) {
		case 'home': case 'missing': return '#/';
		case 'book': return `#/book/${encodeURIComponent(route.bookId)}`;
		case 'typing': return `#/book/${encodeURIComponent(route.bookId)}/${route.chapter + 1}`;
		default: return `#/${route.screen}`;
	}
}
