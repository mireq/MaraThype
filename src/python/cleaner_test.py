import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[2]


class CleanerParityTest(unittest.TestCase):
	def compare(self, pages, toc=None, override=None):
		with tempfile.TemporaryDirectory() as directory:
			root = Path(directory)
			book = root / 'book.epub'
			items = ''.join(f'<item id="p{i}" href="p{i}.xhtml"/>' for i in range(len(pages)))
			refs = ''.join(f'<itemref idref="p{i}"/>' for i in range(len(pages)))
			if toc:
				items += '<item id="nav" href="nav.xhtml" properties="nav"/>'
			with ZipFile(book, 'w') as archive:
				archive.writestr('META-INF/container.xml', '<container><rootfile full-path="book/content.opf"/></container>')
				archive.writestr('book/content.opf', f'<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Book</dc:title><dc:creator>Author</dc:creator><dc:language>en</dc:language></metadata><manifest>{items}</manifest><spine>{refs}</spine></package>')
				for i, page in enumerate(pages):
					archive.writestr(f'book/p{i}.xhtml', f'<html xmlns:epub="http://www.idpf.org/2007/ops"><body>{page}</body></html>')
				if toc:
					archive.writestr('book/nav.xhtml', f'<html xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>{toc}</ol></nav></body></html>')
			options = []
			if override is not None:
				path = root / 'override.json'
				path.write_text(json.dumps(override))
				options = ['--override', str(path)]
			for executable, script, name in [('node', 'src/cleaner-cli.ts', 'node'), (str(ROOT / 'venv/bin/python'), 'src/python/cleaner_cli.py', 'python')]:
				result = subprocess.run([executable, str(ROOT / script), str(book), *options, '--out', str(root / name)], capture_output=True, text=True)
				self.assertIn(result.returncode, (0, 2), result.stderr)
			for name in ('book.json', 'book.report.json'):
				self.assertEqual(json.loads((root / 'node' / name).read_text()), json.loads((root / 'python' / name).read_text()))

	def test_headings_marks_notes_and_splits(self):
		self.compare(['<h2>Chapter I</h2><p>Hello <i>dear</i> <b>friend</b> 😀.</p><hr/><p class="poem">One<br/>Two<br/><br/>Three</p><p>Text<a epub:type="noteref">1</a>.</p><p class="footnote">Note.</p><p class="skip">Skip.</p>'], override={'skip': ['.skip']})

	def test_toc_and_entities(self):
		self.compare(['<p>Cover.</p><h2 id="first">The&nbsp;Start</h2><p>First.</p><h2 id="second">The End</h2><p>Second.</p>'], '<li><a href="p0.xhtml#first">One</a></li><li><a href="p0.xhtml#second">Two</a></li>')

	def test_interrupted_prose_and_pre(self):
		self.compare(['<h2>Chapter I</h2><p>It continued</p><div class="figcenter"><p>Caption</p></div><p class="nind">afterward.</p><pre>One\nTwo\n\nThree</pre>'])

	def test_html_empty_attributes(self):
		self.compare(['<h2>Chapter&nbsp;I</h2><p>Text <span class>more</span> <a href>link</a>.</p>'])

	def test_long_chapter(self):
		self.compare(['<h2>Chapter I</h2>' + '<p>Forty characters of plain prose text.</p>' * 1600])


if __name__ == '__main__':
	unittest.main()
