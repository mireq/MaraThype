# 2026-12-25 Drive schema migrations (S6.11)

## Problem
Drive sync threw "Drive data needs a schema upgrade." for every snapshot whose header `schemaVersion` differed from `DB_VERSION`. The user's Drive data was uploaded by an older app (likely schema 5, before the `pdfs` store of version 6).

## Change
- `src/store/storage.ts`: staging-database upgrade moved out of `importBackup` into `upgradeStores(stores, schemaVersion, complete)`. Backup import calls it with `complete = true` (still rejects missing stores). Behavior of import unchanged.
- New export `upgradeSnapshot(stores, schemaVersion, books)`: returns stores unchanged at `DB_VERSION`; otherwise runs `migrations` in a staging DB, keeps only `BOOK_STORES` or `HISTORY_STORES`, and filters `meta` to `SYNCED_META_PREFIXES`. Stores an old snapshot lacks (for example `pdfs`) come back empty, so `mergeSnapshot` accepts them.
- `src/ui/drive.ts` `sync`: calls `upgradeSnapshot` before book validation and merge, instead of throwing.
- Test: `src/store/storage.idb.test.ts` "sync snapshots from an older schema upgrade before they merge (S6.11)".

## State
- `storage.idb.test.ts` 8/8 pass, `backup.idb.test.ts` 11/11 pass, `npx tsc --noEmit` clean.
- Not checked: live sync against the user's real Drive data.
- Old Drive files stay at their old schema until this installation uploads again; other installations upgrade them on every read (cost: one staging DB per old file per sync, skipped while the file version is unchanged).
