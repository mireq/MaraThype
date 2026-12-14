# Statistics and storage

## Objective
Record every keystroke and every committed alignment op cheaply and durably, keep incremental aggregates that answer "how am I doing" and "what needs training" honestly, and never lose book progress. Browser-only: IndexedDB, no server, user-owned backups.

## Suggested order
1. S1 Event schema and recorder — raw log must start accumulating as soon as the engine commits; aggregates can be rebuilt from it later.
2. S2 Persistence core — progress save and raw log need a real store before any user types a real book.
3. S3 Aggregators — first visible value; depend on the fixed raw schema so they can be rebuilt by replay.
4. S5 Durability — quota, persist, Safari eviction; must land before real users invest weeks of typing.
5. S4 Weak-key scoring — needs weeks of aggregate data to tune; formula is cheap once S3 exists.
6. S8 Query API for UI — data contracts for U once the aggregates are stable.
7. S6 Backup — the only defence against eviction and device loss; small once the schema is stable.
8. S7 Book versioning — needed only when the pipeline re-cleans a book users are already typing.

## S1. Event schema and recorder
- [x] S1.1 Keystroke record: fields and packed binary encoding per the spec below (needs E2.5). — [diary](../diary/2026-12-11_keystroke_record.md)
- [ ] S1.2 Commit op record: one op per reference char plus extra-char ops, linked to keystroke index.
- [ ] S1.8 Rewind and retype (E2.5): per chapter keep bitsets `counted[pos]` and `errored[pos]`. A retype op on a counted position adds no attempt and no latency sample; it adds one error only if the position had none. Append-only, no rollback (user rule 2026-12-09: wipe to chapter start).
- [ ] S1.3 Capture `event.key`, `event.code`, modifiers, repeat flag; composed chars from `compositionend`/`input` (needs U2).
- [ ] S1.4 Pause markers: idle gap, `visibilitychange` hidden, window blur, focus regained.
- [ ] S1.5 Session boundaries: new session after load or after idle > 30 min; session header record.
- [ ] S1.6 Recorder is a pure module: engine events in, packed chunks plus aggregate deltas out; no DOM, no IDB.
- [ ] S1.7 Decision: store raw keystrokes and commit ops both; replay through engine is not relied on, since engine versions change alignment.

## S2. Persistence core
- [x] S2.1 IndexedDB schema v1 with stores and indexes per the spec. Decision: lands as DB version 4 on top of progress/books/covers. Unchecked: real-browser upgrade of an existing v3 DB. — [diary](../diary/2026-12-11_idb_schema.md)
- [ ] S2.2 Migration runner: ordered steps keyed by schema version, run inside `onupgradeneeded`.
- [ ] S2.3 Write buffer with flush triggers: 200 commits, 5 s without commits, `visibilitychange` hidden, `pagehide`. Ops arrive per paragraph (E2.5), so each flush also stores the engine snapshot of the open paragraphs (E6.2).
- [ ] S2.4 One IDB transaction per flush: raw chunk + aggregate deltas + progress, atomic.
- [ ] S2.5 Progress record per chapter: bookId, chapter, contentHash, offset, engine snapshot, context snippet; plus the last opened chapter per book. Opening a chapter resumes at its own offset (user, 2026-12-09) (needs E6.2, B5.6).
- [ ] S2.6 Mirror progress to localStorage on every flush as a fallback (under 1 KB).
- [ ] S2.7 Single writer tab via Web Locks; other tabs read-only with a "continue here" takeover.
- [ ] S2.8 BroadcastChannel notifies other tabs of progress and stats changes.
- [ ] S2.9 Handle `versionchange`: close the DB, reload notice in old tabs.

## S3. Aggregators
- [ ] S3.1 Idle detector and active-time accounting per the spec. The session timer starts at the first keystroke and pauses automatically on idle (user, 2026-12-09).
- [ ] S3.2 Per-char stats: attempts, errors by type, corrected-later, latency histogram, decayed counters.
- [ ] S3.3 Bigram and trigram stats: same fields, letters/space/punctuation grams only.
- [ ] S3.4 Confusion matrix: expected char x typed char counts.
- [ ] S3.5 Error-type distribution: substitution, omission, insertion, transposition, missed space, extra space.
- [ ] S3.6 Speed: CPM and WPM over active time only; per session, per day, rolling 7 days.
- [ ] S3.7 Rhythm: MAD of log inter-key interval per session.
- [ ] S3.8 Daily aggregates per day and device: chars, active ms, sessions, accuracy, speed, errors by type.
- [ ] S3.9 Per-physical-key stats keyed by `event.code` for the keyboard heatmap.
- [ ] S3.10 Rebuild-from-raw tool: recompute all aggregates by replaying raw chunks; used after aggregator bug fixes.
- [ ] S3.11 Unchecked: trigram store size on a real book; cap at the 5000 most frequent if it exceeds 2 MB.
- [ ] S3.12 Per-chapter aggregates: chars typed, active ms, WPM, accuracy, last typed date; shown in the chapter list (user, 2026-12-09).
- [ ] S3.13 Per-day unit aggregates (chars, physical keys, bigrams, top 2000 trigrams), kept forever, so keyboard and combination views filter by any date range.
- [ ] S3.14 Session time series: 5 s buckets (chars, errors, active ms) stored in the session record, kept forever after raw pruning.

## S4. Weak-key scoring
- [ ] S4.1 Shrunk error rate and shrunk log latency per unit (char, bigram, trigram) per the formula.
- [ ] S4.2 Recency decay by typed-char counter, not wall time, so breaks do not erase history.
- [ ] S4.3 Hysteresis on the weak list so items do not flicker between sessions.
- [ ] S4.4 "What needs training" output: top 5 chars, top 5 bigrams, top 5 trigrams, top confusion pairs, with evidence counts. Decision: bigrams and trigrams from the start (user, 2026-12-08).
- [ ] S4.5 Unchecked: tune `errorPriorWeight`, `latencyPriorWeight`, `latencyWeight` and `HALF_LIFE` on 4+ weeks of real data.

## S5. Durability and quota
- [ ] S5.1 Call `navigator.storage.persist()` after the first session that commits 500+ chars; store the result.
- [ ] S5.2 Read `navigator.storage.estimate()` on startup; warn quietly when usage exceeds 80% of quota.
- [ ] S5.3 Catch `QuotaExceededError` on flush: keep buffer, prune raw, retry, then write progress alone.
- [ ] S5.4 Retention: prune raw chunks older than 365 days after their days are rolled into daily aggregates. Decision (user, 2026-12-08).
- [ ] S5.5 Detect ephemeral storage (private mode, persist denied, tiny quota) and show a calm notice.
- [ ] S5.6 Safari eviction guard: backup reminder after 14 days without export when not persisted or not installed.
- [ ] S5.7 Decision: aggregates and progress are never pruned; only raw chunks are.

## S6. Backup export and import
- [ ] S6.1 Export all stores to JSON, gzip via `CompressionStream('gzip')`, download as `.marathype.json.gz`.
- [ ] S6.2 File header with format id, schema version, app version, export time, device id.
- [ ] S6.3 Import: decompress, validate header and shapes, migrate old schema up before writing.
- [ ] S6.4 Import mode replace: wipe stores, write all, in one transaction.
- [ ] S6.5 Import mode merge: union by keys, rebuild decayed stats from merged raw, per-book progress from the newest save. Decision (user, 2026-12-08).
- [ ] S6.6 Reject files with a newer schema than the app with a clear message.
- [ ] S6.7 Fallback when `CompressionStream` is missing: plain JSON export.
- [ ] S6.8 Sync-ready data: every record carries deviceId and updatedAt; logs are append-only; merge equals S6.5. A later cloud adapter (WebDAV, Dropbox or Google Drive via OAuth PKCE, client-only) only uploads and downloads the backup file. Suggestion, not planned.

## S7. Book versioning
- [ ] S7.1 Every session, raw chunk and progress record stores bookId + contentHash (needs B1.3).
- [ ] S7.2 On hash mismatch at load, remap the offset using the pipeline offset map (needs B6).
- [ ] S7.3 Fallback remap: search the 64-char context snippet near the old offset; ask the user if not found.
- [ ] S7.4 Old raw chunks keep their old hash; per-char aggregates are text-independent and stay valid.

## S9. Statistics views (data side; charts in U12)
- [ ] S9.1 Session chart: speed smoothed over a 30 s window, errors on a second axis, from S3.14 buckets (user, 2026-12-09).
- [ ] S9.2 Progress chart: one point per session (WPM, accuracy) plus a smoothed trend line; default range last 365 days, any date range (user, 2026-12-09).
- [ ] S9.3 Keyboard map: per physical key, speed shade (median latency) and error shade (error rate), for the selected range.
- [ ] S9.4 Bad combinations: weakest bigrams and trigrams by S4 score, with sample words from the book.
- [ ] S9.5 Suggested extras: problem words, hesitation points (pauses before words), error-type breakdown, rhythm consistency, warm-up curve, calendar of days typed (no streak counter), time and pages per day, metronome accuracy (U13.4).

## S8. Stats query API for UI
- [ ] S8.1 Pure read functions returning the data contracts below (needs U6).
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
| ksIdx | varint delta | keystroke that produced it, for latency attribution |
| typed | varint codepoint | only for substitution and extra |
Reference offset is implicit: ops are sequential from chunk `firstOffset`; extra does not advance it.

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

### IndexedDB schema (database `marathype`, version = schema version)
| Store | Key | Indexes | Content |
|---|---|---|---|
| meta | name | none | schemaVersion, deviceId, persistGranted, lastExportAt, globalCharCounter |
| books | bookId | none | title, version, contentHash, length, addedAt |
| progress | [bookId, chapter] | bookId | contentHash, offset, engineSnapshot, context64, updatedAt, sessionId |
| chapters | [bookId, chapter] | bookId | per-chapter aggregate (S3.12) |
| dayUnits | [day, order, gram] | day | per-day unit counts (S3.13) |
| sessions | sessionId (ULID) | [bookId, startedAt], day | session summary above |
| rawChunks | [sessionId, seq] | day | firstOffset, nEvents, `keys` bytes, `ops` bytes, contentHash |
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
- Writer lock: `navigator.locks.request('marathype-writer', {ifAvailable: true})`; on failure the tab is read-only; takeover uses `{steal: true}` and the old tab flushes and goes read-only.
- BroadcastChannel `marathype` messages: `progress`, `stats-updated`, `writer-changed`.

### Backup file
- `{format: "marathype-backup", schema: N, app: "x.y.z", exportedAt, deviceId, stores: {...}}`; raw byte arrays as base64.
- Merge rules: sessions, rawChunks and daily union by key (daily keyed by deviceId, so no collisions); units, confusion and physKeys rebuilt from merged raw plus local lifetime counts for pruned days; progress per book keeps the newer `updatedAt`.

### View data contracts
- Session series: `[{t0, chars, errors, activeMs}]` per 5 s bucket. Speed = chars/5 per active minute over a trailing 30 s window; errors = count per bucket.
- Progress points: `[{sessionId, day, wpm, accuracy, activeMs}]`. Trend: EWMA over sessions with a half-life of 10 sessions, or LOESS when there are over 30 points.
- Keyboard map: `[{code, label, n, medianMs, errorRate}]`. Shades use a quantile scale per range, so colors stay comparable within one view. Keys under 20 samples are greyed.
- Combinations: `[{gram, n, errorRate, medianMs, score, examples[]}]`, top 10 per order.
- Chapter list: `[{chapter, title, percent, wpm, accuracy, lastTyped}]`.
- Every query takes `{from, to}` (local days) and reads only aggregates.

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