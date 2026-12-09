#!/usr/bin/env node
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DOMParser } from 'linkedom';
import typingMap from './typing-map.json' with { type: 'json' };
import { cleanEpub, type CleanBook, type CleanOptions } from './cleaner.ts';

export interface UnmappedCharacter {
	char: string;
	codePoint: string;
	count: number;
	contexts: string[];
}

function findUnmapped(book: CleanBook, category: RegExp): UnmappedCharacter[] {
	const chars = new Map<string, { count: number; contexts: string[] }>();
	for (let i = 0; i < book.text.length;) {
		const cp = book.text.codePointAt(i)!;
		const char = String.fromCodePoint(cp);
		if ((cp > 0x7f || (cp < 0x20 && cp !== 0x0a) || cp === 0x7f) && category.test(char) && !(char in typingMap)) {
			const entry = chars.get(char) ?? { count: 0, contexts: [] };
			entry.count++;
			if (entry.contexts.length < 3) {
				entry.contexts.push(book.text.slice(Math.max(0, i - 30), Math.min(book.text.length, i + char.length + 30)).replace(/\n/g, ' '));
			}
			chars.set(char, entry);
		}
		i += char.length;
	}
	return [...chars].sort(([a], [b]) => a.localeCompare(b)).map(([char, value]) => ({
		char,
		codePoint: `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`,
		...value,
	}));
}

export function findUnmappedSymbols(book: CleanBook): UnmappedCharacter[] {
	return findUnmapped(book, /[\p{S}\p{P}\p{C}\p{M}]/u);
}

export function findUnmappedLetters(book: CleanBook): UnmappedCharacter[] {
	return findUnmapped(book, /\p{L}/u);
}

async function main(args: string[]): Promise<void> {
	const usage = 'Usage: node src/cleaner-cli.ts <in.epub> [--override <overrides.json>] --out <dir>';
	let parsed;
	try {
		parsed = parseArgs({ args, allowPositionals: true, options: { out: { type: 'string' }, override: { type: 'string' } } });
	}
	catch {
		throw new Error(usage);
	}
	const { values: { out: outputDir, override: overridePath }, positionals: [input, ...extra] } = parsed;
	if (!input || !outputDir || extra.length) throw new Error(usage);
	const options = overridePath ? JSON.parse(await readFile(overridePath, 'utf8')) as CleanOptions : {};
	if (typeof options !== 'object' || options === null || (options.skip !== undefined && (!Array.isArray(options.skip) || options.skip.some((selector) => typeof selector !== 'string' || !selector.trim())))) {
		throw new Error('Override must be {"skip": ["<CSS selector>", ...]}');
	}
	const inputPath = resolve(input);
	const name = basename(inputPath, extname(inputPath));
	const parser = new DOMParser() as unknown as globalThis.DOMParser;
	const book = await cleanEpub(new Uint8Array(await readFile(inputPath)), parser, options);
	const report = {
		input: inputPath,
		override: overridePath ? resolve(overridePath) : null,
		chapters: book.chapters.length,
		characters: book.text.length,
		unmappedSymbols: findUnmappedSymbols(book),
		unmappedLetters: findUnmappedLetters(book),
	};
	await mkdir(outputDir, { recursive: true });
	await Promise.all([
		writeFile(join(outputDir, `${name}.json`), `${JSON.stringify(book, null, 2)}\n`),
		writeFile(join(outputDir, `${name}.report.json`), `${JSON.stringify(report, null, 2)}\n`),
	]);
	process.stdout.write(`Wrote ${join(outputDir, `${name}.json`)}\n`);
	process.stdout.write(`Wrote ${join(outputDir, `${name}.report.json`)}\n`);
	if (report.unmappedSymbols.length) process.stdout.write(`Review ${report.unmappedSymbols.length} unmapped symbol(s) before release.\n`);
	if (report.unmappedLetters.length) process.stdout.write(`Review ${report.unmappedLetters.length} unmapped non-ASCII letter(s) for the book language and keyboard.\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main(process.argv.slice(2)).catch((error: unknown) => {
		process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
		process.exitCode = 1;
	});
}
