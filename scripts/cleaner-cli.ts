#!/usr/bin/env node
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DOMParser } from 'linkedom';
import { chapterModes, cleanEpub, type CleanOptions } from '../src/book/cleaner.ts';
import { lintBook } from '../src/book/lint.ts';
import { parseBook } from '../src/book/html.ts';

async function main(args: string[]): Promise<void> {
	const usage = 'Usage: node scripts/cleaner-cli.ts <in.epub> [--override <overrides.json>] --out <dir>';
	let parsed;
	try {
		parsed = parseArgs({ args, allowPositionals: true, options: { out: { type: 'string' }, override: { type: 'string' } } });
	}
	catch {
		throw new Error(usage);
	}
	const { values: { out: outputDir, override: overridePath }, positionals: [input, ...extra] } = parsed;
	if (!input || !outputDir || extra.length) throw new Error(usage);
	// Exit code 2: files are written, but the book is not ready; agent review or an override must fix the errors.
	if (await clean(input, outputDir, overridePath)) process.exitCode = 2;
}

export async function clean(input: string, outputDir: string, overridePath?: string, sources?: string[]): Promise<number> {
	const options = overridePath ? JSON.parse(await readFile(overridePath, 'utf8')) as CleanOptions & { replace?: { find: string; replace: string }[] } : {};
	const replacements = options.replace ?? [];
	if (!Array.isArray(replacements) || replacements.some((item) => typeof item?.find !== 'string' || !item.find || typeof item.replace !== 'string')) {
		throw new Error('Override "replace" must be [{"find": "<book HTML>", "replace": "<book HTML>"}, ...]');
	}
	if (typeof options !== 'object' || options === null || (options.skip !== undefined && (!Array.isArray(options.skip) || options.skip.some((selector) => typeof selector !== 'string' || !selector.trim()))) || (options.chapters !== undefined && !chapterModes.includes(options.chapters))) {
		throw new Error(`Override must be {"skip": ["<CSS selector>", ...], "chapters": one of ${chapterModes.join(', ')}}, both optional`);
	}
	const inputPath = resolve(input);
	const name = basename(inputPath, extname(inputPath));
	const parser = new DOMParser() as unknown as globalThis.DOMParser;
	// Documented per-book corrections the source cannot support, such as mojibake or typos.
	const html = replacements.reduce((text, { find, replace }) => {
		const count = text.split(find).length - 1;
		if (count !== 1) throw new Error(`Override replace ${JSON.stringify(find)} matches ${count} times, expected 1`);
		return text.replace(find, () => replace);
	}, cleanEpub(new Uint8Array(await readFile(inputPath)), parser, options, sources));
	const book = await parseBook(html, parser);
	const report = {
		input: inputPath,
		override: overridePath ? resolve(overridePath) : null,
		characters: book.text.length,
		...await lintBook(book),
	};
	await mkdir(outputDir, { recursive: true });
	await Promise.all([
		writeFile(join(outputDir, `${name}.html`), html),
		writeFile(join(outputDir, `${name}.report.json`), `${JSON.stringify(report, null, 2)}\n`),
	]);
	process.stdout.write(`Wrote ${join(outputDir, `${name}.html`)}\n`);
	process.stdout.write(`Wrote ${join(outputDir, `${name}.report.json`)}\n`);
	process.stdout.write(`Lint: ${report.errors.length} error type(s), ${report.warnings.length} warning type(s)\n`);
	for (const item of report.errors) process.stdout.write(`  error: ${item.rule} (${item.count})\n`);
	return report.errors.length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main(process.argv.slice(2)).catch((error: unknown) => {
		process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
		process.exitCode = 1;
	});
}
