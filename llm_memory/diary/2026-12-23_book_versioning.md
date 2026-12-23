# Preserve aggregates across book versions

S7.4. Reproduced the manual rebuild clearing totals when the loaded book had a different hash. The regression tests failed for both a missing version and a mix of old and current sessions.

Manual rebuild now leaves stored data intact if any session cannot replay. It reports zero applied sessions and lists the skipped sessions. The writer sends no update to other tabs in that case. Sync retains its existing exception for books with no local chapter counts and keeps the pending rebuild marker on incomplete replay. Missing raw chunks and chunks whose hash differs from the session are reported.

16 focused IndexedDB tests passed, including intact raw history and aggregates across versions. TypeScript, diff checks and the simulated Drive browser check passed. A complete rebuild still needs every historical text. Backup file merge remains separate.
