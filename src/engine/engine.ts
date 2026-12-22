// Align typed keys with book text while allowing mistakes and skipped passages.
// Each alignment row stores costs near the predicted cursor; the lowest cost selects the cursor position.
// A cell at (i, j) is the minimum cost of aligning typed[0..i) with text[anchor..j).
// When costs tie, the cursor stays closest to its predicted position.

/** Stored with each session; raise it when a change alters the alignment of the same keys. */
export const ENGINE_VERSION = 1;

// Persisted in raw op records (rawlog.ts): never renumber; values must stay below 8.
export const OP = {
	NONE: 0, // not typed yet
	MATCH: 1,
	SUB: 2,
	INS: 3, // extra typed char; lives on keys only, never in per-position ops
	DEL: 4, // missing reference char
	TRANS: 5, // two swapped chars, marks both positions
	SKIP: 6, // jumped by resync, not an error
	ALT: 7, // 1:N alternative (`ae` for `æ`)
} as const;
export type Op = (typeof OP)[keyof typeof OP];
export const OP_MASK = 0x0f;
/** Position flag: a wrong key at this position was erased later. One error per position. */
export const ERASED = 0x80;
export const BACKSPACE = 'BS';
export const WORD_DELETE = 'WD';

/** Typing map: reference char to accepted alternatives, 1:1 (`"` for `„`) or 1:N (`ae` for `æ`). */
export type Alternatives = Readonly<Record<string, readonly string[]>>;

export interface Tuning {
	forward: number; // band reach ahead of the predicted cursor
	maxWidth: number; // band width cap
	commitRun: number; // trailing matches that fix the DP anchor
	maxRows: number; // forced commit above this many open rows
	keepRows: number; // open rows kept by a forced commit
	lostRows: number; // lost when cost grows by at least this amount over this many rows
	resyncRun: number; // typed tail that must match exactly ahead to resync
	resyncReach: number; // how far ahead resync searches
}
export const DEFAULT_TUNING: Readonly<Tuning> = {
	forward: 32,
	maxWidth: 512,
	commitRun: 8,
	maxRows: 256,
	keepRows: 64,
	lostRows: 16,
	resyncRun: 12,
	resyncReach: 512,
};

/** Typed state of one chapter. The engine mutates it in place; keep it when leaving the chapter. */
export interface ChapterState {
	start: number; // chapter range [start, end) in the book text
	end: number;
	anchor: number; // DP anchor: positions before it are committed
	emittedEnd: number; // ops before this position were emitted; later ones come again as retype
	ops: Uint8Array; // committed op per position (index pos - start), plus ERASED
	keys: { code: number[]; t: number[]; pos: number[]; op: number[] }; // committed keystrokes, pos non-decreasing
	open: { code: number[]; t: number[] }; // uncommitted keystrokes, replayed on resume
}

export type OpEvent =
	| {
			type: 'op';
			op: Op;
			pos: number;
			expected: string;
			typed: string | null;
			t: number | null;
			erased: boolean;
			retype: boolean;
	  }
	| { type: 'rewind'; pos: number };

/** Physical key behind a keystroke. The engine never reads it; it passes through to the raw log. */
export interface PhysicalKey {
	code: string; // `KeyboardEvent.code`, '' when unknown
	shift: boolean;
	alt: boolean; // Alt or AltGr
	repeat: boolean;
	composed: boolean; // char came from an IME or dead-key composition
}

/** Raw keystroke log entry. `pos` is the cursor after the key; `key` is BACKSPACE or WORD_DELETE for those commands. */
export interface KeyEvent {
	t: number;
	key: string;
	pos: number;
	verdict: Op;
	physical?: PhysicalKey;
}

/** Display state of [from, from + ops.length): op per position plus ERASED; extras are typed chars inserted before pos. */
export interface View {
	from: number;
	anchor: number;
	ops: Uint8Array;
	extras: { pos: number; text: string }[];
	/** The wrong key typed at each substituted position, in position order. */
	substitutions: { pos: number; text: string }[];
}

interface Row {
	start: number;
	width: number;
	cursor: number;
	costs: Int32Array;
}

interface Step {
	op: Op;
	typedEnd: number;
	referenceEnd: number;
	keys: number;
}

interface CompiledMap {
	single: Uint16Array; // 0 = none, MULTIPLE_ALTERNATIVES = look in `singleChoices`
	singleChoices: Map<number, number[]>;
	hasMultiKey: Uint8Array;
	multiKey: Map<number, number[][]>;
}

const INFINITE_COST = 0x3fffffff;
const ERROR_COST = 2; // sub, ins, del and trans weigh the same
const JOINED_KEY = 0x40; // key flag: its op continues with the next key (first key of TRANS, non-final key of ALT)
const MULTIPLE_ALTERNATIVES = 0xffff;
const MAX_ALTERNATIVE_LENGTH = 3;
// Typed keys and reference chars consumed by each op, indexed by op.
// Alternative key counts depend on the matched sequence and are handled separately.
const KEY_COUNTS: Record<Op, number> = {
	[OP.NONE]: 0, [OP.MATCH]: 1, [OP.SUB]: 1, [OP.INS]: 1,
	[OP.DEL]: 0, [OP.TRANS]: 2, [OP.SKIP]: 0, [OP.ALT]: 0,
};
const REFERENCE_COUNTS: Record<Op, number> = {
	[OP.NONE]: 0, [OP.MATCH]: 1, [OP.SUB]: 1, [OP.INS]: 0,
	[OP.DEL]: 1, [OP.TRANS]: 2, [OP.SKIP]: 0, [OP.ALT]: 1,
};

function compileAlternatives(alternatives: Alternatives): CompiledMap {
	const compiled: CompiledMap = {
		single: new Uint16Array(65536),
		singleChoices: new Map(),
		hasMultiKey: new Uint8Array(65536),
		multiKey: new Map(),
	};
	for (const [character, list] of Object.entries(alternatives)) {
		if (character.length !== 1) {
			throw new RangeError(`Typing map key must be one UTF-16 char: ${JSON.stringify(character)}`);
		}
		const reference = character.charCodeAt(0);
		for (const alternative of list) {
			if (alternative.length < 1 || alternative.length > MAX_ALTERNATIVE_LENGTH || /[\0￿]/.test(alternative)) {
				throw new RangeError(`Bad alternative for ${JSON.stringify(character)}: ${JSON.stringify(alternative)}`);
			}
			const codes = Array.from(alternative, (character) => character.charCodeAt(0));
			if (codes.length > 1) {
				compiled.hasMultiKey[reference] = 1;
				const known = compiled.multiKey.get(reference);
				if (known) {
					known.push(codes);
				}
				else {
					compiled.multiKey.set(reference, [codes]);
				}
				continue;
			}
			const code = codes[0]!;
			const current = compiled.single[reference]!;
			if (current === 0) {
				compiled.single[reference] = code;
			}
			else if (current === MULTIPLE_ALTERNATIVES) {
				compiled.singleChoices.get(reference)!.push(code);
			}
			else if (current !== code) {
				compiled.singleChoices.set(reference, [current, code]);
				compiled.single[reference] = MULTIPLE_ALTERNATIVES;
			}
		}
	}
	return compiled;
}

const isError = (op: number): boolean => op === OP.SUB || op === OP.INS || op === OP.TRANS;

export class Engine {
	readonly text: string;
	readonly chapterStart: number;
	readonly chapterEnd: number;
	private readonly tuning: Tuning;
	private alternatives: CompiledMap;
	private readonly chapterState: ChapterState;
	private anchor: number;
	private typed: number[];
	private times: number[];
	private rows: Row[] = [];
	private pool: Row[] = [];
	private alternativeLength = 0; // keys of the alternative matched by the last traceOperation() that returned ALT
	private outOps: OpEvent[] = [];
	private outKeys: KeyEvent[] = [];

	/** `text` is the whole book; only `chapter` [start, end) is typed. */
	constructor(
		text: string,
		options: {
			chapter: readonly [number, number];
			alternatives?: Alternatives;
			state?: ChapterState;
			tuning?: Partial<Tuning>;
		},
	) {
		const [start, end] = options.chapter;
		if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > end || end > text.length) {
			throw new RangeError(`Bad chapter range ${start}..${end}`);
		}
		this.text = text;
		this.chapterStart = start;
		this.chapterEnd = end;
		this.tuning = { ...DEFAULT_TUNING, ...options.tuning };
		this.alternatives = compileAlternatives(options.alternatives ?? {});
		const savedState = options.state;
		if (savedState) {
			if (savedState.start !== start || savedState.end !== end || savedState.ops.length !== end - start || savedState.anchor < start || savedState.anchor > end) {
				throw new RangeError('Chapter state does not match the chapter range');
			}
			this.chapterState = savedState;
		}
		else {
			this.chapterState = {
				start,
				end,
				anchor: start,
				emittedEnd: start,
				ops: new Uint8Array(end - start),
				keys: { code: [], t: [], pos: [], op: [] },
				open: { code: [], t: [] },
			};
		}
		this.anchor = this.chapterState.anchor;
		this.typed = this.chapterState.open.code.slice();
		this.times = this.chapterState.open.t.slice();
		this.rebuildAlignment();
	}

	/** Swap the typing map; keys already typed keep their verdicts. */
	setAlternatives(alternatives: Alternatives): void {
		this.alternatives = compileAlternatives(alternatives);
	}

	/** Global position of the next char to type. */
	cursor(): number {
		return this.rows[this.rows.length - 1]!.cursor;
	}

	/** Feed one typed UTF-16 char (Enter is "\n"). Returns the cursor and the verdict for this key. */
	key(character: string, timestamp: number, physical?: PhysicalKey): { cursor: number; op: Op } {
		if (character.length !== 1) {
			throw new RangeError(`key() takes one UTF-16 char, got ${JSON.stringify(character)}`);
		}
		const code = character.charCodeAt(0);
		const { commitRun, lostRows, maxRows, keepRows } = this.tuning;
		this.typed.push(code);
		this.times.push(timestamp);
		this.appendAlignmentRow(code);
		const rowIndex = this.rows.length - 1;
		const cursorPosition = this.rows[rowIndex]!.cursor;
		const op = this.traceLastKey(rowIndex, cursorPosition).op;
		// A stable run makes the earlier alignment safe to commit.
		if (rowIndex >= 2 * commitRun && this.trailingMatches(rowIndex, cursorPosition, commitRun)) {
			this.commit(rowIndex - commitRun, cursorPosition - commitRun);
		}
		else if (rowIndex >= lostRows && this.lost(rowIndex, cursorPosition) && this.resync(rowIndex, cursorPosition)) {
			// jumped ahead
		}
		else if (rowIndex > maxRows) {
			const [row, position] = this.traceBackToRow(rowIndex, cursorPosition, rowIndex - keepRows);
			this.commit(row, position);
		}
		const cursor = this.cursor();
		this.pushKey({ t: timestamp, key: character, pos: cursor, verdict: op }, physical);
		return { cursor, op };
	}

	finishChapter(): void {
		if (this.cursor() === this.chapterEnd) this.commit(this.typed.length, this.chapterEnd);
	}

	/** Commits the open keys at the current alignment, so their ops are emitted before progress moves elsewhere (U11.2). */
	commitTyped(): void {
		if (this.typed.length) this.commit(this.typed.length, this.cursor());
	}

	/** Erase the last key. Reaches the chapter start; returns false there. */
	backspace(timestamp: number, physical?: PhysicalKey): boolean {
		if (!this.erase()) return false;
		this.pushKey({ t: timestamp, key: BACKSPACE, pos: this.cursor(), verdict: OP.NONE }, physical);
		return true;
	}

	/** Erase trailing whitespace, then typed chars back to the previous whitespace (Ctrl+Backspace). Returns false at the chapter start. */
	deleteWord(timestamp: number, physical?: PhysicalKey): boolean {
		let inWord = false;
		let erased = false;
		for (let code = this.lastTypedCode(); code !== undefined; code = this.lastTypedCode()) {
			const whitespace = /\s/.test(String.fromCharCode(code));
			if (inWord && whitespace) break;
			if (!whitespace) inWord = true;
			if (!this.erase()) break;
			erased = true;
		}
		if (erased) this.pushKey({ t: timestamp, key: WORD_DELETE, pos: this.cursor(), verdict: OP.NONE }, physical);
		return erased;
	}

	private pushKey(event: KeyEvent, physical: PhysicalKey | undefined): void {
		// Only when known, so events without a DOM source keep their plain shape.
		if (physical) event.physical = physical;
		this.outKeys.push(event);
	}

	/** Char code of the key a backspace would erase next. */
	private lastTypedCode(): number | undefined {
		return this.typed.at(-1) ?? this.chapterState.keys.code.at(-1);
	}

	private erase(): boolean {
		const rowIndex = this.rows.length - 1;
		if (rowIndex > 0) {
			const lastStep = this.traceLastKey(rowIndex, this.rows[rowIndex]!.cursor);
			if (isError(lastStep.op)) {
				this.markErased(lastStep.op === OP.INS ? lastStep.referenceEnd : lastStep.referenceEnd - 1);
			}
			this.pool.push(this.rows.pop()!);
			this.typed.pop();
			this.times.pop();
		}
		else if (this.anchor > this.chapterStart) {
			this.uncommit();
		}
		else {
			return false;
		}
		return true;
	}

	/** Display state of [from, to), clamped to the chapter. Includes the open (uncommitted) region. */
	view(from: number, to: number): View {
		const { chapterStart, chapterEnd } = this;
		from = Math.min(Math.max(from, chapterStart), chapterEnd);
		to = Math.min(Math.max(to, from), chapterEnd);
		const ops = this.chapterState.ops.slice(from - chapterStart, to - chapterStart);
		const extras: View['extras'] = [];
		const substitutions: View['substitutions'] = [];
		const isInView = (position: number): boolean => position >= from && (position < to || position === chapterEnd);
		const addExtra = (pos: number, code: number): void => {
			const last = extras[extras.length - 1];
			if (last && last.pos === pos) {
				last.text += String.fromCharCode(code);
			}
			else {
				extras.push({ pos, text: String.fromCharCode(code) });
			}
		};
		const committedKeys = this.chapterState.keys;
		let searchStart = 0;
		let searchEnd = committedKeys.pos.length;
		while (searchStart < searchEnd) {
			const middle = (searchStart + searchEnd) >> 1;
			if (committedKeys.pos[middle]! < from) {
				searchStart = middle + 1;
			}
			else {
				searchEnd = middle;
			}
		}
		for (let keyIndex = searchStart; keyIndex < committedKeys.pos.length && isInView(committedKeys.pos[keyIndex]!); keyIndex++) {
			const op = committedKeys.op[keyIndex]! & OP_MASK;
			if (op === OP.INS) {
				addExtra(committedKeys.pos[keyIndex]!, committedKeys.code[keyIndex]!);
			}
			else if (op === OP.SUB && committedKeys.pos[keyIndex]! < to) {
				substitutions.push({ pos: committedKeys.pos[keyIndex]!, text: String.fromCharCode(committedKeys.code[keyIndex]!) });
			}
		}
		// Overlay the current alignment on the committed chapter state.
		for (const step of this.traceAlignment(this.rows.length - 1, this.cursor())) {
			if (step.op === OP.INS) {
				if (isInView(step.referenceEnd)) {
					addExtra(step.referenceEnd, this.typed[step.typedEnd - 1]!);
				}
				continue;
			}
			if (step.op === OP.SUB && step.referenceEnd - 1 >= from && step.referenceEnd - 1 < to) {
				substitutions.push({ pos: step.referenceEnd - 1, text: String.fromCharCode(this.typed[step.typedEnd - 1]!) });
			}
			for (let position = step.referenceEnd - REFERENCE_COUNTS[step.op]; position < step.referenceEnd; position++) {
				if (position >= from && position < to) {
					ops[position - from] = step.op | (ops[position - from]! & ERASED);
				}
			}
		}
		return { from, anchor: this.anchor, ops, extras, substitutions };
	}

	/** Committed op events (incl. rewind and retype) and raw keystrokes since the last drain. */
	drain(): { ops: OpEvent[]; keys: KeyEvent[] } {
		const out = { ops: this.outOps, keys: this.outKeys };
		this.outOps = [];
		this.outKeys = [];
		return out;
	}

	/** Chapter typed state; pass it as `state` to resume. Live: it keeps changing while this engine is used. */
	state(): ChapterState {
		this.chapterState.anchor = this.anchor;
		this.chapterState.open = { code: this.typed.slice(), t: this.times.slice() };
		return this.chapterState;
	}

	private matches(typed: number, reference: number): boolean {
		const alternative = this.alternatives.single[reference]!;
		return typed === reference || (alternative !== 0 && (alternative === MULTIPLE_ALTERNATIVES ? this.alternatives.singleChoices.get(reference)!.includes(typed) : alternative === typed));
	}

	private newRow(): Row {
		return this.pool.pop() ?? { start: 0, width: 0, cursor: 0, costs: new Int32Array(this.tuning.maxWidth + 1) };
	}

	private alignmentCost(typedCount: number, textPosition: number): number {
		const row = this.rows[typedCount]!;
		const index = textPosition - row.start;
		return index >= 0 && index < row.width ? row.costs[index]! : INFINITE_COST;
	}

	private rebuildAlignment(): void {
		for (const row of this.rows) {
			this.pool.push(row);
		}
		const anchor = this.anchor;
		const initialRow = this.newRow();
		initialRow.start = anchor;
		initialRow.width = Math.min(this.chapterEnd, anchor + this.tuning.forward) - anchor + 1;
		initialRow.cursor = anchor;
		for (let index = 0; index < initialRow.width; index++) {
			initialRow.costs[index] = index * ERROR_COST;
		}
		this.rows = [initialRow];
		for (const code of this.typed) {
			this.appendAlignmentRow(code);
		}
	}

	// Each row aligns the typed keys so far with candidate positions in the reference text.
	private appendAlignmentRow(code: number): void {
		const { text, anchor, rows } = this;
		const hasMultiKey = this.alternatives.hasMultiKey;
		const typedCount = rows.length;
		const previousRow = rows[typedCount - 1]!;
		const twoRowsBack = typedCount >= 2 ? rows[typedCount - 2]! : null;
		const previousCode = typedCount >= 2 ? this.typed[typedCount - 2]! : -1;
		const predicted = previousRow.cursor + 1;
		const bandEnd = Math.min(this.chapterEnd, predicted + this.tuning.forward);
		const bandStart = Math.max(anchor, bandEnd - this.tuning.maxWidth + 1);
		const width = bandEnd - bandStart + 1;
		const row = this.newRow();
		row.start = bandStart;
		row.width = width;
		const costs = row.costs;
		const previousCosts = previousRow.costs;
		const previousStart = previousRow.start;
		const previousWidth = previousRow.width;
		let costFromLeft = INFINITE_COST;
		let lowestCost = INFINITE_COST;
		let bestPosition = bandStart;
		// Compare insertion, match, deletion, transposition, and multi-key alternatives within the band.
		for (let index = 0; index < width; index++) {
			const textPosition = bandStart + index;
			let previousIndex = textPosition - previousStart;
			let cost = previousIndex >= 0 && previousIndex < previousWidth ? previousCosts[previousIndex]! + ERROR_COST : INFINITE_COST;
			if (textPosition > anchor) {
				const referenceCode = text.charCodeAt(textPosition - 1);
				previousIndex--;
				if (previousIndex >= 0 && previousIndex < previousWidth) {
					const matchCost = previousCosts[previousIndex]! + (this.matches(code, referenceCode) ? 0 : ERROR_COST);
					if (matchCost < cost) {
						cost = matchCost;
					}
				}
				if (costFromLeft + ERROR_COST < cost) {
					cost = costFromLeft + ERROR_COST;
				}
				if (twoRowsBack && textPosition >= anchor + 2 && code !== previousCode && this.matches(code, text.charCodeAt(textPosition - 2)) && this.matches(previousCode, referenceCode)) {
					const earlierIndex = textPosition - 2 - twoRowsBack.start;
					if (earlierIndex >= 0 && earlierIndex < twoRowsBack.width && twoRowsBack.costs[earlierIndex]! + ERROR_COST < cost) {
						cost = twoRowsBack.costs[earlierIndex]! + ERROR_COST;
					}
				}
				if (hasMultiKey[referenceCode]) {
					const alternativeCost = this.multiKeyCost(typedCount, textPosition);
					if (alternativeCost < cost) {
						cost = alternativeCost;
					}
				}
			}
			if (cost > INFINITE_COST) {
				cost = INFINITE_COST;
			}
			costs[index] = cost;
			costFromLeft = cost;
			if (cost < lowestCost || (cost === lowestCost && Math.abs(textPosition - predicted) < Math.abs(bestPosition - predicted))) {
				lowestCost = cost;
				bestPosition = textPosition;
			}
		}
		row.cursor = bestPosition;
		rows.push(row);
	}

	// Find the cost of matching one reference character with a multi-key alternative; remember its length for backtracking.
	private multiKeyCost(row: number, position: number): number {
		let best = INFINITE_COST;
		for (const alternative of this.alternatives.multiKey.get(this.text.charCodeAt(position - 1))!) {
			const length = alternative.length;
			if (length > row) {
				continue;
			}
			let matched = 0;
			while (matched < length && this.typed[row - length + matched] === alternative[matched]) {
				matched++;
			}
			if (matched === length) {
				const cost = this.alignmentCost(row - length, position - 1);
				if (cost < best) {
					best = cost;
					this.alternativeLength = length;
				}
			}
		}
		return best;
	}

	// Prefer matches over alternatives, substitutions, transpositions, extra keys, and missing characters when costs tie.
	private traceOperation(typedCount: number, textPosition: number): Op {
		const cost = this.alignmentCost(typedCount, textPosition);
		const { anchor, text, typed } = this;
		if (typedCount > 0 && textPosition > anchor) {
			const referenceCode = text.charCodeAt(textPosition - 1);
			const charactersMatch = this.matches(typed[typedCount - 1]!, referenceCode);
			if (charactersMatch && this.alignmentCost(typedCount - 1, textPosition - 1) === cost) {
				return OP.MATCH;
			}
			if (this.alternatives.hasMultiKey[referenceCode] && this.multiKeyCost(typedCount, textPosition) === cost) {
				return OP.ALT;
			}
			if (!charactersMatch && this.alignmentCost(typedCount - 1, textPosition - 1) + ERROR_COST === cost) {
				return OP.SUB;
			}
		}
		if (
			typedCount >= 2 &&
			textPosition >= anchor + 2 &&
			typed[typedCount - 1] !== typed[typedCount - 2] &&
			this.matches(typed[typedCount - 1]!, text.charCodeAt(textPosition - 2)) &&
			this.matches(typed[typedCount - 2]!, text.charCodeAt(textPosition - 1)) &&
			this.alignmentCost(typedCount - 2, textPosition - 2) + ERROR_COST === cost
		) {
			return OP.TRANS;
		}
		if (typedCount > 0 && this.alignmentCost(typedCount - 1, textPosition) + ERROR_COST === cost) {
			return OP.INS;
		}
		if (textPosition > anchor && this.alignmentCost(typedCount, textPosition - 1) + ERROR_COST === cost) {
			return OP.DEL;
		}
		throw new Error(`Backtrace stuck at ${typedCount},${textPosition}`);
	}

	private keysConsumed(op: Op): number {
		return op === OP.ALT ? this.alternativeLength : KEY_COUNTS[op];
	}

	// Trace back to the anchor, then return the alignment in typing order.
	private traceAlignment(typedCount: number, textPosition: number): Step[] {
		const steps: Step[] = [];
		while (typedCount > 0 || textPosition > this.anchor) {
			const op = this.traceOperation(typedCount, textPosition);
			const keys = this.keysConsumed(op);
			steps.push({ op, typedEnd: typedCount, referenceEnd: textPosition, keys });
			typedCount -= keys;
			textPosition -= REFERENCE_COUNTS[op];
		}
		return steps.reverse();
	}

	// Trace back until the requested number of typed keys remains.
	// A multi-key operation can cross the target, so the returned row may be earlier.
	private traceBackToRow(typedCount: number, cursor: number, target: number): [number, number] {
		let textPosition = cursor;
		while (typedCount > target) {
			const op = this.traceOperation(typedCount, textPosition);
			typedCount -= this.keysConsumed(op);
			textPosition -= REFERENCE_COUNTS[op];
		}
		return [typedCount, textPosition];
	}

	// Missing characters consume no key, so trace past them to find the last typed key.
	private traceLastKey(typedCount: number, cursor: number): Step {
		let textPosition = cursor;
		for (;;) {
			const op = this.traceOperation(typedCount, textPosition);
			if (op !== OP.DEL) {
				return { op, typedEnd: typedCount, referenceEnd: textPosition, keys: this.keysConsumed(op) };
			}
			textPosition--;
		}
	}

	private trailingMatches(row: number, position: number, length: number): boolean {
		if (row < length || position - length < this.anchor || this.alignmentCost(row, position) !== this.alignmentCost(row - length, position - length)) {
			return false;
		}
		for (let offset = 1; offset <= length; offset++) {
			if (!this.matches(this.typed[row - offset]!, this.text.charCodeAt(position - offset))) {
				return false;
			}
		}
		return true;
	}

	// Rising costs and a mismatched tail suggest the alignment has lost track of the text.
	// A cost increase of at least one per key corresponds to half the window being errors.
	private lost(row: number, cursor: number): boolean {
		const window = this.tuning.lostRows;
		const earlierRow = this.rows[row - window]!;
		return this.alignmentCost(row, cursor) - earlierRow.costs[earlierRow.cursor - earlierRow.start]! >= window && !this.trailingMatches(row, cursor, this.tuning.resyncRun);
	}

	// Recover by finding the typed tail ahead in the text and marking the intervening text as skipped.
	private resync(row: number, cursor: number): boolean {
		const runLength = this.tuning.resyncRun;
		const searchEnd = Math.min(this.chapterEnd, cursor + this.tuning.resyncReach);
		outer: for (let position = cursor + 1; position <= searchEnd; position++) {
			if (position - runLength < this.anchor) {
				continue;
			}
			for (let offset = 1; offset <= runLength; offset++) {
				if (!this.matches(this.typed[row - offset]!, this.text.charCodeAt(position - offset))) {
					continue outer;
				}
			}
			const [commitRow, commitPosition] = this.traceBackToRow(row, cursor, row - runLength);
			if (position - runLength <= commitPosition) {
				return false; // match is not ahead of the aligned path: the DP handles it
			}
			this.commit(commitRow, commitPosition, position - runLength);
			return true;
		}
		return false;
	}

	// Save the chosen alignment and any skipped text, then rebuild the remaining open keys.
	private commit(typedCount: number, referencePosition: number, newAnchor = referencePosition): void {
		for (const step of this.traceAlignment(typedCount, referencePosition)) {
			const { op, typedEnd, referenceEnd, keys } = step;
			const firstKey = typedEnd - keys;
			if (op === OP.INS) {
				this.commitKey(firstKey, referenceEnd, op, 0);
				this.emit(op, referenceEnd, firstKey, 1);
				continue;
			}
			const referenceCount = REFERENCE_COUNTS[op];
			for (let offset = 0; offset < keys; offset++) {
				// Transposed keys occupy separate positions; alternative keys share one position.
				this.commitKey(firstKey + offset, op === OP.TRANS ? referenceEnd - 2 + offset : referenceEnd - 1, op, offset < keys - 1 ? JOINED_KEY : 0);
			}
			for (let offset = 0; offset < referenceCount; offset++) {
				const position = referenceEnd - referenceCount + offset;
				this.setOp(position, op);
				if (op === OP.TRANS) {
					this.emit(op, position, firstKey + offset, 1);
				}
				else {
					this.emit(op, position, firstKey, keys);
				}
			}
		}
		for (let position = referencePosition; position < newAnchor; position++) {
			this.setOp(position, OP.SKIP);
			this.emit(OP.SKIP, position, 0, 0);
		}
		this.chapterState.emittedEnd = Math.max(this.chapterState.emittedEnd, newAnchor);
		this.anchor = newAnchor;
		this.typed = this.typed.slice(typedCount);
		this.times = this.times.slice(typedCount);
		this.rebuildAlignment();
	}

	// Backspace behind the anchor: pop the last committed key, re-anchor after the previous one. No replay.
	private uncommit(): void {
		const committedKeys = this.chapterState.keys;
		if (committedKeys.pos.length > 0) {
			const op = committedKeys.op.pop()! & OP_MASK;
			const position = committedKeys.pos.pop()!;
			committedKeys.code.pop();
			committedKeys.t.pop();
			if (isError(op)) {
				this.markErased(position);
			}
			// Keys joined with the popped one (first half of a transposition, start of `ae`) go back to the open region.
			while (committedKeys.op.length > 0 && (committedKeys.op[committedKeys.op.length - 1]! & JOINED_KEY) !== 0) {
				this.typed.unshift(committedKeys.code.pop()!);
				this.times.unshift(committedKeys.t.pop()!);
				committedKeys.pos.pop();
				committedKeys.op.pop();
			}
		}
		const lastKey = committedKeys.pos.length - 1;
		const newStart = lastKey < 0 ? this.chapterStart : committedKeys.pos[lastKey]! + ((committedKeys.op[lastKey]! & OP_MASK) === OP.INS ? 0 : 1);
		const ops = this.chapterState.ops;
		for (let position = newStart; position < this.anchor; position++) {
			ops[position - this.chapterStart]! &= ERASED;
		}
		this.anchor = newStart;
		const previousEvent = this.outOps[this.outOps.length - 1];
		if (previousEvent && previousEvent.type === 'rewind') {
			previousEvent.pos = newStart; // hold-to-wipe: one rewind per drain
		}
		else {
			this.outOps.push({ type: 'rewind', pos: newStart });
		}
		this.rebuildAlignment();
	}

	private commitKey(typedIndex: number, position: number, op: Op, flag: number): void {
		const committedKeys = this.chapterState.keys;
		committedKeys.code.push(this.typed[typedIndex]!);
		committedKeys.t.push(this.times[typedIndex]!);
		committedKeys.pos.push(position);
		committedKeys.op.push(op | flag);
	}

	private setOp(pos: number, op: Op): void {
		const ops = this.chapterState.ops;
		const index = pos - this.chapterStart;
		ops[index] = op | (ops[index]! & ERASED);
	}

	private markErased(pos: number): void {
		if (pos >= this.chapterStart && pos < this.chapterEnd) {
			this.chapterState.ops[pos - this.chapterStart]! |= ERASED;
		}
	}

	// Report the typed keys and flags associated with a reference position.
	private emit(op: Op, pos: number, firstKey: number, keyCount: number): void {
		const hasReferencePosition = op !== OP.INS && pos < this.chapterEnd;
		this.outOps.push({
			type: 'op',
			op,
			pos,
			expected: pos < this.chapterEnd ? this.text.charAt(pos) : '',
			typed: keyCount > 0 ? String.fromCharCode(...this.typed.slice(firstKey, firstKey + keyCount)) : null,
			t: keyCount > 0 ? this.times[firstKey + keyCount - 1]! : null,
			erased: hasReferencePosition && (this.chapterState.ops[pos - this.chapterStart]! & ERASED) !== 0,
			retype: pos < this.chapterState.emittedEnd,
		});
	}
}
