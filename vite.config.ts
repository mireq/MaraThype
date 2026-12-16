import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

// Landing page at the site root, typing app under `app/`.
export default defineConfig({ base: './', plugins: [svelte()], build: { rollupOptions: { input: { landing: 'index.html', app: 'app/index.html' } } } });
