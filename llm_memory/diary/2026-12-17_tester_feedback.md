# 2026-12-17 Tester feedback: live stats timing, error marks when looking back

Tester (Slovak, dictated, garbled) reported two things. Investigation only, no code changed.

1. Live stats "depend on time". `updateLiveAids` in `src/ui/typing.ts`: WPM uses `wpmWindow` setting; `last-minute` = `lastMinuteWpm` over the last 60 s of active time, else whole session. Accuracy and error count are since session start. Likely a question about the setting, not a bug.

2. Looking back shows error marks only on the last few sentences. Cause:
   - Continuous mode renders only paragraphs `current - 3 .. current + 7` (`render` in `src/reader/reader.ts`). Older paragraphs leave the DOM.
   - Page browsing (`browse`/`turnPage`) shows a separate `measurePages` column clone with class `preview`. It gets no CSS highlights, so typed text and errors are not shown there.
   - Engine keeps ops for the whole current chapter (`chapterState.ops`), so data for highlighting the preview exists for the current chapter. Earlier chapters: not checked.

Decision (user): browsed pages show highlights for all chapters.

Done:
- `reader.ts`: `measurePages` returns `content`. `browse` calls `paintPreview` when it attaches the preview columns. Ops come from `engine.view` for the open chapter, else from new `loadOps` option. Ranges go into the shared `correct`/`errors`/`skipped` highlights; `closePreview` deletes them. `previewPaint` counter drops stale async paints. `opState` split out of `characterState`.
- `typing.ts`: `loadOps` = `fromRecord(loadProgress(bookId, index), ...)?.ops`.
- `tsc` clean, `src/reader/*.test.ts` pass. Not checked in the browser.
- Extras (inserted chars) are not shown on browsed pages; only per-position states.
