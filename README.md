# Jobify

Jobify combines a public job feed with a private workspace for job seekers. Search openings, compare resume versions, save jobs, and record submissions. The application board connects each opportunity to its status history, documents, contacts, interviews and follow-ups.

## Local setup

Use Node 22.16 or newer, PostgreSQL, Poppler (pdftotext) and unzip. Node 24 is recommended. Prisma generation and migration need access to binaries.prisma.sh.

1. In `Backend`, run `npm ci` and copy `.env.example` to `.env`. Set `DATABASE_URL` and two distinct random JWT secrets. Generate each secret with `node -p "require('node:crypto').randomBytes(48).toString('hex')"`.
2. Configure the `EMAIL_*` settings for verification and password recovery. Google sign-in uses the optional OAuth credentials and callback URL in the example. Set `VITE_GOOGLE_AUTH=true` in `Frontend/.env.local` to display the Google sign-in controls.
3. In `Backend`, run `npm run generate`, `npx prisma migrate deploy`, and `npm start`. The API listens on port 5000. The tracker creates `Backend/jobs.sqlite` on first startup. Set `TRACKER_DB` to override the path.
4. In a second terminal, run `npm ci` and `npm run dev` in `Frontend`. Open [Jobify](http://localhost:3000). Register a regular account. To provision the first administrator, use Prisma Studio against your dedicated database and set that user's role to ADMIN. Sign in again and open Collection.
5. Run `npm test` in Backend for offline regressions and `npm run build` in Frontend for type checking and bundling.

## Collection audit at ce223ae

The shipped worker queried Bristol Myers Squibb and Accenture via scoped Workday POST requests. The previous documentation described LinkedIn, but its parser and import script were separate from the active worker. The API and run history filtered on Workday, refresh polling assumed two targets and expiration removed history. The original worker was enabled unless WORKDAY_COLLECTION_ENABLED=false. Set that flag to false when testing the baseline offline.

Keep public jobs separate from each member's saved records and applications. Preserve source identity and historical submissions when listings expire. Collection requires permission from the source. Run tests against fixtures and keep live requests disabled in development.

## Using the workspace

- **Jobs** searches a unified feed. On signed-in visits, compare active resumes against the job's keywords. Coverage is a heuristic. It cannot predict hiring outcomes or reliably distinguish required and preferred skills.
- **Resumes** accepts PDF and DOCX files up to 5 MiB. Check parsed text and correct the extracted fields. Each save creates a version. Image-only PDFs need OCR elsewhere. In **Library**, import selected skills, create role groups, maintain answer variants and enter optional career details.
- **Applications** contains saved jobs, a status board and timeline. Select the exact resume version and confirm submission after applying externally. The [Chrome and Edge extension](extension/README.md) uses a signed-in localhost tab and explicit field selection. It never submits a form.
- **Schedule** records interviews and recurring tasks. Reminders are in-app. The bell opens upcoming items and job changes. Use **Documents & contacts** for private attachments and recruiter conversations.
- **Analytics** groups submissions by company, platform, role, resume or UTC period. Download a group as CSV or use the browser print dialog to save a PDF. Stage durations and conversions depend on recorded transitions.
- **Account data** supports private JSON export and permanent deletion after reauthentication. Passwordless accounts need a verified email and working SMTP. Transfer administrator privileges and have another administrator change your role before deleting your own administrator account.

## Collection and optional integrations

Collection is off by default. Only enable permitted sources. Set `SCRAPING_ENABLED=true` to start the minute-based scheduler. `WORKDAY_COLLECTION_ENABLED=false` keeps Workday off independently. The two predefined Workday feeds use India filters and recent listings. Greenhouse and Lever take the board token from the public listing URL. Add a company and token in **Collection**, choose the interval (15 to 10,080 minutes), and check the run history. A complete board snapshot can close missing jobs. Partial runs retain prior postings. Workday only provides list metadata. Salaries use source currencies and time periods without conversion.

**Mail** requires web OAuth credentials for the providers you enable. Set `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET` for Gmail or `OUTLOOK_CLIENT_ID` and `OUTLOOK_CLIENT_SECRET` for Microsoft. Register the web redirect URI `http://localhost:3000/mail` or the matching path on your configured `CLIENT_URL`. The backend requests Gmail metadata or Graph Mail.ReadBasic. A review reads recent message headers on demand. Subject-based suggestions require human review. Tokens live in process memory. Local disconnect clears the connection. Manage provider authorization in the provider's settings.

**Career assistant** uses the OpenAI Responses API when `OPENAI_API_KEY` is configured on the backend. `OPENAI_MODEL` defaults to `gpt-4.1-mini`. Only send text you intend to share. Review each draft before use. Keep provider secrets out of frontend configuration and source control.

## Storage and deployment boundaries

This build targets one backend instance. Prisma stores accounts and refresh sessions in PostgreSQL. The following SQLite files are created in Backend by default. Keep them on private persistent storage outside any web root.

| Path override | Default | Contents |
| --- | --- | --- |
| TRACKER_DB | jobs.sqlite | Public listings, collection history, settings and admin audit |
| LIBRARY_DB | library.sqlite | Career profile, skills and answers |
| RESUME_DB | resumes.sqlite | Private resume files and version history |
| APPLICATIONS_DB | applications.sqlite | Saved jobs, applications, timelines, schedule, contacts and document files |

Back up the databases together with writes paused. Cross-database deletion is not an atomic distributed transaction. Restrict filesystem permissions and use encrypted volumes. Before operating multiple servers, migrate private data to shared PostgreSQL and private object storage, move scheduled work to coordinated workers, and validate backup restoration, upload scanning and production load. OAuth sessions and rate limits are process-local.

## Validation

Run from the repository root after installation.

```sh
npm --prefix Backend test
node --test extension/*.test.mjs
node --experimental-strip-types --test Frontend/tests/*.test.ts
npm --prefix Frontend run lint
npm --prefix Frontend run build
node Backend/tracker/benchmark.js
```

The benchmark runs three query patterns against 10,000 synthetic in-memory listings and reports p95 latency. It excludes networking and production concurrency. Automated provider tests use fixture responses. For release testing, check the loaded extension on authorized forms, OAuth redirects and consent, and live collection separately.
