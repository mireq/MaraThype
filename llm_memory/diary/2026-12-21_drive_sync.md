# Optional cloud storage

Browser restart follow-up. The app now keeps the account, absolute expiry and sync choice in localStorage. A separate IndexedDB database stores the encrypted short-lived token and a non-extractable Web Crypto key outside backups. Same-origin scripts can still use this key. Existing tab sessions migrate on load. The app remembers the account on expiry or HTTP 401 and requests reconnection. Logout clears the saved session. The segmented control switches between Progress and Progress + books. Changing accounts resets book sync.

The production build and scripts/drive.check.ts passed. Chrome closed and reopened a persistent profile with simulated Google responses. Tests covered both options, account change, logout and expiry. Checked the dialog at 320 px dark and 980 px light. Live OAuth renewal remains unverified.

Refresh follow-up. The user confirmed login worked but a refresh lost the session. Reproduced in Chrome. The tab now keeps the access token, absolute expiry, account label and book opt-in in sessionStorage. Logout, expiry and HTTP 401 clear the session. The production build and scripts/drive.check.ts passed, including reload before and after logout, token expiry and HTTP 401 with simulated Google responses. Real Google reload remains unchecked.

Reviewed frontend copy and provider documentation. Google Drive supports browser-only access. Google requires a user gesture for a new token after expiry. OneDrive supports silent renewal when possible. Dropbox recommends PKCE without refresh tokens for browser clients.

The initial assessment below preceded the user's request to plan Google Drive sync and write the copy as shipped.

The account and local storage claims in index.html and App.svelte need qualification if cloud storage ships. Book privacy promises also appear in presentation/widgets.html. Full backups contain imported books, covers and typing logs. The landing page promises a merge, but importBackup replaces all stores and keeps the device ID. Automatic two-way sync needs conflict handling. No feature decision or app changes.

Updated the roadmap index, overview, B10.4 and S6.8. Updated index.html, the app footer and the widget sheet. Copy distinguishes manual restore from automatic merge and assumes separate consent for book sync. Publish with the feature. Sync and merge remain planned. Git diff checks passed, App.svelte compiled without warnings, and both HTML pages parsed with the expected book sync wording.

Added the app header login dialog and direct Drive appDataFolder sync with VITE_GOOGLE_CLIENT_ID. The browser only loads Google Identity Services when the dialog opens. Tokens stay in memory. Reload or expiry requires reconnecting. Book sync defaults off at login. Each installation writes separate history and optional book snapshots. The history includes raw keystrokes, progress without the book excerpt, per-device daily counts, sessions, last chapters and settings. Merge runs outside active typing in the writer tab. Missing books postpone detailed replay. Manual backup restore remains separate and replaces data.

The rebuild test caught a daily timestamp lost during replay. Daily merging now compares cumulative device counters. All 24 focused settings, backup, storage and replay tests passed. Production build and diff checks passed. Chrome checked the dialog at 375 px dark and 980 px light. scripts/drive.check.ts passed with three isolated Chrome profiles and simulated Google Identity and Drive responses, including offline edits, repeated merge, settings, book opt-in, reconnect, logout and HTTP 401. Live Google consent, registered origins and real Drive transfer remain unverified. Full history snapshots can be expensive on large databases.
