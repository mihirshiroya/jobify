# Jobify

Jobify tracks openings on a shared company watchlist. Visitors can search active matched jobs. Signed-in members can read the change feed. Administrators can add and pause targets, run collection, review uncertain company names, and manage users.

The React and Express applications use [the requested role-based auth template](https://github.com/mihirshiroya/role-based-auth-template). PostgreSQL and Prisma store user accounts and refresh sessions. A separate SQLite database stores source records, runs, sightings, company identities, detail retries, and change events. Keep both databases on persistent storage.

## Local setup

Use Node 22.16 or newer and a dedicated PostgreSQL database.

1. In `Backend`, run `npm ci` and copy `.env.example` to `.env`. Set `DATABASE_URL` and two distinct random JWT secrets. Generate each secret with `node -p "require('node:crypto').randomBytes(48).toString('hex')"`.
2. Configure the `EMAIL_*` settings for verification and password recovery. Google sign-in uses the optional OAuth credentials and callback URL in the example. Set `VITE_GOOGLE_AUTH=true` in `Frontend/.env.local` to display the Google sign-in controls.
3. In `Backend`, run `npm run generate`, `npx prisma migrate deploy`, and `npm start`. The API listens on port 5000. The tracker creates `Backend/jobs.sqlite` on first startup. Set `RAW_RESPONSE_DIR` to archive successful list responses by content hash. Set `TRACKER_DB` to override the path.
4. In a second terminal, run `npm ci` and `npm run dev` in `Frontend`. Open [Jobify](http://localhost:3000). Register a regular account. To provision the first administrator, use Prisma Studio against your dedicated database and set that user's role to ADMIN. Sign in again and open Collection.
5. Run `npm test` in Backend for offline regressions and `npm run build` in Frontend for type checking and bundling.

## Collection audit at ce223ae

The shipped worker queried Bristol Myers Squibb and Accenture via scoped Workday POST requests. The previous documentation described LinkedIn, but its parser and import script were separate from the active worker. The API and run history filtered on Workday, refresh polling assumed two targets and expiration removed history. The original worker was enabled unless WORKDAY_COLLECTION_ENABLED=false. Set that flag to false when testing the baseline offline.

Keep public jobs separate from each member's saved records and applications. Preserve source identity and historical submissions when listings expire. Collection requires permission from the source. Run tests against fixtures and keep live requests disabled in development.
