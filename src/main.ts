import { mount } from 'svelte';
import App from './ui/App.svelte';
import { showRoute } from './ui/typing.ts';
import './style.css';

const worker = import.meta.env.PROD && 'serviceWorker' in navigator
	? navigator.serviceWorker.register('./sw.js').catch(error => void console.error(error))
	: undefined;

mount(App, { target: document.querySelector('#shell')!, props: { onroute: showRoute, worker } });
