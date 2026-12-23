import { mount } from 'svelte';
import App from './ui/App.svelte';
import { showRoute } from './ui/typing.ts';
import './style.css';

mount(App, { target: document.querySelector('#shell')!, props: { onroute: showRoute } });

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
	navigator.serviceWorker.register('./sw.js').catch(console.error);
}
