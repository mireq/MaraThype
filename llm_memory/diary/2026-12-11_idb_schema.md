# 2026-12-11 IndexedDB statistics schema (S2.1)

## Done
- `src/lib/storage.ts`: exported `DB_VERSION = 4` and `upgrade(request, oldVersion)`. The `oldVersion < 4` step adds the `bookId` index on `progress` and the stores `meta`, `chapters`, `dayUnits`, `sessions`, `rawChunks`, `daily`, `units`, `confusion`, `physKeys` with the indexes from the spec.
- Index names: field name for single fields; `sessions` uses `bookStarted` for `[bookId, startedAt]`.
- `books` keeps its out-of-line key (book id); `covers` stays, added to the spec table.
- `src/reader.browser-check.ts` now imports `DB_VERSION` and `upgrade` instead of duplicating the schema.
- `src/lib/storage.test.ts`: fake-DB test; the schema from scratch equals the schema upgraded from v3; opening at the current version creates nothing.

## State
- `node --test src/lib/storage.test.ts`: 3/3 pass. `tsc` clean.

## Remains / warnings
- Not run in a real browser: upgrade of an existing v3 DB (index creation on `progress` via the upgrade transaction).
- No `onblocked`/`onversionchange` yet (S2.9): a tab still open at v3 blocks the v4 upgrade until closed.
- `meta` is empty; nothing writes `schemaVersion` or `deviceId` yet.

# Migration runner (S2.2)

## Done
- `src/lib/storage.ts`: inline `if (oldVersion < N)` blocks replaced by a `migrations` array; the step at index N upgrades version N to N + 1. `DB_VERSION = migrations.length`. `upgrade()` runs `migrations.slice(oldVersion)` in order. Public API (`DB_VERSION`, `upgrade`) unchanged, so `reader.browser-check.ts` needs no change.
- `src/lib/storage.test.ts`: asserts `DB_VERSION === 4`, so a dropped step fails the test.

## State
- `node --test src/lib/storage.test.ts`: 3/3 pass. `tsc` clean.

## Remains / warnings
- Still not run in a real browser.
- No fixture-DB migration tests in `fake-indexeddb` yet (spec test plan); the fake-object test covers store and index creation only.
