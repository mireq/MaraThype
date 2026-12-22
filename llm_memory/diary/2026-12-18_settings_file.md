# 2026-12-18 Settings file export and import (U10.7)

## Done
- `src/ui/typing.ts`: new "Settings file" group at the end of the settings panel, with Export and Import buttons and a status line.
- Export: `serializeSettings(settings.values)` as `zen-type-settings.json` download (Blob + temporary link). Only non-default values, same as localStorage.
- Import: file input in a `file-button` label (same pattern as the library EPUB import). `parseSettings` runs the storage migrations; invalid file shows "<name> is not a settings file."; valid file goes through `settings.replaceAll`, which also saves to localStorage through the existing subscriber.

## Checked
- `npx tsc --noEmit` clean.
- Browser (Chrome, isolated context): invalid file shows the error status; a valid file applies `theme: dark` and `fontSize: 1.5`, storage holds them, input is cleared. Export click runs and sets the status. Downloaded file content not opened.
- Screenshot: buttons sit right of the "JSON file" label, as other fields do.

## Remains
- Add settings to the S6 backup once S6.1 exists.

## Confirm before import (user request)
- Static `#settings-import-confirm` dialog in the typing markup, same `form method="dialog"` pattern as the EPUB review dialog; Cancel has autofocus, Escape counts as cancel.
- Text names the file and suggests exporting first; file name set with `textContent`.
- Browser check: dialog opens after a valid file; Cancel leaves theme and storage unchanged ("Import cancelled."); Replace applies `theme: dark` and saves it. Screenshot: generic dialog styles fit.
