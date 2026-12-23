# Storage persistence

S5.1 counts committed attempts in the progress transaction. The count resets on a new session until one reaches 500. The visible writer requests persistent storage on pause or chapter completion. A qualifying session that closes or hides the page can trigger the request on the next visible visit.

The local IndexedDB meta record persistGranted retains either a grant or a denial. Exceptions leave the request pending. Backup export omits the record, replacement preserves the receiving browser's state and sync already excludes it.

TypeScript and 16 focused storage and backup tests passed. The threshold test covered 499 and 500, separate sessions, simultaneous requests and restore. Chrome saved 448 characters before the first pause and 648 before the next. It requested persistence only on the second pause and retained a real denial across reload. A simulated exception retried on reload and a simulated grant stopped further requests. Firefox and Safari remain unchecked.

S5.2 covers quota warnings. U6.8 still needs the notice about browser data clearing.

## S5.2 Quota warning

The app reads the browser estimate once per startup. Above 80% of quota, a quiet status notice links to Books for backup and removal. Typing hides the notice until the reader returns to the app pages. The next startup refreshes the estimate.

TypeScript and the production offline check passed. Chrome with simulated estimates showed the notice at 80.1% and stayed quiet at 79.9% and 80%. Missing, rejected, incomplete and zero-quota estimates left the library usable. Verified the Books link and inspected the layout at 320 px and 1050 px. Firefox and Safari remain unchecked.

## U6.8 Storage notice

The Books page explains what clearing site data deletes and recommends exporting a backup first. The notice also describes the Export backup button through aria-describedby. It remains visible independently of quota and persistence status.

Chrome showed one line at 1280 px and three lines at 320 px without overflow. Verified the button association and a successful backup download.
