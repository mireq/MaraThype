import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countTasks, parseBlocks, renderInline } from './roadmap.ts';

const anchors: Record<string, string> = { 'diary/2026-12-09_poc.md': 'diary-2026-12-09_poc', 'roadmap/overview.md': 'roadmap-overview' };
const anchorOf = (notePath: string) => anchors[notePath];

test('note links become page anchors, unknown notes stay plain text', () => {
	const html = renderInline('see [diary](../diary/2026-12-09_poc.md), [x](typing-training.md) and `<b>`', 'roadmap/overview.md', anchorOf);
	assert.match(html, /<a href="#diary-2026-12-09_poc" class="diary-link">diary<\/a>/);
	assert.match(html, /<span class="missing-link" title="Not in this page: roadmap\/typing-training.md">x<\/span>/);
	assert.match(html, /<code>&lt;b&gt;<\/code>/);
});

test('nested task lists count boxes and nest under their parent item', () => {
	const markdown = '## E1. Core\n- [x] E1.1 First\n- [ ] E1.2 Second\n    - [x] Sub step\n  continued\n- plain\n\n| a | b |\n|---|---|\n| 1 | 2 |\n';
	const blocks = parseBlocks(markdown, 'roadmap/overview.md', anchorOf);
	assert.deepEqual(countTasks(blocks), { done: 2, total: 3 });
	const list = blocks[1]!;
	assert.equal(list.kind, 'html');
	if (list.kind !== 'html') return;
	assert.match(list.html, /^<ul><li class="task task--done">.*<span class="task-id">E1.1<\/span> First<\/li><li class="task task--open">/);
	assert.match(list.html, /Second<ul><li class="task task--done">.*Sub step continued<\/li><\/ul><\/li><li>plain<\/li><\/ul>$/);
	assert.match((blocks[2] as { html: string }).html, /<th>a<\/th><th>b<\/th>.*<td>1<\/td><td>2<\/td>/);
});
