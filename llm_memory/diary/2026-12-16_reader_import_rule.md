# 2026-12-16 Reader import rule (U1.3)

## Done
- New `src/reader/imports.test.ts`. It scans every non-test `.ts`/`.js` file under `src/reader/` (recursive) and fails on imports of:
  - package `svelte` (and subpaths), package `linkedom`,
  - any `.svelte` file,
  - any relative path that resolves into `src/ui/`.
- Regex catches `from '…'`, side-effect `import '…'`, re-exports and dynamic `import('…')`. A self-check test covers the matcher.
- No ESLint in the project, so the rule runs as a plain node test. No new dependency.

## State
- `node --test src/reader/imports.test.ts`: 2 pass. `npx tsc --noEmit`: clean.

## Limits
- Direct imports only. Transitive imports through `engine/`, `store/`, `book/` are not followed; those folders are DOM-free by the AGENTS.md rule.
- Forbidden package list is hard-coded (`forbiddenPackages`). Add new DOM-heavy libraries there when they get installed.
