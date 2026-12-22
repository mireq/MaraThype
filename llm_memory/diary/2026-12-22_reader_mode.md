# Reader mode (U11.1)

Reader mode reuses the U16 browse preview: measured pages, no caret, saved typing marks painted from progress. Route `#/book/<id>/<n>?read` (router `read: true`). The book page has a quiet "Read" button under the main action; it opens the last typed chapter (or chapter 1) for reading. Other chapters come from the existing table of contents dialog and page buttons.

The engine stays on the typing chapter: a fresh load opens the last typed chapter, a same-book route keeps `chapterIndex`. `readChapter` in `typing.ts` holds the read chapter; `isReading` in `createReader` stops clicks on the text and plain keys from focusing the input. "Back to typing" (or Escape from the menu, or Start over) focuses the input, which leaves reader mode and restores the typing hash. Page turns that cross a chapter rewrite the hash to the read chapter; the landing `zen-type:resume` keeps the typing hash. The foot hint was hidden by `[hidden]` losing to `display: grid`; added `.book-page__foot .hint[hidden] { display: none; }`.

Checks: `npx tsc --noEmit` and `src/ui/router.test.ts` (3 pass). Chrome, desktop 1050 px: read on a fresh load and from the typing screen, click on the text and a letter key did not start typing, previous page crossed from chapter 4 to 3 and updated the hash, Back to typing returned to chapter 2 at the saved position.

Not checked: mobile layout, the pagination check script, a tab sync while reading (it re-browses to the read chapter start). No per-chapter Read entry in the chapter list, because each row is already one link. U11.2 waits for decisions: what "Start typing here" does with untyped text before the paragraph, and with paragraphs behind the caret.

## U11.2 Start typing here

Decisions (user, 2026-12-22): untyped text before the target paragraph becomes skipped, not errors. A target behind the caret is allowed: statistics keep the earlier typing, and the text after the target shows as not typed.

A footer button "Start typing here", shown only in reader mode, opens a confirm dialog. It targets the first paragraph that begins on the shown page, else the paragraph the page continues (`reader.pageParagraphStart`). The dialog quotes the first 60 chars of that paragraph. On accept: `engine.commitTyped()` (new) commits the open DP keys, so their stats are not lost; then a flush, then `restartChapterAt` in `storage.ts` writes the progress built by the pure `restartedState`. That keeps the ops and keys before the anchor, turns untyped positions before it into SKIP, clears ops after it, sets `emittedEnd` to the anchor and clears the counted flags from the anchor, so retyping counts again. It writes no chapter reset marker, unlike Start over. Then `openChapter` reopens the target chapter for typing. Works for other chapters too, using their saved progress.

Without `commitTyped`, a first Chrome run showed 0 attempts in the chapter record after 10 typed keys. Those keys were still in the open window.

Checks: new tests in `engine.test.ts` (37 pass) and `storage.test.ts` (12 pass), plus `npx tsc --noEmit`. Chrome: a forward jump put the caret at the paragraph with 482 skipped chars before it. A backward jump to the chapter start showed 0 typed. Its chapter record kept 7 attempts, and retyping raised them to 47.

Not checked: the confirm dialog on mobile, a target in another chapter, the rebuild from raw logs (S3.10). The raw log has no record of the move, so a rebuild may treat retyped chars as already counted.
