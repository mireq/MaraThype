#!/usr/bin/env python3
"""Convert EPUB books to the reader's cleaned HTML format."""

from dataclasses import dataclass
import math
import re
import unicodedata
from urllib.parse import unquote, urljoin, urlsplit
from zipfile import ZipFile

from cssselect import HTMLTranslator, SelectorError, parse as parse_css
from lxml import etree, html

from book_html import length, serialize_book


MAX_UNPACKED = 128 * 1024 * 1024
MAX_CHAPTER = 60_000
# Override values for `chapters`: top-level contents, nested contents, chapter headings, spine files; `chapterModes` in `src/book/cleaner.ts` holds the same list.
CHAPTER_MODES = ('toc', 'nested', 'headings', 'files')
BINARY = re.compile(r'\.(?:jpe?g|png|gif|webp|svg|bmp|tiff?|ico|ttf|otf|woff2?|eot|mp3|mp4|m4a|ogg|oga|wav|webm|pdf)$', re.I)
NUMERAL = r'(?:(?=[ivxlcdm])m{0,3}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})|\d+)'
CHAPTER = re.compile(r'^(?:(?:chapter|book|part|volume)(?:\s+\S|[ivxlcdm\d]+\b)|(?:prologue|epilogue|preface|foreword|introduction|afterword|appendix)\b|' + NUMERAL + r'(?:\.?$|\.\s))', re.I)
CONTENTS = re.compile(r"^(?:(?:table of )?contents|list of illustrations|footnotes|transcriber[’']?s notes?)\.?$", re.I)
VERSE = re.compile(r'(?:^|\s)(?:poem\S*|poetry\S*|stanza|lg|l)(?=\s|$)', re.I)
SKIPPED = set('footnote endnote footnotes endnotes rearnotes titlepage halftitlepage imprint colophon copyright-page toc loi landmarks'.split())
VERSE_TYPES = {'z3998:poem', 'z3998:verse', 'z3998:song', 'z3998:hymn', 'z3998:stanza'}
OPS = 'http://www.idpf.org/2007/ops'
XHTML = 'http://www.w3.org/1999/xhtml'
# Short utility class names for common declarations; others get a name built from property and value.
UTILITY_NAMES = {('font-style', 'italic'): 'italic', ('font-style', 'normal'): 'upright', ('font-weight', 'bold'): 'bold', ('font-weight', 'normal'): 'not-bold', ('font-variant', 'small-caps'): 'small-caps', ('text-transform', 'uppercase'): 'uppercase', ('text-align', 'center'): 'center', ('text-align', 'right'): 'right', ('text-align', 'left'): 'left', ('text-align', 'justify'): 'justify', ('display', 'none'): 'hidden', ('display', 'block'): 'block'}
# Browser defaults (HTML user-agent stylesheet), used to drop declarations that change nothing.
INHERITED_ROOT = {'font-style': 'normal', 'font-weight': 'normal', 'font-variant': 'normal', 'text-align': 'left', 'text-indent': '0', 'text-transform': 'none', 'white-space': 'normal', 'letter-spacing': 'normal', 'word-spacing': 'normal', 'line-height': 'normal', 'visibility': 'visible', 'font-size': None, 'color': None, 'font-family': None}
TAG_INHERITED = {**dict.fromkeys(('i', 'em', 'cite', 'var', 'dfn', 'address'), {'font-style': 'italic'}), **dict.fromkeys(('b', 'strong'), {'font-weight': 'bold'}), 'th': {'font-weight': 'bold', 'text-align': 'center'}, 'center': {'text-align': 'center'}, 'pre': {'white-space': 'pre'}, **dict.fromkeys(('small', 'sub', 'sup'), {'font-size': 'smaller'}), 'big': {'font-size': 'larger'}, **{f'h{n}': {'font-weight': 'bold', 'font-size': size} for n, size in zip(range(1, 7), ('2em', '1.5em', '1.17em', '1em', '0.83em', '0.67em'))}}
TAG_DISPLAY = {**dict.fromkeys('address article aside blockquote body center dd div dl dt figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr main nav ol p pre section ul'.split(), 'block'), 'li': 'list-item', 'table': 'table', 'tr': 'table-row', 'td': 'table-cell', 'th': 'table-cell'}
TAG_MARGIN = {**dict.fromkeys(('p', 'pre', 'dl', 'ul', 'ol', 'h3'), '1em 0'), **dict.fromkeys(('blockquote', 'figure'), '1em 40px'), 'h1': '0.67em 0', 'h2': '0.83em 0', 'h4': '1.33em 0', 'h5': '1.67em 0', 'h6': '2.33em 0', 'body': '8px', 'hr': '0.5em auto', 'dd': '0 0 0 40px'}
TAG_PADDING = dict.fromkeys(('ul', 'ol'), '0 0 0 40px')
INITIAL = [(re.compile(r'border'), {'0', 'none', '0 none', 'none 0'}), (re.compile(r'(?:clear|float)$'), {'none'}), (re.compile(r'(?:width|height)$'), {'auto'}), (re.compile(r'max-'), {'none'}), (re.compile(r'min-'), {'0', 'auto'}), (re.compile(r'background'), {'none', 'transparent', 'initial'}), (re.compile(r'(?:page-)?break-'), {'auto'}), (re.compile(r'vertical-align$'), {'baseline'}), (re.compile(r'position$'), {'static'}), (re.compile(r'text-decoration'), {'none'}), (re.compile(r'overflow'), {'visible'})]
SIDES = ('top', 'right', 'bottom', 'left')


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


def contents_entry(item):
	"""A list item that is only one link inside the book is a contents entry, not book text."""
	links = [node for node in item.iter() if local(node) == 'a' and node.get('href')]
	return len(links) == 1 and not re.match(r'[a-z][a-z0-9+.-]*:', links[0].get('href'), re.I) and ''.join(links[0].itertext()).strip() == ''.join(item.itertext()).strip()


def matches(node, selector):
	return node in node.getroottree().getroot().cssselect(selector)


@dataclass
class Block:
	doc: int
	node: etree._Element
	element: etree._Element
	blank_before: bool
	scene: bool = False

	@property
	def text(self):
		return ''.join(self.element.itertext())


def append_text(parent, value):
	if len(parent):
		parent[-1].tail = (parent[-1].tail or '') + value
	else:
		parent.text = (parent.text or '') + value


def read_blocks(node, index):
	blocks = []
	name = local(node).lower()
	heading = re.fullmatch(r'h[1-6]', name)
	tag = name if heading else 'blockquote' if closest(node, lambda element: local(element) == 'blockquote') is not None else 'p'
	runs = []
	blank_before = False

	def line_break():
		nonlocal blank_before
		if not runs:
			blank_before = True
			return
		runs[-1][0] = runs[-1][0].rstrip()
		glued = re.match(r'^(chapter|book|part|volume)(?=[ivxlcdm\d]+\.?$)', ''.join(run[0] for run in runs), re.I) if heading else None
		prefix = len(glued[1]) if glued else 0
		block = etree.Element(tag)
		for value, styles in runs:
			if not value:
				continue
			if 0 < prefix < len(value):
				value = value[:prefix] + ' ' + value[prefix:]
				prefix = 0
			parent = block
			for style in styles:
				if len(parent) and parent[-1].tag == style and not parent[-1].tail:
					parent = parent[-1]
				else:
					parent = etree.SubElement(parent, style)
			append_text(parent, value)
			if prefix:
				prefix -= len(value)
				if not prefix:
					append_text(block, ' ')
		blocks.append(Block(index, node, block, blank_before))
		blank_before = False
		runs.clear()

	def add(value, styles):
		value = unicodedata.normalize('NFC', value)
		value = re.sub('[\u00ad\u200b-\u200d\ufeff]', '', value)
		value = re.sub('[\ufb00-\ufb06]', lambda m: unicodedata.normalize('NFKC', m[0]), value)
		value = re.sub(r'(?<!-)--(?!-)', '—', value)
		# A line-break hyphen from a scanned page ("arm- chair") keeps its hyphen; "fore- and main-sails" keeps its space.
		if name != 'pre':
			value = re.sub(r'(?<=[^\W\d_])-\s+(?!(?:and|or|nor)\b)(?=[^\W\d_])', lambda match: '-' if value[match.end()].islower() else match[0], value)
		for chunk in re.split(r'(\n)', value) if name == 'pre' else [value]:
			if name == 'pre' and chunk == '\n':
				line_break()
				continue
			text = re.sub(r'\s+', ' ', chunk)
			if not runs or runs[-1][0].endswith(' '):
				text = text.lstrip()
			if not text:
				continue
			runs.append([text, styles])

	def visit(element, styles):
		name = local(element).lower()
		if name == 'br' and local(node) in ('p', 'div', 'pre'):
			line_break()
			return
		kind = 'em' if name in ('i', 'em') else 'strong' if name in ('b', 'strong') else None
		styles = styles + [kind] if kind and kind not in styles else styles
		if element.text:
			add(element.text, styles)
		for child in element:
			if isinstance(child.tag, str):
				visit(child, styles)
			if child.tail:
				add(child.tail, styles)

	visit(node, [])
	line_break()
	return blocks


def chapter_length(blocks):
	return sum(length(block.text) + 1 for block in blocks) - 1


def split_long_chapter(chapter):
	blocks = chapter['blocks']
	size = chapter_length(blocks)
	parts = math.ceil(size / MAX_CHAPTER)
	if parts <= 1:
		return [chapter]
	pieces = []
	first = 0
	consumed = 0
	for part in range(1, parts):
		target = part * size / parts
		position = consumed - 1
		best = math.inf
		cut = first
		for index in range(first, len(blocks) - 1):
			block = blocks[index]
			position += length(block.text) + 1
			if block.element.get('class') == 'verse':
				continue
			distance = abs(position - target)
			score = distance - size if block.scene and distance <= size / parts / 4 else distance
			if score < best:
				best = score
				cut = index + 1
				consumed = position + 1
		if cut == first:
			break
		blocks[cut - 1].scene = False
		pieces.append(blocks[first:cut])
		first = cut
	pieces.append(blocks[first:])
	title = chapter['title']
	return [{'title': f'{title} ({index + 1}/{len(pieces)})' if len(pieces) > 1 else title,
		'metadataTitle': chapter['metadataTitle'] or index > 0, 'blocks': piece} for index, piece in enumerate(pieces)]


def css_rules(css):
	css = re.sub(r'@[^{};]*;', '', re.sub(r'/\*.*?\*/', '', css, flags=re.S))
	rules = []
	# shortcut: regex parser, rules inside @media count as unconditional; upgrade to tinycss2 if sheets need it.
	for selectors, body in re.findall(r'([^{}]+)\{([^{}]*)\}', css):
		if declarations(body):
			rules.append(([selector.strip() for selector in selectors.split(',')], declarations(body)))
	return rules


def declarations(text):
	return [(name.strip().lower(), ' '.join(value.split())) for name, _, value in (item.partition(':') for item in text.split(';')) if name.strip() and value.strip()]


def normal(name, value):
	value = ' '.join(re.sub(r'(?<![\w.])0*\.?0+(?:%|px|r?em|pt)?(?![\w.%])', '0', value.lower()).split())
	if name == 'font-weight':
		return {'400': 'normal', '700': 'bold'}.get(value, value)
	return {'start': 'left'}.get(value, value) if name == 'text-align' else value


def sides(value):
	parts = value.split()
	return [parts[i] for i in ((0, 0, 0, 0), (0, 1, 0, 1), (0, 1, 2, 1), (0, 1, 2, 3))[len(parts) - 1]] if 0 < len(parts) <= 4 else parts


def cascade(resolved, values):
	for name, value in values:
		# A shorthand resets its longhands set before it, as in the cascade.
		for longhand in [key for key in resolved if key.startswith(name + '-')]:
			del resolved[longhand]
		resolved[name] = value


def no_effect(tag, name, value, resolved, parent, tag_rule):
	"""True when the declaration gives the same result as leaving it out; `tag_rule` holds the bare element rule kept in the style block."""
	if any(name.startswith(key + '-') for key in resolved):
		return False
	if name in tag_rule:
		return normal(name, value) == normal(name, tag_rule[name])
	if any(key.startswith(name + '-') for key in tag_rule):
		return False
	value = normal(name, value)
	if name in INHERITED_ROOT:
		if name in TAG_INHERITED.get(tag, {}):
			return value == normal(name, TAG_INHERITED[tag][name])
		# shortcut: em lengths compare as text, although they scale with the element's font size.
		return value == 'inherit' or (value in ('100%', '1em') if name == 'font-size' else value == parent[name])
	box = re.fullmatch(r'(margin|padding)(?:-(top|right|bottom|left))?', name)
	if box:
		default = sides((TAG_MARGIN if box[1] == 'margin' else TAG_PADDING).get(tag, '0'))
		return (value == default[SIDES.index(box[2])]) if box[2] else sides(value) == default
	if name == 'display':
		return value == TAG_DISPLAY.get(tag, 'inline')
	return any(pattern.match(name) and value in values for pattern, values in INITIAL)


def write_utilities(rules, body, utilities, tag_rules):
	"""Replace class and style attributes with one utility class per resolved declaration that bare element rules do not give.

	`utilities` maps (pseudo, property, value) to class names; `tag_rules` gets the bare element rules of tags present in `body`.
	"""
	# HTML rules: :link matches unvisited links as a browser shows them; case stays exact for XHTML.
	translator = HTMLTranslator(xhtml=True)
	matched = {}
	bare = {}
	for order, (selectors, values) in enumerate(rules):
		for selector in selectors:
			if re.fullmatch(r'[a-zA-Z][\w-]*', selector):
				cascade(bare.setdefault(selector.lower(), {}), values)
			try:
				# :hover, :visited and similar states translate to conditions that never match.
				for item in parse_css(selector):
					if item.pseudo_element is None or isinstance(item.pseudo_element, str):
						for node in body.xpath(translator.selector_to_xpath(item)):
							matched.setdefault(node, []).append(((0, *item.specificity()), order, item.pseudo_element, values))
			except SelectorError:
				continue
	def visit(node, parent):
		tag = node.tag.lower()
		# shortcut: !important is not ranked above other declarations; upgrade if a book depends on it.
		own = {}
		for _, _, pseudo, values in sorted(matched.get(node, []), key=lambda match: match[:2]) + [((1, 0, 0, 0), math.inf, None, declarations(node.get('style') or ''))]:
			cascade(own.setdefault(pseudo, {}), values)
		element = own.get(None, {})
		computed = {}
		for name in INHERITED_ROOT:
			value = normal(name, element[name]) if name in element else 'inherit'
			if value == 'inherit' and name in TAG_INHERITED.get(tag, {}):
				value = normal(name, TAG_INHERITED[tag][name])
			if value == 'inherit' or (name == 'font-size' and value in ('100%', '1em')):
				value = parent[name]
			elif name == 'font-size':
				# Relative font sizes compound, so a changed size is unknown.
				value = None
			computed[name] = value
		classes = []
		for pseudo, resolved in own.items():
			for name, value in resolved.items():
				if pseudo is None and no_effect(tag, name, value, resolved, parent, bare.get(tag, {})):
					continue
				if (pseudo, name, value) not in utilities:
					base = (f'{pseudo}-' if pseudo else '') + UTILITY_NAMES.get((name, value.lower()), re.sub(r'[^a-z0-9]+', '-', f'{name}-{value}'.lower().replace('%', 'pct')).strip('-'))
					taken = set(utilities.values())
					utilities[pseudo, name, value] = next(f'{base}-{n}' if n else base for n in range(len(taken) + 1) if (f'{base}-{n}' if n else base) not in taken)
				classes.append(utilities[pseudo, name, value])
		node.attrib.pop('style', None)
		node.attrib.pop('class', None)
		if classes:
			node.set('class', ' '.join(classes))
		for child in node:
			if isinstance(child.tag, str):
				visit(child, computed)

	visit(body, INHERITED_ROOT)
	for node in body.iter():
		if isinstance(node.tag, str) and node.tag.lower() in bare:
			# shortcut: when spine files define the same tag differently, the first file's rule wins.
			tag_rules.setdefault(node.tag.lower(), bare[node.tag.lower()])


def utility_css(utilities, tag_rules):
	# Element rules first; utility classes override them by specificity.
	# Shorthands (fewer dashes) come first, so a longhand that won the cascade also wins here.
	return ''.join(f"{tag} {{ {'; '.join(f'{name}: {value}' for name, value in values.items())} }}\n" for tag, values in tag_rules.items()) + ''.join(f".{name}{'::' + pseudo if pseudo else ''} {{ {prop}: {value} }}\n" for (pseudo, prop, value), name in sorted(utilities.items(), key=lambda item: item[0][1].count('-')))


def keep_from(node, body):
	while node is not body:
		parent = node.getparent()
		parent.text = None
		for sibling in list(node.itersiblings(preceding=True)):
			parent.remove(sibling)
		node = parent


def drop_from(node, body):
	first = node
	while node is not body:
		parent = node.getparent()
		for sibling in list(node.itersiblings()):
			parent.remove(sibling)
		if node is first:
			parent.remove(node)
		else:
			node.tail = None
		node = parent


def epub_cover(path):
	"""Return the cover image bytes declared in the package (EPUB 3 `cover-image` property, else EPUB 2 `<meta name="cover">`), or None."""
	parser = etree.XMLParser(resolve_entities=False, no_network=True)
	with ZipFile(path) as archive:
		names = set(archive.namelist())

		def read(name):
			if name not in names:
				return None
			if archive.getinfo(name).file_size > MAX_UNPACKED:
				raise ValueError('EPUB file is too large')
			return archive.read(name)

		container = read('META-INF/container.xml')
		package_path = container and next((node.get('full-path') for node in etree.fromstring(container, parser).iter() if local(node) == 'rootfile'), None)
		opf = package_path and read(package_path)
		if not opf:
			return None
		nodes = list(etree.fromstring(opf, parser).iter())
		items = [node for node in nodes if local(node) == 'item' and local(node.getparent()) == 'manifest']
		cover_id = next((node.get('content') for node in nodes if local(node) == 'meta' and node.get('name') == 'cover'), None)
		# lxml elements without children are falsy, so `or` cannot pick between the two matches.
		item = next((node for node in items if 'cover-image' in (node.get('properties') or '').split()), None)
		if item is None:
			item = next((node for node in items if cover_id and node.get('id') == cover_id), None)
		if item is None or not item.get('href') or not (item.get('media-type') or '').startswith('image/'):
			return None
		return read(unquote(urlsplit(urljoin('https://epub.invalid/' + package_path, item.get('href'))).path.lstrip('/')))


def clean_epub(path, options=None, sources=None):
	"""Return the cleaned book. A `sources` list gets one source HTML fragment per chapter."""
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
			raise ValueError('This EPUB is DRM-protected. Only DRM-free EPUBs can be opened.')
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
	# Wikisource exports end with an "about this e-book" page: license and contributor list, never typed.
	spine = [name for name in spine if '<title>MediaWiki:Wsexport_about</title>' not in read(name)]
	if not spine:
		raise ValueError('Empty EPUB spine')
	docs = [content(name) for name in spine]
	# collect() removes nodes from docs, so record paths before it runs.
	paths = {node: doc.getroottree().getpath(node) for doc in docs for node in doc.iter()} if sources is not None else {}
	note_ids = {node.get('id') for doc in docs for node in doc.iter() if node.get('id') and closest(node, lambda n: 'footnote' in (n.get('class') or '').split()) is not None}
	skip = ', '.join(options.get('skip', []))
	if skip:
		# lxml's unprefixed CSS tag selectors only match elements without a namespace.
		for doc in docs:
			for node in doc.iter(f'{{{XHTML}}}*'):
				node.tag = local(node)

	def toc_entries(nested=False):
		try:
			nav = next((item for item in items if 'nav' in item.get('properties', '').split()), None)
			ncx = next((item for item in items if item.get('media-type') == 'application/x-dtbncx+xml'), None)
			if nav is not None:
				path = resolve(package_path, nav.get('href'))
				navs = [node for node in content(path).iter() if local(node) == 'nav']
				chosen = next((node for node in navs if 'toc' in types(node)), navs[0] if navs else None)
				listing = next((node for node in chosen if local(node) == 'ol'), []) if chosen is not None else []
				links = []
				for item in listing:
					for link in item.iter():
						if local(link) == 'a':
							links.append((link.get('href', ''), ''.join(link.itertext())))
							if not nested:
								break
			elif ncx is not None:
				path = resolve(package_path, ncx.get('href'))
				mapping = next(node for node in xml(path).iter() if local(node) == 'navMap')
				points = mapping.iterdescendants() if nested else mapping
				links = [(next((n.get('src', '') for n in point if local(n) == 'content'), ''), next((''.join(n.itertext()) for n in point.iter() if local(n) == 'text'), '')) for point in points if local(point) == 'navPoint']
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
		chapters = []
		skipped = 0
		active = False
		prose = False
		new_file = False
		pending = None
		stanza = None

		def start_chapter(title, metadata_title=False):
			nonlocal new_file, prose, stanza
			stanza = None
			new_file = False
			prose = False
			if mode == 'toc' and chapters and chapter_length(chapters[-1]['blocks']) < 500:
				chapters[-1]['title'] += ', ' + title
				chapters[-1]['metadataTitle'] &= metadata_title
			else:
				chapters.append({'title': title, 'metadataTitle': metadata_title, 'blocks': []})

		finished = False
		for index, doc in enumerate(docs):
			if mode == 'files':
				active = new_file = True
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
				if name not in ('p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'div', 'pre', 'li', 'dd', 'dt', 'blockquote'):
					continue
				if name in ('div', 'li', 'dd', 'dt', 'blockquote') and any(local(n) in ('p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'blockquote', 'ul', 'ol', 'dl', 'li', 'table', 'pre') for n in node.iterdescendants()):
					continue
				if name == 'li' and contents_entry(node):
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
				# index and node are the loop variables of the current block.
				lines = read_blocks(node, index)
				value = '\n'.join(line.text for line in lines)
				heading = bool(re.fullmatch(r'h[1-6]', name))
				if re.match(r'^\*{3}\s*START OF (?:THE|THIS) PROJECT GUTENBERG', value, re.I):
					# Text that was discarded and restarted leaves blocks at or after the new start; forget them.
					chapters.clear()
					skipped = 0
					active = new_file = mode == 'files'
					prose = False
					stanza = None
					continue
				if re.match(r'^\*{3}\s*END OF (?:THE|THIS) PROJECT GUTENBERG', value, re.I):
					finished = True
					break
				if heading and mode == 'headings' and CHAPTER.search(value):
					if chapters and not prose:
						chapters[-1]['title'] += ', ' + value
					else:
						start_chapter(value)
					chapters[-1]['blocks'].extend(lines)
					active = True
					continue
				if CONTENTS.fullmatch(value):
					active = False
					continue
				if not active:
					if mode == 'toc':
						skipped += length(value)
					continue
				if name == 'hr' or re.fullmatch(r'\s*\*(?:\s*\*){2,}\s*', value):
					if prose and chapters and chapters[-1]['blocks']:
						chapters[-1]['blocks'][-1].scene = True
					stanza = None
					continue
				if not value:
					continue
				if new_file:
					start_chapter(value if heading else f'Section {len(chapters) + 1}')
				if pending is not None:
					start_chapter(value if heading else pending or f'Section {len(chapters) + 1}', not heading and bool(pending))
					pending = None
				if not chapters:
					continue
				blocks = chapters[-1]['blocks']
				previous = blocks[-1] if blocks else None
				prev = node.getprevious()
				continuation = previous and not previous.scene and 'nind' in (node.get('class') or '').split() and prev is not None and 'figcenter' in (prev.get('class') or '').split() and bool(re.search(r'[\w,—-]$', previous.text)) and value[0].islower()
				if continuation:
					first = lines.pop(0)
					append_text(previous.element, ' ' + (first.element.text or ''))
					previous.element.extend(first.element)
				if not heading:
					prose = True
				verse = closest(node, lambda n: bool(VERSE.search(n.get('class') or '')) or bool(types(n) & VERSE_TYPES))
				if heading or continuation or name == 'pre' or verse is None:
					stanza = None
				else:
					group = closest(node, lambda n: bool(set((n.get('class') or '').split()) & {'stanza', 'lg'}))
					if group is None:
						group = node if any(local(n) == 'br' for n in node.iterdescendants()) else node.getparent()
					for line in lines:
						if previous and stanza is group and not line.blank_before:
							previous.element.set('class', 'verse')
						line.element.tag = 'p'
						line.element.set('class', 'verse stanza-end')
						stanza = group
						previous = line
				blocks.extend(lines)
			if finished:
				break
		# A contents list can point only to front or back matter and skip most of the book.
		if mode == 'toc' and skipped > sum(chapter_length(chapter['blocks']) for chapter in chapters):
			return []
		return chapters

	forced = options.get('chapters')
	collected = collect('toc') if forced == 'toc' or (forced is None and len(toc) > 1) else []
	# Top-level entries can be parts that hold the real chapters one level down; size splits would cut them blindly.
	if forced == 'nested' or (forced is None and toc and (not collected or any(chapter_length(chapter['blocks']) > MAX_CHAPTER for chapter in collected))):
		nested = toc_entries(nested=True)
		if forced == 'nested' or len(nested) > len(toc):
			toc = nested
			deeper = collect('toc')
			if forced == 'nested' or len(deeper) > len(collected):
				collected = deeper
	if not collected and forced in (None, 'headings'):
		collected = collect('headings')
	if not collected and forced in (None, 'files'):
		collected = collect('files')
	if not collected:
		raise ValueError(f'No chapters found with chapter mode {forced}' if forced else 'No readable text found')
	chapters = [part for chapter in collected for part in split_long_chapter(chapter)]
	if sources is not None:
		sheets = {}
		for number, chapter in enumerate(chapters):
			# From the block holding the chapter start up to the first block after the chapter, or the book end.
			first = chapter['blocks'][0]
			end = chapter['blocks'][-1].node
			following = chapters[number + 1]['blocks'] if number + 1 < len(chapters) else []
			last = next((block for block in following if block.node is not end), None)
			parts = []
			used = {}
			tag_rules = {}
			for index in range(first.doc, (last.doc if last else len(docs) - 1) + 1):
				doc = content(spine[index])
				rules = []
				for node in doc.iter():
					if local(node) == 'link' and 'stylesheet' in (node.get('rel') or '').lower().split():
						name = resolve(spine[index], node.get('href', ''))
						if name not in sheets:
							sheets[name] = css_rules(files.get(name, ''))
						rules += sheets[name]
					elif local(node) == 'style':
						rules += css_rules(node.text or '')
				body = next((node for node in doc.iter() if local(node) == 'body'), doc)
				if last and index == last.doc:
					drop_from(doc.xpath(paths[last.node])[0], body)
				if index == first.doc:
					keep_from(doc.xpath(paths[first.node])[0], body)
				for node in body.iter():
					if isinstance(node.tag, str):
						node.tag = local(node)
				write_utilities(rules, body, used, tag_rules)
				if index == first.doc:
					# shortcut: the wrapper takes the body style of the first file only; upgrade if spine files style body differently.
					body_class = body.get('class')
				# A new root drops the XHTML namespace that every serialized child would repeat.
				bare = etree.Element('body')
				bare.extend(body)
				etree.cleanup_namespaces(bare)
				parts.append(f'<!-- {spine[index]} -->\n' + (body.text or '') + ''.join(etree.tostring(node, encoding='unicode') for node in bare))
			style = utility_css(used, tag_rules)
			sources.append((f'<body class="{body_class}">\n' if body_class else '<body>\n') + (f'<style>\n{style}</style>\n' if style else '') + '\n'.join(parts) + '\n</body>\n')
	article = etree.Element('article', lang=metadata('language'))
	article.set('data-title', metadata('title'))
	article.set('data-author', metadata('creator'))
	for chapter in chapters:
		section = etree.SubElement(article, 'section', {'aria-label': chapter['title']})
		if chapter['metadataTitle']:
			section.set('data-title-source', 'metadata')
		for block in chapter['blocks']:
			section.append(block.element)
			if block.scene:
				etree.SubElement(section, 'hr')
	return serialize_book(article)
