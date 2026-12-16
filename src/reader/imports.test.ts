// Lint rule: the reader is the typing hot path, so it stays framework-free.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const readerDir = dirname(fileURLToPath(import.meta.url));
const uiDir = resolve(readerDir, '../ui');
// DOM-heavy libraries; linkedom is for Node-side book parsing only.
const forbiddenPackages = ['svelte', 'linkedom'];
const importPattern = /(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g;

function importSpecifiers(source: string): string[] {
	return [...source.matchAll(importPattern)].map(match => match[1]!);
}

function forbiddenReason(specifier: string, fromFile: string): string | null {
	if (specifier.endsWith('.svelte')) return 'Svelte component';
	const packageName = specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
	if (forbiddenPackages.includes(packageName)) return `package ${packageName}`;
	if (specifier.startsWith('.')) {
		const target = resolve(dirname(fromFile), specifier);
		if (target === uiDir || target.startsWith(uiDir + sep)) return 'ui/ module';
	}
	return null;
}

test('matcher finds static, side-effect, re-export and dynamic imports', () => {
	const source = `import a from 'svelte';\nimport 'linkedom';\nexport { b } from "../ui/router.ts";\nconst c = await import('./x.svelte');\nimport type { D } from '../engine/engine.ts';`;
	assert.deepEqual(importSpecifiers(source), ['svelte', 'linkedom', '../ui/router.ts', './x.svelte', '../engine/engine.ts']);
	const file = join(readerDir, 'input.ts');
	assert.equal(forbiddenReason('svelte/store', file), 'package svelte');
	assert.equal(forbiddenReason('../ui/router.ts', file), 'ui/ module');
	assert.equal(forbiddenReason('./x.svelte', file), 'Svelte component');
	assert.equal(forbiddenReason('../engine/engine.ts', file), null);
	assert.equal(forbiddenReason('fflate', file), null);
});

test('reader/ does not import the UI framework or DOM-heavy libraries', () => {
	const violations: string[] = [];
	for (const name of readdirSync(readerDir, { recursive: true, encoding: 'utf8' })) {
		if (!/\.(ts|js)$/.test(name) || name.endsWith('.test.ts')) continue;
		const file = join(readerDir, name);
		for (const specifier of importSpecifiers(readFileSync(file, 'utf8'))) {
			const reason = forbiddenReason(specifier, file);
			if (reason) violations.push(`${relative(readerDir, file)}: '${specifier}' (${reason})`);
		}
	}
	assert.deepEqual(violations, []);
});
