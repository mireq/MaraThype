import { svelte } from '@sveltejs/vite-plugin-svelte';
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

// Landing page at the site root, typing app under `app/`.
export default defineConfig({
	base: './',
	plugins: [svelte(), preloadBookFont],
	build: { rollupOptions: { input: {
		landing: 'index.html',
		about: 'about/index.html',
		app: 'app/index.html',
		privacy: 'privacy/index.html',
		terms: 'terms/index.html',
	} } },
});
