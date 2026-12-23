"""Offset remap between two versions of a book text (B6): the unchanged runs, so the app can move saved positions to the new text."""
from difflib import SequenceMatcher
import json
import os
from pathlib import Path
import tempfile


def blocks(old, new):
	"""Unchanged runs of `old` in `new` as `[oldStart, newStart, length]`, sorted; paragraphs are diffed first, then chars inside changed paragraphs."""
	# Offsets are UTF-16 code units in the app; they equal Python indexes only without astral chars, which lint rejects.
	if any(ord(char) > 0xFFFF for char in old + new):
		raise ValueError('Astral chars change UTF-16 offsets; fix the lint errors first')
	old_paragraphs, new_paragraphs = old.splitlines(keepends=True), new.splitlines(keepends=True)
	old_starts, new_starts = starts(old_paragraphs), starts(new_paragraphs)
	runs = []
	for tag, old_from, old_to, new_from, new_to in SequenceMatcher(None, old_paragraphs, new_paragraphs, autojunk=False).get_opcodes():
		old_start, new_start = old_starts[old_from], new_starts[new_from]
		if tag == 'equal':
			runs.append([old_start, new_start, old_starts[old_to] - old_start])
		elif tag == 'replace':
			matcher = SequenceMatcher(None, old[old_start:old_starts[old_to]], new[new_start:new_starts[new_to]], autojunk=False)
			runs += [[old_start + match.a, new_start + match.b, match.size] for match in matcher.get_matching_blocks() if match.size]
	merged = []
	for run in runs:
		last = merged[-1] if merged else None
		if last and last[0] + last[2] == run[0] and last[1] + last[2] == run[1]:
			last[2] += run[2]
		else:
			merged.append(run)
	return merged


def starts(paragraphs):
	offsets = [0]
	for paragraph in paragraphs:
		offsets.append(offsets[-1] + len(paragraph))
	return offsets


def write_remap(path, old, new):
	"""Add the remap from text `old` to text `new` to the remap list at `path`; one entry per `from` hash keeps the chain free of forks."""
	entry = {'from': old['textHash'], 'to': new['textHash'], 'blocks': blocks(old['text'], new['text'])}
	path = Path(path)
	remaps = json.loads(path.read_text(encoding='utf-8')) if path.is_file() else []
	remaps = [remap for remap in remaps if remap['from'] != entry['from']] + [entry]
	with tempfile.NamedTemporaryFile('w', encoding='utf-8', dir=path.parent, delete=False, suffix='.tmp') as output:
		output.write(json.dumps(remaps, separators=(',', ':')) + '\n')
	os.replace(output.name, path)
	return entry
