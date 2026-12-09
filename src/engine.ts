// Forgiving typing alignment over a whole book: incremental banded semi-global OSA-Damerau DP.
// D[i][j] = min cost of aligning typed[0..i) with text[anchor..j). Cursor = argmin_j of the last row.
// Pure module: no DOM, no storage. Spec: roadmap typing-engine.md (E1, E2, E3, E4).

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

/** Typing map: reference char to accepted alternatives, 1:1 (`"` for `„`) or 1:N (`ae` for `æ`). */
export type Alternatives = Readonly<Record<string, readonly string[]>>;

export interface Tuning {
	forward: number; // F: band reach ahead of the predicted cursor
	maxWidth: number; // Wmax: band width cap
	commitRun: number; // K: trailing matches that fix the DP anchor
	maxRows: number; // forced commit above this many open rows
	keepRows: number; // open rows kept by a forced commit
	lostRows: number; // L: lost when cost grew >= L over the last L rows
	resyncRun: number; // S: typed tail that must match exactly ahead to resync
	resyncReach: number; // R: how far ahead resync searches
}
export const DEFAULT_TUNING: Readonly<Tuning> = {
	forward: 32,
	maxWidth: 512,
	commitRun: 8,
	maxRows: 256,
	keepRows: 64,
	lostRows: 16,
	resyncRun: 12, // 8 jumped falsely on real text: garbage + "ed with " matched "delighted with " ahead (P2 fuzz)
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

/** Raw keystroke log entry. `pos` is the cursor after the key; `key` is BACKSPACE for a backspace. */
export interface KeyEvent {
	t: number;
	key: string;
	pos: number;
	verdict: Op;
}

/** Display state of [from, from + ops.length): op per position plus ERASED; extras are typed chars inserted before pos. */
export interface View {
	from: number;
	ops: Uint8Array;
	extras: { pos: number; text: string }[];
}

interface Row {
	lo: number;
	w: number;
	cur: number;
	c: Int32Array;
}

interface Step {
	op: Op;
	i: number;
	j: number;
	keys: number;
}

interface CompiledMap {
	alt1: Uint16Array; // single-char alternative per reference char, 0 = none, MANY = look in `many`
	many: Map<number, number[]>;
	hasMulti: Uint8Array;
	multi: Map<number, number[][]>;
}

const INF = 0x3fffffff;
const COST = 2; // sub, ins, del and trans weigh the same (decision 2026-12-08)
const JOIN = 0x40; // key flag: its op continues with the next key (first key of TRANS, non-final key of ALT)
const MANY = 0xffff;
const MAX_ALT = 3;
// Typed keys and reference chars consumed by each op, indexed by op.
const KEYS = [0, 1, 1, 1, 0, 2, 0, 0];
const REFS = [0, 1, 1, 0, 1, 2, 0, 1];

function compileAlternatives(alternatives: Alternatives): CompiledMap {
	const m: CompiledMap = {
		alt1: new Uint16Array(65536),
		many: new Map(),
		hasMulti: new Uint8Array(65536),
		multi: new Map(),
	};
	for (const [ch, list] of Object.entries(alternatives)) {
		if (ch.length !== 1) {
			throw new RangeError(`Typing map key must be one UTF-16 char: ${JSON.stringify(ch)}`);
		}
		const r = ch.charCodeAt(0);
		for (const a of list) {
			if (a.length < 1 || a.length > MAX_ALT || /[\0￿]/.test(a)) {
				throw new RangeError(`Bad alternative for ${JSON.stringify(ch)}: ${JSON.stringify(a)}`);
			}
			const codes = Array.from(a, (x) => x.charCodeAt(0));
			if (codes.length > 1) {
				m.hasMulti[r] = 1;
				const known = m.multi.get(r);
				if (known) {
					known.push(codes);
				}
				else {
					m.multi.set(r, [codes]);
				}
				continue;
			}
			const c = codes[0]!;
			const cur = m.alt1[r]!;
			if (cur === 0) {
				m.alt1[r] = c;
			}
			else if (cur === MANY) {
				m.many.get(r)!.push(c);
			}
			else if (cur !== c) {
				m.many.set(r, [cur, c]);
				m.alt1[r] = MANY;
			}
		}
	}
	return m;
}

const isError = (op: number): boolean => op === OP.SUB || op === OP.INS || op === OP.TRANS;

export class Engine {
	readonly text: string;
	readonly chapterStart: number;
	readonly chapterEnd: number;
	private readonly tune: Tuning;
	private readonly map: CompiledMap;
	private readonly st: ChapterState;
	private start: number;
	private typed: number[];
	private times: number[];
	private rows: Row[] = [];
	private pool: Row[] = [];
	private altLen = 0; // keys of the alternative matched by the last step() that returned ALT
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
		this.tune = { ...DEFAULT_TUNING, ...options.tuning };
		this.map = compileAlternatives(options.alternatives ?? {});
		const st = options.state;
		if (st) {
			if (st.start !== start || st.end !== end || st.ops.length !== end - start || st.anchor < start || st.anchor > end) {
				throw new RangeError('Chapter state does not match the chapter range');
			}
			this.st = st;
		}
		else {
			this.st = {
				start,
				end,
				anchor: start,
				emittedEnd: start,
				ops: new Uint8Array(end - start),
				keys: { code: [], t: [], pos: [], op: [] },
				open: { code: [], t: [] },
			};
		}
		this.start = this.st.anchor;
		this.typed = this.st.open.code.slice();
		this.times = this.st.open.t.slice();
		this.rebuild();
	}

	/** Global position of the next char to type. */
	cursor(): number {
		return this.rows[this.rows.length - 1]!.cur;
	}

	/** Feed one typed UTF-16 char (Enter is "\n"). Returns the cursor and the verdict for this key. */
	key(ch: string, t: number): { cursor: number; op: Op } {
		if (ch.length !== 1) {
			throw new RangeError(`key() takes one UTF-16 char, got ${JSON.stringify(ch)}`);
		}
		const code = ch.charCodeAt(0);
		const { commitRun: K, lostRows: L, maxRows, keepRows } = this.tune;
		this.typed.push(code);
		this.times.push(t);
		this.push(code);
		const n = this.rows.length - 1;
		const cur = this.rows[n]!.cur;
		const op = this.lastKeyStep(n, cur).op;
		if (n >= 2 * K && this.trailingMatches(n, cur, K)) {
			this.commit(n - K, cur - K);
		}
		else if (n >= L && this.lost(n, cur) && this.resync(n, cur)) {
			// jumped ahead
		}
		else if (n > maxRows) {
			const [i, j] = this.pointAt(n, cur, n - keepRows);
			this.commit(i, j);
		}
		const cursor = this.cursor();
		this.outKeys.push({ t, key: ch, pos: cursor, verdict: op });
		return { cursor, op };
	}

	/** Erase the last key. Reaches the chapter start; returns false there. */
	backspace(t: number): boolean {
		const n = this.rows.length - 1;
		if (n > 0) {
			const s = this.lastKeyStep(n, this.rows[n]!.cur);
			if (isError(s.op)) {
				this.markErased(s.op === OP.INS ? s.j : s.j - 1);
			}
			this.pool.push(this.rows.pop()!);
			this.typed.pop();
			this.times.pop();
		}
		else if (this.start > this.chapterStart) {
			this.uncommit();
		}
		else {
			return false;
		}
		this.outKeys.push({ t, key: BACKSPACE, pos: this.cursor(), verdict: OP.NONE });
		return true;
	}

	/** Display state of [from, to), clamped to the chapter. Includes the open (uncommitted) region. */
	view(from: number, to: number): View {
		const cs = this.chapterStart;
		const ce = this.chapterEnd;
		from = Math.min(Math.max(from, cs), ce);
		to = Math.min(Math.max(to, from), ce);
		const ops = this.st.ops.slice(from - cs, to - cs);
		const extras: View['extras'] = [];
		const inRange = (pos: number): boolean => pos >= from && (pos < to || pos === ce);
		const addExtra = (pos: number, code: number): void => {
			const last = extras[extras.length - 1];
			if (last && last.pos === pos) {
				last.text += String.fromCharCode(code);
			}
			else {
				extras.push({ pos, text: String.fromCharCode(code) });
			}
		};
		const k = this.st.keys;
		let lo = 0;
		let hi = k.pos.length;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (k.pos[mid]! < from) {
				lo = mid + 1;
			}
			else {
				hi = mid;
			}
		}
		for (let x = lo; x < k.pos.length && inRange(k.pos[x]!); x++) {
			if ((k.op[x]! & OP_MASK) === OP.INS) {
				addExtra(k.pos[x]!, k.code[x]!);
			}
		}
		for (const s of this.path(this.rows.length - 1, this.cursor())) {
			if (s.op === OP.INS) {
				if (inRange(s.j)) {
					addExtra(s.j, this.typed[s.i - 1]!);
				}
				continue;
			}
			for (let p = s.j - REFS[s.op]!; p < s.j; p++) {
				if (p >= from && p < to) {
					ops[p - from] = s.op | (ops[p - from]! & ERASED);
				}
			}
		}
		return { from, ops, extras };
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
		this.st.anchor = this.start;
		this.st.open = { code: this.typed.slice(), t: this.times.slice() };
		return this.st;
	}

	private eq(t: number, r: number): boolean {
		const a = this.map.alt1[r]!;
		return t === r || (a !== 0 && (a === MANY ? this.map.many.get(r)!.includes(t) : a === t));
	}

	private newRow(): Row {
		return this.pool.pop() ?? { lo: 0, w: 0, cur: 0, c: new Int32Array(this.tune.maxWidth + 1) };
	}

	private get(i: number, j: number): number {
		const r = this.rows[i]!;
		const k = j - r.lo;
		return k >= 0 && k < r.w ? r.c[k]! : INF;
	}

	private rebuild(): void {
		for (const r of this.rows) {
			this.pool.push(r);
		}
		const start = this.start;
		const r0 = this.newRow();
		r0.lo = start;
		r0.w = Math.min(this.chapterEnd, start + this.tune.forward) - start + 1;
		r0.cur = start;
		for (let k = 0; k < r0.w; k++) {
			r0.c[k] = k * COST;
		}
		this.rows = [r0];
		for (const code of this.typed) {
			this.push(code);
		}
	}

	// Append the DP row for typed[i - 1] (already pushed to this.typed).
	private push(code: number): void {
		const { text, start, rows } = this;
		const hasMulti = this.map.hasMulti;
		const i = rows.length;
		const prev = rows[i - 1]!;
		const prev2 = i >= 2 ? rows[i - 2]! : null;
		const prevCode = i >= 2 ? this.typed[i - 2]! : -1;
		const pred = prev.cur + 1;
		const hi = Math.min(this.chapterEnd, pred + this.tune.forward);
		const lo = Math.max(start, hi - this.tune.maxWidth + 1);
		const w = hi - lo + 1;
		const row = this.newRow();
		row.lo = lo;
		row.w = w;
		const c = row.c;
		const pc = prev.c;
		const plo = prev.lo;
		const pw = prev.w;
		let left = INF;
		let best = INF;
		let bestJ = lo;
		for (let k = 0; k < w; k++) {
			const j = lo + k;
			let pk = j - plo;
			let v = pk >= 0 && pk < pw ? pc[pk]! + COST : INF;
			if (j > start) {
				const r = text.charCodeAt(j - 1);
				pk--;
				if (pk >= 0 && pk < pw) {
					const d = pc[pk]! + (this.eq(code, r) ? 0 : COST);
					if (d < v) {
						v = d;
					}
				}
				if (left + COST < v) {
					v = left + COST;
				}
				if (prev2 && j >= start + 2 && code !== prevCode && this.eq(code, text.charCodeAt(j - 2)) && this.eq(prevCode, r)) {
					const k2 = j - 2 - prev2.lo;
					if (k2 >= 0 && k2 < prev2.w && prev2.c[k2]! + COST < v) {
						v = prev2.c[k2]! + COST;
					}
				}
				if (hasMulti[r]) {
					const d = this.altCost(i, j);
					if (d < v) {
						v = d;
					}
				}
			}
			if (v > INF) {
				v = INF;
			}
			c[k] = v;
			left = v;
			if (v < best || (v === best && Math.abs(j - pred) < Math.abs(bestJ - pred))) {
				best = v;
				bestJ = j;
			}
		}
		row.cur = bestJ;
		rows.push(row);
	}

	// Cost of reaching (i, j) by typing a 1:N alternative of text[j - 1] as typed[i - L..i). Sets altLen.
	private altCost(i: number, j: number): number {
		let best = INF;
		for (const a of this.map.multi.get(this.text.charCodeAt(j - 1))!) {
			const L = a.length;
			if (L > i) {
				continue;
			}
			let m = 0;
			while (m < L && this.typed[i - L + m] === a[m]) {
				m++;
			}
			if (m === L) {
				const d = this.get(i - L, j - 1);
				if (d < best) {
					best = d;
					this.altLen = L;
				}
			}
		}
		return best;
	}

	// One backtrace step from (i, j). Preference on equal cost: match, alternative, substitution, transposition, extra, missing.
	private step(i: number, j: number): Op {
		const v = this.get(i, j);
		const { start, text, typed } = this;
		if (i > 0 && j > start) {
			const r = text.charCodeAt(j - 1);
			const m = this.eq(typed[i - 1]!, r);
			if (m && this.get(i - 1, j - 1) === v) {
				return OP.MATCH;
			}
			if (this.map.hasMulti[r] && this.altCost(i, j) === v) {
				return OP.ALT;
			}
			if (!m && this.get(i - 1, j - 1) + COST === v) {
				return OP.SUB;
			}
		}
		if (
			i >= 2 &&
			j >= start + 2 &&
			typed[i - 1] !== typed[i - 2] &&
			this.eq(typed[i - 1]!, text.charCodeAt(j - 2)) &&
			this.eq(typed[i - 2]!, text.charCodeAt(j - 1)) &&
			this.get(i - 2, j - 2) + COST === v
		) {
			return OP.TRANS;
		}
		if (i > 0 && this.get(i - 1, j) + COST === v) {
			return OP.INS;
		}
		if (j > start && this.get(i, j - 1) + COST === v) {
			return OP.DEL;
		}
		throw new Error(`Backtrace stuck at ${i},${j}`);
	}

	private keysOf(op: Op): number {
		return op === OP.ALT ? this.altLen : KEYS[op]!;
	}

	// Best path from (i, j) back to (0, anchor), in forward order; each step has its end coordinates.
	private path(i: number, j: number): Step[] {
		const out: Step[] = [];
		while (i > 0 || j > this.start) {
			const op = this.step(i, j);
			const keys = this.keysOf(op);
			out.push({ op, i, j, keys });
			i -= keys;
			j -= REFS[op]!;
		}
		return out.reverse();
	}

	// First point on the best path back from (n, cur) with row <= target.
	private pointAt(n: number, cur: number, target: number): [number, number] {
		let i = n;
		let j = cur;
		while (i > target) {
			const op = this.step(i, j);
			i -= this.keysOf(op);
			j -= REFS[op]!;
		}
		return [i, j];
	}

	// The step on the best path that consumes typed[n - 1].
	private lastKeyStep(n: number, cur: number): Step {
		let j = cur;
		for (;;) {
			const op = this.step(n, j);
			if (op !== OP.DEL) {
				return { op, i: n, j, keys: this.keysOf(op) };
			}
			j--;
		}
	}

	private trailingMatches(n: number, c: number, K: number): boolean {
		if (n < K || c - K < this.start || this.get(n, c) !== this.get(n - K, c - K)) {
			return false;
		}
		for (let m = 1; m <= K; m++) {
			if (!this.eq(this.typed[n - m]!, this.text.charCodeAt(c - m))) {
				return false;
			}
		}
		return true;
	}

	// Lost: cost grew by >= L over the last L keys (half of them errors) and the tail does not match at the cursor.
	private lost(n: number, cur: number): boolean {
		const L = this.tune.lostRows;
		const r = this.rows[n - L]!;
		return this.get(n, cur) - r.c[r.cur - r.lo]! >= L && !this.trailingMatches(n, cur, this.tune.resyncRun);
	}

	// Lost-track recovery: the last S typed chars match exactly ahead of the band, so skip the reference there.
	private resync(n: number, cur: number): boolean {
		const S = this.tune.resyncRun;
		const hi = Math.min(this.chapterEnd, cur + this.tune.resyncReach);
		outer: for (let q = cur + 1; q <= hi; q++) {
			if (q - S < this.start) {
				continue;
			}
			for (let m = 1; m <= S; m++) {
				if (!this.eq(this.typed[n - m]!, this.text.charCodeAt(q - m))) {
					continue outer;
				}
			}
			const [ib, jb] = this.pointAt(n, cur, n - S);
			if (q - S <= jb) {
				return false; // match is not ahead of the aligned path: the DP handles it
			}
			this.commit(ib, jb, q - S);
			return true;
		}
		return false;
	}

	// Fix the best path up to (ib, jb), skip the reference up to newStart, keep typed[ib..) open.
	private commit(ib: number, jb: number, newStart = jb): void {
		for (const s of this.path(ib, jb)) {
			const { op, i, j, keys } = s;
			const k0 = i - keys;
			if (op === OP.INS) {
				this.commitKey(k0, j, op, 0);
				this.emit(op, j, k0, 1);
				continue;
			}
			const refs = REFS[op]!;
			for (let x = 0; x < keys; x++) {
				// TRANS: key x types position j - 2 + x. ALT: all keys type position j - 1.
				this.commitKey(k0 + x, op === OP.TRANS ? j - 2 + x : j - 1, op, x < keys - 1 ? JOIN : 0);
			}
			for (let x = 0; x < refs; x++) {
				const pos = j - refs + x;
				this.setOp(pos, op);
				if (op === OP.TRANS) {
					this.emit(op, pos, k0 + x, 1);
				}
				else {
					this.emit(op, pos, k0, keys);
				}
			}
		}
		for (let pos = jb; pos < newStart; pos++) {
			this.setOp(pos, OP.SKIP);
			this.emit(OP.SKIP, pos, 0, 0);
		}
		this.st.emittedEnd = Math.max(this.st.emittedEnd, newStart);
		this.start = newStart;
		this.typed = this.typed.slice(ib);
		this.times = this.times.slice(ib);
		this.rebuild();
	}

	// Backspace behind the anchor: pop the last committed key, re-anchor after the previous one. No replay.
	private uncommit(): void {
		const k = this.st.keys;
		if (k.pos.length > 0) {
			const op = k.op.pop()! & OP_MASK;
			const pos = k.pos.pop()!;
			k.code.pop();
			k.t.pop();
			if (isError(op)) {
				this.markErased(pos);
			}
			// Keys joined with the popped one (first half of a transposition, start of `ae`) go back to the open region.
			while (k.op.length > 0 && (k.op[k.op.length - 1]! & JOIN) !== 0) {
				this.typed.unshift(k.code.pop()!);
				this.times.unshift(k.t.pop()!);
				k.pos.pop();
				k.op.pop();
			}
		}
		const last = k.pos.length - 1;
		const newStart = last < 0 ? this.chapterStart : k.pos[last]! + ((k.op[last]! & OP_MASK) === OP.INS ? 0 : 1);
		const ops = this.st.ops;
		for (let p = newStart; p < this.start; p++) {
			ops[p - this.chapterStart]! &= ERASED;
		}
		this.start = newStart;
		const prev = this.outOps[this.outOps.length - 1];
		if (prev && prev.type === 'rewind') {
			prev.pos = newStart; // hold-to-wipe: one rewind per drain
		}
		else {
			this.outOps.push({ type: 'rewind', pos: newStart });
		}
		this.rebuild();
	}

	private commitKey(idx: number, pos: number, op: Op, flag: number): void {
		const k = this.st.keys;
		k.code.push(this.typed[idx]!);
		k.t.push(this.times[idx]!);
		k.pos.push(pos);
		k.op.push(op | flag);
	}

	private setOp(pos: number, op: Op): void {
		const ops = this.st.ops;
		const x = pos - this.chapterStart;
		ops[x] = op | (ops[x]! & ERASED);
	}

	private markErased(pos: number): void {
		if (pos >= this.chapterStart && pos < this.chapterEnd) {
			this.st.ops[pos - this.chapterStart]! |= ERASED;
		}
	}

	// Op event for position pos, typed as typed[k0..k0 + keys).
	private emit(op: Op, pos: number, k0: number, keys: number): void {
		const inside = op !== OP.INS && pos < this.chapterEnd;
		this.outOps.push({
			type: 'op',
			op,
			pos,
			expected: pos < this.chapterEnd ? this.text.charAt(pos) : '',
			typed: keys > 0 ? String.fromCharCode(...this.typed.slice(k0, k0 + keys)) : null,
			t: keys > 0 ? this.times[k0 + keys - 1]! : null,
			erased: inside && (this.st.ops[pos - this.chapterStart]! & ERASED) !== 0,
			retype: pos < this.st.emittedEnd,
		});
	}
}
