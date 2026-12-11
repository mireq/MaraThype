// Packed binary encoding of the raw keystroke log.
// Record layout: header byte (kind in bits 0-2, mods or pause reason in bits 3-5, bits 6-7 zero),
// then varint dt, varint key codepoint, uint8 code index, zigzag varint offset delta.
// Persisted format: never reorder KIND, MOD, PAUSE_REASON or KEY_CODES; only append.

export const KIND = {
	CHAR: 0,
	BACKSPACE: 1,
	WORD_DELETE: 2,
	PAUSE: 3,
	RESUME: 4,
	COMPOSITION: 5, // char from compositionend or input, no reliable physical key
} as const;
export type Kind = (typeof KIND)[keyof typeof KIND];

export const MOD = {
	SHIFT: 1,
	ALT: 2, // Alt or AltGr
	REPEAT: 4,
} as const;

/** Stored in the mods bits of a PAUSE record. */
export const PAUSE_REASON = {
	IDLE: 1,
	HIDDEN: 2,
	BLUR: 3,
} as const;

/** Upper bound of dt; longer gaps are pauses anyway. */
export const DT_CAP = 600_000;
export const UNKNOWN_CODE = 255;

/** `event.code` values by stored index. */
export const KEY_CODES: readonly string[] = [
	'Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal',
	'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'BracketLeft', 'BracketRight', 'Backslash',
	'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote',
	'IntlBackslash', 'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash', 'IntlRo', 'IntlYen',
	'Space', 'Enter', 'Tab', 'Backspace', 'Delete', 'CapsLock',
	'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'ContextMenu',
	'Numpad0', 'Numpad1', 'Numpad2', 'Numpad3', 'Numpad4', 'Numpad5', 'Numpad6', 'Numpad7', 'Numpad8', 'Numpad9',
	'NumpadDecimal', 'NumpadComma', 'NumpadAdd', 'NumpadSubtract', 'NumpadMultiply', 'NumpadDivide', 'NumpadEqual', 'NumpadEnter',
	'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Insert', 'Escape',
	'Lang1', 'Lang2', 'KanaMode', 'Convert', 'NonConvert',
];
const CODE_INDEX = new Map(KEY_CODES.map((code, i) => [code, i]));

/** Stored index of an `event.code`; UNKNOWN_CODE when not in the table. */
export function codeIndex(code: string): number {
	return CODE_INDEX.get(code) ?? UNKNOWN_CODE;
}

/** One raw keystroke log record. Expected char is not stored; derive it from book text + offset. */
export interface KeyRecord {
	dt: number; // ms since the previous event in the session, integer, capped at DT_CAP
	kind: Kind;
	key: number; // codepoint of the typed char; 0 for non-char kinds
	code: number; // index into KEY_CODES, or UNKNOWN_CODE
	mods: number; // MOD flags; PAUSE_REASON for PAUSE
	offset: number; // book offset of the cursor after the event
}

/** Packs records; offsets are stored as deltas from `startOffset` (the chunk firstOffset). */
export function encodeKeys(records: readonly KeyRecord[], startOffset: number): Uint8Array {
	const out: number[] = [];
	let prev = startOffset;
	for (const r of records) {
		out.push(r.kind | (r.mods << 3));
		writeVarint(out, Math.min(DT_CAP, Math.max(0, Math.round(r.dt))));
		writeVarint(out, r.key);
		out.push(r.code);
		const delta = r.offset - prev;
		writeVarint(out, delta >= 0 ? delta * 2 : -delta * 2 - 1);
		prev = r.offset;
	}
	return Uint8Array.from(out);
}

/** Unpacks a chunk from encodeKeys. Throws on truncated or malformed bytes. */
export function decodeKeys(bytes: Uint8Array, startOffset: number): KeyRecord[] {
	const records: KeyRecord[] = [];
	const at = { i: 0 };
	let offset = startOffset;
	while (at.i < bytes.length) {
		const header = bytes[at.i++]!;
		const kind = header & 7;
		if (kind > KIND.COMPOSITION || header >> 6) {
			throw new Error(`Bad key record header ${header} at byte ${at.i - 1}`);
		}
		const dt = readVarint(bytes, at);
		const key = readVarint(bytes, at);
		if (at.i >= bytes.length) {
			throw new Error('Truncated key record');
		}
		const code = bytes[at.i++]!;
		const zigzag = readVarint(bytes, at);
		offset += zigzag % 2 ? -(zigzag + 1) / 2 : zigzag / 2;
		records.push({ dt, kind: kind as Kind, key, code, mods: (header >> 3) & 7, offset });
	}
	return records;
}

function writeVarint(out: number[], value: number): void {
	while (value >= 0x80) {
		out.push((value % 0x80) | 0x80);
		value = Math.floor(value / 0x80);
	}
	out.push(value);
}

function readVarint(bytes: Uint8Array, at: { i: number }): number {
	let value = 0;
	for (let scale = 1; scale < 2 ** 35; scale *= 0x80) {
		if (at.i >= bytes.length) {
			throw new Error('Truncated key record');
		}
		const byte = bytes[at.i++]!;
		value += (byte & 0x7f) * scale;
		if (byte < 0x80) {
			return value;
		}
	}
	throw new Error('Varint too long');
}
