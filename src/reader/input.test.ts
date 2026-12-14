import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PhysicalKey } from '../engine/engine.ts';
import { CapsLockHint, InputAdapter, type KeyDownFields } from './input.ts';

const key = (code: string, keyName: string, extra: Partial<KeyDownFields> = {}): KeyDownFields =>
	({ code, key: keyName, repeat: false, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, altGraph: false, ...extra });
const physical = (code: string, extra: Partial<PhysicalKey> = {}): PhysicalKey =>
	({ code, shift: false, alt: false, repeat: false, composed: false, ...extra });
const unknown = physical('');
const typed = (data: string) => ({ inputType: 'insertText', data, isComposing: false });
const edit = (inputType: string) => ({ inputType, data: null, isComposing: false });
/** Adapter on a clock that ticks 1, 2, 3, ... per call. */
const counterAdapter = (): InputAdapter => {
	let time = 0;
	return new InputAdapter(() => ++time);
};

test('typed text becomes chars paired with the physical key', () => {
	const adapter = counterAdapter();
	adapter.keyDown(key('KeyA', 'A', { shiftKey: true }));
	assert.deepEqual(adapter.beforeInput(typed('A')), { prevent: true, events: [{ char: 'A', physical: physical('KeyA', { shift: true }), t: 1 }] });
	// A char without its own keydown (on-screen keyboard) gets no stale key.
	assert.deepEqual(adapter.beforeInput(typed('b')).events, [{ char: 'b', physical: unknown, t: 2 }]);
	// AltGr counts as Alt in the modifiers.
	adapter.keyDown(key('KeyQ', '@', { ctrlKey: true, altGraph: true }));
	assert.deepEqual(adapter.beforeInput(typed('@')).events, [{ char: '@', physical: physical('KeyQ', { alt: true }), t: 3 }]);
});

test('delete and newline input types map to commands and "\\n"', () => {
	const adapter = counterAdapter();
	adapter.keyDown(key('Backspace', 'Backspace', { repeat: true }));
	assert.deepEqual(adapter.beforeInput(edit('deleteContentBackward')).events, [{ cmd: 'backspace', physical: physical('Backspace', { repeat: true }), t: 1 }]);
	assert.deepEqual(adapter.beforeInput(edit('deleteWordBackward')).events, [{ cmd: 'deleteWord', physical: unknown, t: 2 }]);
	assert.deepEqual(adapter.beforeInput(edit('insertParagraph')), { prevent: true, events: [{ char: '\n', physical: unknown, t: 3 }] });
	assert.deepEqual(adapter.beforeInput(edit('insertLineBreak')), { prevent: true, events: [{ char: '\n', physical: unknown, t: 4 }] });
	adapter.allowWordDelete = false;
	assert.deepEqual(adapter.beforeInput(edit('deleteWordBackward')).events, [{ cmd: 'backspace', physical: unknown, t: 5 }]);
});

test('paste, drop, yank, autocorrect and other edits are prevented and type nothing', () => {
	const adapter = counterAdapter();
	for (const inputType of ['insertFromPaste', 'insertFromDrop', 'insertFromYank', 'insertReplacementText', 'historyUndo', 'deleteContentForward']) {
		assert.deepEqual(adapter.beforeInput({ inputType, data: 'x', isComposing: false }), { prevent: true, events: [] });
	}
});

test('composition types nothing until compositionend, then commits every char with its own time', () => {
	const adapter = counterAdapter();
	adapter.keyDown(key('BracketLeft', 'Dead'));
	adapter.compositionStart();
	assert.equal(adapter.canReset(), false);
	assert.deepEqual(adapter.beforeInput({ inputType: 'insertCompositionText', data: '´', isComposing: true }), { prevent: false, events: [] });
	// Some browsers report isComposing late; the adapter's own flag still holds.
	assert.deepEqual(adapter.beforeInput(typed('´')), { prevent: false, events: [] });
	adapter.keyDown(key('KeyE', 'e'));
	assert.deepEqual(adapter.compositionEnd('éa'), [
		{ char: 'é', physical: physical('KeyE', { composed: true }), t: 1 },
		{ char: 'a', physical: physical('', { composed: true }), t: 2 },
	]);
	assert.equal(adapter.canReset(), true);
	assert.deepEqual(adapter.compositionEnd(''), []);
});

test('held printable keys type once, Backspace and shortcuts repeat', () => {
	const adapter = counterAdapter();
	assert.equal(adapter.keyDown(key('KeyA', 'a')), false);
	assert.equal(adapter.keyDown(key('KeyA', 'a', { repeat: true })), true);
	assert.equal(adapter.keyDown(key('Enter', 'Enter', { repeat: true })), true);
	assert.equal(adapter.keyDown(key('Backspace', 'Backspace', { repeat: true })), false);
	assert.equal(adapter.keyDown(key('KeyZ', 'z', { repeat: true, ctrlKey: true })), false);
	assert.equal(adapter.keyDown(key('KeyZ', 'z', { repeat: true, metaKey: true })), false);
	// AltGr on Windows sets ctrlKey; its chars are typing, not a shortcut.
	assert.equal(adapter.keyDown(key('KeyQ', '@', { repeat: true, ctrlKey: true, altGraph: true })), true);
	adapter.allowRepeat = true;
	assert.equal(adapter.keyDown(key('KeyA', 'a', { repeat: true })), false);
});

test('Caps Lock note shows after 3 case-only substitutions in a row', () => {
	const hint = new CapsLockHint();
	assert.equal(hint.observe('T', 't', true), false);
	assert.equal(hint.observe('H', 'h', true), false);
	// Spaces and punctuation neither count nor break the run.
	assert.equal(hint.observe(' ', ' ', true), false);
	assert.equal(hint.observe('E', 'e', true), true);
	// A letter in the right case ends the run.
	assert.equal(hint.observe('a', 'a', true), false);
	assert.equal(hint.observe('B', 'b', true), false);
});

test('Caps Lock note needs Caps Lock on', () => {
	const hint = new CapsLockHint();
	for (const [typedChar, expected] of [['T', 't'], ['H', 'h'], ['E', 'e']] as const) assert.equal(hint.observe(typedChar, expected, false), false);
	// Turning Caps Lock off also resets the run.
	hint.observe('T', 't', true);
	hint.observe('H', 'h', true);
	hint.observe('x', 'x', false);
	assert.equal(hint.observe('E', 'e', true), false);
});
