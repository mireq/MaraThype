#!/usr/bin/env python3
"""Local web editor for prebuilt books: shared cleaner, agent review, then human review of every change before saving.

Usage: ./venv/bin/python python/review_app.py [--port 8765]
"""

import argparse
from difflib import SequenceMatcher
import hashlib
from http import HTTPStatus
import io
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile
import threading
import unicodedata
from urllib.parse import parse_qs, urlsplit
from zipfile import BadZipFile, ZipFile

from lxml import etree, html
import regex

import add_book
from book_html import parse_book, parse_chapter, serialize_markup
from cleaner import local, read_blocks
from remap import write_remap
from lint import ERRORS, SYMBOL_CATEGORIES, TYPING_MAP, WARNINGS
from refine import apply_html_review, export_html_review, validate_text


PAGE = Path(__file__).with_name('review_app.html')
FONTS = Path(__file__).resolve().parents[1] / 'src' / 'fonts'
STATE = 'editor.json'
MAX_UPLOAD = 200 * 1024 * 1024
SOURCE_BLOCKS = {'p', 'div', 'li', 'dd', 'dt', 'blockquote', 'pre', 'td', 'th', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'}
# Types that change the text; each needs a decision before the book can be approved. Other types only flag lines.
CHANGE_TYPES = {'agent edit', 'agent title', 'cleaner removal', 'cleaner change', 'cleaner addition'}
DECISIONS = {'pending', 'accepted', 'rejected', 'revised'}
# Diff token of a scene break; no text line can equal it.
SCENE = '\0hr'
# A short source block without letters or digits (`* * *`, `⁂`, `~ ~`, `◆`) is scene break decoration.
DECORATION = regex.compile(r'[^\p{L}\p{N}]{1,40}')
lock = threading.Lock()
agents = {}
models = {}


def fingerprint(*parts):
	return hashlib.sha256(json.dumps(parts, ensure_ascii=False).encode()).hexdigest()[:16]


def line_text(line):
	"""Plain text of one book HTML line; '' for a scene break or markup that does not parse."""
	if line == '<hr>':
		return ''
	try:
		return ''.join(html.fragment_fromstring(line).itertext())
	except (etree.ParserError, etree.XMLSyntaxError):
		return line


def source_blocks(markup):
	"""Leaf blocks of the chapter source markup as (text, restorable book HTML line), normalized like the cleaner."""
	try:
		root = html.document_fromstring(markup)
	except (etree.ParserError, etree.XMLSyntaxError):
		return []
	result = []
	for element in root.iter():
		if element.tag == 'hr' and (not result or result[-1][0] != SCENE):
			result.append((SCENE, '<hr>'))
			continue
		if not isinstance(element.tag, str) or element.tag not in SOURCE_BLOCKS or any(isinstance(child.tag, str) and child.tag in SOURCE_BLOCKS for child in element.iterdescendants()):
			continue
		if any('hidden' in (node.get('class') or '').split() for node in [element, *element.iterancestors()]):
			continue
		for block in read_blocks(element, 0):
			# Runs of decoration compare equal to one `<hr>`, the form the cleaner and the agent give scene breaks.
			if DECORATION.fullmatch(block.text):
				if not result or result[-1][0] != SCENE:
					result.append((SCENE, '<hr>'))
			elif block.text:
				result.append((block.text, serialize_markup(block.element)))
	return result


def touches(start, end, other_start, other_end):
	"""Whether two line ranges overlap; an empty range (an insertion point) touches a range around or next to it."""
	if start == end:
		return other_start <= start <= other_end
	if other_start == other_end:
		return start <= other_start <= end
	return start < other_end and other_start < end


def compose(base, start, end, pieces):
	"""Base lines [start, end) with each piece's lines replacing its range."""
	lines, at = [], start
	for piece in sorted(pieces, key=lambda piece: (piece['start'], piece['end'])):
		lines += base[at:piece['start']] + piece['lines']
		at = max(at, piece['end'])
	return lines + base[at:end]


def locate(base, needle):
	"""Line range [start, end) of the only match of a text or markup fragment, or None."""
	if not isinstance(needle, str) or not needle.strip():
		return None
	for lines in (base, [line_text(line) for line in base]):
		joined = '\n'.join(lines)
		at = joined.find(needle)
		if at >= 0 and joined.find(needle, at + 1) < 0:
			start = joined.count('\n', 0, at)
			return start, start + needle.count('\n') + 1
	return None


def line_lint(text, curly):
	"""Lint findings of one line; `line` and `match` let the page point at the exact text."""
	items = []
	for severity, rules in (('lint error', ERRORS), ('lint warning', WARNINGS)):
		for rule, pattern in rules:
			if match := regex.search(pattern, text):
				items.append({'type': f'{severity}: {rule}', 'note': 'Found in:', 'line': text, 'match': match[0]})
	for quote, rule in (('"', 'straight double quote in a book with curly quotes'), ("'", 'straight single quote in a book with curly quotes')):
		if curly[quote] and quote in text:
			items.append({'type': f'lint warning: {rule}', 'note': 'Found in:', 'line': text, 'match': quote})
	for kind, category in (('unmapped symbol', SYMBOL_CATEGORIES), ('unmapped letter', r'\p{L}')):
		chars = sorted({char for char in text if (ord(char) > 127 or ord(char) < 32 or ord(char) == 127) and regex.fullmatch(category, char) and char not in TYPING_MAP})
		if chars:
			items.append({'type': kind, 'note': f"No typing map entry: {', '.join(f'{char} U+{ord(char):04X}' for char in chars)}", 'line': text, 'match': chars[0]})
	return items


def chapter_hunks(index, title, base, source_markup, proposal, curly):
	"""Every change and flag in one chapter, grouped into non-overlapping line ranges of the cleaned chapter."""
	pieces = []
	notes = []
	agent_title = None
	if proposal is not None and not isinstance(proposal, dict):
		notes.append({'type': 'agent problem', 'note': 'Agent proposal file is not a JSON object'})
		proposal = None
	if proposal is None:
		notes.append({'type': 'agent problem', 'note': 'No agent review for this chapter'})
		proposal = {}
	markup = '\n'.join(base)
	edits = [edit for edit in proposal.get('edits', []) if isinstance(edit, dict)] if isinstance(proposal.get('edits'), list) else []
	for edit in edits:
		find, replace = edit.get('find'), edit.get('replace')
		if not isinstance(find, str) or not find or not isinstance(replace, str) or markup.count(find) != 1:
			notes.append({'type': 'agent problem', 'note': f"Edit not applied, its text does not match exactly once: {str(find)[:200]}", 'source': edit.get('source')})
			continue
		markup = markup.replace(find, replace, 1)
	final = markup.split('\n')
	origins = []
	for tag, start, end, final_start, final_end in SequenceMatcher(None, base, final, autojunk=False).get_opcodes():
		if tag == 'equal':
			origins += [(start + offset, start + offset + 1) for offset in range(end - start)]
			continue
		pieces.append({'start': start, 'end': end, 'kind': 'agent', 'lines': final[final_start:final_end], 'items': []})
		origins += [(start, end)] * (final_end - final_start)
	agent_pieces = list(pieces)
	for edit in edits:
		found = locate(base, edit.get('find'))
		item = {'type': 'agent edit', 'note': edit.get('reason') or 'Agent edit', 'source': edit.get('source')}
		target = next((piece for piece in agent_pieces if found and touches(*found, piece['start'], piece['end'])), None)
		target = target or next((piece for piece in agent_pieces if isinstance(edit.get('replace'), str) and edit['replace'] and edit['replace'] in '\n'.join(piece['lines'])), None)
		if target:
			target['items'].append(item)
	for piece in agent_pieces:
		if not piece['items']:
			piece['items'].append({'type': 'agent edit', 'note': 'Agent edit'})
	if isinstance(proposal.get('title'), str) and proposal['title'] != title:
		agent_title = proposal['title']
	for issue in proposal.get('issues', []) if isinstance(proposal.get('issues'), list) else []:
		if not isinstance(issue, dict):
			continue
		item = {'type': 'agent issue', 'note': str(issue.get('note') or issue.get('reason') or 'Agent issue'), 'source': issue.get('text')}
		found = locate(base, issue.get('text'))
		if found:
			pieces.append({'start': found[0], 'end': found[1], 'kind': 'flag', 'items': [item]})
		else:
			notes.append(item)
	if source_markup is None:
		notes.append({'type': 'cleaner change', 'note': 'No source markup for this chapter; cleaner changes are not compared'})
	else:
		cleaned = [(position, SCENE if line == '<hr>' else line_text(line)) for position, line in enumerate(base)]
		blocks = source_blocks(source_markup)
		for tag, start, end, source_start, source_end in SequenceMatcher(None, [text for _, text in cleaned], [text for text, _ in blocks], autojunk=False).get_opcodes():
			if tag == 'equal':
				continue
			first = cleaned[start][0] if start < len(cleaned) else len(base)
			last = cleaned[end - 1][0] + 1 if end > start else first
			kind = {'replace': 'cleaner change', 'delete': 'cleaner addition', 'insert': 'cleaner removal'}[tag]
			removed = ['(scene break)' if text == SCENE else text for text, _ in blocks[source_start:source_end]]
			note = {'cleaner change': 'Cleaner output differs from the source', 'cleaner addition': 'Text not found in the source', 'cleaner removal': 'Cleaner dropped source text'}[kind]
			pieces.append({'start': first, 'end': last, 'kind': 'cleaner', 'lines': [line for _, line in blocks[source_start:source_end]], 'items': [{'type': kind, 'note': note, 'source': '\n'.join(removed) or None}]})
	for line, origin in zip(final, origins):
		items = line_lint(line_text(line), curly)
		if items:
			pieces.append({'start': origin[0], 'end': origin[1], 'kind': 'flag', 'items': items})

	groups = []
	for piece in sorted(pieces, key=lambda piece: (piece['start'], piece['end'])):
		group = groups[-1] if groups else None
		if group and touches(group['start'], group['end'], piece['start'], piece['end']):
			group['end'] = max(group['end'], piece['end'])
			group['pieces'].append(piece)
		else:
			groups.append({'start': piece['start'], 'end': piece['end'], 'pieces': [piece]})
	hunks = []
	for group in groups:
		start, end, members = group['start'], group['end'], group['pieces']
		agent = [piece for piece in members if piece['kind'] == 'agent']
		cleaner = [piece for piece in members if piece['kind'] == 'cleaner']
		lines = base[start:end]
		proposed = compose(base, start, end, agent)
		source = compose(base, start, end, cleaner) if cleaner else None
		original = lines if agent or not cleaner else source
		items = [item for piece in members for item in piece['items']]
		hunks.append(hunk(f'{index}:{start}:{end}', index, start, end, items, lines, proposed, original, source))
	if agent_title is not None:
		hunks.insert(0, hunk(f'{index}:title', index, -1, -1, [{'type': 'agent title', 'note': 'Agent proposes another chapter title'}], [title], [agent_title], [title], None))
	if notes:
		hunks.insert(0, hunk(f'{index}:notes', index, 0, 0, notes, [], [], [], None))
	return hunks


def hunk(identity, chapter, start, end, items, base, proposal, original, source):
	types = sorted({item['type'] for item in items})
	return {'id': identity, 'chapter': chapter, 'start': start, 'end': end, 'types': types, 'items': items, 'base': base, 'proposal': proposal, 'original': original, 'source': source, 'restore': source is not None and original is source, 'change': bool(CHANGE_TYPES.intersection(types)) and (proposal != base or original != base), 'fingerprint': fingerprint(base, proposal, original, source)}


def read_proposals(directory):
	proposals = {}
	for path in sorted((directory / 'accepted').glob('*.json')):
		try:
			proposal = json.loads(path.read_text(encoding='utf-8'))
		except (OSError, ValueError):
			continue
		if isinstance(proposal, dict) and type(proposal.get('index')) is int:
			proposals[proposal['index']] = proposal
	return proposals


def build_model(directory):
	source = (directory / 'book.html').read_text(encoding='utf-8')
	book = parse_book(source)
	proposals = read_proposals(directory)
	curly = {'"': any(char in book['text'] for char in '“”'), "'": any(char in book['text'] for char in '‘’')}
	chapters = []
	for index, chapter in enumerate(book['chapters']):
		source_path = directory / 'chapters' / f'chapter-{index}.html'
		source_markup = source_path.read_text(encoding='utf-8') if source_path.exists() else None
		base = chapter['html'].split('\n')
		chapters.append({'index': index, 'title': chapter['title'], 'text': chapter['text'], 'base': base, 'hunks': chapter_hunks(index, chapter['title'], base, source_markup, proposals.get(index), curly)})
	# The catalog keeps only the primary subtag, so a library language filter needs no region matching.
	language = (book['article'].get('lang') or '').split('-')[0].lower()
	return {'id': directory.name, 'title': book['article'].get('data-title'), 'author': book['article'].get('data-author'), 'language': language, 'mapped': ''.join(TYPING_MAP), 'chapters': chapters}


def model_for(directory):
	"""Cached model; rebuilt when the cleaned book or an accepted proposal changes."""
	signature = tuple((path.name, path.stat().st_mtime_ns) for path in [directory / 'book.html', *sorted((directory / 'accepted').glob('*.json'))])
	cached = models.get(directory)
	if not cached or cached[0] != signature:
		cached = models[directory] = (signature, build_model(directory))
	return cached[1]


def read_state(directory, model):
	path = directory / STATE
	state = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
	state = {'decisions': state.get('decisions', {}), 'manual': state.get('manual', {}), 'approved': bool(state.get('approved')), 'published': state.get('published')}
	# A decision made on other agent output no longer applies.
	fingerprints = {item['id']: item['fingerprint'] for chapter in model['chapters'] for item in chapter['hunks']}
	current = {key: value for key, value in state['decisions'].items() if fingerprints.get(key) == value.get('fingerprint')}
	# The approval covered the dropped decisions too, so the book needs another review.
	if len(current) != len(state['decisions']):
		state['approved'] = False
	state['decisions'] = current
	return state


def write_state(directory, state):
	with tempfile.NamedTemporaryFile('w', encoding='utf-8', dir=directory, delete=False, suffix='.tmp') as output:
		output.write(json.dumps(state, ensure_ascii=False, indent=2) + '\n')
	os.replace(output.name, directory / STATE)


def chosen_lines(item, decision):
	"""Lines a hunk contributes to the book; an undecided hunk keeps the cleaner output."""
	choice = decision.get('decision', 'pending') if decision else 'pending'
	if choice == 'accepted':
		return item['proposal']
	if choice == 'rejected':
		return item['original']
	if choice == 'revised':
		return decision['lines']
	return item['base']


def chapter_result(chapter, state):
	"""Title and HTML lines of one chapter after the reviewer's decisions and manual edits."""
	title = chapter['title']
	ranges = []
	for item in chapter['hunks']:
		lines = chosen_lines(item, state['decisions'].get(item['id']))
		if item['start'] < 0:
			title = lines[0] if lines else title
		else:
			ranges.append({'start': item['start'], 'end': item['end'], 'lines': lines})
	for key, edit in state['manual'].items():
		if edit['chapter'] != chapter['index']:
			continue
		if edit['start'] < 0:
			title = edit['lines'][0]
		else:
			ranges.append(edit)
	return title, compose(chapter['base'], 0, len(chapter['base']), ranges)


def validate_chapter(chapter, state):
	title, lines = chapter_result(chapter, state)
	section, text = parse_chapter('\n'.join(lines))
	validate_text(title, text, chapter['title'], chapter['text'], chapter['index'] + 1)


def validate_decision(chapter, state):
	"""Validate a chapter after a decision; if it fails, retry with the chapter's undecided changes accepted."""
	try:
		validate_chapter(chapter, state)
	except ValueError as error:
		# Some agent changes only validate together (removing a title page heading and retitling the chapter), so neither can be decided first.
		pending = {item['id']: {'decision': 'accepted', 'fingerprint': item['fingerprint']} for item in chapter['hunks'] if item['change'] and item['id'] not in state['decisions']}
		if not pending:
			raise
		try:
			validate_chapter(chapter, {**state, 'decisions': {**state['decisions'], **pending}})
		except ValueError:
			raise error from None


def clean_lines(value):
	if not isinstance(value, str) or '\r' in value:
		raise ValueError('Expected text with "\\n" line breaks')
	return [line for line in value.split('\n') if line.strip()]


def decide(directory, model, state, request):
	"""Record a decision on a hunk, or a manual edit of lines no hunk covers; reject it if the chapter would not validate."""
	identity = request.get('id')
	decision = request.get('decision')
	chapter_index = request.get('chapter')
	if type(chapter_index) is not int or not 0 <= chapter_index < len(model['chapters']):
		raise ValueError('Unknown chapter')
	chapter = model['chapters'][chapter_index]
	updated = {**state, 'decisions': dict(state['decisions']), 'manual': dict(state['manual'])}
	item = next((item for item in chapter['hunks'] if item['id'] == identity), None)
	if item:
		if decision not in DECISIONS:
			raise ValueError('Unknown decision')
		if decision == 'pending':
			updated['decisions'].pop(identity, None)
		else:
			entry = {'decision': decision, 'fingerprint': item['fingerprint']}
			if decision == 'revised':
				entry['lines'] = clean_lines(request.get('text'))
				if item['start'] < 0 and len(entry['lines']) != 1:
					raise ValueError('A title is one line')
			updated['decisions'][identity] = entry
	else:
		start, end = request.get('start'), request.get('end')
		if type(start) is not int or type(end) is not int or not (start == end == -1 or 0 <= start < end <= len(chapter['base'])):
			raise ValueError('Invalid line range')
		identity = f'{chapter_index}:title:manual' if start < 0 else f'{chapter_index}:{start}:{end}:manual'
		if decision == 'pending':
			updated['manual'].pop(identity, None)
		else:
			if start >= 0 and any(touches(start, end, other['start'], other['end']) for other in chapter['hunks'] if other['start'] >= 0 and other['id'] != f'{chapter_index}:notes'):
				raise ValueError('These lines belong to a change; revise the change instead')
			if start >= 0 and any(touches(start, end, other['start'], other['end']) for key, other in state['manual'].items() if other['chapter'] == chapter_index and key != identity):
				raise ValueError('These lines overlap another manual edit')
			if start < 0 and any(other['id'] == f'{chapter_index}:title' for other in chapter['hunks']):
				raise ValueError('Revise the title change instead')
			lines = clean_lines(request.get('text'))
			if start < 0 and len(lines) != 1:
				raise ValueError('A title is one line')
			updated['manual'][identity] = {'chapter': chapter_index, 'start': start, 'end': end, 'lines': lines}
	validate_decision(chapter, updated)
	write_state(directory, updated)
	return updated


def decide_type(directory, model, state, kind, decision):
	"""Accept or reject every undecided hunk of one type; a chapter that would not validate keeps its hunks undecided."""
	if decision not in ('accepted', 'rejected'):
		raise ValueError('Unknown decision')
	updated = {**state, 'decisions': dict(state['decisions'])}
	applied, errors = 0, []
	for chapter in model['chapters']:
		# Rejecting a flag changes nothing, so only changes can be rejected.
		targets = [item for item in chapter['hunks'] if kind in item['types'] and item['id'] not in updated['decisions'] and (item['change'] or decision == 'accepted')]
		if not targets:
			continue
		trial = {**updated, 'decisions': {**updated['decisions'], **{item['id']: {'decision': decision, 'fingerprint': item['fingerprint']} for item in targets}}}
		try:
			validate_decision(chapter, trial)
		except ValueError as error:
			errors.append(f"{chapter['title']}: {error}")
			continue
		updated = trial
		applied += len(targets)
	write_state(directory, updated)
	return updated, applied, errors


def suggest_id(epub):
	"""Book id from the EPUB author and title, such as `lewis-carroll-alices-adventures-in-wonderland`, unused in the work directory."""
	parser = etree.XMLParser(resolve_entities=False, no_network=True)
	with ZipFile(epub) as archive:
		container = etree.fromstring(archive.read('META-INF/container.xml'), parser)
		package = next((node.get('full-path') for node in container.iter() if local(node) == 'rootfile'), None)
		opf = etree.fromstring(archive.read(package), parser) if package else None
	metadata = {name: next((''.join(node.itertext()).strip() for node in opf.iter() if local(node) == name), '') if opf is not None else '' for name in ('creator', 'title')}
	ascii_text = unicodedata.normalize('NFKD', f"{metadata['creator']} {metadata['title']}".replace('’', '').replace("'", '')).encode('ascii', 'ignore').decode()
	base = re.sub(r'[^a-z0-9]+', '-', ascii_text.lower()).strip('-')[:60].rstrip('-') or 'book'
	book_id, number = base, 2
	while add_book.book_directory(book_id).exists():
		book_id, number = f'{base}-{number}', number + 1
	return {'id': book_id, **metadata}


def blocking(model, state):
	return [item['id'] for chapter in model['chapters'] for item in chapter['hunks'] if item['change'] and item['id'] not in state['decisions']]


def output_path(directory):
	return directory / f'{directory.name}.html'


def approve(directory, model, state):
	"""Validate the whole edited book, lint it, and only then write `<id>.html`."""
	pending = blocking(model, state)
	if pending:
		raise ValueError(f'{len(pending)} change(s) still need a decision')
	source = (directory / 'book.html').read_text(encoding='utf-8')
	review = export_html_review(source, str(directory / 'book.epub'))
	for chapter, result in zip(model['chapters'], review['chapters']):
		result['title'], lines = chapter_result(chapter, state)
		result['html'] = '\n'.join(lines)
	temporary = directory / f'.{directory.name}.html.tmp'
	temporary.unlink(missing_ok=True)
	try:
		apply_html_review(source, review, temporary)
		os.replace(temporary, output_path(directory))
	finally:
		temporary.unlink(missing_ok=True)
	approved = {**state, 'approved': True}
	write_state(directory, approved)
	return approved


def publish(directory, state, target, language):
	"""Copy the approved book and its cover to `public/books/<target>` and list it in the app catalog; `npm run build` ships them."""
	if not state['approved'] or not output_path(directory).is_file():
		raise ValueError('Approve and save the book first')
	if not isinstance(target, str):
		raise ValueError('Expected a book id')
	if not isinstance(language, str) or not re.fullmatch(r'[a-z]{2,3}', language):
		raise ValueError('Expected a language code such as en')
	add_book.book_directory(target)
	public = add_book.ROOT / 'public' / 'books'
	catalog_path = add_book.ROOT / 'src' / 'book' / 'catalog.json'
	book = parse_book(output_path(directory).read_text(encoding='utf-8'))
	article = book['article']
	entry = {'id': target, 'title': article.get('data-title'), 'author': article.get('data-author'), 'language': language}
	catalog =json.loads(catalog_path.read_text(encoding='utf-8'))
	replaced = any(item['id'] == target for item in catalog)
	public.mkdir(parents=True, exist_ok=True)
	published = public / f'{target}.html'
	if published.is_file():
		old = parse_book(published.read_text(encoding='utf-8'))
		# Saved positions and statistics follow the remap chain to the new text (B6).
		if old['textHash'] != book['textHash']:
			write_remap(public / f'{target}.remaps.json', old, book)
	shutil.copyfile(output_path(directory), published)
	cover = directory / f'{directory.name}.jpg'
	if cover.is_file():
		shutil.copyfile(cover, public / f'{target}.jpg')
	else:
		# A replaced book must not keep the old book's cover; the library falls back to a generated one.
		(public / f'{target}.jpg').unlink(missing_ok=True)
	catalog = [entry if item['id'] == target else item for item in catalog] if replaced else [*catalog, entry]
	with tempfile.NamedTemporaryFile('w', encoding='utf-8', dir=catalog_path.parent, delete=False, suffix='.tmp') as output:
		output.write(json.dumps(catalog, ensure_ascii=False, indent='\t') + '\n')
	os.replace(output.name, catalog_path)
	state = {**state, 'published': target}
	write_state(directory, state)
	return {'published': target, 'replaced': replaced, 'cover': cover.is_file(), 'state': state}


def agent_status(directory, chapters):
	running = agents.get(directory.name)
	if running and running.get('thread') and running['thread'].is_alive():
		return 'running'
	if running and running.get('error'):
		return f"failed: {running['error']}"
	accepted = len(read_proposals(directory))
	return 'done' if accepted >= chapters else f'{accepted} of {chapters} chapters reviewed'


def agent_progress(directory, chapters):
	"""Subagent proposals and main-agent checks written so far, and the last line codex logged."""
	log = directory / 'agent.log'
	lines = log.read_text(encoding='utf-8', errors='replace').strip().splitlines() if log.exists() else []
	return {'status': agent_status(directory, chapters), 'task': agents.get(directory.name, {}).get('task', 'review'), 'chapters': chapters, 'proposals': len(list((directory / 'proposals').glob('*.json'))), 'accepted': len(read_proposals(directory)), 'log': lines[-1][:300] if lines else ''}


def start_agent(directory, task='review'):
	"""Run the review agent, or with task 'structure' the agent that checks the chapter split."""
	if agent_status(directory, 0) == 'running':
		raise ValueError('The agent is already running')

	def run():
		try:
			with open(directory / 'agent.log', 'a', encoding='utf-8') as log:
				(add_book.run_structure_agent if task == 'structure' else add_book.run_agent)(directory, log)
		except Exception as error:
			agents[directory.name]['error'] = str(error)

	agents[directory.name] = {'thread': threading.Thread(target=run, daemon=True), 'task': task}
	agents[directory.name]['thread'].start()


def books():
	root = add_book.ROOT / 'fixtures' / 'books'
	# A dot directory is the old split kept while a re-split runs.
	return sorted(path.name for path in root.iterdir() if not path.name.startswith('.') and (path / 'book.html').is_file() and (path / 'chapters').is_dir()) if root.is_dir() else []


class Handler(BaseHTTPRequestHandler):
	def send(self, status, body, content_type='application/json; charset=utf-8'):
		data = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode()
		self.send_response(status)
		self.send_header('Content-Type', content_type)
		self.send_header('Content-Length', str(len(data)))
		self.send_header('Cache-Control', 'no-store')
		self.send_header('X-Content-Type-Options', 'nosniff')
		self.end_headers()
		self.wfile.write(data)

	def trusted(self):
		# Only this page may call the API: blocks DNS rebinding (Host) and other sites posting to localhost (Origin).
		port = self.server.server_address[1]
		hosts = {f'127.0.0.1:{port}', f'localhost:{port}'}
		if self.headers.get('Host') not in hosts:
			return False
		return self.command == 'GET' or self.headers.get('Origin') in {f'http://{host}' for host in hosts}

	def book(self, book_id):
		directory = add_book.book_directory(book_id)
		if not (directory / 'book.html').is_file():
			raise LookupError('Unknown book')
		return directory

	def do_GET(self):
		if not self.trusted():
			return self.send(HTTPStatus.FORBIDDEN, {'error': 'Forbidden'})
		path = urlsplit(self.path).path
		try:
			if path == '/':
				return self.send(HTTPStatus.OK, PAGE.read_bytes(), 'text/html; charset=utf-8')
			if match := re.fullmatch(r'/fonts/([\w.-]+\.(css|woff2))', path):
				file = FONTS / match[1]
				if not file.is_file():
					raise LookupError('No such font file; run node scripts/fonts.ts')
				return self.send(HTTPStatus.OK, file.read_bytes(), 'text/css; charset=utf-8' if match[2] == 'css' else 'font/woff2')
			if path == '/api/books':
				return self.send(HTTPStatus.OK, {'books': books()})
			if match := re.fullmatch(r'/api/books/([a-z0-9-]+)/agent', path):
				directory = self.book(match[1])
				chapters = len(parse_book((directory / 'book.html').read_text(encoding='utf-8'))['chapters'])
				return self.send(HTTPStatus.OK, agent_progress(directory, chapters))
			if match := re.fullmatch(r'/api/books/([a-z0-9-]+)/chapters', path):
				directory = self.book(match[1])
				with lock:
					return self.send(HTTPStatus.OK, {**add_book.outlines(directory), 'advice': add_book.structure_advice(directory)})
			if match := re.fullmatch(r'/api/books/([a-z0-9-]+)', path):
				directory = self.book(match[1])
				with lock:
					model = model_for(directory)
					state = read_state(directory, model)
				return self.send(HTTPStatus.OK, {'model': model, 'state': state, 'agent': agent_status(directory, len(model['chapters'])), 'saved': output_path(directory).exists()})
			raise LookupError('Not found')
		except LookupError as error:
			return self.send(HTTPStatus.NOT_FOUND, {'error': str(error)})
		except (OSError, ValueError) as error:
			return self.send(HTTPStatus.BAD_REQUEST, {'error': str(error)})

	def do_POST(self):
		if not self.trusted():
			return self.send(HTTPStatus.FORBIDDEN, {'error': 'Forbidden'})
		url = urlsplit(self.path)
		size = int(self.headers.get('Content-Length') or 0)
		try:
			if size > MAX_UPLOAD:
				raise ValueError('Upload too large')
			body = self.rfile.read(size)
			if url.path == '/api/books':
				directory = add_book.book_directory(parse_qs(url.query).get('id', [''])[0])
				with tempfile.NamedTemporaryFile(suffix='.epub') as upload, lock:
					upload.write(body)
					upload.flush()
					if directory.exists():
						raise ValueError(f'Book {directory.name} exists; pick another id')
					try:
						add_book.prepare(upload.name, directory.name)
					except Exception as error:
						# A broken EPUB must not leave a half-written work directory that blocks the id.
						shutil.rmtree(directory, ignore_errors=True)
						raise ValueError(f'Cleaner failed: {error}') from error
				return self.send(HTTPStatus.OK, {'id': directory.name})
			if url.path == '/api/suggest-id':
				try:
					return self.send(HTTPStatus.OK, suggest_id(io.BytesIO(body)))
				except (BadZipFile, KeyError, etree.XMLSyntaxError) as error:
					raise ValueError(f'Not a readable EPUB: {error}') from error
			match = re.fullmatch(r'/api/books/([a-z0-9-]+)/(agent|structure|resplit|decision|decide-type|approve|publish)', url.path)
			if not match:
				raise LookupError('Not found')
			directory = self.book(match[1])
			request = json.loads(body or b'{}')
			with lock:
				model = model_for(directory)
				state = read_state(directory, model)
				if match[2] in ('agent', 'structure'):
					start_agent(directory, 'structure' if match[2] == 'structure' else 'review')
					return self.send(HTTPStatus.OK, {'agent': 'running'})
				if match[2] == 'publish':
					return self.send(HTTPStatus.OK, publish(directory, state, request.get('target') or directory.name, request.get('language')))
				if agent_status(directory, len(model['chapters'])) == 'running':
					raise ValueError('Wait until the agent finishes')
				if match[2] == 'approve' and request.get('approved') is False:
					output_path(directory).unlink(missing_ok=True)
					state = {**state, 'approved': False}
					write_state(directory, state)
				elif state['approved']:
					raise ValueError('The book is approved; withdraw the approval to edit it')
				elif match[2] == 'resplit':
					try:
						add_book.resplit(directory.name, request.get('chapters'))
					except ValueError:
						raise
					except Exception as error:
						raise ValueError(f'Cleaner failed: {error}') from error
					return self.send(HTTPStatus.OK, {'id': directory.name})
				elif match[2] == 'approve':
					state = approve(directory, model, state)
				elif match[2] == 'decide-type':
					state, applied, errors = decide_type(directory, model, state, request.get('type'), request.get('decision'))
					return self.send(HTTPStatus.OK, {'state': state, 'saved': output_path(directory).exists(), 'applied': applied, 'errors': errors})
				else:
					state = decide(directory, model, state, request)
			return self.send(HTTPStatus.OK, {'state': state, 'saved': output_path(directory).exists()})
		except LookupError as error:
			return self.send(HTTPStatus.NOT_FOUND, {'error': str(error)})
		except (OSError, ValueError) as error:
			return self.send(HTTPStatus.BAD_REQUEST, {'error': str(error)})


def main():
	parser = argparse.ArgumentParser()
	parser.add_argument('--port', type=int, default=8765)
	args = parser.parse_args()
	server = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
	print(f'Review app: http://127.0.0.1:{args.port}/', file=sys.stderr)
	try:
		server.serve_forever()
	except KeyboardInterrupt:
		pass


if __name__ == '__main__':
	main()
