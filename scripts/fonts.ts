// Downloads the web fonts into `src/fonts/` (gitignored), so the site serves them itself and visitors never contact a font CDN.
// Runs before `npm run dev` and `npm run build`. A stylesheet is downloaded again only when its source list below changes.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** One generated stylesheet: Google Fonts css2 family specs plus Fontsource ids for fonts Google does not host. */
export interface FontSheet { file: string; google: string[]; fontsource: string[] }

export const fontSheets: FontSheet[] = [
	// Interface and landing; weights cover what `src/style.css` and `presentation/styles.css` use.
	{ file: 'fonts.css', google: ['Literata:ital,wght@0,300..700;1,300..700', 'Inter:wght@300..700'], fontsource: [] },
	// Reader font choices (`fontFace` setting), imported by the app only. Book text has no bold or italic, so regular weight only.
	{
		file: 'reader-fonts.css',
		google: ['JetBrains+Mono', 'Courier+Prime', 'Fira+Mono', 'Roboto', 'Roboto+Mono', 'Ubuntu', 'Ubuntu+Mono', 'Montserrat', 'Atkinson+Hyperlegible+Next', 'Lexend', 'Andika', 'IBM+Plex+Mono', 'Source+Serif+4',
			// E-book serifs readers name most often (Georgia is a system font, not downloaded).
			'Charis+SIL', 'Gentium+Book+Plus', 'Libre+Baskerville', 'Lora', 'EB+Garamond', 'Merriweather', 'PT+Serif', 'Noto+Serif',
			// Sans and slab fonts readers recommend (Verdana is a system font, not downloaded).
			'Noto+Sans', 'Open+Sans', 'Lexend+Deca', 'Bitter', 'Fira+Sans', 'Source+Sans+3', 'PT+Sans'],
		fontsource: ['dejavu-sans', 'iosevka', 'opendyslexic'],
	},
];

// Google picks the font format by user agent; a current browser gets woff2.
const browserUserAgent = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const fontUrlPattern = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g;

export interface FontFile { url: string; name: string }

/** Rewrites Google's stylesheet to local file names and lists the files to download. */
export function localizeFontCss(css: string): { css: string; files: FontFile[] } {
	const files = new Map<string, FontFile>();
	const localCss = css.replace(fontUrlPattern, (_match, url: string) => {
		// Path is /s/<family>/<version>/<file>; the family keeps names from different fonts apart.
		const segments = new URL(url).pathname.split('/');
		const name = `${segments[2]}-${segments.at(-1)}`;
		files.set(url, { url, name });
		return `url(./${name})`;
	});
	return { css: localCss, files: [...files.values()] };
}

/** Local file of the default book font (Literata, upright, latin subset) in the generated `fonts.css`; the app preloads it. */
export function bookFontFile(css: string): string {
	// Google marks each face with a subset comment and keeps this property order.
	const match = /\/\* latin \*\/\s*@font-face \{\s*font-family: 'Literata';\s*font-style: normal;[^}]*?url\(\.\/([^)]+)\)/.exec(css);
	if (!match?.[1]) throw new Error('fonts.css has no upright latin Literata face');
	return match[1];
}

/** Subset of the Fontsource API answer (`api.fontsource.org/v1/fonts/<id>`) this script reads. */
export interface FontsourceFont {
	id: string;
	family: string;
	unicodeRange: Record<string, string>;
	variants: Record<string, Record<string, Record<string, { url: { woff2: string } }>>>;
}

/** `@font-face` rules for the regular weight of a Fontsource font, one per subset. */
export function fontsourceCss(font: FontsourceFont): { css: string; files: FontFile[] } {
	const subsets = font.variants['400']?.['normal'];
	if (!subsets) throw new Error(`${font.id} has no regular weight`);
	const files: FontFile[] = [];
	const rules = Object.entries(subsets).map(([subset, variant]) => {
		const name = `${font.id}-${subset}-400-normal.woff2`;
		files.push({ url: variant.url.woff2, name });
		const range = font.unicodeRange[subset] ? ` unicode-range: ${font.unicodeRange[subset]};` : '';
		return `@font-face { font-family: '${font.family}'; font-style: normal; font-weight: 400; font-display: swap; src: url(./${name}) format('woff2');${range} }`;
	});
	return { css: rules.join('\n'), files };
}

async function download(url: string): Promise<Response> {
	const response = await fetch(url, { headers: { 'User-Agent': browserUserAgent } });
	if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
	return response;
}

async function buildSheet(sheet: FontSheet): Promise<{ css: string; files: FontFile[] }> {
	const parts: { css: string; files: FontFile[] }[] = [];
	if (sheet.google.length) {
		const query = sheet.google.map(family => `family=${family}`).join('&');
		parts.push(localizeFontCss(await (await download(`https://fonts.googleapis.com/css2?${query}&display=swap`)).text()));
	}
	for (const id of sheet.fontsource) parts.push(fontsourceCss(await (await download(`https://api.fontsource.org/v1/fonts/${id}`)).json() as FontsourceFont));
	const files = parts.flatMap(part => part.files);
	if (!files.length) throw new Error(`No font files for ${sheet.file}`);
	return { css: parts.map(part => part.css).join('\n'), files };
}

async function main(): Promise<void> {
	const fontsDir = resolve(dirname(fileURLToPath(import.meta.url)), '../src/fonts');
	mkdirSync(fontsDir, { recursive: true });
	for (const sheet of fontSheets) {
		const stylesheetPath = join(fontsDir, sheet.file);
		// The header records the sources, so editing the lists above triggers a new download.
		const header = `/* Generated by scripts/fonts.ts (open font licences: OFL, Apache 2.0, Ubuntu Font Licence). Do not edit. Sources: ${JSON.stringify({ google: sheet.google, fontsource: sheet.fontsource })} */\n`;
		if (existsSync(stylesheetPath) && readFileSync(stylesheetPath, 'utf8').startsWith(header)) continue;
		const { css, files } = await buildSheet(sheet);
		for (const file of files) writeFileSync(join(fontsDir, file.name), new Uint8Array(await (await download(file.url)).arrayBuffer()));
		// Stylesheet last: a matching header marks a complete download.
		writeFileSync(stylesheetPath, header + css);
		console.log(`Downloaded ${files.length} font files for ${sheet.file}`);
	}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main().catch((error: unknown) => {
		console.error(error);
		process.exit(1);
	});
}
