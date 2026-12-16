import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookFontFile, fontsourceCss, localizeFontCss } from './fonts.ts';

test('bookFontFile picks the upright latin Literata face', () => {
	const face = (subset: string, family: string, style: string, file: string) =>
		`/* ${subset} */\n@font-face {\n  font-family: '${family}';\n  font-style: ${style};\n  font-weight: 300 700;\n  src: url(./${file}) format('woff2');\n}\n`;
	const css = face('latin', 'Inter', 'normal', 'inter.woff2') + face('latin', 'Literata', 'italic', 'literata-italic.woff2')
		+ face('latin-ext', 'Literata', 'normal', 'literata-ext.woff2') + face('latin', 'Literata', 'normal', 'literata-latin.woff2');
	assert.equal(bookFontFile(css), 'literata-latin.woff2');
	assert.throws(() => bookFontFile(face('latin', 'Inter', 'normal', 'inter.woff2')));
});

test('fontsourceCss writes one regular face per subset with its unicode range', () => {
	const variant = (subset: string) => ({ url: { woff2: `https://cdn.example/x/${subset}-400-normal.woff2` } });
	const { css, files } = fontsourceCss({
		id: 'open-dyslexic',
		family: 'OpenDyslexic',
		unicodeRange: { 'latin-ext': 'U+0100-02BA' },
		variants: { '400': { normal: { latin: variant('latin'), 'latin-ext': variant('latin-ext') }, italic: { latin: variant('latin') } }, '700': { normal: { latin: variant('latin') } } },
	});
	assert.deepEqual(files.map(file => file.name), ['open-dyslexic-latin-400-normal.woff2', 'open-dyslexic-latin-ext-400-normal.woff2']);
	assert.equal(css.split('\n').length, 2);
	assert.doesNotMatch(css.split('\n')[0]!, /unicode-range/);
	assert.match(css.split('\n')[1]!, /font-family: 'OpenDyslexic';.*url\(\.\/open-dyslexic-latin-ext-400-normal\.woff2\).*unicode-range: U\+0100-02BA;/);
});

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
