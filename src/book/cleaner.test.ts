import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { DOMParser } from 'linkedom';
import { cleanEpub, epubCover } from './cleaner.ts';
import { parseBook } from './html.ts';

async function cleanAndParse(...args: Parameters<typeof cleanEpub>) {
	return parseBook(cleanEpub(...args), parser);
}

const parser = new DOMParser() as unknown as globalThis.DOMParser;

function epub(...pages: string[]): Uint8Array {
	return zipSync(epubFiles(...pages));
}

function epubFiles(...pages: string[]): Record<string, Uint8Array> {
	const files: Record<string, Uint8Array> = {
		'META-INF/container.xml': strToU8('<container><rootfile full-path="book/content.opf"/></container>'),
		'book/content.opf': strToU8(`<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Book</dc:title><dc:creator>Author</dc:creator><dc:language>en</dc:language></metadata><manifest>${pages.map((_, i) => `<item id="p${i}" href="p${i}.xhtml"/>`).join('')}</manifest><spine>${pages.map((_, i) => `<itemref idref="p${i}"/>`).join('')}</spine></package>`),
	};
	pages.forEach((page, i) => { files[`book/p${i}.xhtml`] = strToU8(`<html xmlns:epub="http://www.idpf.org/2007/ops"><body>${page}</body></html>`); });
	return files;
}

test('cleans spine in order and preserves chapter offsets, marks, and semantic splits', async () => {
	const book = await cleanAndParse(epub(
		'<p>Front matter</p><h2>Chapter I.</h2><p>Hello <i>dear</i> <b>friend</b>.<span class="x-ebookmaker-pageno">12</span></p><hr/>',
		'<p>Continued  text.</p><h2><span class="caption">Caption</span>CHAPTERII.</h2><p>Second chapter.</p><div class="pg-boilerplate"><p>Licence</p></div>',
	), parser);
	assert.deepEqual([book.title, book.author, book.language], ['Book', 'Author', 'en']);
	assert.equal(book.chapters.length, 2);
	assert.equal(book.text.slice(book.chapters[1]!.start, book.chapters[1]!.end), 'CHAPTER II.\nSecond chapter.');
	assert.equal(book.text.slice(0, book.chapters[0]!.end), 'Chapter I.\nHello dear friend.\nContinued text.');
	assert.match(book.chapters[0]!.html, /<em>dear<\/em> <strong>friend<\/strong>\.<\/p>\n<hr>\n<p>Continued/);
});

test('EPUB headings, quoted paragraphs and scene breaks survive HTML export without changing typing text', async () => {
	const book = await cleanAndParse(epub('<h2>Chapter I</h2><p>First.</p><hr/><h3>A letter</h3><blockquote><p>My <i>friend</i>.</p></blockquote>'), parser);
	const html = book.chapters[0]!.html;
	assert.match(html, /<h2>Chapter I<\/h2>/);
	assert.match(html, /<hr>\n<h3>A letter<\/h3>/);
	assert.match(html, /<blockquote>My <em>friend<\/em>\.<\/blockquote>/);
});

test('keeps nested emphasis together and preserves quotation lines', async () => {
	const html = cleanEpub(epub('<h2>Chapter\nI</h2><blockquote><p><i>Exit <b>Ghost</b>.</i><br/>Next.</p></blockquote>'), parser);
	assert.match(html, /<blockquote><em>Exit <strong>Ghost<\/strong>\.<\/em><\/blockquote>\n<blockquote>Next\.<\/blockquote>/);
	assert.equal((await parseBook(html, parser)).text, 'Chapter I\nExit Ghost.\nNext.');
});

test('joins interrupted sentences and preserves line breaks in letters', async () => {
	const book = await cleanAndParse(epub(
		'<h2>CHAPTER I.</h2><p>It continued</p><div class="figcenter"><p class="caption">Picture</p></div><p class="nind">after the picture.</p><p>Yours,<br/><br/><i>Jane</i>.<br/></p>',
	), parser);
	assert.equal(book.text, 'CHAPTER I.\nIt continued after the picture.\nYours,\nJane.');
	assert.match(book.chapters[0]!.html, /<em>Jane<\/em>/);
});

test('marks verse stanzas from marked br blocks and line divs, not from unmarked short lines', async () => {
	const book = await cleanAndParse(epub(
		'<h2>CHAPTER I.</h2><p>She said:</p><p class="poem">One<br/>  Two<br/><br/>Three<br/>Four</p>'
		+ '<div class="fit"><div class="l">Five</div><div class="l">Six</div></div><p>Prose.</p>'
		+ '<p>A<br/>B<br/>C<br/>D</p><p>Yours,<br/>Jane</p>',
	), parser);
	assert.equal(book.text, 'CHAPTER I.\nShe said:\nOne\nTwo\nThree\nFour\nFive\nSix\nProse.\nA\nB\nC\nD\nYours,\nJane');
	const chapter = parser.parseFromString(book.chapters[0]!.html, 'text/html');
	assert.deepEqual([...chapter.querySelectorAll('p.verse.stanza-end')].map(line => line.textContent), ['Two', 'Four', 'Six']);
});

test('joins figure interruptions across spine files without joining finished paragraphs', async () => {
	const book = await cleanAndParse(epub(
		'<h2>Chapter I</h2><p>An interrupted</p>',
		'<div class="figcenter"><p>Caption</p></div><p class="nind">sentence.</p><div class="figcenter"><p>Caption</p></div><p class="nind">another paragraph.</p>',
	), parser);
	assert.equal(book.text, 'Chapter I\nAn interrupted sentence.\nanother paragraph.');
});

test('deduplicates splits and does not join prose across them', async () => {
	const book = await cleanAndParse(epub('<h2>Chapter I</h2><p>Interrupted</p><hr/><p>* * *</p><div class="figcenter"/><p class="nind">continuation.</p>'), parser);
	assert.equal(book.text, 'Chapter I\nInterrupted\ncontinuation.');
	assert.equal(parser.parseFromString(book.chapters[0]!.html, 'text/html').querySelectorAll('hr').length, 1);
});

test('preserves contiguous inline formatting across spaces', async () => {
	const book = await cleanAndParse(epub('<h2>Chapter I</h2><p>It was <i>very important</i>.</p>'), parser);
	assert.match(book.chapters[0]!.html, /<em>very important<\/em>/);
});

test('removes EPUB footnote references and bodies but keeps ordinary links', async () => {
	const book = await cleanAndParse(epub('<h2>Chapter I</h2><p>Text<a type="image/png" epub:type="noteref">1</a> <a type="noteref" href="x">link</a>.</p><section epub:type="footnote"><p>Note</p></section>'), parser);
	assert.equal(book.text, 'Chapter I\nText link.');
});

test('removes page breaks, plain links into notes and figure captions marked by epub:type or role', async () => {
	const book = await cleanAndParse(epub(
		'<h2>Chapter I</h2><p>One<span epub:type="pagebreak" title="12">12</span> two<a href="#n1"><sup>1</sup></a> three<sup role="doc-noteref">2</sup>.</p>'
		+ '<div role="doc-pagebreak">13</div><figure><img src="a.png"/><svg><title>Plate</title></svg><figcaption><p>A plate.</p></figcaption></figure>'
		+ '<aside id="n1" role="doc-footnote"><p>Note.</p></aside><p role="doc-footnote">Inline note.</p><p>Four.</p>',
	), parser);
	assert.equal(book.text, 'Chapter I\nOne two three.\nFour.');
});

test('reads leaf list items, definitions and quotations, and cite as italics', async () => {
	const book = await cleanAndParse(epub(
		'<h2>Chapter I</h2><ul><li>First<br/>line</li><li><p>Second</p></li></ul><dl><dt>Term</dt><dd>Meaning</dd></dl><blockquote>Said <cite>Book</cite>.</blockquote>',
	), parser);
	assert.equal(book.text, 'Chapter I\nFirst\nline\nSecond\nTerm\nMeaning\nSaid Book.');
	assert.match(book.chapters[0]!.html, /<blockquote>Said <em>Book<\/em>\.<\/blockquote>/);
});

test('skips publisher pages and endnote sections marked by epub:type', async () => {
	const book = await cleanAndParse(epub(
		'<section epub:type="imprint frontmatter"><h2>Imprint</h2><p>Produced by volunteers.</p></section>',
		'<section epub:type="chapter"><h2>Tamerlane</h2><p>Kind solace.</p></section>',
		'<section epub:type="endnotes footnotes"><h2>Endnotes</h2><ol><li epub:type="endnote"><p>Note.</p></li></ol></section>',
		'<section epub:type="colophon backmatter"><h2>Colophon</h2><p>Typeset.</p></section>',
	), parser);
	assert.deepEqual(book.chapters.map((chapter) => chapter.title), ['Tamerlane']);
	assert.equal(book.text, 'Tamerlane\nKind solace.');
});

test('removes Gutenberg HTML footnotes, their references and the footnotes section', async () => {
	const book = await cleanAndParse(epub(
		'<h2>Chapter I</h2><p>Lodovico<a href="p1.xhtml#fn-1" id="fnref-1"><sup>[1]</sup></a> rose, see <a href="#other">this</a>.</p><p id="other">Kept.</p>',
		'<p class="footnote"><a id="fn-1"/> <a href="p0.xhtml#fnref-1">[1]</a> Duke Lodovico.</p><h3>Footnotes</h3><p>[2] Old note.</p><h2>Chapter II</h2><p>Next.</p>',
	), parser);
	assert.equal(book.text, 'Chapter I\nLodovico rose, see this.\nKept.\nChapter II\nNext.');
});

function tocEpub(kind: 'nav' | 'ncx', pages: string[], entries: [string, string][]): Uint8Array {
	const files = epubFiles(...pages);
	const item = kind === 'nav' ? '<item id="toc" href="toc.xhtml" properties="nav"/>' : '<item id="toc" href="toc.ncx" media-type="application/x-dtbncx+xml"/>';
	files['book/content.opf'] = strToU8(strFromU8(files['book/content.opf']!).replace('<manifest>', `<manifest>${item}`));
	files[kind === 'nav' ? 'book/toc.xhtml' : 'book/toc.ncx'] = strToU8(kind === 'nav'
		? `<html xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>${entries.map(([href, title]) => `<li><a href="${href}">${title}</a><ol><li><a href="${href}">Nested</a></li></ol></li>`).join('')}</ol></nav></body></html>`
		: `<ncx><navMap>${entries.map(([href, title]) => `<navPoint><navLabel><text>${title}</text></navLabel><content src="${href}"/></navPoint>`).join('')}</navMap></ncx>`);
	return zipSync(files);
}

for (const kind of ['nav', 'ncx'] as const) {
	test(`starts chapters at top-level ${kind} entries and merges short ones into the next`, async () => {
		const long = '<p>Long enough text for a whole chapter of the book.</p>'.repeat(12);
		const book = await cleanAndParse(tocEpub(kind, [
			`<div><p>Title page</p><h2 id="c1">The Start</h2>${long}<div><a id="c2"/></div><p>Second begins without a heading.</p>${long}</div>`,
			'<h2>Contents</h2><p>The Start</p>',
			'<h3>Poem</h3><p>Verse.</p>',
		], [['p0.xhtml', 'Cover'], ['p0.xhtml#c1', 'Nav start'], ['p0.xhtml#c2', 'Second'], ['p1.xhtml', 'Contents'], ['p2.xhtml', 'Last']]), parser);
		assert.deepEqual(book.chapters.map((chapter) => chapter.title), ['Cover, The Start', 'Second', 'Poem']);
		assert.deepEqual(book.chapters.map((chapter) => chapter.metadataTitle), [false, true, false]);
		assert.equal(book.text.slice(book.chapters[1]!.start, book.chapters[1]!.start + 15), 'Second begins w');
		assert.equal(book.text.slice(book.chapters[2]!.start), 'Poem\nVerse.');
		assert.ok(book.text.startsWith('Title page\nThe Start\nLong'));
	});
}

test('splits chapters over 60K chars at a nearby scene break, else at a paragraph end outside marks', async () => {
	const paragraphs = (n: number) => '<p>Forty characters of plain prose text.</p>'.repeat(n);
	const book = await cleanAndParse(epub(
		`<h2>Chapter I</h2>${paragraphs(1100)}<hr/>${paragraphs(1100)}`,
		`<h2>Chapter II</h2>${paragraphs(1400)}<p class="poem">Line one<br/>line two</p>${paragraphs(1400)}`,
	), parser);
	assert.deepEqual(book.chapters.map((chapter) => chapter.title), ['Chapter I (1/2)', 'Chapter I (2/2)', 'Chapter II (1/2)', 'Chapter II (2/2)']);
	assert.deepEqual(book.chapters.map((chapter) => chapter.metadataTitle), [false, true, false, true]);
	assert.ok(book.chapters.every(chapter => !chapter.html.includes('<hr>')));
	assert.ok(book.chapters.every((chapter, i) => chapter.end - chapter.start <= 60_000 && (i === 0 || (chapter.start === book.chapters[i - 1]!.end + 1 && book.text[chapter.start - 1] === '\n'))));
	assert.ok(book.chapters.some(chapter => chapter.html.includes('<p class="verse">Line one</p>\n<p class="verse stanza-end">line two</p>')));
	assert.equal(book.chapters[3]!.start, book.chapters[2]!.end + 1);
});

test('drops a transcriber notes block', async () => {
	const book = await cleanAndParse(epub('<h2>Chapter I</h2><p>After.</p><div><div><b>Transcriber’s Notes</b></div><p>Cover art.</p></div>'), parser);
	assert.equal(book.text, 'Chapter I\nAfter.');
});

test('recognizes alternative EPUB namespace prefixes', async () => {
	const book = await cleanAndParse(epub('<h2>Chapter I</h2><p xmlns:ops="http://www.idpf.org/2007/ops">Text<a ops:type="noteref">1</a>.</p>'), parser);
	assert.equal(book.text, 'Chapter I\nText.');
});

test('rejects parser errors instead of returning a truncated book', async () => {
	const brokenParser = { parseFromString: () => parser.parseFromString('<parsererror>Invalid XML</parsererror>', 'application/xml') } as globalThis.DOMParser;
	await assert.rejects(cleanAndParse(epub('<h2>Chapter I</h2>'), brokenParser), /Invalid EPUB XML/);
});

test('falls back to one chapter per spine file without chapter headings', async () => {
	const book = await cleanAndParse(epub('<p>Opening.</p><hr/><p>More.</p>', '<h1>The Storm</h1><p>Rain.</p>', '<p> </p>'), parser);
	assert.equal(book.text, 'Opening.\nMore.\nThe Storm\nRain.');
	assert.deepEqual(book.chapters.map((chapter) => [chapter.title, book.text.slice(chapter.start, chapter.end)]), [['Section 1', 'Opening.\nMore.'], ['The Storm', 'The Storm\nRain.']]);
	assert.match(book.chapters[0]!.html, /<hr>\n<p>More\./);
});

test('rejects EPUB without readable text', async () => {
	await assert.rejects(cleanAndParse(epub('<div><img src="a.png"/></div>'), parser), /No readable text/);
});

test('detects part, prologue, and titled chapter headings and merges heading-only parts', async () => {
	const book = await cleanAndParse(epub('<h1>Title page</h1><h2>Prologue</h2><p>Before.</p><h1>PART ONE</h1><h2>Chapter 1: The Start</h2><h3>Morning</h3><p>Text.</p><h2>Contents</h2><p>Chapter 2</p>'), parser);
	assert.deepEqual(book.chapters.map((chapter) => [chapter.title, book.text.slice(chapter.start, chapter.end)]), [
		['Prologue', 'Prologue\nBefore.'],
		['PART ONE, Chapter 1: The Start', 'PART ONE\nChapter 1: The Start\nMorning\nText.'],
	]);
});

test('detects bare numeral chapter headings but not headings starting with the pronoun I', async () => {
	const book = await cleanAndParse(epub('<h2>I.</h2><p>One.</p><h2>XII</h2><p>Two.</p><h2>3. Three</h2><h3>I Hear America Singing</h3><p>Song.</p><h2>Mill</h2><p>Still three.</p>'), parser);
	assert.deepEqual(book.chapters.map((chapter) => chapter.title), ['I.', 'XII', '3. Three']);
});

test('reads pre as lines, keeps every source line break and does not mark it as verse', async () => {
	const long = 'Not physiognomy alone nor brain alone is worthy for the Muse, I say';
	const book = await cleanAndParse(epub(`<h2>Chapter I</h2><div><pre>\n  One’s-self I <i>sing</i>,\n  ${long}\n      the Form complete, the Form complete is worthier far, and\n      more.\n\n  Of Life immense,\n   indented short line.\n</pre></div>`), parser);
	assert.equal(book.text, `Chapter I\nOne’s-self I sing,\n${long}\nthe Form complete, the Form complete is worthier far, and\nmore.\nOf Life immense,\nindented short line.`);
	assert.match(book.chapters[0]!.html, /<em>sing<\/em>/);
	assert.doesNotMatch(book.chapters[0]!.html, /class="verse/);
});

test('keeps an appendix as a separate chapter', async () => {
	const book = await cleanAndParse(epub('<h2>Chapter 1</h2><p>Story.</p><h2>APPENDIX.</h2><h3>Notes</h3><p>Details.</p>'), parser);
	assert.deepEqual(book.chapters.map((chapter) => book.text.slice(chapter.start, chapter.end)), ['Chapter 1\nStory.', 'APPENDIX.\nNotes\nDetails.']);
});

test('preserves lower-level headings within chapters', async () => {
	const book = await cleanAndParse(epub('<h2>Chapter 1</h2><h4>Section</h4><p>Story.</p><h5>The end</h5><h6>Note</h6>'), parser);
	assert.equal(book.text, 'Chapter 1\nSection\nStory.\nThe end\nNote');
});

test('drops book-specific content selected by overrides', async () => {
	const book = await cleanAndParse(epub('<h2>Chapter I</h2><p>Kept <span class="note">[sic]</span>text.</p><p class="press">PRINTED BY X</p>'), parser, { skip: ['.press', '.note'] });
	assert.equal(book.text, 'Chapter I\nKept text.');
});

test('parses content documents with HTML entities', async () => {
	const book = await cleanAndParse(epub('<h2>Chapter&nbsp;I</h2><p>A&nbsp;b &amp; c&mdash;d<a epub:type="noteref">1</a>.</p>'), parser);
	assert.equal(book.text, 'Chapter I\nA b & c—d.');
});

test('normalizes ligatures and double hyphens and reads leaf divs with line breaks', async () => {
	const book = await cleanAndParse(epub('<h2>Chapter I</h2><p>ﬁne -- done --- ok</p><div class="poem"><div class="stanza"><span>Roses red,<br/></span><span>violets blue.</span></div></div>'), parser);
	assert.equal(book.text, 'Chapter I\nfine — done --- ok\nRoses red,\nviolets blue.');
});

test('joins line-break hyphens except before a suspended compound', async () => {
	const book = await cleanAndParse(epub('<h2>Chapter I</h2><p>An arm-\nchair, the fore- and main-sails, two- or three-men, Anglo- Saxon, žltý- čierny.</p>'), parser);
	assert.equal(book.text, 'Chapter I\nAn arm-chair, the fore- and main-sails, two- or three-men, Anglo- Saxon, žltý-čierny.');
});

test('skips non-linear spine items and text after the Project Gutenberg end marker', async () => {
	const files = epubFiles('<p>Cover notes</p>', '<p>*** START OF THE PROJECT GUTENBERG EBOOK X ***</p><h2>Chapter I</h2><p>Story.</p><p>*** END OF THE PROJECT GUTENBERG EBOOK X ***</p><p>Licence.</p>');
	files['book/content.opf'] = strToU8(strFromU8(files['book/content.opf']!).replace('<itemref idref="p0"/>', '<itemref idref="p0" linear="no"/>'));
	const book = await cleanAndParse(zipSync(files), parser);
	assert.equal(book.text, 'Chapter I\nStory.');
	assert.equal(book.textHash, createHash('sha256').update(book.text).digest('hex'));
});

test('skips the Wikisource export about page', async () => {
	const files = epubFiles('<h2>Chapter I</h2><p>Story.</p>', '');
	files['book/p1.xhtml'] = strToU8('<html><head><title>MediaWiki:Wsexport_about</title></head><body><h1>O e-knize</h1><ul><li>AzaToth</li></ul></body></html>');
	const book = await cleanAndParse(zipSync(files), parser);
	assert.equal(book.text, 'Chapter I\nStory.');
});

test('rejects DRM but accepts font obfuscation', async () => {
	const encryption = (algorithm: string) => strToU8(`<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="${algorithm}"/></enc:EncryptedData></encryption>`);
	const files = epubFiles('<h2>Chapter I</h2><p>Story.</p>');
	await assert.rejects(cleanAndParse(zipSync({ ...files, 'META-INF/encryption.xml': encryption('http://www.w3.org/2001/04/xmlenc#aes128-cbc') }), parser), /DRM/);
	const book = await cleanAndParse(zipSync({ ...files, 'META-INF/encryption.xml': encryption('http://www.idpf.org/2008/embedding') }), parser);
	assert.equal(book.text, 'Chapter I\nStory.');
});

test('finds the cover image from the EPUB 3 property or the EPUB 2 meta', () => {
	const image = new Uint8Array([1, 2, 3]);
	const withCover = (item: string, meta = '') => {
		const files = epubFiles('<p>Story.</p>');
		files['book/content.opf'] = strToU8(strFromU8(files['book/content.opf']!).replace('<manifest>', `<manifest>${item}`).replace('</metadata>', `${meta}</metadata>`));
		return zipSync({ ...files, 'book/images/cover.jpg': image });
	};
	assert.deepEqual(epubCover(withCover('<item id="c" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>'), parser), { type: 'image/jpeg', bytes: image });
	assert.deepEqual(epubCover(withCover('<item id="c" href="images/cover.jpg" media-type="image/jpeg"/>', '<meta name="cover" content="c"/>'), parser), { type: 'image/jpeg', bytes: image });
	assert.equal(epubCover(withCover('<item id="c" href="images/cover.jpg" media-type="image/jpeg"/>'), parser), undefined);
});

async function chapterSources(head: string, ...pages: string[]): Promise<string[]> {
	const files = epubFiles(...pages);
	pages.forEach((page, i) => { files[`book/p${i}.xhtml`] = strToU8(`<html xmlns:epub="http://www.idpf.org/2007/ops"><head>${head}</head><body>${page}</body></html>`); });
	const sources: string[] = [];
	await cleanAndParse(zipSync(files), parser, {}, sources);
	return sources;
}

test('cuts chapter source markup across spine files', async () => {
	assert.deepEqual(await chapterSources('', '<p>Cover.</p><div><h2>Chapter I</h2><p>A <i>b</i>.</p></div><p>B &amp; C.</p>', '<div><p>C.</p><img src="x.png"/><h2>Chapter II</h2><p>D.</p></div>'), [
		'<body>\n<!-- book/p0.xhtml -->\n<div><h2>Chapter I</h2><p>A <i>b</i>.</p></div><p>B &amp; C.</p>\n<!-- book/p1.xhtml -->\n<div><p>C.</p><img src="x.png" /></div>\n</body>\n',
		'<body>\n<!-- book/p1.xhtml -->\n<div><h2>Chapter II</h2><p>D.</p></div>\n</body>\n',
	]);
});

test('forgets source blocks of discarded text', async () => {
	// The start marker is the cleaner's existing trigger that discards the text collected so far.
	assert.deepEqual(await chapterSources('', '<h2>Chapter 1</h2><p>Front.</p><p>*** START OF THE PROJECT GUTENBERG EBOOK X ***</p><h2>Chapter I</h2><p>A.</p>'), ['<body>\n<!-- book/p0.xhtml -->\n<h2>Chapter I</h2><p>A.</p>\n</body>\n']);
});

test('rewrites source CSS as element rules and utility classes', async () => {
	const css = '/* note */ @import url(x.css); .c, .unused { text-align: center } a:hover { color: red } h2, p { margin-left: 0 } .poem { margin: 0 0 0 20%; font-style: italic } .poem i { font-style: normal } div i { font-style: oblique } .poem p { font-style: italic } p::first-letter { font-size: 200% } .x { display: none } .m { margin: 1em auto; margin-left: 0 } p { text-indent: 1em } article { color: red }';
	const [source] = await chapterSources(`<style>${css}</style>`, '<h2>Chapter I</h2><p class="c">A <i>b</i>.</p><div class="poem"><p>One <i>two</i></p></div><p style="font-weight: 700">C<span class="x">D</span>.</p><p class="m">E.</p>');
	// Bare element rules stay for tags present (no article); classes repeat nothing they, inheritance or browser defaults give.
	// .poem i beats div i on specificity; margin-left 0 after the .m shorthand stays; shorthands come first among classes.
	assert.equal(source, '<body>\n<style>\nh2 { margin-left: 0 }\np { margin-left: 0; text-indent: 1em }\n.margin-0-0-0-20pct { margin: 0 0 0 20% }\n.hidden { display: none }\n.margin-1em-auto { margin: 1em auto }\n.center { text-align: center }\n.first-letter-font-size-200pct::first-letter { font-size: 200% }\n.italic { font-style: italic }\n.upright { font-style: normal }\n.font-weight-700 { font-weight: 700 }\n.margin-left-0 { margin-left: 0 }\n</style>\n<!-- book/p0.xhtml -->\n<h2>Chapter I</h2><p class="center first-letter-font-size-200pct">A <i>b</i>.</p><div class="margin-0-0-0-20pct italic"><p class="first-letter-font-size-200pct">One <i class="upright">two</i></p></div><p class="font-weight-700 first-letter-font-size-200pct">C<span class="hidden">D</span>.</p><p class="margin-1em-auto margin-left-0 first-letter-font-size-200pct">E.</p>\n</body>\n');
});
