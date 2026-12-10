#!/usr/bin/env python3
"""Convert EPUB books to the reader's cleaned JSON format."""

import hashlib
import math
import re
import unicodedata
from urllib.parse import unquote, urljoin, urlsplit
from zipfile import ZipFile

from lxml import etree, html


MAX_UNPACKED = 128 * 1024 * 1024
MAX_CHAPTER = 60_000
BINARY = re.compile(r'\.(?:jpe?g|png|gif|webp|svg|bmp|tiff?|ico|ttf|otf|woff2?|eot|mp3|mp4|m4a|ogg|oga|wav|webm|pdf)$', re.I)
NUMERAL = r'(?:(?=[ivxlcdm])m{0,3}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})|\d+)'
CHAPTER = re.compile(r'^(?:(?:chapter|book|part|volume)(?:\s+\S|[ivxlcdm\d]+\b)|(?:prologue|epilogue|preface|foreword|introduction|afterword|appendix)\b|' + NUMERAL + r'(?:\.?$|\.\s))', re.I)
CONTENTS = re.compile(r"^(?:(?:table of )?contents|list of illustrations|footnotes|transcriber[’']?s notes?)\.?$", re.I)
VERSE = re.compile(r'(?:^|\s)(?:poem\S*|poetry\S*|stanza|lg|l)(?=\s|$)', re.I)
SKIPPED = set('footnote endnote footnotes endnotes rearnotes titlepage halftitlepage imprint colophon copyright-page toc loi landmarks'.split())
VERSE_TYPES = {'z3998:poem', 'z3998:verse', 'z3998:song', 'z3998:hymn', 'z3998:stanza'}
OPS = 'http://www.idpf.org/2007/ops'


def length(text):
	return len(text.encode('utf-16-le', 'surrogatepass')) // 2


def local(node):
	return etree.QName(node).localname if isinstance(node.tag, str) else ''


def types(node):
	return set((node.get(f'{{{OPS}}}type') or node.get('epub:type') or '').split())


def closest(node, predicate):
	while node is not None:
		if predicate(node):
			return node
		node = node.getparent()
	return None


def matches(node, selector):
	return node in node.getroottree().getroot().cssselect(selector)


def block_text(node):
	text = ''
	marks = []
	breaks = []
	pre = local(node) == 'pre'

	def line_break():
		nonlocal text
		blank = text.endswith('\n')
		text = text.rstrip()
		if text:
			text += '\n'
		if text and blank and (not breaks or breaks[-1] != length(text)):
			breaks.append(length(text))

	def add(value, styles):
		nonlocal text
		value = unicodedata.normalize('NFC', value)
		value = re.sub('[\u00ad\u200b-\u200d\ufeff]', '', value)
		value = re.sub('[\ufb00-\ufb06]', lambda m: unicodedata.normalize('NFKC', m[0]), value)
		value = re.sub(r'(?<!-)--(?!-)', '—', value)
		for char in value:
			start = length(text)
			if pre and char == '\n':
				line_break()
				continue
			if char.isspace():
				if text and text[-1] not in ' \n':
					text += ' '
			else:
				text += char
			end = length(text)
			if end == start:
				continue
			for kind in styles:
				previous = next((mark for mark in reversed(marks) if mark['type'] == kind), None)
				if previous and previous['end'] == start:
					previous['end'] = end
				else:
					marks.append({'start': start, 'end': end, 'type': kind})

	def visit(element, styles):
		name = local(element).lower()
		if name == 'br' and local(node) in ('p', 'div', 'pre'):
			line_break()
			return
		kind = 'italic' if name in ('i', 'em') else 'bold' if name in ('b', 'strong') else None
		styles = styles + [kind] if kind and kind not in styles else styles
		if element.text:
			add(element.text, styles)
		for child in element:
			if isinstance(child.tag, str):
				visit(child, styles)
			if child.tail:
				add(child.tail, styles)

	visit(node, [])
	text = text.rstrip()
	end = length(text)
	return text, [{**mark, 'end': min(mark['end'], end)} for mark in marks if mark['start'] < end], [at for at in breaks if at < end]


def clean_epub(path, options=None):
	options = options or {}
	with ZipFile(path) as archive:
		infos = [info for info in archive.infolist() if not BINARY.search(info.filename)]
		if sum(info.file_size for info in infos) > MAX_UNPACKED:
			raise ValueError('EPUB text is too large')
		files = {info.filename: archive.read(info).decode('utf-8', 'replace') for info in infos}

	def read(name):
		if name not in files:
			raise ValueError(f'Missing EPUB file: {name}')
		return files[name]

	def xml(name):
		try:
			return etree.fromstring(read(name).encode(), etree.XMLParser(resolve_entities=False, no_network=True))
		except etree.XMLSyntaxError as error:
			raise ValueError(f'Invalid EPUB XML: {name}') from error

	def content(name):
		source = read(name)
		try:
			return etree.fromstring(source.encode(), etree.XMLParser(resolve_entities=False, no_network=True))
		except etree.XMLSyntaxError:
			return html.document_fromstring(source)

	def resolve(base, href):
		return unquote(urlsplit(urljoin('https://epub.invalid/' + base, href)).path.lstrip('/'))

	if 'META-INF/encryption.xml' in files:
		allowed = {'http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'}
		if any(node.get('Algorithm', '') not in allowed for node in xml('META-INF/encryption.xml').iter() if local(node) == 'EncryptionMethod'):
			raise ValueError('DRM-protected EPUB is not supported')
	container = xml('META-INF/container.xml')
	package_path = next((node.get('full-path') for node in container.iter() if local(node) == 'rootfile'), None)
	if not package_path:
		raise ValueError('Missing EPUB package')
	opf = xml(package_path)
	metadata = lambda name: next((''.join(node.itertext()).strip() for node in opf.iter() if local(node) == name), '')
	items = [node for node in opf.iter() if local(node) == 'item' and local(node.getparent()) == 'manifest']
	manifest = {node.get('id'): node.get('href') for node in items}
	spine = []
	for node in opf.iter():
		if local(node) == 'itemref' and local(node.getparent()) == 'spine' and node.get('linear') != 'no':
			href = manifest.get(node.get('idref'))
			if not href:
				raise ValueError('Missing spine item')
			spine.append(resolve(package_path, href))
	if not spine:
		raise ValueError('Empty EPUB spine')
	docs = [content(name) for name in spine]
	note_ids = {node.get('id') for doc in docs for node in doc.iter() if node.get('id') and closest(node, lambda n: 'footnote' in (n.get('class') or '').split()) is not None}
	skip = ', '.join(options.get('skip', []))

	def toc_entries():
		try:
			nav = next((item for item in items if 'nav' in item.get('properties', '').split()), None)
			ncx = next((item for item in items if item.get('media-type') == 'application/x-dtbncx+xml'), None)
			if nav is not None:
				path = resolve(package_path, nav.get('href'))
				navs = [node for node in content(path).iter() if local(node) == 'nav']
				chosen = next((node for node in navs if 'toc' in types(node)), navs[0] if navs else None)
				listing = next((node for node in chosen if local(node) == 'ol'), []) if chosen is not None else []
				links = [(a.get('href', ''), ''.join(a.itertext())) for item in listing for a in [next((n for n in item.iter() if local(n) == 'a'), None)] if a is not None]
			elif ncx is not None:
				path = resolve(package_path, ncx.get('href'))
				mapping = next(node for node in xml(path).iter() if local(node) == 'navMap')
				links = [(next((n.get('src', '') for n in point if local(n) == 'content'), ''), next((''.join(n.itertext()) for n in point.iter() if local(n) == 'text'), '')) for point in mapping if local(point) == 'navPoint']
			else:
				return []
			entries = []
			for href, title in links:
				file, _, target = href.partition('#')
				name = resolve(path, file) if file else path
				if name in spine:
					entries.append((spine.index(name), unquote(target), re.sub(r'\s+', ' ', title).strip()))
			return entries
		except (ValueError, StopIteration, etree.Error, OSError):
			return []

	toc = toc_entries()

	def collect(mode):
		book = {'title': metadata('title'), 'author': metadata('creator'), 'language': metadata('language'), 'text': '', 'chapters': [], 'splits': [], 'marks': []}
		active = False
		prose = False
		chapter_start = -1
		pending = None
		stanza = None

		def start_chapter(title):
			nonlocal chapter_start, prose, stanza
			stanza = None
			chapters = book['chapters']
			if mode == 'toc' and chapters and length(book['text']) - chapters[-1]['start'] < 500:
				chapters[-1]['title'] += ', ' + title
				prose = False
				return
			if chapters:
				chapters[-1]['end'] = length(book['text'])
			if book['text']:
				book['text'] += '\n'
			chapter_start = length(book['text'])
			chapters.append({'title': title, 'start': chapter_start, 'end': 0})
			prose = False

		def append(value, marks, separator):
			start = length(book['text']) + length(separator)
			book['text'] += separator + value
			book['marks'].extend({**mark, 'start': start + mark['start'], 'end': start + mark['end']} for mark in marks)

		finished = False
		for index, doc in enumerate(docs):
			if mode == 'files':
				active, chapter_start = True, -1
			all_nodes = list(doc.iter())
			order = {node: i for i, node in enumerate(all_nodes)}
			targets = []
			for doc_index, target, title in toc if mode == 'toc' else []:
				if doc_index == index:
					element = next((node for node in all_nodes if node.get('id') == target), None) if target else None
					if not target or element is not None:
						targets.append((element, title))
			for node in all_nodes:
				name = local(node).lower()
				if name not in ('p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'div', 'pre'):
					continue
				if name == 'div' and any(local(n) in ('p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'blockquote', 'ul', 'ol', 'table', 'pre') for n in node.iterdescendants()):
					continue
				while targets and (targets[0][0] is None or targets[0][0] in node.iter() or order[targets[0][0]] <= order[node]):
					pending = targets.pop(0)[1]
					active = True
				if closest(node, lambda n: local(n) in ('nav', 'aside') or bool(set((n.get('class') or '').split()) & {'pg-boilerplate', 'caption', 'figcenter', 'x-ebookmaker-pageno', 'toc', 'footnote'}) or bool(types(n) & SKIPPED) or bool(skip and matches(n, skip))) is not None:
					continue
				for unwanted in list(node.iterdescendants()):
					target = unquote((unwanted.get('href') or '').partition('#')[2])
					remove = local(unwanted) == 'img' or bool(set((unwanted.get('class') or '').split()) & {'caption', 'x-ebookmaker-pageno'}) or (local(unwanted) == 'a' and ('noteref' in types(unwanted) or target in note_ids)) or bool(skip and matches(unwanted, skip))
					if remove and unwanted.getparent() is not None:
						parent = unwanted.getparent()
						previous = unwanted.getprevious()
						if unwanted.tail:
							if previous is None:
								parent.text = (parent.text or '') + unwanted.tail
							else:
								previous.tail = (previous.tail or '') + unwanted.tail
						parent.remove(unwanted)
				value, marks, breaks = block_text(node)
				heading = bool(re.fullmatch(r'h[1-6]', name))
				glued = re.match(r'^(chapter|book|part|volume)(?=[ivxlcdm\d]+\.?$)', value, re.I) if heading else None
				if glued:
					at = len(glued[1])
					value = value[:at] + ' ' + value[at:]
					for mark in marks:
						mark['start'] += mark['start'] >= at
						mark['end'] += mark['end'] > at
				if re.match(r'^\*{3}\s*START OF (?:THE|THIS) PROJECT GUTENBERG', value, re.I):
					book.update(text='', chapters=[], splits=[], marks=[])
					active, chapter_start = mode == 'files', -1
					continue
				if re.match(r'^\*{3}\s*END OF (?:THE|THIS) PROJECT GUTENBERG', value, re.I):
					finished = True
					break
				if heading and mode == 'headings' and CHAPTER.search(value):
					if book['chapters'] and not prose:
						book['chapters'][-1]['title'] += ', ' + value
						append(value, marks, '\n')
					else:
						start_chapter(value)
						append(value, marks, '')
					active = True
					continue
				if CONTENTS.fullmatch(value):
					active = False
					continue
				if not active:
					continue
				if name == 'hr' or re.fullmatch(r'\s*\*(?:\s*\*){2,}\s*', value):
					if prose and (not book['splits'] or book['splits'][-1] != length(book['text'])):
						book['splits'].append(length(book['text']))
					stanza = None
					continue
				if not value:
					continue
				if mode == 'files' and chapter_start < 0:
					start_chapter(value if heading else f"Section {len(book['chapters']) + 1}")
				if pending is not None:
					start_chapter(value if heading else pending or f"Section {len(book['chapters']) + 1}")
					pending = None
				if not book['chapters']:
					continue
				prev = node.getprevious()
				continuation = length(book['text']) > chapter_start and 'nind' in (node.get('class') or '').split() and prev is not None and 'figcenter' in (prev.get('class') or '').split() and (not book['splits'] or book['splits'][-1] != length(book['text'])) and bool(re.search(r'[\w,—-]$', book['text'])) and value[0].islower()
				append(value, marks, '' if length(book['text']) == chapter_start else ' ' if continuation else '\n')
				if not heading:
					prose = True
				verse = closest(node, lambda n: bool(VERSE.search(n.get('class') or '')) or bool(types(n) & VERSE_TYPES))
				if heading or continuation or name == 'pre' or verse is None:
					stanza = None
					continue
				group = closest(node, lambda n: bool(set((n.get('class') or '').split()) & {'stanza', 'lg'}))
				if group is None:
					group = node if any(local(n) == 'br' for n in node.iterdescendants()) else node.getparent()
				start = length(book['text']) - length(value)
				for i, at in enumerate([0] + breaks):
					end = start + (breaks[i] - 1 if i < len(breaks) else length(value))
					if i == 0 and stanza and stanza[0] is group and stanza[1]['end'] == start - 1:
						stanza[1]['end'] = end
					else:
						mark = {'start': start + at, 'end': end, 'type': 'verse'}
						book['marks'].append(mark)
						stanza = (group, mark)
			if finished:
				break
		if book['chapters']:
			book['chapters'][-1]['end'] = length(book['text'])
		return book

	book = collect('toc' if len(toc) > 1 else 'headings')
	if not book['chapters']:
		book = collect('headings')
	if not book['chapters']:
		book = collect('files')
	if not book['chapters']:
		raise ValueError('No readable text found')
	split_long_chapters(book)
	book['textHash'] = hashlib.sha256(book['text'].encode()).hexdigest()
	return book


def split_long_chapters(book):
	chapters = []
	cuts = set()
	free = lambda pos: not any(mark['start'] <= pos < mark['end'] for mark in book['marks'])
	lines = []
	pos = 0
	for char in book['text']:
		if char == '\n' and free(pos):
			lines.append(pos)
		pos += length(char)
	for chapter in book['chapters']:
		start, end = chapter['start'], chapter['end']
		size = end - start
		parts = math.ceil(size / MAX_CHAPTER)
		pieces = []
		for k in range(1, parts):
			target = chapter['start'] + k * size / parts
			scenes = [p for p in book['splits'] if start < p < end and free(p)]
			nearest = min(scenes, key=lambda p: abs(p - target), default=None)
			cut = nearest if nearest is not None and abs(nearest - target) <= size / parts / 4 else min((p for p in lines if start < p < end), key=lambda p: abs(p - target), default=None)
			if cut is None:
				break
			pieces.append((start, cut))
			cuts.add(cut)
			start = cut + 1
		pieces.append((start, end))
		for i, (start, end) in enumerate(pieces):
			title = f"{chapter['title']} ({i + 1}/{len(pieces)})" if len(pieces) > 1 else chapter['title']
			chapters.append({'title': title, 'start': start, 'end': end})
	book['chapters'] = chapters
	book['splits'] = [pos for pos in book['splits'] if pos not in cuts]
