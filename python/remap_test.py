import json
from pathlib import Path
import tempfile
import unittest

from remap import blocks, write_remap


OLD = 'Chapter One\nIt was a dark and stormy nihgt.\nThe rain fell.\nThe end.'


def unchanged(old, new):
	for old_start, new_start, length in blocks(old, new):
		assert old[old_start:old_start + length] == new[new_start:new_start + length]
	return blocks(old, new)


class BlocksTest(unittest.TestCase):
	def test_typo_fix_keeps_both_sides_of_the_word(self):
		new = OLD.replace('nihgt', 'night')
		runs = unchanged(OLD, new)
		self.assertEqual(runs[0], [0, 0, OLD.index('nihgt') + 2])
		self.assertEqual(runs[-1][:2], [OLD.index('.\nThe rain') - 1, new.index('.\nThe rain') - 1])
		self.assertEqual(sum(length for *_, length in runs), len(OLD) - 1)

	def test_deleted_paragraph_shifts_later_text_back(self):
		new = OLD.replace('The rain fell.\n', '')
		self.assertEqual(unchanged(OLD, new), [[0, 0, OLD.index('The rain')], [OLD.index('The end'), new.index('The end'), len('The end.')]])

	def test_added_paragraph_shifts_later_text_on(self):
		new = OLD.replace('The end.', 'Thunder.\nThe end.')
		self.assertEqual(unchanged(OLD, new), [[0, 0, OLD.index('The end')], [OLD.index('The end'), new.index('The end'), len('The end.')]])

	def test_paragraph_appended_after_the_last_one(self):
		self.assertEqual(unchanged(OLD, OLD + '\nAfterword.'), [[0, 0, len(OLD)]])

	def test_astral_chars_are_rejected(self):
		with self.assertRaisesRegex(ValueError, 'Astral'):
			blocks(OLD, OLD + '\U0001F600')

	def test_write_remap_keeps_one_entry_per_source_hash(self):
		with tempfile.TemporaryDirectory() as directory:
			path = Path(directory) / 'book.remaps.json'
			write_remap(path, {'textHash': 'a', 'text': 'x'}, {'textHash': 'b', 'text': 'xy'})
			write_remap(path, {'textHash': 'b', 'text': 'xy'}, {'textHash': 'c', 'text': 'y'})
			write_remap(path, {'textHash': 'a', 'text': 'x'}, {'textHash': 'c', 'text': 'y'})
			self.assertEqual(json.loads(path.read_text()), [{'from': 'b', 'to': 'c', 'blocks': [[1, 0, 1]]}, {'from': 'a', 'to': 'c', 'blocks': []}])


if __name__ == '__main__':
	unittest.main()
