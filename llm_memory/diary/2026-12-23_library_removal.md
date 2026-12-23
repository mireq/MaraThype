# Library storage and removal

B4.3 shows local payload sizes in decimal KB on library cards. Downloads use cached response bytes. Uploads use UTF-8 HTML or serialized legacy model bytes plus the stored cover. Sizes exclude browser storage overhead.

The confirmation dialog defaults to Cancel. Removing an upload deletes its model and cover in one IndexedDB transaction. Removing a download deletes its Cache API entry and keeps the catalog listing. Both paths preserve progress, sessions and statistics. Book sync can restore uploads from another copy.

All 16 focused book, library and backup tests passed, including a comparison of all IndexedDB stores across removal. TypeScript passed. Chrome checked the desktop and 320 px layouts, Cancel focus, Escape and both removal paths offline in an isolated profile. Firefox, Safari and live Drive sync were not tested.
