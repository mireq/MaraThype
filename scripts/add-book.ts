#!/usr/bin/env node
// Prebuilt book in one command: shared cleaner, codex agent review against the EPUB, merge accepted proposals, validate.
// Usage: node scripts/add-book.ts <book.epub> [--id <id>]
// Work files and the result go to fixtures/books/<id>/; publishing to public/books/ stays manual after reading issues.json.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DOMParser } from 'linkedom';
import sharp from 'sharp';
import { epubCover } from '../src/book/cleaner.ts';
import { clean } from './cleaner-cli.ts';
import { coverQuality, coverSize } from '../src/book/cover.ts';
import type { HtmlReview } from './refine.ts';

// One subagent reviews whole chapters up to about this many chars; a longer chapter gets its own subagent.
const groupChars = 100_000;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values, positionals } = parseArgs({ allowPositionals: true, options: { id: { type: 'string' } } });
const input = positionals[0];
if (!input || positionals.length > 1) throw new Error('Usage: node scripts/add-book.ts <book.epub> [--id <id>]');
const id = values.id ?? basename(input, extname(input));
if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error('Book id must be lowercase letters, digits and dashes');
const dir = join(root, 'fixtures', 'books', id);
if (existsSync(dir)) throw new Error(`${dir} exists; remove it or pass another --id`);
mkdirSync(join(dir, 'proposals'), { recursive: true });
mkdirSync(join(dir, 'accepted'));

const epub = join(dir, 'book.epub');
copyFileSync(input, epub);
const cover = epubCover(new Uint8Array(readFileSync(epub)), new DOMParser() as unknown as globalThis.DOMParser);
// Published next to the book as public/books/<id>.jpg.
let coverFile: string | undefined = join(dir, `${id}.jpg`);
try {
	if (!cover) throw new Error('No cover');
	await sharp(cover.bytes).resize({ ...coverSize, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: coverQuality }).toFile(coverFile);
}
catch {
	// No cover or an unreadable one: the library falls back to a generated cover.
	coverFile = undefined;
}
const run = (script: string, ...args: string[]) => execFileSync(process.execPath, [join(root, 'scripts', script), ...args], { stdio: 'inherit' });
const override = join(root, 'overrides', `${id}.json`);
// The CLI reports lint errors as exit code 2. Agent review gets the chance to fix them, and `apply` lints again.
// Collect the chapter source markup during the same pass that validates the override and writes the book.
const sources: string[] = [];
await clean(epub, dir, existsSync(override) ? override : undefined, sources);
run('refine.ts', 'export', join(dir, 'book.html'), epub, join(dir, 'review.json'));
mkdirSync(join(dir, 'chapters'));
sources.forEach((source, index) => writeFileSync(join(dir, 'chapters', `chapter-${index}.html`), source));

const review = JSON.parse(readFileSync(join(dir, 'review.json'), 'utf8')) as HtmlReview;
const groups: number[][] = [];
let size = Infinity;
for (const chapter of review.chapters) {
	if (size + chapter.html.length > groupChars) {
		groups.push([]);
		size = 0;
	}
	groups.at(-1)!.push(chapter.index);
	size += chapter.html.length;
}
writeFileSync(join(dir, 'PROMPT.md'), readFileSync(join(root, 'scripts', 'review-prompt.md'), 'utf8')
	.replace('{{groups}}', groups.map((group) => `[${group.join(', ')}]`).join(', '))
	.replace('{{count}}', String(review.chapters.length)));
execFileSync('codex', ['exec', '--skip-git-repo-check', '-s', 'workspace-write', '-C', dir, 'Read PROMPT.md in the working directory and do the task it describes.'], { stdio: ['ignore', 'inherit', 'inherit'] });

const accepted = readdirSync(join(dir, 'accepted')).filter((name) => name.endsWith('.json'));
if (accepted.length !== review.chapters.length) throw new Error(`Expected ${review.chapters.length} accepted proposal files, found ${accepted.length}; see ${dir}`);
run('refine.ts', 'merge', join(dir, 'review.json'), join(dir, 'accepted'), join(dir, 'review-merged.json'));
const issues = accepted.flatMap((name) => {
	const proposal = JSON.parse(readFileSync(join(dir, 'accepted', name), 'utf8')) as { index: number; issues?: object[] };
	return (proposal.issues ?? []).map((issue) => ({ chapter: proposal.index, ...issue }));
});
writeFileSync(join(dir, 'issues.json'), `${JSON.stringify(issues, null, 2)}\n`);
try {
	run('refine.ts', 'apply', join(dir, 'book.html'), join(dir, 'review-merged.json'), join(dir, `${id}.html`));
}
catch {
	// `apply` already printed the reason (lint or validation errors).
	process.stderr.write(`Not ready: fix the errors above with an override or edits, then rerun with a new --id. Work files: ${dir}\n`);
	process.exit(1);
}
process.stdout.write(`Result: ${join(dir, `${id}.html`)}\nCover: ${coverFile ?? 'none in the EPUB'}\nOpen issues: ${issues.length} in ${join(dir, 'issues.json')}\n`);
