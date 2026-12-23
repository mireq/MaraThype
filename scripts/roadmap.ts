// Renders the planning notes in `llm_memory/` (roadmap index, workstreams, diary) into one standalone page, `public/roadmap.html`.
// The site never links it; it is there for anyone who opens `/roadmap.html`. Runs before `npm run build` and skips when the notes are missing.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const notesDir = join(projectRoot, 'llm_memory');
const fontsDir = join(projectRoot, 'src', 'fonts');
const outputFile = join(projectRoot, 'public', 'roadmap.html');

const indexFile = 'ROADMAP.md';

/** Maps a note path relative to `llm_memory/` (`roadmap/x.md`) to its anchor id in the page, or undefined when the page does not contain it. */
export type AnchorOf = (notePath: string) => string | undefined;

export interface TaskCount { done: number; total: number }

type Block =
	| { kind: 'heading'; level: number; text: string }
	| { kind: 'html'; html: string; tasks: TaskCount };

export function escapeHtml(text: string): string {
	return text.replace(/[&<>"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]!);
}

export function slugify(text: string): string {
	return text.toLowerCase().replace(/`/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section';
}

function renderEmphasis(text: string): string {
	return escapeHtml(text)
		.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
		.replace(/~~(.+?)~~/g, '<del>$1</del>')
		.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>')
		.replace(/\b(Decision|Unchecked|Blocker|Deploy):/g, (_match, label: string) => `<span class="label label--${label.toLowerCase()}">${label}:</span>`);
}

/** Inline markdown: code spans, links, bold, italic, strikethrough. Links to other notes become anchors inside the page. */
export function renderInline(text: string, notePath: string, anchorOf: AnchorOf): string {
	const tokenPattern = /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
	let html = '';
	let last = 0;
	for (const match of text.matchAll(tokenPattern)) {
		html += renderEmphasis(text.slice(last, match.index));
		last = match.index + match[0].length;
		if (match[1] !== undefined) {
			html += `<code>${escapeHtml(match[1])}</code>`;
			continue;
		}
		const label = renderInline(match[2]!, notePath, anchorOf);
		const href = match[3]!;
		const labelClass = match[2] === 'diary' ? ' class="diary-link"' : '';
		if (/^[a-z]+:/i.test(href)) {
			html += `<a href="${escapeHtml(href)}"${labelClass}>${label}</a>`;
			continue;
		}
		const target = posix.normalize(posix.join(posix.dirname(notePath), href.replace(/#.*$/, '')));
		const anchor = anchorOf(target);
		html += anchor
			? `<a href="#${anchor}"${labelClass}>${label}</a>`
			: `<span class="missing-link" title="Not in this page: ${escapeHtml(target)}">${label}</span>`;
	}
	return html + renderEmphasis(text.slice(last));
}

interface ListEntry { indent: number; ordered: boolean; text: string }

const listItemPattern = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

function indentWidth(whitespace: string): number {
	return whitespace.replace(/\t/g, '    ').length;
}

function renderListItem(text: string, notePath: string, anchorOf: AnchorOf, tasks: TaskCount): string {
	const task = /^\[([ xX])\]\s+(.*)$/.exec(text);
	if (!task) return `<li>${renderInline(text, notePath, anchorOf)}`;
	const done = task[1] !== ' ';
	tasks.total++;
	if (done) tasks.done++;
	const idMatch = /^([A-Z]\d+(?:\.\d+)*)\s+(.*)$/.exec(task[2]!);
	const body = idMatch
		? `<span class="task-id">${idMatch[1]}</span> ${renderInline(idMatch[2]!, notePath, anchorOf)}`
		: renderInline(task[2]!, notePath, anchorOf);
	const state = done ? 'done' : 'open';
	return `<li class="task task--${state}"><span class="check check--${state}" role="img" aria-label="${done ? 'Done' : 'Not done'}"></span>${body}`;
}

function renderList(entries: ListEntry[], notePath: string, anchorOf: AnchorOf, tasks: TaskCount): string {
	let html = '';
	const open: { indent: number; tag: string }[] = [];
	for (const entry of entries) {
		const tag = entry.ordered ? 'ol' : 'ul';
		while (open.length > 1 && entry.indent < open.at(-1)!.indent) html += `</li></${open.pop()!.tag}>`;
		const top = open.at(-1);
		if (top && entry.indent <= top.indent && top.tag !== tag) {
			html += `</li></${open.pop()!.tag}>`;
		}
		const current = open.at(-1);
		if (!current || entry.indent > current.indent) {
			open.push({ indent: entry.indent, tag });
			html += `<${tag}>`;
		} else {
			html += '</li>';
		}
		html += renderListItem(entry.text, notePath, anchorOf, tasks);
	}
	while (open.length) html += `</li></${open.pop()!.tag}>`;
	return html;
}

function splitTableRow(line: string): string[] {
	return line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());
}

/** Block markdown as the notes use it: headings, nested lists with task boxes, tables, fenced code, paragraphs. */
export function parseBlocks(markdown: string, notePath: string, anchorOf: AnchorOf): Block[] {
	const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
	const blocks: Block[] = [];
	const noTasks = (): TaskCount => ({ done: 0, total: 0 });
	let index = 0;
	while (index < lines.length) {
		const line = lines[index]!;
		if (!line.trim()) {
			index++;
			continue;
		}
		const fence = /^\s*```\s*(\S*)/.exec(line);
		if (fence) {
			const code: string[] = [];
			index++;
			while (index < lines.length && !/^\s*```/.test(lines[index]!)) code.push(lines[index++]!);
			index++;
			blocks.push({ kind: 'html', html: `<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`, tasks: noTasks() });
			continue;
		}
		const heading = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
		if (heading) {
			blocks.push({ kind: 'heading', level: heading[1]!.length, text: heading[2]! });
			index++;
			continue;
		}
		if (line.trim().startsWith('|') && /^\s*\|?\s*:?-{2,}/.test(lines[index + 1] ?? '')) {
			const header = splitTableRow(line);
			index += 2;
			const rows: string[][] = [];
			while (index < lines.length && lines[index]!.trim().startsWith('|')) rows.push(splitTableRow(lines[index++]!));
			const cells = (row: string[], tag: string) => row.map(cell => `<${tag}>${renderInline(cell, notePath, anchorOf)}</${tag}>`).join('');
			const body = rows.map(row => `<tr>${cells(row, 'td')}</tr>`).join('');
			blocks.push({ kind: 'html', html: `<div class="table"><table><thead><tr>${cells(header, 'th')}</tr></thead><tbody>${body}</tbody></table></div>`, tasks: noTasks() });
			continue;
		}
		if (listItemPattern.test(line)) {
			const entries: ListEntry[] = [];
			while (index < lines.length) {
				const current = lines[index]!;
				const item = listItemPattern.exec(current);
				if (item) {
					entries.push({ indent: indentWidth(item[1]!), ordered: /\d/.test(item[2]!), text: item[3]! });
				} else if (current.trim() && /^\s/.test(current)) {
					entries.at(-1)!.text += ' ' + current.trim();
				} else if (!(current.trim() === '' && listItemPattern.test(lines[index + 1] ?? ''))) {
					break;
				}
				index++;
			}
			const tasks = noTasks();
			blocks.push({ kind: 'html', html: renderList(entries, notePath, anchorOf, tasks), tasks });
			continue;
		}
		const paragraph: string[] = [];
		while (index < lines.length && lines[index]!.trim() && !/^(#{1,6}\s|\s*```)/.test(lines[index]!) && !listItemPattern.test(lines[index]!)) {
			paragraph.push(lines[index++]!.trim());
		}
		blocks.push({ kind: 'html', html: `<p>${renderInline(paragraph.join(' '), notePath, anchorOf)}</p>`, tasks: noTasks() });
	}
	return blocks;
}

export function countTasks(blocks: Block[]): TaskCount {
	return blocks.reduce((sum, block) => block.kind === 'html'
		? { done: sum.done + block.tasks.done, total: sum.total + block.tasks.total }
		: sum, { done: 0, total: 0 });
}

function progressBadge(tasks: TaskCount): string {
	return tasks.total ? ` <span class="count">${tasks.done}/${tasks.total}</span>` : '';
}

/**
 * Renders blocks with headings shifted by `headingShift` levels; heading ids get `idPrefix`.
 * The first heading of level 1 is dropped when `dropTitle` is set, because the section renders its own title.
 */
function renderBlocks(blocks: Block[], idPrefix: string, headingShift: number, dropTitle: boolean): string {
	let html = '';
	let titleDropped = !dropTitle;
	const usedIds = new Set<string>();
	blocks.forEach((block, position) => {
		if (block.kind === 'html') {
			html += block.html;
			return;
		}
		if (!titleDropped && block.level === 1) {
			titleDropped = true;
			return;
		}
		let end = position + 1;
		while (end < blocks.length && !(blocks[end]!.kind === 'heading' && (blocks[end] as { level: number }).level <= block.level)) end++;
		const level = Math.min(6, block.level + headingShift);
		let id = `${idPrefix}--${slugify(block.text)}`;
		while (usedIds.has(id)) id += '-';
		usedIds.add(id);
		html += `<h${level} id="${id}">${renderInline(block.text, '', () => undefined)}${progressBadge(countTasks(blocks.slice(position + 1, end)))}</h${level}>`;
	});
	return html;
}

function meter(tasks: TaskCount): string {
	const percent = tasks.total ? Math.round(100 * tasks.done / tasks.total) : 0;
	return `<span class="meter" role="img" aria-label="${tasks.done} of ${tasks.total} tasks done"><span class="meter__bar"><span style="width:${percent}%"></span></span><span class="meter__text">${tasks.done}/${tasks.total} · ${percent}%</span></span>`;
}

function titleOf(markdown: string, fallback: string): string {
	return /^#\s+(.*)$/m.exec(markdown)?.[1]?.trim() ?? fallback;
}

/** Latin Literata and Inter faces from the generated font sheet, inlined so the page stays one file. Empty when fonts are not downloaded. */
function inlineFonts(): string {
	const sheetPath = join(fontsDir, 'fonts.css');
	if (!existsSync(sheetPath)) return '';
	const faces = readFileSync(sheetPath, 'utf8').matchAll(/\/\* latin \*\/\s*(@font-face\s*\{[^}]*\})/g);
	return [...faces].map(face => face[1]!.replace(/url\(\.\/([^)]+)\)/, (_match, file: string) =>
		`url(data:font/woff2;base64,${readFileSync(join(fontsDir, file)).toString('base64')})`)).join('\n');
}

function svgIcon(path: string): string {
	const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><path d='${path}' fill='none' stroke='white' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'/></svg>`;
	return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const styles = `
:root {
	--paper: #f7e9d8; --surface: #fcf4e8; --ink: #2b1b12; --ink-muted: #5c4031; --pending: #6f5747;
	--primary: #97552a; --leaf: #8a4a1f; --accent: #b4361e; --wash: #f1dcc4; --rule: #e6d3bd; --rule-strong: #9c7e68;
	--done: #2e7d32; --open: #c62828;
	--serif: Literata, "Iowan Old Style", "Palatino Linotype", Palatino, "P052", "URW Palladio L", "Book Antiqua", Georgia, serif;
	--sans: Inter, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", Arial, sans-serif;
	--mono: "JetBrains Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 4rem; }
body { margin: 0; background: var(--paper); color: var(--ink); font: 400 1.0625rem/1.65 var(--serif); font-optical-sizing: auto; text-rendering: optimizeLegibility; -webkit-font-smoothing: antialiased; hyphens: auto; }
a { color: var(--primary); text-decoration-thickness: 1px; text-underline-offset: .18em; }
a:hover { color: var(--accent); }
code { font: .86em/1 var(--mono); background: var(--wash); padding: .12em .32em; border-radius: 3px; overflow-wrap: anywhere; hyphens: none; }
pre { background: var(--surface); border: 1px solid var(--rule); padding: 1rem 1.2rem; overflow-x: auto; line-height: 1.5; }
pre code { background: none; padding: 0; font-size: .85rem; }
.topbar { position: sticky; top: 0; z-index: 2; background: color-mix(in srgb, var(--paper) 92%, transparent); backdrop-filter: blur(6px); border-bottom: 1px solid var(--rule); font: 500 .8125rem/1 var(--sans); }
.topbar nav { max-width: 54rem; margin: 0 auto; padding: .85rem 1.5rem; display: flex; gap: 1.4rem; overflow-x: auto; white-space: nowrap; }
.topbar a { color: var(--ink-muted); text-decoration: none; letter-spacing: .02em; }
.topbar a:hover { color: var(--accent); }
main { max-width: 54rem; margin: 0 auto; padding: 0 1.5rem 6rem; }
.masthead { padding: 5rem 0 2.5rem; border-bottom: 1px solid var(--rule-strong); }
.kicker { font: 600 .75rem/1 var(--sans); letter-spacing: .16em; text-transform: uppercase; color: var(--leaf); margin: 0 0 1rem; }
h1, h2, h3, h4, h5, h6 { font-family: var(--serif); font-weight: 600; line-height: 1.2; letter-spacing: -.01em; hyphens: none; text-wrap: balance; }
.masthead h1 { font-size: clamp(2.75rem, 6.2vw, 4.75rem); font-weight: 500; letter-spacing: -.025em; margin: 0; }
.masthead h1 em { color: var(--leaf); }
.masthead p { color: var(--ink-muted); font-size: 1.25rem; margin: 1rem 0 0; max-width: 36em; }
.masthead .meter { margin-top: 1.8rem; }
section.part { padding-top: 3.5rem; }
.running-head { display: flex; align-items: center; gap: .9rem; font: 500 .75rem/1 var(--sans); letter-spacing: .14em; text-transform: uppercase; color: var(--ink-muted); margin-bottom: 1.2rem; }
.running-head::after { content: ""; flex: 1; border-top: 1px solid var(--rule-strong); order: 1; }
.running-head .section-number { font: italic 500 1rem/1 var(--serif); letter-spacing: 0; text-transform: none; color: var(--accent); }
.running-head a { order: 2; color: var(--ink-muted); text-decoration: none; }
section.part > h2 { font-size: clamp(2.125rem, 4vw, 3rem); font-weight: 500; margin: 0 0 .6rem; }
section.part > .meter { margin-bottom: 1.5rem; }
h3 { font-size: 1.5rem; margin: 2.6rem 0 .6rem; }
h4 { font-size: 1.2rem; margin: 2rem 0 .5rem; }
h5, h6 { font-size: 1.05rem; margin: 1.6rem 0 .4rem; }
.count { font: 500 .75rem/1 var(--sans); color: var(--pending); background: var(--wash); padding: .3em .55em; border-radius: 99px; vertical-align: .3em; margin-left: .3em; letter-spacing: .03em; }
p { margin: .7rem 0; }
ul, ol { padding-left: 1.4rem; margin: .6rem 0; }
li { margin: .3rem 0; }
li::marker { color: var(--rule-strong); }
li.task { list-style: none; position: relative; }
li.task > .check { position: absolute; left: -1.75rem; top: .22em; }
ul:has(> li.task), ol:has(> li.task) { padding-left: 1.9rem; }
.check { display: inline-block; width: 1.15rem; height: 1.15rem; border-radius: 4px; background: center / 80% no-repeat; box-shadow: inset 0 -1px 0 rgb(0 0 0 / .18); }
.check--done { background-color: var(--done); background-image: ${svgIcon('M3.6 8.4l2.9 2.9 5.9-6.6')}; }
.check--open { background-color: var(--open); background-image: ${svgIcon('M4.8 4.8l6.4 6.4M11.2 4.8l-6.4 6.4')}; }
li.task--done { color: var(--ink-muted); }
li.task--open { color: var(--ink); }
.task-id { font: 600 .8rem/1 var(--sans); color: var(--leaf); letter-spacing: .02em; margin-right: .15em; }
.label { font: 600 .72rem/1 var(--sans); letter-spacing: .08em; text-transform: uppercase; color: var(--leaf); }
.label--blocker, .label--unchecked { color: var(--accent); }
.diary-link { font: italic .92em var(--serif); }
.missing-link { color: var(--pending); border-bottom: 1px dotted var(--rule-strong); }
.meter { display: flex; align-items: center; gap: .8rem; font: 500 .8125rem/1 var(--sans); color: var(--ink-muted); }
.meter__bar { flex: 0 1 14rem; height: .45rem; background: var(--wash); border-radius: 99px; overflow: hidden; }
.meter__bar > span { display: block; height: 100%; background: var(--done); }
ol.workstreams { list-style: none; padding: 0; margin: 2rem 0 0; counter-reset: workstream; }
ol.workstreams > li { counter-increment: workstream; display: grid; grid-template-columns: 2.5rem 1fr; padding: 1.3rem 0; border-bottom: 1px solid var(--rule); margin: 0; }
ol.workstreams > li::before { content: "§ " counter(workstream); font: italic 500 1rem/1.9 var(--serif); color: var(--accent); }
.workstream__title { display: block; line-height: 1.25; font-size: 1.45rem; font-weight: 600; text-decoration: none; color: var(--ink); }
.workstream__title:hover { color: var(--accent); }
.workstream__about { color: var(--ink-muted); margin: .25rem 0 .7rem; }
.diary-contents { columns: 2 18rem; column-gap: 2.5rem; margin: 1.5rem 0 1rem; font-size: .95rem; }
.diary-day { break-inside: avoid; margin-bottom: 1rem; }
.diary-day h3 { font: 600 .75rem/1 var(--sans); letter-spacing: .14em; text-transform: uppercase; color: var(--leaf); margin: 0 0 .4rem; }
.diary-day ul { list-style: none; padding: 0; margin: 0; }
.diary-day li { margin: .15rem 0; }
.diary-day a { text-decoration: none; }
.diary-day a:hover { text-decoration: underline; }
article.diary-entry { border-top: 1px solid var(--rule); margin-top: 3rem; padding-top: 1rem; }
article.diary-entry > header time { font: 600 .75rem/1 var(--sans); letter-spacing: .14em; text-transform: uppercase; color: var(--leaf); }
article.diary-entry > header h3 { margin: .5rem 0 .8rem; font-size: 1.6rem; }
article.diary-entry > header a { color: inherit; text-decoration: none; }
.table { overflow-x: auto; margin: 1rem 0; }
table { border-collapse: collapse; font: .875rem/1.45 var(--sans); min-width: 100%; }
th, td { text-align: left; padding: .45rem .7rem; border-bottom: 1px solid var(--rule); vertical-align: top; }
th { font-weight: 600; border-bottom-color: var(--rule-strong); }
footer { margin-top: 5rem; padding-top: 1rem; border-top: 1px solid var(--rule-strong); font: .8125rem/1.5 var(--sans); color: var(--pending); }
@media print { .topbar { display: none; } body { background: white; } .check { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
`;

function runningHead(sectionNumber: string, label: string): string {
	return `<div class="running-head"><span class="section-number">§ ${sectionNumber}</span><span>${label}</span><a href="#index">Index</a></div>`;
}

export function buildPage(notes: string, fontCss: string, generatedOn: string): string {
	const workstreamFiles = existsSync(join(notes, 'roadmap')) ? readdirSync(join(notes, 'roadmap')).filter(name => name.endsWith('.md')) : [];
	const diaryFiles = existsSync(join(notes, 'diary')) ? readdirSync(join(notes, 'diary')).filter(name => name.endsWith('.md')).sort() : [];
	const anchors = new Map<string, string>([[indexFile, 'index']]);
	for (const name of workstreamFiles) anchors.set(`roadmap/${name}`, `roadmap-${name.slice(0, -3)}`);
	for (const name of diaryFiles) anchors.set(`diary/${name}`, `diary-${name.slice(0, -3)}`);
	const anchorOf: AnchorOf = notePath => anchors.get(notePath);

	const indexMarkdown = readFileSync(join(notes, indexFile), 'utf8');
	// The index lists workstreams in the intended reading order; workstreams it does not list follow alphabetically.
	const listed = [...indexMarkdown.matchAll(/^\s*[-*]\s+\[([^\]]+)\]\(roadmap\/([^)]+\.md)\)\s*(?:[—–-]\s*(.*))?$/gm)]
		.map(match => ({ title: match[1]!, file: match[2]!, about: match[3] ?? '' }))
		.filter(entry => workstreamFiles.includes(entry.file));
	const workstreams = [...listed, ...workstreamFiles.sort()
		.filter(file => !listed.some(entry => entry.file === file))
		.map(file => ({ title: titleOf(readFileSync(join(notes, 'roadmap', file), 'utf8'), file), file, about: '' }))];

	const parts = workstreams.map(workstream => {
		const notePath = `roadmap/${workstream.file}`;
		const blocks = parseBlocks(readFileSync(join(notes, notePath), 'utf8'), notePath, anchorOf);
		return { ...workstream, id: anchorOf(notePath)!, blocks, tasks: countTasks(blocks) };
	});
	const allTasks = parts.reduce((sum, part) => ({ done: sum.done + part.tasks.done, total: sum.total + part.tasks.total }), { done: 0, total: 0 });

	const index = parts.map(part => `<li><div><a class="workstream__title" href="#${part.id}">${escapeHtml(part.title)}</a>`
		+ `<p class="workstream__about">${renderInline(part.about, indexFile, anchorOf)}</p>${meter(part.tasks)}</div></li>`).join('');

	const workstreamSections = parts.map((part, position) => `<section class="part" id="${part.id}">${runningHead(String(position + 1), 'Workstream')}`
		+ `<h2>${escapeHtml(part.title)}</h2>${meter(part.tasks)}${renderBlocks(part.blocks, part.id, 1, true)}</section>`).join('\n');

	const diaryEntries = diaryFiles.map(file => {
		const notePath = `diary/${file}`;
		const markdown = readFileSync(join(notes, notePath), 'utf8');
		const date = /^\d{4}-\d{2}-\d{2}/.exec(file)?.[0] ?? '';
		const title = titleOf(markdown, file.slice(0, -3)).replace(/^\d{4}-\d{2}-\d{2}\s*[—–:-]?\s*/, '').replace(/\s*(?:[—–-]\s*|\()\d{4}-\d{2}-\d{2}\)?$/, '');
		return { id: anchorOf(notePath)!, date, title, blocks: parseBlocks(markdown, notePath, anchorOf) };
	});
	const days = [...new Set(diaryEntries.map(entry => entry.date))];
	const diaryContents = days.map(day => `<div class="diary-day"><h3>${day}</h3><ul>`
		+ diaryEntries.filter(entry => entry.date === day).map(entry => `<li><a href="#${entry.id}">${renderInline(entry.title, '', () => undefined)}</a></li>`).join('')
		+ '</ul></div>').join('');
	const diaryArticles = diaryEntries.map(entry => `<article class="diary-entry" id="${entry.id}"><header><time datetime="${entry.date}">${entry.date}</time>`
		+ `<h3><a href="#${entry.id}">${renderInline(entry.title, '', () => undefined)}</a></h3></header>${renderBlocks(entry.blocks, entry.id, 2, true)}</article>`).join('\n');

	const navigation = [`<a href="#index">Index</a>`, ...parts.map(part => `<a href="#${part.id}">${escapeHtml(part.title)}</a>`), `<a href="#diary">Diary</a>`].join('');

	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Zen-type — roadmap and diary</title>
<style>
${fontCss}
${styles}
</style>
</head>
<body>
<header class="topbar"><nav aria-label="Sections">${navigation}</nav></header>
<main>
<section id="index" class="masthead">
<p class="kicker">Zen-type · working notes</p>
<h1>${renderInline(titleOf(indexMarkdown, 'Roadmap'), indexFile, anchorOf)}</h1>
<p>Where the project stands, workstream by workstream, followed by the full development diary.</p>
${meter(allTasks)}
<ol class="workstreams">${index}</ol>
</section>
${workstreamSections}
<section class="part" id="diary">${runningHead(String(parts.length + 1), 'Diary')}
<h2>Diary</h2>
<p>${diaryEntries.length} entries, ${days[0] ?? ''} to ${days.at(-1) ?? ''}.</p>
<nav class="diary-contents" aria-label="Diary entries">${diaryContents}</nav>
${diaryArticles}
</section>
<footer>Generated ${generatedOn} from the project notes by <code>scripts/roadmap.ts</code>.</footer>
</main>
</body>
</html>
`;
}

function main(): void {
	if (!existsSync(join(notesDir, indexFile))) {
		console.log(`roadmap: ${notesDir}/${indexFile} not found, page not generated`);
		return;
	}
	writeFileSync(outputFile, buildPage(notesDir, inlineFonts(), new Date().toISOString().slice(0, 10)));
	console.log(`roadmap: wrote ${outputFile}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
