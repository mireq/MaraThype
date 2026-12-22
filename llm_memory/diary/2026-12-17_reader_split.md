# Reader and typing screen split

U1.2 is complete. The entry point mounts the Svelte shell. The reader handles input, engine events, chapter rendering and layout. The typing screen owns navigation, book loading, sessions and persistence. Updated the layout in AGENTS.md.

TypeScript and all 12 focused input, reader import and router tests passed. The existing reader-test.html checks passed in headless Chrome with a fresh profile.

I missed the stale U2 summary during the split. Recounted all reader UI checkboxes and corrected U2 to 21 of 21 and U6 to 2 of 21. Firefox verification for the Escape menu remains open.
