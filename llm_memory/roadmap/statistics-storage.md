# Statistics and storage

## Objective
Record every keystroke and every committed alignment op cheaply and durably, keep incremental aggregates that answer "how am I doing" and "what needs training" honestly, and never lose book progress. Keep IndexedDB primary, with user-owned backups and optional Google Drive sync directly from the browser.

## Suggested order
1. ~~S1 Event schema and recorder~~ — done 2026-12-15.
2. ~~S2 Persistence core~~ — done 2026-12-15, except the takeover handoff message (S2.8).
3. ~~S3 Aggregators~~ — done 2026-12-14.
4. ~~S6.3 and U6.7 Backup validation and restore preview~~ — [diary](../diary/2026-12-23_backup.md)
5. ~~S7.4 Preserve aggregates when book text changes~~ — [diary](../diary/2026-12-23_book_versioning.md)
6. ~~S5 Durability and quota~~ — [diary](../diary/2026-12-23_storage_persistence.md)
7. S8 Check the remaining view contracts and time queries on a long history. S9 statistics views are complete. — [diary](../diary/2026-12-23_roadmap.md)
8. S4.5 Tune weak-key scoring after four weeks of real data. S4.1–S4.4 already produce rankings.
9. S6.8 and S6.10 Verify live Drive sync and external sign-in. Production publication is a separate deploy step.

## S1. Event schema and recorder
- [x] S1.1 Keystroke record: fields and packed binary encoding per the spec below (needs E2.5). — [diary](../diary/2026-12-11_keystroke_record.md)
- [x] S1.2 Commit op record: one op per reference char plus extra-char ops, linked to keystroke index. Decision: rewinds are records in the op stream; op codes are the engine `OP` values. Decision: the recorder finds ksIdx from the op's key time (E6.4). — [diary](../diary/2026-12-11_op_record.md)
- [x] S1.8 Rewind and retype (E2.5): per chapter keep bitsets `counted[pos]` and `errored[pos]`. A retype op on a counted position adds no attempt and no latency sample; it adds one error only if the position had none. Append-only, no rollback (user rule 2026-12-09: wipe to chapter start). Decision: `counted` is the engine `retype` flag; per-position flags in `CharStats` hold errored and corrected, for chars and grams. Decision: the flags are saved in the progress record (survive a reload), not in the engine ops byte; rebuild carries them across sessions per book. Unchecked: real browser. — [diary](../diary/2026-12-14_retype.md)
- [x] S1.3 Capture `event.key`, `event.code`, modifiers, repeat flag; composed chars from `compositionend`/`input` (needs U2). — [diary](../diary/2026-12-14_input_capture.md)
- [x] S1.4 Pause markers: idle gap, `visibilitychange` hidden, window blur, focus regained. Decision: idle gaps get no record, replay finds them from dt; one pause per typing stretch; a resume is written only before the next input after a pause. Unchecked: real browser. — [diary](../diary/2026-12-15_pause_markers.md)
- [x] S1.5 Session boundaries: new session after load or after idle > 30 min; session header record. Decision: a session starts at the first input; a book change starts a new one, a chapter change does not. — [diary](../diary/2026-12-11_sessions.md)
- [x] S1.6 Recorder is a pure module: engine events in, packed chunks plus aggregate deltas out; no DOM, no IDB.
    - [x] Packed chunks, one per flush; ops link keys by unique key time. — [diary](../diary/2026-12-11_recorder.md)
    - [x] Aggregate deltas: `recordFlush` gives chunk, stats and the session header with the flush counts; rebuild shares the header merge. Unchecked: real browser. — [diary](../diary/2026-12-14_recorder_deltas.md)
- [x] S1.7 Decision: store raw keystrokes and commit ops both; replay through engine is not relied on, since engine versions change alignment. The ADR `decisions/store-keystrokes-and-commit-ops.md` was removed from the repo on 2026-12-15 (commit 23465c4). — [diary](../diary/2026-12-15_store_keys_and_ops.md)

## S2. Persistence core
- [x] S2.1 IndexedDB schema v1 with stores and indexes per the spec. Decision: lands as DB version 4 on top of progress/books/covers. Unchecked: real-browser upgrade of an existing v3 DB. — [diary](../diary/2026-12-11_idb_schema.md)
- [x] S2.2 Migration runner: ordered steps keyed by schema version, run inside `onupgradeneeded`. — [diary](../diary/2026-12-11_idb_schema.md)
- [x] S2.3 Write buffer with flush triggers: 200 commits, 5 s without commits, `visibilitychange` hidden, `pagehide`. Ops arrive per paragraph (E2.5), so each flush also stores the engine snapshot of the open paragraphs (E6.2). Decision: any input restarts the 5 s timer. — [diary](../diary/2026-12-11_write_buffer.md)
- [x] S2.4 One IDB transaction per flush: raw chunk + aggregate deltas + progress, atomic.
    - [x] Progress, session header and raw chunk in one transaction. — [diary](../diary/2026-12-11_flush_transaction.md)
    - [x] Aggregate deltas (daily, units, confusion) in the same transaction. — [diary](../diary/2026-12-14_char_stats.md)
- [x] S2.5 Progress record per chapter: bookId, chapter, contentHash, offset, engine snapshot, context snippet; plus the last opened chapter per book. Opening a chapter resumes at its own offset (user, 2026-12-09) — [diary](../diary/2026-12-15_chapter_resume.md). Decision: contentHash is the existing `textHash` field; last chapter lives in the `meta` store. Unchecked: real browser.
- [x] S2.6 Mirror progress to localStorage on every flush as a fallback (under 1 KB). Decision: one mirror for the last flushed chapter, committed position only; used only when newer than the IndexedDB record, earlier ops then show as skipped. Unchecked: real browser. — [diary](../diary/2026-12-15_progress_mirror.md)
- [x] S2.7 Single writer tab via Web Locks; other tabs read-only with a "continue here" takeover. Unchecked: bfcache with a held lock. — [diary](../diary/2026-12-11_writer_lock.md)
- [x] S2.8 BroadcastChannel notifies other tabs of progress and stats changes. Decision: `progress` after each saved flush covers stats too; `stats-updated` after a rebuild; read-only tabs reopen the changed chapter, writers only relabel. Unchecked: real browser; takeover handoff (`writer-changed`) not done. — [diary](../diary/2026-12-15_tab_messages.md)
- [x] S2.9 Handle `versionchange`: close the DB, reload notice in old tabs. `versionchange` flushes the S2.3 buffer. — [diary](../diary/2026-12-11_versionchange.md)

## S3. Aggregators
- [x] S3.1 Idle detector and active-time accounting per the spec. The session timer starts at the first keystroke and pauses automatically on idle (user, 2026-12-09). Decision: an idle gap adds no active time at all. Unchecked: real-browser blur and hidden behavior; no timer in the UI yet. — [diary](../diary/2026-12-14_active_time.md)
- [x] S3.2 Per-char stats: attempts, errors by type, corrected-later, latency histogram, decayed counters. Unchecked: IDB merge in a real browser. — [diary](../diary/2026-12-14_char_stats.md)
- [x] S3.3 Bigram and trigram stats: same fields, letters/space/punctuation grams only. Decision: a gram counts at its last position and takes its error; `order` is the gram length. Unchecked: IDB merge in a real browser; trigram store size (S3.11). — [diary](../diary/2026-12-14_gram_stats.md)
- [x] S3.4 Confusion matrix: expected char x typed char counts. Decision: only committed substitutions; lifetime and decayed count per pair. Unchecked: substitutions fixed by backspace are not counted; IDB merge in a real browser. — [diary](../diary/2026-12-14_confusion_matrix.md)
- [x] S3.5 Error-type distribution: substitution, omission, insertion, transposition, missed space, extra space. Decision: per session in the session header; lifetime is the sum of char units; daily comes with S3.8. Unchecked: real browser. — [diary](../diary/2026-12-14_error_types.md)
- [x] S3.6 Speed: CPM and WPM over active time only; per session, per day, rolling 7 days.
    - [x] Matched chars per session and a speed function over any list of sessions or days. — [diary](../diary/2026-12-14_speed.md)
    - [x] Per day and rolling 7 days: daily records carry `matchedChars` and `activeMs` for `speed()`; the read query belongs to S8. — [diary](../diary/2026-12-14_daily.md)
- [x] S3.7 Rhythm: MAD of log inter-key interval per session. Decision: session header keeps the char latency histogram; rhythm is computed from it, exact to about half a bucket (0.06). Unchecked: real browser. — [diary](../diary/2026-12-14_rhythm.md)
- [x] S3.8 Daily aggregates per day and device: chars, active ms, sessions, accuracy, speed, errors by type. Decision: a flush counts on the local day it is saved; a session counts on the day of its first save. Unchecked: real browser (flush transaction tested on fake-indexeddb). — [diary](../diary/2026-12-14_daily.md)
- [x] S3.9 Per-physical-key stats keyed by `event.code` for the keyboard heatmap. Decision: a substitution is an error of the key pressed; no decay fields. Unchecked: real browser; Backspace presses not counted. — [diary](../diary/2026-12-14_physical_keys.md)
- [x] S3.10 Rebuild-from-raw tool: recompute all aggregates by replaying raw chunks; used after aggregator bug fixes. Decision: console only (`zenTypeRebuildStats()`), one transaction, fresh CharStats per session. Unchecked: real browser; ops naming a key of the previous session on the same page lose latency and physical key; needs a lifetime base once S5.4 prunes raw. — [diary](../diary/2026-12-14_rebuild_from_raw.md)
- [x] S3.11 Trigram store size checked on real books. Decision: keep all trigrams, no cap (user, 2026-12-14). — [diary](../diary/2026-12-14_gram_stats.md)
- [x] S3.12 Per-chapter aggregates: chars typed, active ms, WPM, accuracy, last typed date; shown in the chapter list (user, 2026-12-09). Decision: shown in the chapter `<select>` option text until U6.3; a flush counts for the chapter of its progress record. Unchecked: real browser; chapter index key breaks when a re-cleaned book changes chapters (S7). — [diary](../diary/2026-12-14_chapter_day_units.md)
- [x] S3.13 Per-day unit aggregates (chars, physical keys, bigrams, top 2000 trigrams), kept forever, so keyboard and combination views filter by any date range. Decision: physical keys are order 0 with the code as gram; a day is capped to its 2000 most typed trigrams when the first write of another day comes. Unchecked: real browser; store size (about 1 MB per heavy day). — [diary](../diary/2026-12-14_chapter_day_units.md)
- [x] S3.14 Session time series: 5 s buckets (chars, errors, active ms) stored in the session record, kept forever after raw pruning. Decision: dense arrays from session start; chars and errors count at the key time. Unchecked: real browser; sessions saved before need a rebuild. — [diary](../diary/2026-12-14_session_series.md)

## S4. Weak-key scoring
- [x] S4.1 Shrunk error rate and shrunk log latency per unit (char, bigram, trigram) per the formula. — [diary](../diary/2026-12-21_weak_keys.md)
- [x] S4.2 Recency decay by typed-char counter, not wall time, so breaks do not erase history. — [diary](../diary/2026-12-21_weak_keys.md)
- [x] S4.3 Hysteresis on the weak list so items do not flicker between sessions. — [diary](../diary/2026-12-21_weak_keys.md)
- [x] S4.4 "What needs training" output: top 5 chars, top 5 bigrams, top 5 trigrams, top confusion pairs, with evidence counts. Decision: bigrams and trigrams from the start (user, 2026-12-08). — [diary](../diary/2026-12-21_weak_keys.md)
- [ ] S4.5 Unchecked: tune `errorPriorWeight`, `latencyPriorWeight`, `latencyWeight` and `HALF_LIFE` on 4+ weeks of real data.

## S5. Durability and quota
- [x] S5.1 Call `navigator.storage.persist()` after the first session that commits 500+ chars; store the result. — [diary](../diary/2026-12-23_storage_persistence.md)
- [x] S5.2 Read `navigator.storage.estimate()` on startup; warn quietly when usage exceeds 80% of quota. — [diary](../diary/2026-12-23_storage_persistence.md)
- [x] S5.3 Catch `QuotaExceededError` on flush: keep buffer, prune raw, retry, then write progress alone. — [diary](../diary/2026-12-23_storage_persistence.md)
- [x] S5.4 Retention: prune raw chunks older than 365 days after their days are rolled into daily aggregates. Decision (user, 2026-12-08). — [diary](../diary/2026-12-23_storage_persistence.md)
- [x] S5.5 Warn about temporary storage after denial, failed storage access or a quota below 100 MiB. Explain private window data loss in Books because detection is unreliable. — [diary](../diary/2026-12-23_storage_persistence.md)
- [x] S5.6 Safari eviction guard: backup reminder after 14 days without export when not persisted or not installed. — [diary](../diary/2026-12-23_storage_persistence.md)
- [x] S5.7 Decision: aggregates and progress are never pruned; only raw chunks are. — [diary](../diary/2026-12-23_storage_persistence.md)

## S6. Backup export, import and optional sync
- [x] S6.1 Export all stores to JSON, gzip via `CompressionStream('gzip')`, download as `.zen-type.json.gz`. — [diary](../diary/2026-12-20_backup.md)
- [x] S6.2 File header with format id, file format version, schema version, export time, device id. Decision (user, 2026-12-20): file format version instead of app version. — [diary](../diary/2026-12-20_backup.md)
- [x] S6.3 Import: decompress, validate header and shapes, migrate old schema up before writing. Decision (user, 2026-12-20): every export stays importable; imports run the database migrations; fixture per schema version. — [diary](../diary/2026-12-23_backup.md)
- [x] S6.4 Import mode replace: wipe stores, write all, in one transaction. — [diary](../diary/2026-12-20_backup.md)
- [x] S6.5 Import mode merge: union by keys, rebuild decayed stats from merged raw, per-book progress from the newest save. Decision (user, 2026-12-08). — [diary](../diary/2026-12-23_backup.md)
- [x] S6.6 Reject files with a newer schema than the app with a clear message. — [diary](../diary/2026-12-20_backup.md)
- [x] S6.7 Fallback when `CompressionStream` is missing: plain JSON export. — [diary](../diary/2026-12-20_backup.md)
- [ ] S6.8 Optional Google Drive sync. Decision: keep browser-only sync available without a backend. Unchecked: live Google authorization and Drive transfer.
    - [x] Explain local defaults and optional sync on the landing page, in the app footer and on the widget sheet. Deploy: publish with sync. — [diary](../diary/2026-12-21_drive_sync.md)
    - [x] Connect the user's own Google Drive and prompt for reconnection when authorization expires. — [diary](../diary/2026-12-21_drive_sync.md)
    - [x] Restore valid sessions and the selected sync mode after a browser restart. — [diary](../diary/2026-12-21_drive_sync.md)
    - [x] Automatically load and merge progress, practice history, statistics and settings across devices without double-counting sessions. — [diary](../diary/2026-12-21_drive_sync.md)
    - [x] Keep practice available offline and sync pending changes when online and authorized. — [diary](../diary/2026-12-21_drive_sync.md)
    - [x] Exclude imported books and covers unless the user separately enables book sync (B10.4). — [diary](../diary/2026-12-21_drive_sync.md)
    - [x] Verify concurrent offline edits on two devices, repeated sync and expired authorization with simulated Google responses. — [diary](../diary/2026-12-21_drive_sync.md)
    - [x] Show the Google account name in the app header and identify the signed-in account in the dialog. — [diary](../diary/2026-12-22_drive_sync.md)
- [x] S6.9 Add an optional OAuth backend so Drive sync can renew access without hourly sign-in prompts. — [diary](../diary/2026-12-22_deployment.md)
    - [x] Exchange authorization codes and protect refresh tokens on the server. Keep book and practice data transfers directly between browser and Drive. — [diary](../diary/2026-12-22_deployment.md)
    - [x] Resume authorized sync after access token expiry and browser restart. Stop renewal on logout or revoked access. — [diary](../diary/2026-12-22_deployment.md)
- [x] S6.10 Publish Google Drive authorization for users outside the test group.
    - [x] Publish a privacy policy at `https://zen-type.com/privacy/` covering Google data access, use, storage and sharing. — [diary](../diary/2026-12-22_privacy.md)
    - [x] Publish terms of service at `https://zen-type.com/terms/`. — [diary](../diary/2026-12-22_privacy.md)
    - [x] Link both pages from the homepage and Google sign-in dialog. — [diary](../diary/2026-12-22_privacy.md)
    - [x] Use the same URLs on the Google consent screen. — [diary](../diary/2026-12-22_privacy.md)
    - [x] Verify ownership of `zen-type.com` and register it as an authorized domain. — [diary](../diary/2026-12-22_privacy.md)
    - [x] Complete Google Auth Platform branding with the app name, logo, support email, developer contact, homepage and policy links. — [diary](../diary/2026-12-22_privacy.md)
    - [x] Deploy: switch the OAuth audience to production, complete applicable brand verification and test sign-in outside the test group.

## S7. Book versioning
- [x] S7.1 Every session, raw chunk and progress record stores bookId + contentHash (needs B1.3). — [diary](../diary/2026-12-22_book_versioning.md)
- [x] S7.2 On hash mismatch at load, remap the offset using the pipeline offset map. — [diary](../diary/2026-12-23_book_versioning.md). Unchecked: real browser.
- [x] S7.3 Fallback remap: search the 64-char context snippet near the old offset; ask the user if not found. Decision: not found offers the paragraph at the same share of the chapter or a restart; Escape keeps the estimate. Unchecked: real browser; searches only the same chapter index. — [diary](../diary/2026-12-22_book_versioning.md)
- [x] S7.4 Keep old raw hashes and preserve existing aggregates when a book version is unavailable. A full rebuild requires all versions. — [diary](../diary/2026-12-23_book_versioning.md)

## S9. Statistics views (data side; charts in U12)
- [x] S9.1 Session chart: speed smoothed over a 30 s window, errors on a second axis, from S3.14 buckets (user, 2026-12-09). — [diary](../diary/2026-12-22_statistics_views.md)
- [x] S9.2 Progress chart: one point per session (WPM, accuracy) plus a smoothed trend line; default range last 365 days, any date range (user, 2026-12-09). Decision: EWMA trend only, no LOESS; accuracy from matched and error positions, no schema change. — [diary](../diary/2026-12-22_statistics_views.md)
- [x] S9.3 Keyboard map: per physical key, speed shade (median latency) and error shade (error rate), for the selected range. Decision: U12.4 uses browser layout labels. — [diary](../diary/2026-12-22_statistics_views.md)
- [x] S9.4 Bad combinations: weakest bigrams and trigrams by S4 score, with sample words from the book. Decision: S4 top 5 per order with lifetime scores, not top 10 per range. — [diary](../diary/2026-12-22_statistics_views.md)
- Unchecked (S9.1–S9.4): real browser; query time on a long history (S8.2).
- [x] S9.5 Suggested extras. — [diary](../diary/2026-12-22_statistics_views.md)
    - [x] Error-type breakdown, rhythm consistency per session, warm-up curve, calendar of days typed (no streak counter), time and pages per day. Decision: a page is 1800 chars.
    - [x] Problem words and hesitation points from per-word day records. Decision: words live in `dayUnits` under `WORD_ORDER` (-1), not a new store, so no schema bump; flush, rebuild, backup and sync carry them. Unchecked: days saved before need a rebuild; words per day are not capped.
    - [x] Metronome accuracy (U13.4): beat phase histogram per session header. Unchecked: real browser audio timing; not in raw, so a rebuild keeps the stored histogram.

## S8. Stats query API for UI
- [ ] S8.1 Pure read functions for the view contracts below. The screens exist. Chapter rows lack lastTyped and range support varies by query.
- [ ] S8.2 Queries read aggregates only, never scan raw; each under 50 ms on a 1M-char history.

## Technical spec

### Keystroke record (raw log, packed)
| Field | Type | Notes |
|---|---|---|
| dt | varint ms | since previous event in session; capped at 600000 |
| kind | 3 bits | char, backspace, word-delete, pause, resume, composition |
| key | varint codepoint | `event.key` result char; 0 for non-char kinds |
| code | uint8 | index into fixed `event.code` table (about 100 codes); 255 unknown |
| mods | 3 bits | shift, alt/AltGr, repeat |
| offset | zigzag varint | book offset of cursor, delta from previous record |
| pauseReason | in kind payload | idle, hidden, blur |
Expected char is not stored; derive from book text + offset + contentHash.

### Commit op record (per committed reference position)
| Field | Type | Notes |
|---|---|---|
| op | 3 bits | match, alternative match (1:N, counts as match), substitution, omission, transposition, extra, skipped (engine resync; not an error) |
| retype | 1 bit | position typed again after a backspace wipe (S1.8) |
| corrected | 1 bit | mistake later fixed by backspace; still counts as error |
| ksIdx | varint delta | keystroke that produced it, for latency attribution; absent with the no-key bit (DEL, SKIP, keys from an earlier session) |
| typed | varint codepoint | only for substitution and extra |
Reference offset is implicit: ops are sequential from chunk `firstOffset`; extra does not advance it. A rewind record (op 0) carries a zigzag pos delta instead of ksIdx and typed.

### Derived metrics
- Attempt on char c: every commit op whose reference char is c. Error: op is not match, or `corrected` is set. At most one error per reference position: wrong, backspace, wrong again is still one (user, 2026-12-08). Extra chars attach to the next reference position, so they do not add a second error there.
- Accuracy = error-free positions / positions. Decision (user, 2026-12-08): mistakes fixed by backspace still count; no separate net accuracy is shown.
- Error types (substitution, omission, extra, transposition, missed space, case slip) are stored separately but shown as one "mistakes" number for now (user, 2026-12-08).
- Substitution e to t: confusion[e][t] += 1, error on e. Omission: error on e; e is space gives "missed space". Extra char t: insertion error attributed to the next expected char and to bigram (prev expected, next expected); t is space gives "extra space". Transposition ab to ba: one error on bigram ab and on a.
- Latency of char c: dt of the keystroke that produced it. Excluded if previous event was pause, backspace, or an error op; or dt > idle threshold. Bigram ab latency = latency of b when a was matched immediately before.
- Latency stored as log-bucket histogram: 40 buckets from 30 ms to 3000 ms, ratio 1.125; mergeable, gives median and p90.
- Idle: gap > max(2000 ms, 6 x rolling median inter-key interval of last 50 keys), or page hidden/blurred. Idle time is excluded from active time; the next keystroke latency is excluded.
- Speed: CPM = 60000 x matched chars / active ms; WPM = CPM / 5. Shown per session, day and rolling 7 days only.
- Rhythm: median absolute deviation of ln(inter-key interval) over non-excluded intervals; lower is steadier.
- Session: start/end time, active ms, start/end offset, chars committed, error counts by type, engine version, contentHash.
- Daily: key (local date, deviceId); chars, active ms, sessions, accuracy, CPM, errors by type, book offsets reached.

### Weak-unit score (char, bigram or trigram)
Names below are the code names. Fields of one unit live in its `units` record.
- Decayed counts: before each update, `decayedAttempts`, `decayedErrors`, `decayedLogLatencySum` and `decayedLatencySamples` are multiplied by 2^(-(`globalCharCounter` - `charCounterAtUpdate`) / `HALF_LIFE`). `globalCharCounter` counts committed attempts; `charCounterAtUpdate` is its value at the unit's last update; `HALF_LIFE` = 20000 chars.
- Shrunk error rate: `shrunkErrorRate` = (`decayedErrors` + `errorPriorWeight` x `globalErrorRate`) / (`decayedAttempts` + `errorPriorWeight`); `globalErrorRate` is the decayed error rate of all units of the same order; `errorPriorWeight` = 30.
- Shrunk log latency: `shrunkLogLatency` = (`decayedLogLatencySum` + `latencyPriorWeight` x `globalLogLatency`) / (`decayedLatencySamples` + `latencyPriorWeight`); `globalLogLatency` is the median ln(latency ms) of the same order; `latencyPriorWeight` = 15.
- Weakness: `weakness` = log2(`shrunkErrorRate` / `globalErrorRate`) + `latencyWeight` x (`shrunkLogLatency` - `globalLogLatency`) / ln 2; `latencyWeight` = 2, so one latency doubling weighs like two error-rate doublings; tuned in S4.5.
- Eligibility: 20+ raw attempts in the last `HALF_LIFE` chars. Enter the weak list at `weakness` > 0.6, leave it at `weakness` < 0.3.
- Bigrams and trigrams use their own `globalErrorRate` and `globalLogLatency` by order, so they do not dominate single chars.

### IndexedDB schema (database `zen-type`, version = schema version)
| Store | Key | Indexes | Content |
|---|---|---|---|
| meta | name | none | schemaVersion, deviceId, persistGranted, lastExportAt, globalCharCounter |
| books | bookId | none | title, version, contentHash, length, addedAt |
| progress | [bookId, chapter] | bookId | contentHash, offset, engineSnapshot, context64, updatedAt, sessionId |
| chapters | [bookId, chapter] | bookId | per-chapter aggregate (S3.12) |
| dayUnits | [day, order, gram] | day | per-day unit counts (S3.13) |
| sessions | sessionId (ULID) | [bookId, startedAt], day | session summary above |
| rawChunks | [sessionId, seq] | day | firstOffset, firstKey, nEvents, `keys` bytes, `ops` bytes, contentHash; one chunk per flush |
| daily | [day, deviceId] | day | daily aggregate above |
| units | [order, gram] | none | attempts, errors, corrected, errorsByType, latencyHistogram, decayedAttempts, decayedErrors, decayedLogLatencySum, decayedLatencySamples, charCounterAtUpdate |
| confusion | [expected, typed] | expected | lifetime count, decayed count |
| physKeys | code | none | attempts, errors, latency histogram |
| covers | bookId (out-of-line) | none | resized JPEG Blob of an uploaded book |
localStorage: settings (theme, font size, layout hint) and the progress mirror only.

### Volume estimates (1M committed chars)
- Events: about 1.1M keystrokes (8% backspace and extras), 1.02M ops.
- Packed: keystroke about 4.5 bytes, op about 1.2 bytes; total about 6.2 MB raw. Gzip in export about 2.5 MB.
- Unpacked JS objects in IDB would cost about 100 bytes per event (over 200 MB); hence packed Uint8Array chunks of 1024 keystrokes.
- Aggregates: units about 10k records x 250 B = 2.5 MB; daily 365 x 2 KB = 0.7 MB; sessions 1000 x 300 B = 0.3 MB.
- A full book of raw data fits easily even without pruning; the 365-day pruning matters only across many books.

### Quotas and eviction
- Chrome/Edge: up to 60% of disk per origin. Firefox: best-effort min(10% disk, 10 GiB) per site; persistent up to 50% of disk. Safari 17+: about 60% of disk for browser apps.
- Best-effort storage may be evicted under disk pressure (LRU by origin); `persist()` exempts it.
- Safari ITP deletes all script-writable storage after 7 days of Safari use without interaction with the site; home-screen web apps are exempt. Typing counts as interaction; a long break does not.
- Private mode: IDB works but in memory only; quota is small; all data lost on close.

### Flush, crash and multi-tab rules
- Flush triggers: 200 commits, 5 s since last commit, `visibilitychange` to hidden (primary), `pagehide` (best effort; IDB may not finish). No `beforeunload`, to keep bfcache.
- Worst-case loss on crash: last 5 s or 200 chars of raw log and aggregates; progress mirror in localStorage limits position loss to the same.
- Only committed text is persisted; the engine uncommitted tail is retyped after reload.
- Writer lock: `navigator.locks.request('zen-type-writer', {ifAvailable: true})`; on failure the tab is read-only; takeover uses `{steal: true}` and the old tab flushes and goes read-only.
- BroadcastChannel `zen-type` messages: `progress`, `stats-updated`, `writer-changed`.

### Backup file
- `{header: {format, formatVersion, schemaVersion, exportedAt, deviceId}, stores, settings?}` with raw byte arrays as base64.
- Merge rules: sessions, rawChunks and daily union by key (daily keyed by deviceId, so no collisions); units, confusion and physKeys rebuilt from merged raw plus local lifetime counts for pruned days; progress per book keeps the newer `updatedAt`.

### View data contracts
- Session series: `[{t0, chars, errors, activeMs}]` per 5 s bucket. Speed = chars/5 per active minute over a trailing 30 s window; errors = count per bucket.
- Progress points: `[{sessionId, day, wpm, accuracy, activeMs}]`. Trend: EWMA with a half-life of 10 sessions (S9.2).
- Keyboard map: `[{code, label, n, medianMs, errorRate}]`. Shades use a quantile scale per range, so colors stay comparable within one view. Keys under 20 samples are greyed.
- Combinations: `[{gram, n, errorRate, medianMs, score, examples[]}]`, top 5 per order with lifetime scores (S9.4).
- Chapter list: `[{chapter, title, percent, wpm, accuracy, lastTyped}]`.
- Queries take `{from, to}` (local days) and read only aggregates. Combination scores use lifetime data (S9.4).

### Test plan
- Aggregators: synthetic event streams with known answers (all-match, one substitution, missed space, transposition, idle gap, backspace correction).
- Decay and shrinkage: property tests that a unit with 0 samples scores 0 and that order of equal-time events does not matter.
- Rebuild equivalence: incremental aggregates equal full rebuild from raw.
- Migrations: fixture DBs for every past schema in `fake-indexeddb`, migrate to current, compare snapshots.
- Quota: fake IDB that throws `QuotaExceededError`; assert buffer kept, raw pruned, progress written.
- Backup: export, import replace and merge round trips; newer-schema file rejected; corrupt gzip rejected.
- Multi-tab: two Playwright pages; only one writes; takeover flushes the old tab.

## Decisions (user, 2026-12-08)
- Raw keystroke logs are kept for 365 days (S5.4).
- Training suggestions include bigrams and trigrams from the start (S4.4).
- Backup merge: per-book progress comes from the newest save (S6.5).
