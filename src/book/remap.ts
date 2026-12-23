/** Offset map from the book text with hash `from` to the text with hash `to` (B6), written by `python/remap.py`: unchanged runs as [oldStart, newStart, length], sorted. */
export interface Remap {
	from: string;
	to: string;
	blocks: [number, number, number][];
}

/**
 * `offset` in the text with hash `fromHash`, moved along the remap chain to the text with hash `toHash`; undefined when no chain connects them.
 * An offset in changed text lands where its replacement starts.
 */
export function remapOffset(remaps: readonly Remap[], fromHash: string, toHash: string, offset: number): number | undefined {
	const visited = new Set<string>();
	for (let hash = fromHash; hash !== toHash;) {
		const remap = remaps.find(entry => entry.from === hash);
		if (!remap || visited.has(hash)) return undefined;
		visited.add(hash);
		let mapped = 0;
		for (const [oldStart, newStart, length] of remap.blocks) {
			if (oldStart > offset) break;
			mapped = newStart + Math.min(offset - oldStart, length);
		}
		offset = mapped;
		hash = remap.to;
	}
	return offset;
}
