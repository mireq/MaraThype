import json
from pathlib import Path
import re
import subprocess
import tempfile
import unittest
from zipfile import ZipFile

from cleaner import clean_epub, epub_cover


ROOT = Path(__file__).resolve().parents[1]


def write_epub(book, pages, toc=None, head=''):
	items = ''.join(f'<item id="p{i}" href="p{i}.xhtml"/>' for i in range(len(pages)))
	refs = ''.join(f'<itemref idref="p{i}"/>' for i in range(len(pages)))
	if toc:
		items += '<item id="nav" href="nav.xhtml" properties="nav"/>'
	with ZipFile(book, 'w') as archive:
		archive.writestr('META-INF/container.xml', '<container><rootfile full-path="book/content.opf"/></container>')
		archive.writestr('book/content.opf', f'<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Book</dc:title><dc:creator>Author</dc:creator><dc:language>en</dc:language></metadata><manifest>{items}</manifest><spine>{refs}</spine></package>')
		for i, page in enumerate(pages):
			archive.writestr(f'book/p{i}.xhtml', f'<html xmlns:epub="http://www.idpf.org/2007/ops"><head>{head}</head><body>{page}</body></html>')
		if toc:
			archive.writestr('book/nav.xhtml', f'<html xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>{toc}</ol></nav></body></html>')


class EpubCoverTest(unittest.TestCase):
	def test_property_meta_and_missing(self):
		cases = [
			('<item id="c" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>', '', b'jpg'),
			('<item id="c" href="images/cover.jpg" media-type="image/jpeg"/>', '<meta name="cover" content="c"/>', b'jpg'),
			('<item id="c" href="images/cover.jpg" media-type="image/jpeg"/>', '', None),
		]
		for item, meta, expected in cases:
			with tempfile.TemporaryDirectory() as directory:
				book = Path(directory) / 'book.epub'
				with ZipFile(book, 'w') as archive:
					archive.writestr('META-INF/container.xml', '<container><rootfile full-path="book/content.opf"/></container>')
					archive.writestr('book/content.opf', f'<package><metadata>{meta}</metadata><manifest>{item}</manifest><spine/></package>')
					archive.writestr('book/images/cover.jpg', b'jpg')
				self.assertEqual(epub_cover(book), expected)


class CleanerSourcesTest(unittest.TestCase):
	def test_chapter_spans_files(self):
		with tempfile.TemporaryDirectory() as directory:
			book = Path(directory) / 'book.epub'
			write_epub(book, ['<p>Cover.</p><div><h2>Chapter I</h2><p>A <i>b</i>.</p></div><p>B.</p>', '<div><p>C.</p><img src="x.png"/><h2>Chapter II</h2><p>D.</p></div>'])
			sources = []
			clean_epub(book, {}, sources)
			self.assertEqual(sources, [
				'<body>\n<!-- book/p0.xhtml -->\n<div><h2>Chapter I</h2><p>A <i>b</i>.</p></div><p>B.</p>\n<!-- book/p1.xhtml -->\n<div><p>C.</p><img src="x.png"/></div>\n</body>\n',
				'<body>\n<!-- book/p1.xhtml -->\n<div><h2>Chapter II</h2><p>D.</p></div>\n</body>\n',
			])

	def test_utility_classes(self):
		with tempfile.TemporaryDirectory() as directory:
			book = Path(directory) / 'book.epub'
			css = '/* note */ @import url(x.css); .c, .unused { text-align: center } a:hover { color: red } h2, p { margin-left: 0 } .poem { margin: 0 0 0 20%; font-style: italic } .poem i { font-style: normal } div i { font-style: oblique } .poem p { font-style: italic } p::first-letter { font-size: 200% } .x { display: none } .m { margin: 1em auto; margin-left: 0 } p { text-indent: 1em } article { color: red }'
			write_epub(book, ['<h2>Chapter I</h2><p class="c">A <i>b</i>.</p><div class="poem"><p>One <i>two</i></p></div><p style="font-weight: 700">C<span class="x">D</span>.</p><p class="m">E.</p>'], head=f'<style>{css}</style>')
			sources = []
			clean_epub(book, {}, sources)
			# .poem i beats div i on specificity; shorthands come first in the style block.
			# Bare element rules stay for tags present (no article); classes repeat nothing they or inheritance give.
			# Kept: margin-left 0 after the .m shorthand, upright on <i>.
			self.assertEqual(sources, ['<body>\n<style>\nh2 { margin-left: 0 }\np { margin-left: 0; text-indent: 1em }\n.margin-0-0-0-20pct { margin: 0 0 0 20% }\n.hidden { display: none }\n.margin-1em-auto { margin: 1em auto }\n.center { text-align: center }\n.first-letter-font-size-200pct::first-letter { font-size: 200% }\n.italic { font-style: italic }\n.upright { font-style: normal }\n.font-weight-700 { font-weight: 700 }\n.margin-left-0 { margin-left: 0 }\n</style>\n<!-- book/p0.xhtml -->\n<h2>Chapter I</h2><p class="center first-letter-font-size-200pct">A <i>b</i>.</p><div class="margin-0-0-0-20pct italic"><p class="first-letter-font-size-200pct">One <i class="upright">two</i></p></div><p class="font-weight-700 first-letter-font-size-200pct">C<span class="hidden">D</span>.</p><p class="margin-1em-auto margin-left-0 first-letter-font-size-200pct">E.</p>\n</body>\n'])

	def test_discarded_text_leaves_no_blocks(self):
		with tempfile.TemporaryDirectory() as directory:
			book = Path(directory) / 'book.epub'
			# The start marker is the cleaner's existing trigger that discards the text collected so far.
			write_epub(book, ['<h2>Chapter 1</h2><p>Front.</p><p>*** START OF THE PROJECT GUTENBERG EBOOK X ***</p><h2>Chapter I</h2><p>A.</p>'])
			sources = []
			clean_epub(book, {}, sources)
			self.assertEqual(sources, ['<body>\n<!-- book/p0.xhtml -->\n<h2>Chapter I</h2><p>A.</p>\n</body>\n'])


class CleanerParityTest(unittest.TestCase):
	def compare(self, pages, toc=None, override=None):
		with tempfile.TemporaryDirectory() as directory:
			root = Path(directory)
			book = root / 'book.epub'
			write_epub(book, pages, toc)
			options = []
			if override is not None:
				path = root / 'override.json'
				path.write_text(json.dumps(override))
				options = ['--override', str(path)]
			for executable, script, name in [('node', 'scripts/cleaner-cli.ts', 'node'), (str(ROOT / 'venv/bin/python'), 'python/cleaner_cli.py', 'python')]:
				result = subprocess.run([executable, str(ROOT / script), str(book), *options, '--out', str(root / name)], capture_output=True, text=True)
				self.assertIn(result.returncode, (0, 2), result.stderr)
			self.assertEqual((root / 'node/book.html').read_text(), (root / 'python/book.html').read_text())
			self.assertEqual(json.loads((root / 'node/book.report.json').read_text()), json.loads((root / 'python/book.report.json').read_text()))
			return (root / 'python/book.html').read_text()

	def test_nested_contents_restore_skipped_body(self):
		pages = ['<h1 id="title">Title</h1><h2 id="list">Contents</h2><p>Index entry.</p><h2 id="story">Story</h2><p>Opening paragraph.</p>']
		toc = '<li><a href="p0.xhtml#title">Title</a></li><li><a href="p0.xhtml#list">Contents</a><ol><li><a href="p0.xhtml#story">Story</a></li></ol></li>'
		book = self.compare(pages, toc)
		self.assertIn('Opening paragraph.', book)
		self.assertNotIn('Index entry.', book)

	def test_lists_keep_text_items_and_drop_contents_entries(self):
		pages = ['<h2>Part One</h2><ul><li><a href="p1.xhtml">Chapter One</a></li></ul><ul><li>Biscuits, 20 lb.</li><li>See <a href="p1.xhtml">chapter one</a> for more.</li><li><a href="https://example.com">Web</a></li></ul>', '<h2>Chapter One</h2><p>Story.</p>']
		book = self.compare(pages)
		self.assertNotIn('Chapter One</p>', book)
		for text in ('Biscuits, 20 lb.', 'See chapter one for more.', 'Web'):
			self.assertIn(text, book)

	def test_end_only_contents_fall_back_to_spine(self):
		pages = ['<p>Opening paragraph.</p>', '<p id="end">End.</p><aside id="note">Note.</aside>']
		toc = '<li><a href="p1.xhtml#end">End</a></li><li><a href="p1.xhtml#note">Note</a></li>'
		book = self.compare(pages, toc)
		self.assertIn('Opening paragraph.', book)
		self.assertIn('End.', book)

	def test_oversized_parts_use_nested_contents(self):
		prose = ('<p>' + 'Plain prose. ' * 4 + '</p>') * 700
		pages = [f'<h2 id="part{part}">Part {part}</h2><h3 id="c{part}1">Chapter 1</h3>{prose}<h3 id="c{part}2">Chapter 2</h3>{prose}' for part in (1, 2)]
		toc = ''.join(f'<li><a href="p{part - 1}.xhtml#part{part}">Part {part}</a><ol><li><a href="p{part - 1}.xhtml#c{part}1">Chapter 1</a></li><li><a href="p{part - 1}.xhtml#c{part}2">Chapter 2</a></li></ol></li>' for part in (1, 2))
		titles = lambda book: re.findall(r'aria-label="([^"]+)"', book)
		self.assertEqual(titles(self.compare(pages, toc)), ['Part 1, Chapter 1', 'Chapter 2', 'Part 2, Chapter 1', 'Chapter 2'])
		self.assertEqual(titles(self.compare(pages, toc, {'chapters': 'toc'})), ['Part 1 (1/2)', 'Part 1 (2/2)', 'Part 2 (1/2)', 'Part 2 (2/2)'])
		self.assertEqual(len(titles(self.compare(pages, toc, {'chapters': 'files'}))), 4)

	def test_mapped_and_unmapped_numbers(self):
		self.compare(['<h2>Chapter I</h2><p>12†¹³⅛⅜⅝⅞⅓⅔</p>'])

	def test_headings_marks_notes_and_splits(self):
		self.compare(['<h2>Chapter I</h2><p>Hello <i>dear</i> <b>friend</b> 😀.</p><hr/><p class="poem">One<br/>Two<br/><br/>Three</p><p>Text<a epub:type="noteref">1</a>.</p><p class="footnote">Note.</p><p class="skip">Skip.</p>'], override={'skip': ['.skip']})

	def test_nested_emphasis_and_quotation_lines(self):
		self.compare(['<h2>Chapter\nI</h2><blockquote><p><i>Exit <b>Ghost</b>.</i><br/>Next.</p></blockquote>'])

	def test_tag_selectors_skip_blocks_and_inline_text_in_xhtml(self):
		self.compare(['<div xmlns="http://www.w3.org/1999/xhtml"><h2>Chapter I</h2><p>Keep <span class="note">note</span>this.</p><p class="credit">Printer</p></div>'], override={'skip': ['p.credit', 'span.note']})

	def test_toc_and_entities(self):
		self.compare(['<p>Cover.</p><h2 id="first">The&nbsp;Start</h2><p>First.</p><h2 id="second">The End</h2><p>Second.</p>'], '<li><a href="p0.xhtml#first">One</a></li><li><a href="p0.xhtml#second">Two</a></li>')

	def test_navigation_only_title(self):
		self.compare(['<p>Opening.</p>' * 70, '<h2>Second</h2><p>Body.</p>'], '<li><a href="p0.xhtml">One</a></li><li><a href="p1.xhtml">Two</a></li>')

	def test_interrupted_prose_and_pre(self):
		self.compare(['<h2>Chapter I</h2><p>It continued</p><div class="figcenter"><p>Caption</p></div><p class="nind">afterward.</p><pre>One\nTwo\n\nThree</pre>'])

	def test_dash_normalization(self):
		self.compare(['<h2>Chapter I</h2><p>One--two. Three---four. Five----six.</p>'])

	def test_line_break_hyphens(self):
		book = self.compare(['<h2>Chapter I</h2><p>An arm-\nchair, the fore- and main-sails, two- or three-men, Anglo- Saxon, žltý- čierny.</p><pre>arm-\nchair</pre>'])
		self.assertIn('An arm-chair, the fore- and main-sails, two- or three-men, Anglo- Saxon, žltý-čierny.', book)
		self.assertIn('<p>arm-</p>\n<p>chair</p>', book)

	def test_html_empty_attributes(self):
		self.compare(['<h2>Chapter&nbsp;I</h2><p>Text <span class>more</span> <a href>link</a>.</p>'])

	def test_long_chapter(self):
		self.compare(['<h2>Chapter I</h2>' + ('<p>' + 'Plain prose. ' * 4 + '</p>') * 1600])


class OverrideReplaceTest(unittest.TestCase):
	def test_replaces_exactly_one_match(self):
		from cleaner_cli import replace_once
		self.assertEqual(replace_once('<p>EncyclopÃ¦dia</p>', [{'find': 'Ã¦', 'replace': 'æ'}]), '<p>Encyclopædia</p>')
		for html in ('<p>none</p>', '<p>Ã¦ Ã¦</p>'):
			with self.assertRaises(ValueError):
				replace_once(html, [{'find': 'Ã¦', 'replace': 'æ'}])

	def test_lint_ignores_the_printer_name(self):
		import regex
		from lint import ERRORS
		boilerplate = dict(ERRORS)['leftover boilerplate']
		self.assertIsNone(regex.search(boilerplate, 'Murtagh Gutenberg sat down.'))
		self.assertIsNotNone(regex.search(boilerplate, 'The Project Gutenberg text.'))


if __name__ == '__main__':
	unittest.main()
