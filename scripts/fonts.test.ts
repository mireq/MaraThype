import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localizeFontCss } from './fonts.ts';

test('localizeFontCss points every font at a local file and lists each download once', () => {
	const css = `@font-face { font-family: 'Inter'; src: url(https://fonts.gstatic.com/s/inter/v20/abc.woff2) format('woff2'); }
@font-face { font-family: 'Inter'; src: url(https://fonts.gstatic.com/s/inter/v20/abc.woff2) format('woff2'); }
@font-face { font-family: 'Literata'; src: url(https://fonts.gstatic.com/s/literata/v40/abc.woff2) format('woff2'); }`;
	const { css: localCss, files } = localizeFontCss(css);
	assert.doesNotMatch(localCss, /https:/);
	assert.match(localCss, /url\(\.\/inter-abc\.woff2\)/);
	assert.match(localCss, /url\(\.\/literata-abc\.woff2\)/);
	assert.deepEqual(files.map(file => file.name), ['inter-abc.woff2', 'literata-abc.woff2']);
});
