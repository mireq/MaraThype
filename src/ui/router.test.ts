import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRoute, routeHash, type Route } from './router.ts';

test('parses every screen', () => {
	assert.deepEqual(parseRoute(''), { screen: 'home' });
	assert.deepEqual(parseRoute('#/'), { screen: 'home' });
	assert.deepEqual(parseRoute('#/library?shelf=uploaded'), { screen: 'library' });
	assert.deepEqual(parseRoute('#/about'), { screen: 'about' });
	assert.deepEqual(parseRoute('#/stats'), { screen: 'stats' });
	assert.deepEqual(parseRoute('#/stats/upload%3Aabc/2'), { screen: 'stats', scope: { bookId: 'upload:abc', chapter: 1 } });
	assert.deepEqual(parseRoute('#/book/upload%3Aabc'),{ screen: 'book', bookId: 'upload:abc' });
	assert.deepEqual(parseRoute('#/book/1984/4'), { screen: 'typing', bookId: '1984', chapter: 3 });
});

test('rejects unknown and malformed paths', () => {
	for (const hash of ['#/nope', '#/settings', '#/library/x', '#/stats/a', '#/stats/a/0', '#/stats/a/1/b', '#/session', '#/book', '#/book/a/0', '#/book/a/01', '#/book/a/x', '#/book/a/1/b', '#/book/%E0'])
		assert.deepEqual(parseRoute(hash), { screen: 'missing' }, hash);
});

test('hash round trips', () => {
	const routes: Route[] = [{ screen: 'home' }, { screen: 'library' }, { screen: 'book', bookId: 'upload:a/b' }, { screen: 'typing', bookId: 'x y', chapter: 0 }, { screen: 'stats', scope: { bookId: 'upload:a/b', chapter: 2 } }];
	routes.push({ screen: 'typing', bookId: 'upload:a/b', settings: true }, { screen: 'typing', bookId: 'x y', chapter: 0, settings: true });
	routes.push({ screen: 'typing', bookId: 'x y', chapter: 2, read: true }, { screen: 'typing', bookId: 'x y', chapter: 0, settings: true, read: true });
	for (const route of routes) assert.deepEqual(parseRoute(routeHash(route)), route);
});
