// Covers are stored as JPEG within these bounds, never enlarged; `src/python/add_book.py` uses the same values.
export const coverSize = { width: 400, height: 600 };
export const coverQuality = 85;

const lineChars = 14;
const maxLines = 6;
const margin = 30;
// shortcut: glyph width is estimated from character counts, not measured; measure with canvas if long words still overflow.
const charWidth = 0.55;

const escape = (text: string): string => text.replace(/[&<>"]/g, (char) => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' }[char]};`);

/** Greedy word wrap by character count; text beyond `maxLines` ends in an ellipsis. */
function wrap(text: string): string[] {
	const lines: string[] = [];
	for (const word of text.split(/\s+/).filter(Boolean)) {
		const last = lines.at(-1);
		if (last !== undefined && Array.from(`${last} ${word}`).length <= lineChars) lines[lines.length - 1] = `${last} ${word}`;
		else lines.push(word);
	}
	if (lines.length > maxLines) lines.splice(maxLines - 1, Infinity, `${lines[maxLines - 1]}…`);
	return lines;
}

// Font size that fits the longest line into the cover width, capped at `max`.
const fit = (lines: string[], max: number): number => Math.min(max, Math.floor((coverSize.width - 2 * margin) / (charWidth * Math.max(1, ...lines.map((line) => Array.from(line).length)))));

/** Typographic SVG cover for a book without one. The hue comes from the book id (FNV-1a hash), so it stays the same across reloads. */
export function fallbackCover(id: string, title: string, author: string): string {
	let hash = 0x811c9dc5;
	for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193);
	const hue = (hash >>> 0) % 360;
	const { width, height } = coverSize;
	const titleLines = wrap(title || 'Untitled');
	const titleSize = fit(titleLines, 48);
	const authorLine = Array.from(author).length > 40 ? `${Array.from(author).slice(0, 39).join('')}…` : author;
	const authorSize = fit([authorLine], 26);
	const titleTop = height * 0.3;
	const tspans = titleLines.map((line, i) => `<tspan x="${width / 2}" dy="${i ? '1.15em' : 0}">${escape(line)}</tspan>`).join('');
	// Lightness 28% keeps white text above 4.5:1 contrast for every hue.
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escape(title)}${author ? ` by ${escape(author)}` : ''}">`
		+ `<rect width="100%" height="100%" fill="hsl(${hue} 45% 28%)"/>`
		+ `<rect x="${margin / 2}" y="${margin / 2}" width="${width - margin}" height="${height - margin}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2"/>`
		+ `<text y="${titleTop}" fill="#fff" font-family="Georgia, serif" font-size="${titleSize}" font-weight="bold" text-anchor="middle">${tspans}</text>`
		+ (authorLine ? `<text x="${width / 2}" y="${height - margin * 2.5}" fill="#fff" fill-opacity=".85" font-family="Georgia, serif" font-size="${authorSize}" text-anchor="middle">${escape(authorLine)}</text>` : '')
		+ '</svg>';
}
