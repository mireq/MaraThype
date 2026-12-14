// Input adapter: turns sink keyboard, input and composition events into one normalized stream (U2.17).
// Pure: callers pass plain event fields, so it runs and tests without a DOM.

import type { PhysicalKey } from '../engine/engine.ts';

export type InputCommand = 'backspace' | 'deleteWord';

/** One typed char or edit command with the physical key that produced it. */
export type TypedInput =
	| { char: string; physical: PhysicalKey; t: number }
	| { cmd: InputCommand; physical: PhysicalKey; t: number };

export interface KeyDownFields {
	code: string;
	key: string;
	repeat: boolean;
	shiftKey: boolean;
	altKey: boolean;
	ctrlKey: boolean;
	metaKey: boolean;
	/** `getModifierState('AltGraph')`: on Windows AltGr also sets ctrlKey, but its chars must still type. */
	altGraph: boolean;
}

export interface BeforeInputFields {
	inputType: string;
	data: string | null;
	isComposing: boolean;
}

/** Kept in the sink so on-screen keyboards have something to delete and still fire `deleteContentBackward` (U2.8). */
export const SINK_SENTINEL = ' ';

/** Case-only substitutions in a row that, with Caps Lock on, show the Caps Lock note (U2.13). */
export const CAPS_LOCK_SWAPS = 3;

const COMMANDS: Readonly<Record<string, InputCommand>> = {
	deleteContentBackward: 'backspace',
	deleteWordBackward: 'deleteWord',
};

const NEWLINE_TYPES = new Set(['insertParagraph', 'insertLineBreak']);

export class InputAdapter {
	/** When false, held printable keys type once; Backspace always repeats (U2.11). */
	allowRepeat = false;
	/** When false, Ctrl/Alt+Backspace deletes one char like Backspace. */
	allowWordDelete = true;
	private composing = false;
	// shortcut: one pending key, not a queue; enough while each keydown is followed by its input, upgrade if an IME batches several keys.
	private pendingKey: PhysicalKey | undefined;

	private readonly clock: () => number;

	/** `clock` must return strictly increasing times: stats and the recorder use key time as its identity. */
	constructor(clock: () => number) {
		this.clock = clock;
	}

	/** Returns true when the key must be prevented. */
	keyDown(fields: KeyDownFields): boolean {
		// Dead and IME keys record the code too; their char arrives later via input or compositionend (U2.6).
		this.pendingKey = { code: fields.code, shift: fields.shiftKey, alt: fields.altKey || fields.altGraph, repeat: fields.repeat, composed: false };
		const shortcut = (fields.ctrlKey || fields.metaKey) && !fields.altGraph;
		return fields.repeat && !this.allowRepeat && !shortcut && fields.key !== 'Backspace';
	}

	compositionStart(): void {
		this.composing = true;
	}

	/** The composed text commits as one char per UTF-16 unit, like the book text. */
	compositionEnd(data: string): TypedInput[] {
		this.composing = false;
		return this.chars(data, true);
	}

	/** Every non-composition edit is prevented: the sink only reports, the engine owns the text. */
	beforeInput(fields: BeforeInputFields): { prevent: boolean; events: TypedInput[] } {
		if (fields.isComposing || this.composing) return { prevent: false, events: [] };
		let command = COMMANDS[fields.inputType];
		if (command === 'deleteWord' && !this.allowWordDelete) command = 'backspace';
		if (command) return { prevent: true, events: [{ cmd: command, physical: this.takeKey(false), t: this.clock() }] };
		if (NEWLINE_TYPES.has(fields.inputType)) return { prevent: true, events: this.chars('\n', false) };
		// Paste, drop, yank and autocorrect replacements land here and type nothing (U2.9).
		if (fields.inputType === 'insertText' && fields.data) return { prevent: true, events: this.chars(fields.data, false) };
		return { prevent: true, events: [] };
	}

	/** Sink reset is allowed only outside composition (U2.7). */
	canReset(): boolean {
		return !this.composing;
	}

	private chars(data: string, composed: boolean): TypedInput[] {
		const events: TypedInput[] = [];
		for (let i = 0; i < data.length; i++) events.push({ char: data[i]!, physical: this.takeKey(composed), t: this.clock() });
		return events;
	}

	/** The pending key goes to one event only; later events of the same input get an unknown key. */
	private takeKey(composed: boolean): PhysicalKey {
		const key = this.pendingKey ?? { code: '', shift: false, alt: false, repeat: false, composed };
		this.pendingKey = undefined;
		key.composed = composed;
		return key;
	}
}

/** Shows a quiet note when Caps Lock is on and the user keeps typing letters in the wrong case (U2.13). */
export class CapsLockHint {
	private caseSwaps = 0;

	/** Returns whether the note should show after this char. */
	observe(typed: string, expected: string | undefined, capsLock: boolean): boolean {
		if (!capsLock) {
			this.caseSwaps = 0;
			return false;
		}
		if (expected !== undefined && typed !== expected && typed.toLowerCase() === expected.toLowerCase()) this.caseSwaps++;
		// Non-letters keep the run: spaces and punctuation between shouted words do not prove Caps Lock is intended.
		else if (typed.toLowerCase() !== typed.toUpperCase()) this.caseSwaps = 0;
		return this.caseSwaps >= CAPS_LOCK_SWAPS;
	}
}
