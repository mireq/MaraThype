# 2026-12-16 Escape opens the reader menu (U2.15)

## Done
- `src/main.ts`: Escape in the input sink moves focus to the first top bar control (Library link). The bar shows through `:focus-within`; the sink blur pauses the session as before.
- Escape during IME composition is left to the IME.
- Escape handled before `inputAdapter.keyDown`, so Escape never becomes the pending key of the next typed char.
- Escape anywhere in the top bar focuses the sink again.

## State
- `npx tsc --noEmit` clean.
- Chromium (devtools): Escape from text focuses Library, bar opacity 1, reader loses `focused`; second Escape returns focus to the sink.

## Warnings
- Not checked in Firefox, nor with a native select popup open (Escape there may also jump back to typing).

## Tab fix
- Tab now returns before `inputAdapter.keyDown` too (default focus move kept), so code `Tab` no longer pairs with the first char typed after return.
- Checked: `npx tsc --noEmit` clean; Chromium Tab from the sink still moves focus away and pauses. Pairing itself not checked in the raw log.
