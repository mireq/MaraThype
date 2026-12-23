#!/usr/bin/env python3
import argparse
import io
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys

from PIL import Image

from cleaner import epub_cover, length
from cleaner_cli import clean
from refine import apply_html_review, export_html_review, merge_review, read_json, write_json


ROOT = Path(__file__).resolve().parents[1]
GROUP_CHARS = 100_000
# Library thumbnail bounds; `coverSize` and `coverQuality` in `src/book/cover.ts` hold the same values.
COVER_SIZE = (400, 600)
COVER_QUALITY = 85


def write_cover(epub, output):
	"""Write the EPUB cover as a JPEG within COVER_SIZE; return False when the EPUB has no readable raster cover."""
	data = epub_cover(epub)
	if data is None:
		return False
	try:
		image = Image.open(io.BytesIO(data))
		image.thumbnail(COVER_SIZE)
	except OSError:
		# Unknown format (such as SVG) or a broken file: the library falls back to a generated cover.
		return False
	# JPEG has no alpha; transparent areas become white.
	flat = Image.new('RGB', image.size, 'white')
	image = image.convert('RGBA')
	flat.paste(image, mask=image)
	flat.save(output, 'JPEG', quality=COVER_QUALITY)
	return True


def book_directory(book_id):
	if not re.fullmatch(r'[a-z0-9][a-z0-9-]*', book_id):
		raise ValueError('Book id must be lowercase letters, digits and dashes')
	return ROOT / 'fixtures' / 'books' / book_id


def prepare(input_path, book_id):
	"""Clean the EPUB into a new work directory and write everything the review agent reads; return the directory."""
	directory = book_directory(book_id)
	if directory.exists():
		raise ValueError(f'{directory} exists; remove it or pass another --id')
	(directory / 'proposals').mkdir(parents=True)
	(directory / 'accepted').mkdir()
	epub = directory / 'book.epub'
	shutil.copyfile(input_path, epub)
	# Published next to the book as public/books/<id>.jpg.
	cover = directory / f'{book_id}.jpg'
	write_cover(epub, cover)

	override = ROOT / 'overrides' / f'{book_id}.json'
	# Review can fix cleaner lint errors; the final book is linted again.
	# Collect the chapter source markup during the same pass that validates the override and writes the book.
	sources = []
	clean(epub, directory, override if override.exists() else None, sources)
	book = (directory / 'book.html').read_text(encoding='utf-8')
	review = export_html_review(book, str(epub))
	write_json(directory / 'review.json', review)
	print(f"Wrote {directory / 'review.json'}")
	(directory / 'chapters').mkdir()
	for index, source in enumerate(sources):
		(directory / 'chapters' / f'chapter-{index}.html').write_text(source, encoding='utf-8')
	groups = []
	size = GROUP_CHARS + 1
	for chapter in review['chapters']:
		if size + length(chapter['html']) > GROUP_CHARS:
			groups.append([])
			size = 0
		groups[-1].append(chapter['index'])
		size += length(chapter['html'])
	prompt = (ROOT / 'scripts' / 'review-prompt.md').read_text(encoding='utf-8')
	prompt = prompt.replace('{{groups}}', ', '.join(json.dumps(group) for group in groups)).replace('{{count}}', str(len(review['chapters'])))
	(directory / 'PROMPT.md').write_text(prompt, encoding='utf-8')
	return directory


def run_agent(directory, output=None):
	subprocess.run(['codex', 'exec', '--skip-git-repo-check', '-s', 'workspace-write', '-C', str(directory), 'Read PROMPT.md in the working directory and do the task it describes.'], stdin=subprocess.DEVNULL, stdout=output, stderr=output, check=True)


def main():
	parser = argparse.ArgumentParser()
	parser.add_argument('input')
	parser.add_argument('--id')
	args = parser.parse_args()
	book_id = args.id if args.id is not None else Path(args.input).stem
	directory = prepare(args.input, book_id)
	cover = directory / f'{book_id}.jpg'
	has_cover = cover.exists()
	book = (directory / 'book.html').read_text(encoding='utf-8')
	review = read_json(directory / 'review.json')
	run_agent(directory)
	accepted = list((directory / 'accepted').glob('*.json'))
	if len(accepted) != len(review['chapters']):
		raise ValueError(f"Expected {len(review['chapters'])} accepted proposal files, found {len(accepted)}; see {directory}")
	proposals = [json.loads(path.read_text(encoding='utf-8')) for path in accepted]
	indexes = [proposal.get('index') for proposal in proposals]
	if any(type(index) is not int for index in indexes) or sorted(indexes) != list(range(len(review['chapters']))):
		raise ValueError(f'Accepted proposals must cover every chapter exactly once; see {directory}')
	merged = merge_review(review, directory / 'accepted')
	write_json(directory / 'review-merged.json', merged)
	print(f"Wrote {directory / 'review-merged.json'}")
	issues = []
	for proposal in proposals:
		issues.extend({'chapter': proposal['index'], **issue} for issue in proposal.get('issues', []))
	(directory / 'issues.json').write_text(json.dumps(issues, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
	try:
		apply_html_review(book, merged, directory / f'{book_id}.html')
	except Exception as error:
		print(error, file=sys.stderr)
		print(f'Not ready: fix the errors above with an override or edits, then rerun with a new --id. Work files: {directory}', file=sys.stderr)
		return 1
	print(f'Result: {directory / (book_id + ".html")}')
	print(f'Cover: {cover if has_cover else "none in the EPUB"}')
	print(f"Open issues: {len(issues)} in {directory / 'issues.json'}")
	return 0


if __name__ == '__main__':
	try:
		sys.exit(main())
	except (OSError, ValueError, subprocess.CalledProcessError) as error:
		print(error, file=sys.stderr)
		sys.exit(1)
