# 2026-12-11 DRM upload message (B10.5)

## Done
- Cleaner DRM error text is now user-facing: "This EPUB is DRM-protected. Only DRM-free EPUBs can be opened." Same text in `src/lib/cleaner.ts` and `python/cleaner.py`.
- Upload status in `src/main.ts` shows `error.message` instead of `String(error)`, so the "Error: " prefix is gone for all upload failures.
- Detection was already in place: `META-INF/encryption.xml` with any algorithm except font obfuscation throws.

## State
- DRM test in `src/lib/cleaner.test.ts` passes (matches `/DRM/`). `tsc` clean.

## Remaining
- Not tried in a browser with a real DRM EPUB.
- B1.1 gap found the same day: uploads can store astral chars, because lint errors do not block adding.
