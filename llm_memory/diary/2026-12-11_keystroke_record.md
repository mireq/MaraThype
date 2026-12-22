# 2026-12-11 Keystroke record (S1.1)

## Done
- New `src/lib/rawlog.ts`: `KeyRecord` type, `KIND`, `MOD`, `PAUSE_REASON`, `KEY_CODES` table (98 codes, 255 unknown), `codeIndex`, `encodeKeys(records, startOffset)`, `decodeKeys(bytes, startOffset)`.
- Layout per record: header byte (kind bits 0-2, mods or pause reason bits 3-5, bits 6-7 zero), varint dt (rounded, clamped to 0..600000), varint key codepoint, uint8 code index, zigzag varint offset delta. All fields always written, for every kind.
- Offset deltas start from the chunk `firstOffset` passed by the caller.
- Decoder throws on truncated bytes, unknown kind, non-zero reserved bits.
- Test `src/lib/rawlog.test.ts`: round trip of all kinds, dt cap, truncation, code table. 3/3 pass, `tsc` clean.

## State and warnings
- Typical char record is 6 bytes (dt 128-16383 ms needs 2 varint bytes), not the 4.5 bytes in the spec estimate. Decision (user, 2026-12-11): keep the format simple, no further byte savings; size is small next to the books.
- Engine `KeyEvent` has no `event.code`, modifiers or kind yet; mapping engine events to `KeyRecord` is S1.6, physical key capture is S1.3.
- Persisted format: `KIND`, `MOD`, `PAUSE_REASON`, `KEY_CODES` order must stay append-only.
