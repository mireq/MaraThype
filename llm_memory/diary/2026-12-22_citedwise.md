# Citedwise homepage audit

The report EhokZxZGlcDV scored the homepage 79/100. Added Person, Brand, WebSite and SoftwareApplication data, canonical and Open Graph metadata, a combined About and Contact page, and a five-page sitemap linked from robots.txt. INSTALL.md includes HSTS in the HTTPS server example.

The production build passed. Checked sitemap targets, parsed the built JSON-LD and followed both footer links in Chrome at 360 and 1280 px. Nginx accepted the example in isolation with local temporary paths. Deployment and a live audit remain outside this check. Verify HTTPS on every subdomain before enabling includeSubDomains.

The follow-up audit selected the Person and missed the nested Brand logo. Changed both publisher references to a Zen-type Organization with a direct logo and the supplied profiles. The production build passed. Checked the publisher references, title, Open Graph name, profiles and logo file in the build.

Correction: The audit recommendation did not establish that an organization exists. Restored Miroslav Bendík as the Person publishing the site and app, with his profiles and a separate Zen-type Brand carrying the logo. Checked Schema.org publisher, sameAs, brand and logo and W3C JSON-LD 1.1 section 3.3. The app identifier now uses the app URL. Production build and checks for references, profiles, operator anchor and logo passed.
