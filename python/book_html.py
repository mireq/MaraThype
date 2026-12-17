import hashlib

from lxml import etree, html

BLOCKS = {'p', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'}
INLINE = {'em', 'strong'}


def length(text):
	return len(text.encode('utf-16-le', 'surrogatepass')) // 2


def serialize_markup(root):
	# XML serialization keeps double-quoted attributes and escapes line breaks in metadata.
	return etree.tostring(root, encoding='unicode').replace('<hr/>', '<hr>')


def parse(source):
	try:
		root = html.fragment_fromstring(source, parser=html.HTMLParser(recover=False, no_network=True))
	except (etree.ParserError, etree.XMLSyntaxError) as error:
		raise ValueError('Invalid book HTML') from error
	# Reject silent HTML repairs and syntax the browser cannot read, including extra entities and noncanonical attributes.
	if '/>' in source or serialize_markup(root).replace('&quot;', '"') != source.replace('&quot;', '"'):
		raise ValueError('Invalid book HTML')
	return root


def chapter_text(section):
	if section.text != '\n' or any(block.tail != '\n' for block in section):
		raise ValueError('Expected one block per line')
	lines = []
	for block in section:
		if block.tag == 'hr':
			if block.attrib or len(block) or block.text or not lines or block.getprevious().tag == 'hr':
				raise ValueError('Invalid scene break')
			continue
		if block.tag not in BLOCKS:
			raise ValueError('Invalid book block')
		if block.attrib and (block.tag != 'p' or len(block.attrib) != 1 or block.get('class') not in ('verse', 'verse stanza-end')):
			raise ValueError('Invalid block attributes')
		if any(child.tag not in INLINE or child.attrib for child in block.iterdescendants()):
			raise ValueError('Invalid inline markup')
		line = ''.join(block.itertext())
		if not line or '\n' in line or '\r' in line:
			raise ValueError('Invalid book paragraph')
		lines.append(line)
	if not lines:
		raise ValueError('Empty chapter')
	return '\n'.join(lines)


def parse_chapter(markup):
	section = parse(f'<section>\n{markup}\n</section>')
	return section, chapter_text(section)


def serialize_book(article):
	article.text = '\n'
	for section in article:
		section.text = section.tail = '\n'
		for block in section:
			block.tail = '\n'
	# The browser writes &quot; in text too. Only the opening block tag can have attributes.
	lines = serialize_markup(article).split('\n')
	for index, line in enumerate(lines):
		if '"' in line:
			opening, separator, content = line.partition('>')
			lines[index] = opening + separator + content.replace('"', '&quot;')
	return '\n'.join(lines) + '\n'


def parse_book(source):
	source = source.strip()
	article = parse(source)
	if article.tag != 'article' or list(article.keys()) != ['lang', 'data-title', 'data-author'] or not len(article) or article.text != '\n':
		raise ValueError('Invalid book HTML')
	chapters = []
	texts = []
	start = 0
	# Review hashes cover the original markup, including the spelling of character references.
	lines = source.split('\n')
	for section in article:
		metadata_title = section.get('data-title-source') == 'metadata'
		attributes = ['aria-label', 'data-title-source'] if metadata_title else ['aria-label']
		if section.tag != 'section' or list(section.keys()) != attributes or section.tail != '\n':
			raise ValueError('Invalid book section')
		text = chapter_text(section)
		texts.append(text)
		end = start + length(text)
		markup = '\n'.join(lines[section.sourceline:section.sourceline + len(section)])
		chapters.append({'start': start, 'end': end, 'title': section.get('aria-label'), 'metadataTitle': metadata_title, 'html': markup, 'text': text})
		start = end + 1
	text = '\n'.join(texts)
	return {'article': article, 'chapters': chapters, 'text': text, 'textHash': hashlib.sha256(text.encode()).hexdigest()}
