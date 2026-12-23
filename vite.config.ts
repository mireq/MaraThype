import { svelte } from '@sveltejs/vite-plugin-svelte';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { bookFontFile } from './scripts/fonts.ts';

// Google's font file names change between downloads, so the preload link is built from the generated sheet.
// Pre order: Vite then rewrites the href to the same hashed asset the stylesheet uses.
const preloadBookFont: Plugin = {
	name: 'preload-book-font',
	transformIndexHtml: {
		order: 'pre',
		handler: (_html, { path }) => path.endsWith('/app/index.html')
			? [{ tag: 'link', attrs: { rel: 'preload', href: `/src/fonts/${bookFontFile(readFileSync('src/fonts/fonts.css', 'utf8'))}`, as: 'font', type: 'font/woff2', crossorigin: true }, injectTo: 'head' }]
			: [],
	},
};

const appShell: Plugin = {
	name: 'app-shell',
	apply: 'build',
	enforce: 'post',
	generateBundle(_, bundle) {
		const index = bundle['app/index.html'];
		if (index?.type !== 'asset') this.error('Missing app/index.html');
		const assets = Object.keys(bundle).filter(name => name.startsWith('assets/')).sort().map(name => '../' + name);
		const worker = readFileSync('src/sw.js', 'utf8');
		const version = createHash('sha256').update(index.source).update(JSON.stringify(assets)).update(worker).digest('hex');
		this.emitFile({
			type: 'asset',
			fileName: 'app/sw.js',
			source: `const version = "${version}";\nconst assets = ${JSON.stringify(assets)};\n${worker}`,
		});
	},
};

// Landing page at the site root, typing app under `app/`.
export default defineConfig({
	base: './',
	plugins: [svelte(), preloadBookFont, appShell],
	build: { rollupOptions: { input: {
		landing: 'index.html',
		about: 'about/index.html',
		app: 'app/index.html',
		privacy: 'privacy/index.html',
		terms: 'terms/index.html',
	} } },
});
