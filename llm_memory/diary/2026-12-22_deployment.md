# Deployment instructions

Added INSTALL.md for the static build and Nginx release switch. Git excludes public/books, so clean builds need the prepared books. Documented a proposed S6.9 FastAPI wheel, systemd service, local PostgreSQL and same-origin API proxy. No backend exists yet.

The production build in a temporary output directory included both entry pages and all three book HTML files. Shell syntax and unit INI structure passed. No server deployment or service validation.

Revised the guide to use rsync directly and rely on command failures. Removed separate verification steps. The deploy user owns the releases directory and switches the current symlink over SSH.

The final guide assumes a prepared server. Direct rsync to static_assets and app under /var/www/zen-type.com/web replaces the release switch. Nginx falls back to Flask via Gunicorn. The systemd service reads app/settings.env. Backend paths and entry point remain provisional.

Implemented S6.9 server routes in backend/wsgi.py. Only /api/ proxies to Flask. Other paths serve static files or return 404. OAuth login and callback use state and PKCE. The browser holds an opaque 90-day cookie. PostgreSQL stores its hash and the encrypted refresh token. POST /api/oauth/token renews access and POST /api/oauth/logout deletes the session.

The focused Flask test passed with temporary PostgreSQL 18 and simulated Google responses, including rotation, transient errors, revocation and logout. The existing browser still uses Google Identity Services directly. Browser integration, live Google authorization and deployment remain unchecked.

Connected the browser to the OAuth routes. Drive-enabled builds now need Flask. Existing users reconnect once. The browser keeps new access tokens in memory, checks account identity before book sync and resumes after restart. Each successful renewal resets the 90-day cookie and database expiry. Updated privacy copy and installation order.

The production build and focused Chrome check passed with simulated OAuth and Drive. Advancing the clock by an hour triggered renewal without a click. Flask tests passed against PostgreSQL with simulated Google responses, including expiry rejection and sliding renewal. Live Google sign-in and deployment remain unverified. External Google OAuth apps in Testing have a seven-day refresh token lifetime for Drive.

Changed sliding session expiry to six calendar months. Added encrypted access token caching, a refresh lease and a pool of one to four PostgreSQL connections. Drive 401 responses trigger one cache bypass. INSTALL.md uses one Gunicorn gthread worker with eight threads and daily cron cleanup. Upgrade requires updated dependencies, schema.sql and the systemd unit.

Verified the schema upgrade, expiry index, cleanup query, Chrome Drive check and production build. Eight simulated Google calls overlapped with the four-connection pool. Same-session refresh and logout races passed. Gunicorn reported the requested settings but could not import the production app without DATABASE_URL. No production load measurement.
