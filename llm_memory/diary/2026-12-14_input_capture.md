# 2026-12-14 Input capture (U2)

## Done
- New pure module `src/reader/input.ts`:
  - `InputAdapter`: keydown, beforeinput and composition fields in; `TypedInput` stream `{char|cmd, code, t}` out (U2.17).
  - Every non-composition `beforeinput` is prevented. Paste, drop, yank, autocorrect, undo and forward delete type nothing.
  - Autorepeat: `keyDown` returns true (prevent) for repeated keys except Backspace and Ctrl/Meta shortcuts. AltGr (ctrlKey on Windows) still counts as typing. `allowRepeat` waits for a settings switch (U10).
  - Code pairing: a single pending code, taken by the next char or command. Shortcut comment until U2.4 needs a queue.
  - `canReset()`: false during composition.
  - `CapsLockHint`: 3 case-only substitutions in a row with Caps Lock on. Non-letters do not break the run; a right-case letter or Caps Lock off resets it.
- `src/main.ts`: handlers now go through the adapter. The sink always holds the sentinel `' '`, so Backspace has something to delete on any device. Quiet `#capslock` note under the reader.
- Already in the PoC and kept: textarea sink placed at the caret, its attributes, Enter as `"\n"`.

## Finding
- Key time is an identity: `stats.ts` skips `key.t <= lastKeyTime`, `recorder.ts` maps `keyByTime`. The adapter takes the `now` clock and stamps each char, so a multi-char composition still gets unique times.
- `erasableSyntaxOnly` forbids constructor parameter properties; declare the field.

## Checked
- `src/reader/input.test.ts`: 7 tests pass. `npx tsc --noEmit` clean.
- Chrome via DevTools on the dev server: "To J. Cx" plus Backspace gave 7 correct chars. Ctrl+Backspace removed 1 char. The sink stayed `" "`. Tab moved focus off the sink.

## Remaining
- Not tested in a browser: IME, dead keys, autorepeat, paste blocking, Caps Lock note, Firefox and Safari, Gboard and iOS (U2.8).
- Safari sends `insertFromComposition` after `compositionend`; it is now prevented. Check that the composed text still commits once.
- Skipped as dependent: U2.4 storage of codes (S2), U2.10 word delete (E), U2.14 pause and resume (S1), U2.16 paragraph-end rule (E), Escape menu (U2.15).

## Part 2: dependent U2 tasks (U2.4, U2.10, U2.14, U2.16; S1.3)
- User checked desktop keys in the browser: they work.
- Engine (`src/engine/engine.ts`):
  - `WORD_DELETE = 'WD'` key marker.
  - `PhysicalKey` (code, shift, alt, repeat, composed) passes through `key`, `backspace`, `deleteWord` onto `KeyEvent.physical`. The engine never reads it. The field is set only when given, so older deep-equal tests keep their shape.
  - `deleteWord`: erases trailing whitespace, then non-whitespace back to the previous whitespace. It is a loop over the shared private `erase()`, which `backspace` also uses, so it crosses into committed keys via `uncommit`. It emits one key event.
- Recorder: kind BACKSPACE / WORD_DELETE / COMPOSITION / CHAR, `codeIndex(code)`, MOD flags SHIFT, ALT, REPEAT. Before this it wrote `UNKNOWN_CODE` and mods 0.
- Stats: a word delete counts like Backspace (the next key gets no latency sample).
- Adapter: emits a `PhysicalKey` instead of a bare code; `keyDown` takes `shiftKey`, `altKey`. AltGr counts as alt.
- `main.ts`: calls `deleteWord`; one `pause()` for sink blur, window blur and hidden page; a plain key on the bare page (`event.target === document.body`, no Ctrl/Meta/Alt, not Tab or Escape) focuses the sink and types.
- U2.16: Enter already sends "\n". The paragraph-end rule is engine task E4.2, still open.

## Checked (part 2)
- 125 tests pass (engine, store, book, reader, refine). `npx tsc --noEmit` clean. Engine bench: key p50 0.8 us, p99.9 10.1 us.
- Chrome via DevTools: "To J. Comyns Cxrr" + Ctrl+Backspace left 13 correct chars. Sink blur, then key "C" on the body refocused the sink and typed it (14 correct).

## Remaining (part 2)
- Raw-log codes not inspected in a real IndexedDB; covered only by the recorder unit test.
- U2.11 settings switch (U10), U2.15 Escape menu.

## U2.8 mobile check
- User checked on Gboard and iOS: typing and Backspace work with the always-present sentinel. U2.8 done; no code change.
