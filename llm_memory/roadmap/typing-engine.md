# Typing engine

## Objective
Pure TypeScript module (no DOM) that aligns a keystroke stream to a whole book with forgiving character-level alignment.
Cursor never freezes on extra/missing letters or spaces, errors mark single characters, cost stays far below 1 ms per keystroke.
Emits committed per-character events that the statistics layer (S) stores.

## Suggested order
1. E1 Core incremental DP — everything else is built on it; prototype already validates it.
2. E2 Commit, backspace, events — fixes the event schema S needs; start S recording early.
3. E3 Recovery and windowing — makes it safe for a whole book and for skipped lines.
4. E4 Input contract — needs the typeable text decision shared with B.
5. E5 Test suite and benchmarks — locks behavior before UI tuning starts.
6. E6 API, serialization, integration — U and S consume it; resume across days.

## E1. Core incremental alignment
- [x] E1.1 Banded semi-global OSA-Damerau DP, one row per typed char (spec below) — [diary](../diary/2026-12-09_poc.md)
- [x] E1.2 Integer costs: match 0, sub/ins/del/trans 2. Decision: all error types weigh the same for now; types are still recorded separately (user, 2026-12-08). — [diary](../diary/2026-12-09_poc.md)
- [x] E1.3 Cursor = argmin of last row; ties nearest predicted cursor, then smaller index — [diary](../diary/2026-12-09_poc.md)
- [x] E1.4 Backtrace with fixed preference: diagonal, transposition, extra, missing — [diary](../diary/2026-12-09_poc.md)
- [x] E1.5 Anchored band [commit boundary .. predicted+F], F=32, cap Wmax=512. Decision: centered band refuted by benchmark. — [diary](../diary/2026-12-09_poc.md)
- [x] E1.6 Row pool (no allocation per keystroke); rows store lo, width, Int32Array — [diary](../diary/2026-12-09_poc.md)

## E2. Commit, backspace, events
- [x] E2.1 Commit: K=8 trailing matches on best path, at least 2K rows since last commit. Fixes the DP anchor; each committed keystroke keeps its aligned ref position. — [diary](../diary/2026-12-09_poc.md)
- [x] E2.2 Forced commit when rows > 256, keep last 64 rows — [diary](../diary/2026-12-09_poc.md)
- [x] E2.3 Backspace inside the open DP region pops one row (O(1)); beyond it, pops a committed keystroke and re-anchors the DP (O(1), no replay). Decision: reaches the chapter start, holding Backspace wipes everything (user, 2026-12-09).
- [x] E2.4 Erased-error tracking per reference position: at most one error per position, however many wrong attempts (user, 2026-12-08) — [diary](../diary/2026-12-09_poc.md)
- [x] E2.5 Emit op events and raw keystroke log at each commit (schema below); backspace behind an emitted point emits `rewind(pos)`, and retyped positions come again flagged `retype` — [diary](../diary/2026-12-11_engine_events.md). Decision: op events carry `t`, not a keystroke index; the recorder links `ksIdx` by time (E6.4).
- [x] E2.6 Live view: ops of the visible typed region for rendering; only the open DP region is recomputed per keystroke — [diary](../diary/2026-12-09_poc.md)
- [x] E2.8 Start anywhere: create the engine at any chapter offset; leaving the chapter keeps its typed state. Found done 2026-12-15. Unchecked: real browser. — [diary](../diary/2026-12-15_chapter_resume.md)
- [x] E2.7 Per-chapter typed state: committed ops (1 byte per ref pos), extras and aligned positions; persisted so backspace still reaches the chapter start after reload (needs S2.5). Unchecked: real browser. — [diary](../diary/2026-12-14_retype.md)

## E3. Recovery and windowing
- [x] E3.1 Lost detection: cost grew >= L over last L=16 rows and last S=8 typed chars do not match at cursor — [diary](../diary/2026-12-09_poc.md)
- [x] E3.2 Resync: nearest exact match of last 12 typed chars within 512 ahead; skipped chars emitted as SKIP, not as errors. Decision: 12, not 8; 8 jumped falsely on real text (P2 fuzz) — [diary](../diary/2026-12-09_poc.md)
- [x] E3.3 Reference = whole book text in memory (about 2.4 MB as UTF-16); the band moves indices only, no slicing or chunk appends (needs B1) — [diary](../diary/2026-12-09_poc.md)
- [x] E3.4 Global offset = index into the book text; the same offset is used for display and storage — [diary](../diary/2026-12-09_poc.md)
- [ ] E3.5 Resync false-positive guard on repeated phrases. Unchecked: tail 12 gave 0 false jumps in 5.4M fuzz keys on Pride and Prejudice; repetitive texts (refrains) not tested.

## E4. Input contract
- [x] E4.1 Alternatives: the original char, or any alternative from the shared typing map, 1:1 (`"` for „) or 1:N (`ae` for æ, `...` for …). The book shows the original. Accent matching follows E4.6. (needs B1.2) — [diary](../diary/2026-12-09_poc.md)
- [ ] E4.6 Accent setting: ignore all accents; ignore accents outside the user's country language; or require accents. Preserve original book text. Decision: define how the country language is selected and which accented characters belong to it before implementing the middle mode.
- [x] E4.5 DP transition for 1:N alternatives (spec below); bench that it keeps p99 under 10 us. [diary](../diary/2026-12-09_poc.md)
- [x] E4.2 Enter matches only "\n"; space at a paragraph end is a substitution, the cursor still moves on. Decision (user, 2026-12-08). — [diary](../diary/2026-12-09_poc.md)
- [x] E4.3 Input filter: accept printable chars, Enter, Backspace; ignore modifiers, dead keys, IME composition (needs U2) — [diary](../diary/2026-12-14_input_capture.md)
- [x] E4.4 Case-sensitive; a case slip is a normal error. Decision (user, 2026-12-08). — [diary](../diary/2026-12-09_poc.md)

## E5. Test suite and benchmarks
- [x] E5.1 Behavioral table tests (below) as unit tests with expected cursor trace and ops — [diary](../diary/2026-12-09_poc.md)
- [x] E5.2 Fuzz: seeded typo injection into real book text; assert cursor within 2 of truth outside 16-key error windows — [diary](../diary/2026-12-09_poc.md)
- [ ] E5.3 Stability metric: count flips of already-passed characters; regression threshold
- [x] E5.4 Perf bench: p50/p99/p99.9 per keystroke incl. live view; CI fails above 100 us p99.9 on dev machine — [diary](../diary/2026-12-09_poc.md)
- [ ] E5.5 Browser measurement in Chromium and Firefox on a mid-range laptop, plus one mid-range Android phone (secondary target, user 2026-12-09).

## E6. API, serialization, integration
- [x] E6.1 ES module API (sketch below), zero dependencies, no DOM — [diary](../diary/2026-12-09_poc.md)
- [x] E6.2 Snapshot = committed global position + uncommitted typed chars and times; resume replays them. Done earlier as `ChapterState` (`anchor`, `open`) with `toRecord`/`fromRecord`; found done 2026-12-14. — [diary](../diary/2026-12-14_retype.md)
- [x] E6.3 Main thread only. Decision: no Web Worker, no Wasm (bench is ~1 us per key). — [diary](../diary/2026-12-09_poc.md)
- [x] E6.4 Feed adapter between engine and session recorder. Found done 2026-12-15. Decision: ops link keys by unique key time, not an engine key index. Unchecked: real browser. — [diary](../diary/2026-12-15_chapter_resume.md)

## Algorithm spec

Prototype (research, not product code): `~/temp/-home-mirec-Documents-Praca-python-marathype-web/alignment/`
`engine.mjs` (engine, about 170 lines), `bench.mjs` (cases, fuzz, timing, stability; `node bench.mjs`), `corpus.txt` (1.2M chars English text).

### State
- `ref`: the whole book text as Uint16Array; index = global offset.
- `start`: index of the last commit (DP anchor). Everything before it is fixed unless the user backspaces into it.
- `T[0..n)`: typed char codes since commit, with timestamps. `rows[0..n]`: one DP row per typed char plus row 0.

### DP (semi-global, restricted Damerau / OSA)
`D[i][j]` = min cost of aligning `T[0..i)` with `ref[start..j)`. Columns j in `[start, len]`.
- Row 0: `D[0][j] = (j - start) * del` (reference skipped before first typed char counts as missing).
- `D[i][start] = D[i-1][start] + ins`.
- `D[i][j] = min( D[i-1][j-1] + (eq(T[i-1], ref[j-1]) ? 0 : sub),   // match / substitution`
  `D[i-1][j] + ins,   // extra typed char, cursor stays`
  `D[i][j-1] + del,   // missing reference char, cursor advances`
  `D[i-2][j-2] + trans if T[i-1]==ref[j-2] && T[i-2]==ref[j-1] && T[i-1]!=T[i-2],`
  `D[i-L][j-1] + 0 if ref[j-1] has an alternative a of length L >= 2 and T[i-L..i) == a )   // 1:N alternative`.
- The 1:N term runs only at the few ref positions that have such alternatives (a precomputed bitset), so the common path stays unchanged. L <= 3.
- Free trailing reference: cursor `c_i = argmin_j D[i][j]`. Reference after the cursor costs nothing.
- `eq(typed, ref)`: see Input normalization. Case-sensitive.
- Costs: match 0, sub 2, ins 2, del 2, trans 2. Equal indel and sub costs keep the DP symmetric; tie-break decides display.

### Tie-breaking
- Cursor: among equal minima pick j nearest to `pred = c_{i-1} + 1`, then smaller j. This means "advance one per key" wins ties.
- Backtrace preference on equal cost: diagonal, transposition, extra, missing.
- Consequence: an ambiguous key shows as substitution first and re-resolves on the next key. Example: "helo" shows `...s`, cursor 4. Typing space flips it to "missing l", cursor 6.
- Alternative "prefer smaller j" refuted: typing a wrong word would freeze the cursor (all extra), which is the behavior we avoid.

### Band (anchored)
- Row i spans `hi = min(len, pred + F)`, `lo = max(start, hi - Wmax + 1)`; cells outside the band are INF.
- Band reaches back to the commit boundary, so garbage typed for any length up to 256 keys can be re-aligned exactly.
- Width is usually (rows since commit) + F, about 25 to 80 cells.
- Centered band (`pred +- W/2`) refuted. Garbage bursts longer than W/2 put the truth behind the band, and the cursor never comes back. W=16 lost 80 to 93% of keys in fuzz.
- Forward reach F bounds what the DP can skip in one step. Longer skips go to resync.

### Lost detection and resync
- Lost when `D[n][c_n] - D[n-16][c_{n-16}] >= 16` (half of the last 16 keys are errors), and the last 8 typed chars do not match before the cursor.
- Search: q from c_n+1 up to c_n+512 for exact `eq` match of the last 8 typed chars ending at q. Take the nearest.
- Accept only if q-8 is ahead of the best path point at row n-8. Then commit the path up to that point. Emit `SKIP` for the jumped ref chars. Set start = q-8 and replay the 8 typed chars.
- A trigger that only checks for no match at the cursor jumped falsely after a plain transposition. The cost-growth condition fixed it.

### Commit rule
- Condition: `n >= 2K`, `D[n][c] == D[n-K][c-K]`, and `T[n-K..n) eq ref[c-K..c)` with K=8. A best path ending in K matches therefore exists.
- Commit point `(n-K, c-K)`. Backtrace from it to row 0, write ops into the chapter typed state, record each committed keystroke's aligned ref position, emit events, set start = c-K. Keep the last K typed chars and rebuild their K rows (cost K x width, every ~K keys).
- Forced commit: if rows > 256 (long garbage), commit the best path up to row n-64.
- Committed text never changes visually, except when the user backspaces into it.

### Backspace (reaches the chapter start)
- Inside the open DP region: pops the last row, typed char and timestamp. No recomputation is needed.
- Behind the DP anchor: pop the last committed keystroke k, mark its ref positions pending again, set start = aligned position after keystroke k-1, reset rows to row 0. O(1), no replay. Extras attached to the popped position go with it.
- Emitted events are never retracted. The first backspace behind the emitted point sends `rewind(pos)`; retyped positions are emitted again with `retype = 1`, and S counts them by the one-error-per-position rule (S3).
- If the popped key's op was not a match, set `wrong[pos] = 1` (global ref pos). One error per position, however many wrong attempts.
- Holding Backspace at 30 keys per second costs nothing noticeable: each pop is O(1) plus a dirty-range repaint (U3.6).

### Book text in memory
- The whole book stays in memory as one string. The DP moves indices only: no slicing, no chunk appends.
- Memory: text about 2.4 MB (1.2M UTF-16 units); rows <= 257 x (Wmax+1) Int32, about 0.5 MB worst case (pool), typical peak 46 to 67 rows; chapter typed state about 1 byte per ref char plus 4 bytes per keystroke (60K-char chapter: under 0.5 MB).

### Events
- Committed op (one per ref char, plus one per extra typed char), in book order:
  `{op: MATCH|SUB|INS|DEL|TRANS|SKIP, pos: global ref index, expected: ref char, typed: char|null, t: ms|null, erased: n}`.
  TRANS covers 2 ref chars (emit 2 events with op TRANS). INS uses pos of the next ref char.
- Raw keystroke log (S stores it as is): `{t, key | "BS", pos: cursor after, verdict: op of that key at typing time}`. Inter-key timing and per-key latency come from here.
- Live view (not persisted): ops of the uncommitted region for rendering, from a backtrace of at most ~16 rows.

### Input normalization
- Decision (user, 2026-12-09): reference = display text, 1:1; originals stay visible (æ, œ, £, …). The cleaner only normalizes: one "\n" per paragraph, NBSP becomes space, no line-wrap hyphens.
- `eq(typed, ref)`: `typed == ref`, or `typed == alt1[ref]` for 1:1 alternatives (`"` for „“”, `'` for ’‘, `-` for —–). A Uint16Array lookup of 65536 entries keeps the DP branch-light. 1:N alternatives (`ae` for æ, `...` for …, `L` or `GBP` for £) use the extra DP term above.
- Chars without a map entry are exact, except for accent matching as selected in E4.6. Case-sensitive.
- Enter matches only "\n". Space where "\n" is expected is a substitution; the cursor still moves on.

### API sketch
```ts
const eng = createEngine({ text, chapter: [start, end], alternatives, F: 32, K: 8, resume }); // text = whole book
eng.key(ch, t)    // -> { cursor, op }
eng.backspace(t)  // -> boolean (false at the chapter start)
eng.cursor()      // global position
eng.view(from, to) // ops in a range [{op, pos, typed}] for rendering
eng.drain()       // committed events (incl. rewind, retype) since last drain
eng.snapshot()    // chapter typed state + open DP keys -> binary; resume restores it
```

### Behavioral cases (prototype, all pass)
Ops: `.` match, `s` sub, `+` extra, `-` missing, `t` transposition.

| ref | typed | cursor | ops / note |
|---|---|---|---|
| hello world | helo | 4 | `...s`, tie, resolves on next key |
| hello world | helo␠ | 6 | `..-...` (which l is missing is cosmetic) |
| hello world | helloworld | 11 | `.....-.....`, cursor jumps 6 to 8 at "w" |
| hello world | hellowworld | 11 | `.....s.....` |
| hello world | hello␠␠world | 11 | `.....+......` |
| hello world | helllo world | 11 | `..+.........` |
| hello world | hello wrold | 11 | `.......t..` |
| the cat sat | teh cat sat | 11 | `.t........` |
| the quick brown fox | the xxxxx brown fox | 19 | 5 subs, cursor advances every key |
| the quick brown fox | the asdfghjkl brown fox | 19 | `....+++ssss.+..........`, snaps back at "brown" |
| the quick brown fox | the brown fox | 19 | `...------..........`, jump at "w" |
| the quick brown fox | the quixk⌫⌫ck brown fox | 19 | all match; erased error recorded |
| address book / keyboard layout | adress / keybard | end | single `-` |
| one two\nthree | one two three (and reverse) | 13 | prototype: all match. New rule: one `s` at the paragraph end (E4.2) |
| Dickens sentence | skip 26 chars | end | DP alone (within F) |
| Dickens sentence | skip 84 chars | end | resync |

### Benchmark (prototype, node v26, AMD EPYC server CPU; 300k keys; includes live-view backtrace)
Fuzz stream: real English text, error mix (sub, missing, extra, transposition, doubled, missing space), 40% of errors corrected by backspace.
Also garbage bursts of 4 to 9 chars (0.2%), skipped words (0.1%) and skipped 30 to 120 chars (0.03%). d = |cursor - truth|.

| band | err | p50 us | p99 us | p99.9 us | max us | d=0 | d<=2 | stuck* |
|---|---|---|---|---|---|---|---|---|
| anchored F=32, no resync | 3% | 5.8 | 17.7 | 69.5 | 12436 | 0.1% | 0.1% | lost |
| centered W=16 | 3% | 4.8 | 11.4 | 31.1 | 483 | 6.7% | 6.8% | lost |
| centered W=32 | 3% | 0.7 | 4.1 | 6.7 | 497 | 95.6% | 98.2% | 17 |
| anchored F=16 | 3% | 0.7 | 3.3 | 6.0 | 613 | 95.6% | 98.2% | 17 |
| anchored F=32 | 3% | 0.8 | 4.6 | 7.3 | 602 | 95.6% | 98.2% | 17 |
| anchored F=64 | 3% | 1.1 | 7.4 | 10.2 | 744 | 95.6% | 98.2% | 17 |
| anchored F=32 | 10% | 0.8 | 4.9 | 7.5 | 435 | 91.3% | 98.2% | 0 |

*stuck = keys with d>3 more than 16 keys after the last error. Max-us outliers are GC/JIT pauses (one per run), not DP cost.
- Resync after skipped 30 to 120 chars: median 9 keys, p90 16, max 27 keys until cursor is within 1.
- Stability (5% errors): a passed char changes display on 2.0% of keys. 1.0% are more than 3 chars behind the cursor (garbage snap-back, resync), max 141 (resync).
- Budget: target p99 < 1 ms; measured p99.9 ~7 us, so there is about 100x headroom for a slow phone. No Worker, no Wasm.
- Without resync every config eventually loses track permanently: the gap to truth stays constant while cost grows. Resync is required, not optional.

### Alternatives considered
- Greedy local resync only (compare next word, skip on mismatch): cheap but mis-attributes doubled letters and transpositions; no optimal error marks. Rejected as primary, kept as the lost-track fallback (E3).
- Myers/Hyyrö bit-parallel edit distance: 64 columns per word op, but traceback and OSA tie control get awkward. DP is already ~1 us. Not needed.
- Gotoh affine gaps (cheap long deletions): would find skipped lines without resync, but costs 3 matrices and makes small missing-letter costs ambiguous. Resync is simpler.
- Unbanded full DP since commit: correct but width grows with the text; the anchored band is that, capped at F ahead.
- Wasm/Worker: unnecessary at measured cost.

### Risks
- Resync false positive in repetitive text (refrains, "said he"). Mitigated by the lost condition plus the 8-char exact match. Unchecked on real books.
- Display flicker on ties (about 2% of keys). Possible mitigation: render uncommitted errors softly and show only the current char strongly (U).
- Over 256 keys of garbage force a commit of a nonsense alignment. Acceptable; it should never happen in practice.
- UTF-16 code units: non-BMP chars must not appear in typeable text (B).
- Timing measured on a server CPU and in Node, not in a browser (E5.5).
- Backspace behind the DP anchor re-anchors without replay. Unchecked: the alignment after re-anchoring may differ from the original one for the retyped text; that is intended.
- Rewind and retype events make the recorder logic harder (S3); needs tests with long wipes.
- 1:N alternatives add a DP term; live view may flicker on the first char of `ae` before the second resolves it.
