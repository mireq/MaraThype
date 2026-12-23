# Offline app shell

U8.2 generates app/sw.js with the production Vite build. The worker runs under app/ and precaches app/index.html and the hashed assets, including fonts and lazy modules. This build contained 190 shell files totaling 5,275,109 bytes before compression. Online app navigations use the network first. Failed requests and server errors can use the installed HTML matched to that build. The worker leaves other routes, data requests and downloaded books alone.

The worker version covers the asset list, HTML and worker source. Activation removes only obsolete shell caches for this scope. New versions wait for old clients to close. U8.4 still needs the update notice. Serve app/sw.js over HTTPS with revalidation.

Chrome exposed two offline issues. Navigation URLs could include fragments, and the preview server varied responses by Origin. Route matching now ignores fragments and query strings. Only immutable assets ignore Vary.

TypeScript and node scripts/offline.check.ts passed. The check built a temporary production site, verified network-first HTML and old shell cleanup, cleared the HTTP cache and switched Chrome offline. Typing advanced in a downloaded book. The EPUB importer and lint modules loaded offline and the uploaded book reopened after reload. This verifies U8.3 and B4.2. Built-in cover images can fall back to text offline. Firefox, Safari and live deployment remain unchecked.
