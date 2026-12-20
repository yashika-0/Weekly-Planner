# Weekly Planner API

Express + MySQL 8 backend for the Weekly Planner. The frontend still works fully offline
(IndexedDB) when `VITE_API_URL` is not set; with it set, the app uses accounts and this API.
Scheduling, reports and streaks run here using the same code as the browser (`../shared/`).

## Run locally

1. Create a MySQL 8 database and user:
   ```sql
   CREATE DATABASE weekly_planner CHARACTER SET utf8mb4;
   CREATE USER 'wp'@'localhost' IDENTIFIED BY 'choose-a-password';
   GRANT ALL ON weekly_planner.* TO 'wp'@'localhost';
   ```
2. `cd backend && npm install && cp .env.example .env` and fill in `DB_*` and `JWT_SECRET`
   (generate: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`).
   If login to MySQL fails over plain TCP, add `DB_ALLOW_PUBLIC_KEY=1` (local development only).
3. `npm run migrate` then `npm start` (API on http://localhost:4000, health: `/api/health`).
4. In the repo root create `.env.local` with `VITE_API_URL=http://localhost:4000`, run `npm run dev`.
   Add the Vite origin (e.g. `http://localhost:5173`) to `CORS_ORIGINS`.

## Tests

Needs a MySQL 8 server and a **separate database whose name contains `test`** (tests wipe it).
`TEST_DB_HOST/PORT/USER/PASSWORD/NAME` (and `DB_ALLOW_PUBLIC_KEY=1` if needed), then `npm test`.

### Browser (Playwright) tests

- `npx playwright test` runs the offline/IndexedDB suite only and always forces local mode, even if `.env.local` sets `VITE_API_URL`.
- API-mode browser tests use their own config and **only** a dedicated database named exactly `weekly_planner_test` or
  `weekly_planner_e2e_test` (anything else, or a missing name/user, aborts immediately; `DB_*` and `.env` are never read):
  ```sql
  CREATE DATABASE weekly_planner_e2e_test CHARACTER SET utf8mb4;
  GRANT ALL ON weekly_planner_e2e_test.* TO 'wp'@'localhost';
  ```
  ```
  cd backend && DB_NAME=weekly_planner_e2e_test npm run migrate   # with your DB_* / .env values
  E2E_DB_NAME=weekly_planner_e2e_test E2E_DB_USER=wp E2E_DB_PASSWORD=... npx playwright test -c playwright.api.config.js
  ```
  Optional: `E2E_DB_HOST`, `E2E_DB_PORT`, `E2E_DB_ALLOW_PUBLIC_KEY=1`.

## API summary (all under `/api`, JSON; protected routes need `Authorization: Bearer <jwt>`)

Auth: `POST /auth/register|login`, `GET /auth/me`. Planner: `GET /bootstrap?today=YYYY-MM-DD`,
`/folders`, `/tasks` (+ `/:id/reopen`), `/weeks` (+ `/:id/generate-plan`, `/:id/close`, `/rollover`),
`PUT /weeks/:id/days/:day/{tasks|mini-tasks|commitments}/:refId {done}`, `GET /streaks`, `GET /reports`,
`POST /import[?dryRun=true]`. Errors: `{error:{code,message,details}}`.

## Assumptions

- `PUT /weeks/:id` replaces the whole commitments list. Unknown `/api` paths answer 401 without a token.
- Rollover accepts the client's `today` only within ±2 days of server time.
- Import is allowed only into an empty account; the browser's IndexedDB is never changed.
- JWT lives in `localStorage` (7 days). Passwords: bcrypt cost 12. Circular dependencies are rejected (422).

## Deploy (recommended: Render + Aiven MySQL + Vercel)

1. **MySQL**: create a free MySQL service (Aiven) or any managed MySQL 8. Note host, port, user, password, db name, CA certificate.
2. **API on Render**: New → Blueprint → select the repo (uses `render.yaml`). Set `DB_*`, `DB_SSL_CA`, and
   `CORS_ORIGINS=https://<your-vercel-domain>`. `JWT_SECRET` is generated for you. Migrations run on every start.
3. **Frontend on Vercel**: add env var `VITE_API_URL=https://<your-render-service>.onrender.com`, then redeploy.
   Without that variable the site stays in offline mode, so the current deployment is safe until you set it.
4. Verify `https://<api>/api/health`, then register in the app and use Settings → backup/import for old local data.
