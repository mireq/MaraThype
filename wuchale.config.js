// @ts-check
import { adapter as svelte, svelteDefaultHeuristic } from '@wuchale/svelte';
import { defaultHeuristic, defineConfig } from 'wuchale';
import { adapter as vanilla, Transformer } from 'wuchale/adapter-vanilla';

// shortcut: Wuchale 0.26.7 has no `throw` visitor and skips every `throw new Error('…')` message, drop once upstream visits it.
Object.assign(Transformer.prototype, { visitThrowStatement(/** @type {any} */ node) { return this.visit(node.argument); } });

/**
 * Script strings without a space are usually code (key names, event types, setting values), so they stay untranslated
 * unless they sit in markup text or a `label` or `title` property. Any other one-word label needs a `@wc-include` comment.
 * @param {import('wuchale').HeuristicFunc} base
 * @returns {import('wuchale').HeuristicFunc}
 */
const heuristic = base => (text, file) => {
	const result = base(text, file);
	const body = String(text.body);
	const scope = text.path.at(-1)?.type;
	if (result !== 'message') return result;
	if (scope !== 'element' && scope !== 'attribute' && !/\s/.test(body)) {
		const owner = text.path.findLast(item => item.type !== 'expression');
		const labelProperty = owner?.type === 'property' && (owner.name === 'label' || owner.name === 'title');
		if (owner?.type !== 'element' && !labelProperty) return false;
	}
	// Icon glyphs and SVG path data.
	if (body.trim().length < 2 || (/\d/.test(body) && /^[MLHVCSQTAZmlhvcsqtaz\d\s.,-]+$/.test(body))) return false;
	return result;
};

// The locale list matches the landing page catalogs in `presentation/landing/locales/`.
export default defineConfig({
	locales: ['en', 'de', 'fr', 'es', 'cs', 'sk'],
	adapters: {
		main: svelte({ loader: 'svelte', files: 'src/ui/**/*.svelte', heuristic: heuristic(svelteDefaultHeuristic) }),
		// The default skips module-level strings, which run before a locale loads; `main.ts` imports these modules after
		// `loadLocale`, so the heuristic sees every string as if inside a function.
		typing: vanilla({
			loader: 'vite',
			// Error messages from `store/` and `book/` reach the UI; Node scripts and tests import those files untransformed.
			files: ['src/ui/typing.ts', 'src/ui/session.ts', 'src/ui/upload.ts', 'src/store/{backup,storage,rebuild,rawlog}.ts', 'src/book/{cleaner,html,pdf}.ts'],
			heuristic: heuristic((text, file) => defaultHeuristic({ ...text, path: [{ type: 'function', name: 'module' }, ...text.path] }, file)),
		}),
	},
});
