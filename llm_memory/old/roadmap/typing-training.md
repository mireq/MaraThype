# Typing training

## Objective
Create a calm, browser-only typing trainer using carefully prepared books. People choose a book, type at their own pace, resume later, and learn from private personal statistics. A missing space or letter must not make subsequent correct text appear wrong.

## Boundaries
- Deliver a static JavaScript frontend and static book assets. Book preparation may run locally during development; the running product needs no server-side application, account, or remote API.
- Store progress and statistics in browser storage. Data is specific to the browser profile and site origin; provide manual backup and restore, not automatic cross-device sync.
- Present progress as information, not competition. No leaderboards, rankings, penalties, or forced speed targets.
- Deliver a small curated catalog first. Expand only after the preparation and rights checks work.

## Suggested order
1. A Experience and definitions — settle behavior and metric meaning before implementing them.
2. B Playable typing slice — validate the core interaction with a short local passage.
3. C Alignment — verify forgiving correction behavior before recording results as facts.
4. D Book preparation — provide a small, traceable catalog once the typing interaction works.
5. E Persistence and recovery — make real book progress safe to resume and back up.
6. F Statistics and training — use collected, defined data to identify useful practice.
7. G Accessibility and compatibility — build these into every phase, then verify the complete experience.
8. H Release and growth — deploy static assets and expand the catalog after the core is reliable.

## A. Experience and definitions
- [ ] A1 Define the first journey: choose a book, start a lesson, pause, return, and continue.
- [ ] A2 Define calm feedback: unobtrusive character-level guidance, no forced correction, and user control over visible metrics.
- [ ] A3 Define lesson completion, progress, pausing, restarting, and what happens to corrected and uncorrected mistakes.
- [ ] A4 Define active typing time, idle handling, speed, accuracy, session boundaries, and how metrics aggregate over time.
- [ ] A5 Define per-character attempts, errors, corrections, minimum sample sizes, and how to rank strengths and practice needs without misleading small samples.
- [ ] A6 Decide initial language, supported character repertoire, input devices, and target browsers. Document unsupported input clearly.

## B. Playable typing slice
- [ ] B1 Create a static JavaScript app with a local sample passage, accessible text input, and a visible current position.
- [ ] B2 Support starting, pausing, resuming, ending, and restarting a short lesson without pressure or a timer requirement.
- [ ] B3 Display correct, incorrect, missing, and extra input without relying on color alone.
- [ ] B4 Handle backspace, focus loss, line wrapping, and lesson completion without trapping the user.
- [ ] B5 Check the complete choose-and-type flow with keyboard and assistive technology.

## C. Forgiving character alignment
- [ ] C1 Prototype incremental reference-prefix alignment on bounded passages, with deterministic tie-breaking and a defined cursor policy (needs A3, B1).
- [ ] C2 Verify missing, extra, and substituted characters, including missing and extra spaces, without losing alignment across words.
- [ ] C3 Verify repeated characters, ambiguous prefixes, punctuation, paragraph boundaries, backspace, and edits near passage boundaries.
- [ ] C4 Define Unicode normalization and user-perceived character handling; test accented text, composed input, and any supported input methods.
- [ ] C5 Separate the current alignment from historical attempts so corrections update visual feedback without erasing mistakes.
- [ ] C6 Measure latency and memory on realistic lessons; bound retained state and compare candidate alignment strategies.
- [ ] C7 Define when an alignment becomes stable and how corrections near a committed boundary work; test for premature commitment.
- [ ] C8 Decide whether banding, weighted edits, or adjacent transpositions improve measured behavior enough to justify complexity.

## D. Book catalog and preparation
- [ ] D1 Choose initial titles and verify each work's rights, license, jurisdiction assumptions, and redistribution requirements.
- [ ] D2 Record book title, author, language, edition, Gutenberg ebook ID, source landing page, source format, retrieval date, and license.
- [ ] D3 Build a repeatable local preparation process that preserves source material and required notices, removes appropriate boilerplate, and records transformation versions.
- [ ] D4 Normalize whitespace, paragraph breaks, and Unicode deliberately while preserving readable punctuation and meaning.
- [ ] D5 Inspect prepared texts against their sources, including beginning, ending, unusual formatting, and transcription errors.
- [ ] D6 Split books into manageable lessons while preserving stable offsets and text order; handle paragraphs longer than a lesson.
- [ ] D7 Publish a static catalog and book assets with attribution and access to required license and source material.
- [ ] D8 Define how book corrections or text-version changes preserve or migrate existing progress.

## E. Local progress and recovery
- [ ] E1 Design versioned browser records for book versions, lesson position, settings, sessions, and statistics (needs A3, A4, D6).
- [ ] E2 Save checkpoints during typing and restore the correct book, lesson, and position after reload or browser restart.
- [ ] E3 Handle unavailable storage, quota errors, interrupted writes, and incompatible or corrupt data without silently losing progress.
- [ ] E4 Test schema upgrades, book-version changes, simultaneous tabs, and recovery from interrupted saves.
- [ ] E5 Provide versioned export and validated import, with clear merge or replacement behavior and confirmation before overwriting data.
- [ ] E6 Provide explicit controls to reset a lesson, book, statistics, or all data, with appropriate confirmation.
- [ ] E7 Explain local-only storage, browser clearing and private browsing limits, and backup expectations. Request persistent storage where appropriate; handle refusal.

## F. Personal statistics and practice
- [ ] F1 Record session and lifetime measures using the definitions in A4 and A5, including mistakes later corrected (needs C5, E1).
- [ ] F2 Show current session and historical trends with understandable units, time ranges, and empty states.
- [ ] F3 Show strengths and practice needs by character, with attempts and minimum sample thresholds; distinguish expected and entered characters.
- [ ] F4 Offer a calm, optional practice activity based on sufficiently supported weak characters, with a way back to the book.
- [ ] F5 Verify aggregation across sessions, corrections, resets, imports, and metric-version changes.
- [ ] F6 Keep statistics local and avoid collecting raw text or keystrokes unless needed for a defined feature.

## G. Accessibility and compatibility
- [ ] G1 Support keyboard-only navigation, visible focus, meaningful labels, readable contrast, zoom, and reduced motion throughout.
- [ ] G2 Design screen-reader feedback for position and errors without announcing every character excessively; test with real assistive technology.
- [ ] G3 Define and test text input, composition, dead keys, keyboard layouts, paste, selection, key repeat, and browser shortcuts for supported devices.
- [ ] G4 Test responsive layouts and long text on supported browsers and devices, including reload and storage restrictions.
- [ ] G5 Verify that errors and status remain understandable without sound, animation, or color alone.

## H. Release and growth
- [ ] H1 Define a reproducible build and static deployment with correct asset paths and no server-side application.
- [ ] H2 Test a full deployed journey: choose a book, type errors and corrections, reload, resume, inspect statistics, and restore a backup.
- [ ] H3 Document privacy, browser data limitations, book sources, licenses, and supported browsers.
- [ ] H4 Add books through the verified rights, preparation, and review process; monitor asset size and loading performance.
- [ ] H5 Decide whether offline use is required; if approved, add and test caching, updates, and offline failure behavior.

## Open questions
- Which languages and keyboard layouts should the first release support?
- Should mobile typing and input method composition be supported at launch?
- Should users correct mistakes before moving on, or always be allowed to continue?
- Should lesson text preserve original typography or normalize punctuation and whitespace for typing?
- Which jurisdictions and distribution model should guide initial book selection?
- Is offline use after the first visit a launch requirement?

## Sources
- [Project Gutenberg license](https://www.gutenberg.org/policy/license.html) and [copyright guidance](https://www.gutenberg.org/help/copyright.html).
- [Project Gutenberg offline catalogs](https://www.gutenberg.org/ebooks/offline_catalogs) and [linking guidance](https://www.gutenberg.org/policy/permission.html).
- [Browser storage quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria).
