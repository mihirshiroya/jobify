# Jobify

Jobify tracks openings on a shared company watchlist. Visitors can search active matched jobs. Signed-in members can read the change feed. Administrators can add and pause targets, run collection, review uncertain company names, and manage users.

The React and Express applications use [the requested role-based auth template](https://github.com/mihirshiroya/role-based-auth-template). PostgreSQL and Prisma store user accounts and refresh sessions. A separate SQLite database stores source records, runs, sightings, company identities, detail retries, and change events. Keep both databases on persistent storage.

## Local setup

Use Node 22.16 or newer and a dedicated PostgreSQL database.

1. In `Backend`, run `npm ci` and copy `.env.example` to `.env`. Set `DATABASE_URL` and two distinct random JWT secrets. Generate each secret with `node -p "require('node:crypto').randomBytes(48).toString('hex')"`.
2. Configure the `EMAIL_*` settings for verification and password recovery. Google sign-in uses the optional OAuth credentials and callback URL in the example. Set `VITE_GOOGLE_AUTH=true` in `Frontend/.env.local` to display the Google sign-in controls.
3. In `Backend`, run `npm run generate`, `npx prisma migrate deploy`, and `npm start`. The API listens on port 5000. The tracker creates `Backend/jobs.sqlite` on first startup. Set `RAW_RESPONSE_DIR` to archive successful list responses by content hash. Set `TRACKER_DB` to override the path.
4. In a second terminal, run `npm ci` and `npm run dev` in `Frontend`. Open [Jobify](http://localhost:3000). Register a regular account. To provision the first administrator, use `npx prisma studio` against your dedicated database and set that user's role to `ADMIN`. Sign in again and open Collection.
5. Run `npm test` in `Backend` for the offline tracker regression suite. Run `npm run build` in `Frontend` to type-check and produce the production bundle.

## Collecting jobs

Accenture in India is the initial target (ID 1), with a 24-hour search window and a six-hour interval. The app starts with a real empty feed. To import an existing guest search response, run `node tracker/import.js 1 path/to/search.html` in `Backend`. You can pass subsequent pages as additional filenames. Imports use the same parser, matcher and transactional writes as collection.

Live requests are off by default. Before enabling them, review the source's [user agreement](https://www.linkedin.com/legal/user-agreement) and [robots rules](https://www.linkedin.com/robots.txt) for your deployment. For permitted access, set `SCRAPING_ENABLED=true` and a fixed `SCRAPER_USER_AGENT`. The scheduler checks due targets every minute. A platform lease serializes collection across workers sharing the same SQLite database. Rate limits and access challenges stop the run and initiate a one-hour cooldown.

The LinkedIn adapter merges structured list entries with HTML job cards, strips tracking parameters and uses the platform ID for identity. Company matching proceeds through platform identity, exact alias, whole-word prefix and fuzzy review. Matched jobs enter detail collection. A short search window cannot close older jobs solely because they disappear from results.

The history and change feed are available in the application. For downstream readers, query `v_active_matched_jobs` or `v_pending_events`. The checked-in tests generate a synthetic 60-card response based on the PRD. Replay an original export to validate its markup against the adapter.
