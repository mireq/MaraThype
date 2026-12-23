import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from zipfile import ZipFile

import add_book
import review_app


ROOT = Path(__file__).resolve().parents[1]
PAGE = '<html><body><h2>Chapter I</h2><p>Story one.</p><p>Page 7</p><p>Story two.</p><h2>Chapter II</h2><p>More story.</p></body></html>'


class ReviewAppTest(unittest.TestCase):
	def setUp(self):
		temporary = tempfile.TemporaryDirectory()
		self.addCleanup(temporary.cleanup)
		self.root = Path(temporary.name)
		(self.root / 'src' / 'engine').mkdir(parents=True)
		(self.root / 'scripts').mkdir()
		(self.root / 'src' / 'engine' / 'typing-map.json').symlink_to(ROOT / 'src' / 'engine' / 'typing-map.json')
		(self.root / 'scripts' / 'review-prompt.md').symlink_to(ROOT / 'scripts' / 'review-prompt.md')
		self.epub = self.root / 'source.epub'
		with ZipFile(self.epub, 'w') as archive:
			archive.writestr('META-INF/container.xml', '<container><rootfile full-path="book.opf"/></container>')
			archive.writestr('book.opf', '<package><metadata><title>Book</title></metadata><manifest><item id="p" href="p.xhtml"/></manifest><spine><itemref idref="p"/></spine></package>')
			archive.writestr('p.xhtml', PAGE)
		patcher = patch.object(add_book, 'ROOT', self.root)
		patcher.start()
		self.addCleanup(patcher.stop)
		self.directory = add_book.prepare(self.epub, 'book')
		# The agent removes the page number and flags a word; chapter 1 has no agent review.
		(self.directory / 'accepted' / 'chapter-0.json').write_text(json.dumps({'index': 0, 'title': 'Chapter One', 'edits': [{'find': '<p>Page 7</p>\n', 'replace': '', 'reason': 'Page number'}], 'issues': [{'text': 'Story two.', 'note': 'Check wording'}]}))

	def model(self):
		model = review_app.build_model(self.directory)
		return model, review_app.read_state(self.directory, model)

	def hunk(self, model, chapter, kind):
		return next(item for item in model['chapters'][chapter]['hunks'] if kind in item['types'])

	def test_review_flow(self):
		model, state = self.model()
		edit = self.hunk(model, 0, 'agent edit')
		self.assertEqual((edit['base'], edit['proposal'], edit['change']), (['<p>Page 7</p>'], [], True))
		self.assertFalse(self.hunk(model, 0, 'agent issue')['change'])
		self.assertEqual(self.hunk(model, 1, 'agent problem')['id'], '1:notes')
		title = self.hunk(model, 0, 'agent title')
		self.assertEqual(review_app.blocking(model, state), [title['id'], edit['id']])
		with self.assertRaisesRegex(ValueError, 'need a decision'):
			review_app.approve(self.directory, model, state)
		# An invalid revision is refused and not stored.
		with self.assertRaisesRegex(ValueError, 'Invalid'):
			review_app.decide(self.directory, model, state, {'chapter': 0, 'id': edit['id'], 'decision': 'revised', 'text': '<div>x</div>'})
		self.assertEqual(self.model()[1]['decisions'], {})
		state = review_app.decide(self.directory, model, state, {'chapter': 0, 'id': edit['id'], 'decision': 'accepted'})
		state = review_app.decide(self.directory, model, state, {'chapter': 0, 'id': title['id'], 'decision': 'rejected'})
		# Manual edits reach unmarked lines, but not lines a change covers.
		line = model['chapters'][1]['base'].index('<p>More story.</p>')
		state = review_app.decide(self.directory, model, state, {'chapter': 1, 'start': line, 'end': line + 1, 'decision': 'revised', 'text': '<p>More <em>story</em>.</p>\n<p>Added.</p>'})
		with self.assertRaisesRegex(ValueError, 'belong to a change'):
			review_app.decide(self.directory, model, state, {'chapter': 0, 'start': edit['start'], 'end': edit['end'], 'decision': 'revised', 'text': '<p>x</p>'})
		state = review_app.approve(self.directory, model, self.model()[1])
		self.assertTrue(state['approved'])
		book = review_app.output_path(self.directory).read_text()
		self.assertNotIn('Page 7', book)
		self.assertIn('<p>More <em>story</em>.</p>\n<p>Added.</p>', book)
		self.assertIn('aria-label="Chapter I"', book)

	def test_new_agent_output_drops_stale_decisions(self):
		model, state = self.model()
		edit = self.hunk(model, 0, 'agent edit')
		state = review_app.decide(self.directory, model, state, {'chapter': 0, 'id': edit['id'], 'decision': 'accepted'})
		review_app.write_state(self.directory, {**state, 'approved': True})
		(self.directory / 'accepted' / 'chapter-0.json').write_text(json.dumps({'index': 0, 'edits': [{'find': '<p>Page 7</p>', 'replace': '<p>Page seven</p>'}]}))
		self.assertEqual(self.model()[1]['decisions'], {})
		self.assertFalse(self.model()[1]['approved'])

	def test_cleaner_removal_can_be_restored(self):
		(self.directory / 'chapters' / 'chapter-1.html').write_text('<body><h2>Chapter II</h2><p>Lost line.</p><p>More story.</p></body>')
		model, state = self.model()
		removal = self.hunk(model, 1, 'cleaner removal')
		self.assertTrue(removal['restore'])
		state = review_app.decide(self.directory, model, state, {'chapter': 1, 'id': removal['id'], 'decision': 'rejected'})
		self.assertIn('<p>Lost line.</p>', review_app.chapter_result(model['chapters'][1], state)[1])

	def test_api_requires_own_origin(self):
		server = review_app.ThreadingHTTPServer(('127.0.0.1', 0), review_app.Handler)
		threading.Thread(target=server.serve_forever, daemon=True).start()
		self.addCleanup(server.server_close)
		self.addCleanup(server.shutdown)
		url = f'http://127.0.0.1:{server.server_address[1]}'

		def post(origin):
			request = Request(f'{url}/api/books/book/decision', data=b'{"chapter": 0, "id": "0:title", "decision": "rejected"}', headers={'Origin': origin, 'Content-Type': 'application/json'})
			try:
				with urlopen(request) as response:
					return response.status
			except HTTPError as error:
				error.close()
				return error.code

		self.assertEqual(post('http://evil.test'), 403)
		self.assertEqual(post(url), 200)
		self.assertEqual(json.loads(urlopen(f'{url}/api/books').read())['books'], ['book'])

	def test_star_lines_match_the_scene_break(self):
		markup = '<p>Story one.</p>\n<hr>\n<p>Story two.</p>'
		source = '<body><p>Story one.</p><p>* * * * *</p><p>* * *</p><p>Story two.</p></body>'
		curly = {'"': False, "'": False}
		self.assertEqual([item for item in review_app.chapter_hunks(0, 'Story', markup.split('\n'), source, {}, curly) if 'cleaner removal' in item['types']], [])

	def test_publish_copies_book_cover_and_catalog_entry(self):
		catalog = self.root / 'src' / 'book' / 'catalog.json'
		catalog.parent.mkdir()
		catalog.write_text(json.dumps([{'id': 'old', 'title': 'Old', 'author': 'A'}]))
		model, state = self.model()
		with self.assertRaisesRegex(ValueError, 'Approve'):
			review_app.publish(self.directory, state, 'book', 'en')
		for item in model['chapters'][0]['hunks']:
			if item['change']:
				state = review_app.decide(self.directory, model, state, {'chapter': 0, 'id': item['id'], 'decision': 'rejected'})
		state = review_app.approve(self.directory, model, state)
		public = self.root / 'public' / 'books'
		public.mkdir(parents=True)
		(public / 'old.jpg').write_bytes(b'old cover')
		result = review_app.publish(self.directory, state, 'old', 'de')
		self.assertEqual((result['published'], result['replaced'], result['cover']), ('old', True, False))
		self.assertEqual(self.model()[1]['published'], 'old')
		self.assertEqual((public / 'old.html').read_text(), review_app.output_path(self.directory).read_text())
		# The test EPUB has no cover, so the replaced book's cover goes away.
		self.assertFalse((public / 'old.jpg').exists())
		self.assertEqual(json.loads(catalog.read_text()), [{'id': 'old', 'title': 'Book', 'author': '', 'language': 'de'}])
		review_app.publish(self.directory, state, 'book', 'en')
		self.assertEqual([item['id'] for item in json.loads(catalog.read_text())], ['old', 'book'])
		self.assertFalse((public / 'book.remaps.json').exists(), 'a new book has no previous text')
		(public / 'book.html').write_text(review_app.output_path(self.directory).read_text().replace('</p>', ' Old.</p>', 1))
		review_app.publish(self.directory, state, 'book', 'en')
		self.assertEqual([remap['to'] for remap in json.loads((public / 'book.remaps.json').read_text())], [review_app.parse_book((public / 'book.html').read_text())['textHash']])
		with self.assertRaisesRegex(ValueError, 'lowercase'):
			review_app.publish(self.directory, state, '../x', 'en')
		with self.assertRaisesRegex(ValueError, 'language'):
			review_app.publish(self.directory, state, 'book', '')

	def test_decide_type_and_suggest_id(self):
		model, state = self.model()
		state, applied, errors = review_app.decide_type(self.directory, model, state, 'agent edit', 'accepted')
		self.assertEqual((applied, errors), (1, []))
		self.assertEqual(state['decisions'][self.hunk(model, 0, 'agent edit')['id']]['decision'], 'accepted')
		# Accepting the agent title fails validation (its heading still says "Chapter I"), so that chapter stays undecided.
		state, applied, errors = review_app.decide_type(self.directory, model, state, 'agent title', 'accepted')
		self.assertEqual(applied, 0)
		self.assertEqual(len(errors), 1)
		self.assertNotIn('0:title', state['decisions'])
		# `book` is the work directory from setUp, so the id gets a number.
		self.assertEqual(review_app.suggest_id(self.epub)['id'], 'book-2')
		epub = self.root / 'named.epub'
		with ZipFile(epub, 'w') as archive:
			archive.writestr('META-INF/container.xml', '<container><rootfile full-path="book.opf"/></container>')
			archive.writestr('book.opf', '<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Alice’s Adventures in Wonderland</dc:title><dc:creator>Lewis Carroll</dc:creator></metadata></package>')
		self.assertEqual(review_app.suggest_id(epub), {'id': 'lewis-carroll-alices-adventures-in-wonderland', 'creator': 'Lewis Carroll', 'title': 'Alice’s Adventures in Wonderland'})

	def test_changes_that_only_validate_together_can_be_decided(self):
		# Heading edit and title change: either one alone leaves heading and title different.
		(self.directory / 'accepted' / 'chapter-0.json').write_text(json.dumps({'index': 0, 'title': 'Chapter One', 'edits': [{'find': '<h2>Chapter I</h2>', 'replace': '<h2>Chapter One</h2>', 'reason': 'Heading'}]}))
		model, state = self.model()
		edit, title = self.hunk(model, 0, 'agent edit'), self.hunk(model, 0, 'agent title')
		state = review_app.decide(self.directory, model, state, {'chapter': 0, 'id': edit['id'], 'decision': 'accepted'})
		with self.assertRaisesRegex(ValueError, 'differ'):
			review_app.decide(self.directory, model, state, {'chapter': 0, 'id': title['id'], 'decision': 'rejected'})
		state = review_app.decide(self.directory, model, state, {'chapter': 0, 'id': title['id'], 'decision': 'accepted'})
		state = review_app.approve(self.directory, model, state)
		self.assertIn('aria-label="Chapter One"', review_app.output_path(self.directory).read_text())

	def test_resplit_drops_the_review_and_keeps_the_old_split_on_failure(self):
		data = add_book.outlines(self.directory)
		self.assertEqual(data['mode'], 'auto')
		self.assertEqual([chapter['title'] for chapter in data['outlines']['headings']['chapters']], ['Chapter I', 'Chapter II'])
		self.assertIn('error', data['outlines']['nested'])
		add_book.resplit('book', 'files')
		self.assertEqual((add_book.outlines(self.directory)['mode'], len(self.model()[0]['chapters'])), ('files', 1))
		self.assertEqual(list((self.directory / 'accepted').iterdir()), [])
		with patch.object(add_book, 'clean', side_effect=ValueError('broken')), self.assertRaisesRegex(ValueError, 'broken'):
			add_book.resplit('book', 'headings')
		self.assertEqual(add_book.outlines(self.directory)['mode'], 'files')
		self.assertEqual(review_app.books(), ['book'])
		(self.directory / add_book.STRUCTURE).write_text(json.dumps({'chapters': 'headings', 'reason': 'Two numbered chapters.'}))
		self.assertEqual(add_book.structure_advice(self.directory)['chapters'], 'headings')
		(self.directory / add_book.STRUCTURE).write_text(json.dumps({'chapters': 'pages', 'reason': 'x'}))
		self.assertIsNone(add_book.structure_advice(self.directory))


if __name__ == '__main__':
	unittest.main()
