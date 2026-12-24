import { mount } from 'svelte';
import { loadLocale } from 'wuchale/load-utils';
// Registers the catalog loaders before the first `loadLocale`.
import './locales/main.loader.svelte.js';
import './locales/typing.loader.js';
import { locales } from './locales/data.js';
import './style.css';

const worker = import.meta.env.PROD && 'serviceWorker' in navigator
	? navigator.serviceWorker.register('./sw.js').catch(error => void console.error(error))
	: undefined;

// Same choice as the landing pages: the language picked in their footer, else the first supported browser language.
function pickLocale(): string {
	const supported: readonly string[] = locales;
	let picked: string | null = null;
	try {
		picked = localStorage.getItem('zen-type:locale');
	}
	catch {
		// Blocked site storage: the browser language decides.
	}
	if (picked && supported.includes(picked)) return picked;
	return navigator.languages.map(tag => tag.split('-')[0]!.toLowerCase()).find(language => supported.includes(language)) ?? supported[0]!;
}

const locale = pickLocale();
document.documentElement.lang = locale;
// The typing screen builds its markup when imported, so it loads after the catalogs.
loadLocale(locale).then(async () => {
	const [{ default: App }, { showRoute }] = await Promise.all([import('./ui/App.svelte'), import('./ui/typing.ts')]);
	mount(App, { target: document.querySelector('#shell')!, props: { onroute: showRoute, worker } });
});
