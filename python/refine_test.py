import copy
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import add_book
from book_html import parse_chapter
from refine import apply_review, export_review, merge_proposal


ROOT = Path(__file__).resolve().parents[1]
TEXT = 'First\nHello world\nSecond\nGoodbye'
BOOK = {
	'title': 'Book', 'author': 'Author', 'language': 'en', 'text': TEXT,
	'textHash': hashlib.sha256(TEXT.encode()).hexdigest(),
	'chapters': [{'title': 'First', 'start': 0, 'end': 17}, {'title': 'Second', 'start': 18, 'end': 32}],
	'splits': [17], 'marks': [{'start': 6, 'end': 11, 'type': 'italic'}, {'start': 25, 'end': 32, 'type': 'bold'}],
}


class RefineTest(unittest.TestCase):
	def test_title_proposal_matches_typescript(self):
		text = 'Title\nDedication\nPreface\nStory'
		book = {**BOOK, 'text': text, 'chapters': [{'title': 'Title', 'start': 0, 'end': len(text)}], 'splits': [], 'marks': []}
		with tempfile.TemporaryDirectory() as directory:
			root = Path(directory)
			(root / 'book.json').write_text(json.dumps(book))
			(root / 'source.epub').touch()
			(root / 'proposals').mkdir()
			(root / 'proposals' / 'chapter-0.json').write_text(json.dumps({'index': 0, 'title': 'Preface', 'edits': [{'find': 'Title\n', 'replace': ''}]}))
			for executable, script, name in [('node', 'scripts/refine.ts', 'node'), (sys.executable, 'python/refine.py', 'python')]:
				for command, source, argument, output in [('export', 'book.json', 'source.epub', f'{name}-review.json'), ('merge', f'{name}-review.json', 'proposals', f'{name}-merged.json'), ('apply', 'book.json', f'{name}-merged.json', f'{name}-book.json')]:
					result = subprocess.run([executable, str(ROOT / script), command, str(root / source), str(root / argument), str(root / output)], capture_output=True, text=True)
					self.assertEqual(result.returncode, 0, result.stderr)
			self.assertEqual(json.loads((root / 'node-book.json').read_text()), json.loads((root / 'python-book.json').read_text()))
			result = json.loads((root / 'python-book.json').read_text())
			self.assertEqual(result['chapters'][0]['title'], 'Preface')
			self.assertEqual(result['text'], 'Dedication\nPreface\nStory')

	def test_export_merge_apply_matches_typescript(self):
		with tempfile.TemporaryDirectory() as directory:
			root = Path(directory)
			(root / 'book.json').write_text(json.dumps(BOOK, ensure_ascii=False))
			(root / 'source.epub').touch()
			(root / 'proposals').mkdir()
			(root / 'proposals' / 'chapter-0.json').write_text(json.dumps({'index': 0, 'edits': [{'find': 'world', 'replace': 'big world'}, {'find': 'llo wo', 'replace': 'LLO WO'}]}))
			(root / 'proposals' / 'chapter-1.json').write_text(json.dumps({'index': 1, 'edits': [{'find': 'Goodbye', 'replace': 'Bye'}, {'find': 'e', 'replace': '3'}], 'marks': [{'text': 'Second', 'type': 'bold'}], 'splits': [{'before': 'Bye'}]}))
			for executable, script, name in [('node', 'scripts/refine.ts', 'node'), (sys.executable, 'python/refine.py', 'python')]:
				for command, source, argument, output in [('export', 'book.json', 'source.epub', f'{name}-review.json'), ('merge', f'{name}-review.json', 'proposals', f'{name}-merged.json'), ('apply', 'book.json', f'{name}-merged.json', f'{name}-book.json')]:
					result = subprocess.run([executable, str(ROOT / script), command, str(root / source), str(root / argument), str(root / output)], capture_output=True, text=True)
					self.assertEqual(result.returncode, 0, result.stderr)
			for suffix in ('review.json', 'merged.json', 'book.json'):
				self.assertEqual(json.loads((root / f'node-{suffix}').read_text()), json.loads((root / f'python-{suffix}').read_text()))

	def test_rejects_stale_identity_annotations_and_astral_text(self):
		review = export_review(BOOK, 'source.epub')
		self.assertEqual(apply_review(BOOK, review), BOOK)
		for change, message in [
			(lambda r: r.update(bookHash='wrong'), 'does not match'),
			(lambda r: r['chapters'][0].update(originalHash='wrong'), 'Invalid chapter identity'),
			(lambda r: r['chapters'][0].update(text='First\nHello  world'), 'Invalid whitespace'),
			(lambda r: r['chapters'][0]['marks'][0].update(end=999), 'Invalid mark'),
			(lambda r: r['chapters'][0]['markContexts'].__setitem__(0, 'stale'), 'Stale mark context'),
			(lambda r: r['chapters'][0]['splitContexts'].__setitem__(0, 'stale'), 'Stale split context'),
		]:
			broken = copy.deepcopy(review)
			change(broken)
			with self.subTest(message=message), self.assertRaisesRegex(ValueError, message):
				apply_review(BOOK, broken)
		text = 'First\n😀'
		book = {**BOOK, 'text': text, 'chapters': [{'title': 'First', 'start': 0, 'end': 8}], 'splits': [], 'marks': []}
		with self.assertRaisesRegex(ValueError, 'Invalid whitespace or characters'):
			export_review(book, 'source.epub')

	def test_merge_keeps_marks_and_rejects_ambiguous_edits(self):
		chapter = export_review(BOOK, 'source.epub')['chapters'][0]
		messages = []
		result = merge_proposal(chapter, {'edits': [{'find': 'world', 'replace': 'big world'}, {'find': 'llo wo', 'replace': 'LLO WO'}, {'find': 'l', 'replace': 'x'}]}, messages.append)
		self.assertEqual(result['text'], 'First\nHello big world')
		self.assertEqual(result['markTexts'], ['Hello'])
		self.assertEqual(len(messages), 2)

	def test_apply_writes_lint_errors_and_refuses_overwrite(self):
		with tempfile.TemporaryDirectory() as directory:
			root = Path(directory)
			(root / 'book.json').write_text(json.dumps(BOOK))
			review = export_review(BOOK, 'source.epub')
			review['chapters'][0] = merge_proposal(review['chapters'][0], {'edits': [{'find': 'world', 'replace': 'Project Gutenberg'}]}, lambda _: None)
			(root / 'review.json').write_text(json.dumps(review))
			command = [sys.executable, str(ROOT / 'python/refine.py'), 'apply', str(root / 'book.json'), str(root / 'review.json'), str(root / 'output.json')]
			result = subprocess.run(command, capture_output=True, text=True)
			self.assertNotEqual(result.returncode, 0)
			self.assertIn('leftover boilerplate', result.stdout)
			self.assertIn('Gutenberg', json.loads((root / 'output.json').read_text())['text'])
			original = (root / 'output.json').read_bytes()
			result = subprocess.run(command, capture_output=True, text=True)
			self.assertNotEqual(result.returncode, 0)
			self.assertEqual((root / 'output.json').read_bytes(), original)

	def test_reject_invalid_review_markup(self):
		for markup in (
			'<p><em>X</strong></p>', '<p><script>X</script></p>', '<p onclick="x">X</p>',
			'<p>Missing end tag', '<P>Uppercase</P>', '<p>First</p>\n<hr/>',
			'<p><em class="verse">X</em></p>', '<p>&#65;</p>', '<!DOCTYPE html>',
			'<hr>', '<p>First</p>\n<hr>\n<hr>', '<p>First</p><p>Second</p>',
		):
			with self.subTest(markup=markup), self.assertRaises(ValueError):
				parse_chapter(markup)

	def test_html_review_matches_typescript(self):
		with tempfile.TemporaryDirectory() as directory:
			root = Path(directory)
			(root / 'source.epub').touch()
			(root / 'book.html').write_text('<article lang="en" data-title="Book &amp; More" data-author="">\n<section aria-label="Chapter I" data-title-source="metadata">\n<p>Wait.</p>\n<p>&quot;<em>Next <strong>one</strong> here</em>.&quot;</p>\n</section>\n</article>\n')
			(root / 'proposals').mkdir()
			proposal = {'index': 0, 'edits': [{'find': '<p>Wait.</p>', 'replace': '<p><em>Wait.</em></p>\n<hr>'}]}
			(root / 'proposals/chapter-0.json').write_text(json.dumps(proposal))
			for executable, script, name in [('node', 'scripts/refine.ts', 'node'), (sys.executable, 'python/refine.py', 'python')]:
				for command, source, argument, output in [('export', 'book.html', 'source.epub', f'{name}-review.json'), ('merge', f'{name}-review.json', 'proposals', f'{name}-merged.json'), ('apply', 'book.html', f'{name}-merged.json', f'{name}-book.html')]:
					result = subprocess.run([executable, str(ROOT / script), command, str(root / source), str(root / argument), str(root / output)], capture_output=True, text=True)
					self.assertEqual(result.returncode, 0, result.stderr)
			self.assertIn('<em>Wait.</em></p>\n<hr>', (root / 'node-book.html').read_text())
			self.assertIn('data-title-source="metadata"', (root / 'node-book.html').read_text())
			for suffix in ('review.json', 'merged.json', 'book.html'):
				self.assertEqual((root / f'node-{suffix}').read_bytes(), (root / f'python-{suffix}').read_bytes())

	def test_workflow_with_mock_codex(self):
		with tempfile.TemporaryDirectory() as directory:
			root = Path(directory)
			(root / 'src' / 'engine').mkdir(parents=True)
			(root / 'scripts').mkdir()
			(root / 'python').symlink_to(ROOT / 'python')
			(root / 'src' / 'engine' / 'typing-map.json').symlink_to(ROOT / 'src' / 'engine' / 'typing-map.json')
			(root / 'scripts' / 'review-prompt.md').symlink_to(ROOT / 'scripts' / 'review-prompt.md')
			epub = root / 'source.epub'
			with ZipFile(epub, 'w') as archive:
				archive.writestr('META-INF/container.xml', '<container><rootfile full-path="book.opf"/></container>')
				archive.writestr('book.opf', '<package><metadata><title>Book</title></metadata><manifest><item id="p" href="p.xhtml"/></manifest><spine><itemref idref="p"/></spine></package>')
				archive.writestr('p.xhtml', '<html><body><h2>Chapter I</h2><p>Story.</p><h2>Chapter II</h2><p>Story.</p></body></html>')
			def fake_codex(command, **kwargs):
				self.assertEqual(command[0], 'codex')
				work = Path(command[command.index('-C') + 1])
				review = json.loads((work / 'review.json').read_text())
				for chapter in review['chapters']:
					proposal = {'index': 0 if work.name == 'duplicate-book' else chapter['index'], 'edits': [{'find': 'Story.', 'replace': 'Project Gutenberg' if work.name == 'lint-book' else 'Story corrected.'}], 'issues': [{'note': 'Check source.'}]}
					(work / 'accepted' / f"chapter-{chapter['index']}.json").write_text(json.dumps(proposal))
				return subprocess.CompletedProcess(command, 0)
			with patch.object(add_book, 'ROOT', root), patch.object(sys, 'argv', ['add_book.py', str(epub), '--id', 'test-book']), patch.object(subprocess, 'run', side_effect=fake_codex) as codex:
				self.assertEqual(add_book.main(), 0)
				self.assertEqual(codex.call_count, 1)
			output = root / 'fixtures' / 'books' / 'test-book'
			self.assertIn('Story corrected.', (output / 'test-book.html').read_text())
			self.assertEqual(sorted(json.loads((output / 'issues.json').read_text()), key=lambda issue: issue['chapter']), [{'chapter': 0, 'note': 'Check source.'}, {'chapter': 1, 'note': 'Check source.'}])
			self.assertIn('[0, 1]', (output / 'PROMPT.md').read_text())
			with patch.object(add_book, 'ROOT', root), patch.object(sys, 'argv', ['add_book.py', str(epub), '--id', 'duplicate-book']), patch.object(subprocess, 'run', side_effect=fake_codex):
				with self.assertRaisesRegex(ValueError, 'exactly once'):
					add_book.main()
			self.assertFalse((root / 'fixtures' / 'books' / 'duplicate-book' / 'duplicate-book.html').exists())
			with patch.object(add_book, 'ROOT', root), patch.object(sys, 'argv', ['add_book.py', str(epub), '--id', 'lint-book']), patch.object(subprocess, 'run', side_effect=fake_codex):
				self.assertEqual(add_book.main(), 1)
			self.assertTrue((root / 'fixtures' / 'books' / 'lint-book' / 'lint-book.html').exists())


if __name__ == '__main__':
	unittest.main()
