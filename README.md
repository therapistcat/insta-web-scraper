# Instagram Followers/Following Scraper MVP

Full-stack local MVP with:

- Backend: Node.js + Express
- Browser automation: Playwright (Chromium)
- Frontend: React + Vite
- Database: Supabase (PostgreSQL)

It supports:

- Logging into Instagram with env credentials
- Reusing Playwright session cookies/storage state
- Scraping followers and following with modal scrolling
- Saving snapshot data to Supabase
- Comparing latest vs previous snapshots using Set math

## Project Structure

```text
backend/
  src/
    config.js
    index.js
    playwrightService.js
    supabase.js
  .env.example
  package.json
frontend/
  src/
    api.js
    App.jsx
    styles.css
    pages/HomePage.jsx
    pages/DashboardPage.jsx
    components/UserListCard.jsx
  .env.example
  package.json
supabase/
  schema.sql
```

## 1) Supabase Setup

1. Create a Supabase project.
2. Open SQL Editor.
3. Run `supabase/schema.sql`.
4. Copy project URL and service role key.
5. If updating an existing setup, re-run `supabase/schema.sql` to create `login_credentials`.

## 2) Environment Variables

Create `backend/.env` from `backend/.env.example`:

```env
PORT=5000
FRONTEND_ORIGIN=http://localhost:5173
FRONTEND_ORIGIN_REGEX=
ALLOW_DEV_TUNNEL_ORIGINS=true

INSTAGRAM_LOGIN_USERNAME=your_instagram_login_username
INSTAGRAM_LOGIN_PASSWORD=your_instagram_login_password

SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SUPABASE_SERVICE_ROLE_KEY

PLAYWRIGHT_HEADLESS=false
PLAYWRIGHT_SLOW_MO=0
PLAYWRIGHT_STORAGE_STATE_PATH=./.session/instagram-storage.json

HUMAN_DELAY_MIN_MS=350
HUMAN_DELAY_MAX_MS=1300
```

Windows PowerShell quick setup:

```powershell
cd backend
Copy-Item .env.example .env
```

Then open `backend/.env` and replace placeholder values with your real Instagram + Supabase credentials.
If your password contains `#`, wrap it in quotes, e.g. `INSTAGRAM_LOGIN_PASSWORD="myPass#123"`.

Create `frontend/.env` from `frontend/.env.example`:

```env
VITE_API_BASE_URL=/api
VITE_BACKEND_PROXY_TARGET=http://localhost:5000
```

## 3) Install Dependencies

### Backend

```bash
cd backend
npm install
npx playwright install chromium
```

### Frontend

```bash
cd frontend
npm install
```

## 4) Run Locally

Terminal 1:

```bash
cd backend
npm run dev
```

Expected backend startup log:

```text
Backend running on http://localhost:5000
```

Health check (new terminal):

```powershell
Invoke-RestMethod http://localhost:5000/health
```

Expected health response:

```json
{"ok":true}
```

Terminal 2:

```bash
cd frontend
npm run dev
```

Apps:

- Backend: `http://localhost:5000`
- Frontend: `http://localhost:5173`

## 5) Run Through Dev Tunnels

Recommended setup: expose only frontend port `5173` through your dev tunnel.  
Vite proxies `/api` to backend `http://localhost:5000`, so backend stays local.

1. Start backend:

```powershell
cd backend
npm run dev
```

2. Start frontend:

```powershell
cd frontend
npm run dev
```

3. Create a tunnel to port `5173` and open the tunnel URL.
4. Use the tunnel URL in browser; API calls go to `<tunnel-url>/api/...` and are proxied to local backend.

If you expose backend on a separate tunnel domain, set backend CORS to allow it:

1. Add exact origin(s) in `FRONTEND_ORIGIN` (comma-separated), or
2. Set `FRONTEND_ORIGIN_REGEX` (example: `^https://[a-z0-9.-]+\\.devtunnels\\.ms$`), or
3. Keep `ALLOW_DEV_TUNNEL_ORIGINS=true` for automatic `.devtunnels.ms` allowance.

## Backend Troubleshooting

If you see `Missing required env var: INSTAGRAM_LOGIN_USERNAME` (or similar):

1. Ensure `backend/.env` exists (not only `.env.example`).
2. Ensure all required keys are present and non-empty:
   - `INSTAGRAM_LOGIN_USERNAME`
   - `INSTAGRAM_LOGIN_PASSWORD`
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
3. Restart backend after editing `.env`:

```powershell
cd backend
npm run dev
```

If you see `Could not find the table 'public.accounts' in the schema cache`:

1. Open Supabase SQL Editor.
2. Run `supabase/schema.sql` from this project.
3. Retry scraping.

If you see `Missing table login_credentials. Run latest supabase/schema.sql.`:

1. Open Supabase SQL Editor.
2. Re-run `supabase/schema.sql`.
3. Retry scrape with custom login.

## API Endpoints

### `POST /scrape`

Body:

```json
{
  "instagramUsername": "target_username",
  "instagramLoginUsername": "optional_custom_login_username",
  "instagramLoginPassword": "optional_custom_login_password"
}
```

Behavior:

- Uses burner credentials from `.env` by default
- If `instagramLoginUsername` and `instagramLoginPassword` are provided, uses that login for this scrape
- When custom login is used, login username + plaintext password are stored in `login_credentials`
- Ensures IG login (reuses session cookies/storage state if valid)
- Scrapes followers + following
- Re-checks scraping up to 3 times and validates counts against Instagram profile counts when precise counts are available
- Uses authenticated Instagram relationship pagination when available for more complete extraction than DOM-only scrolling
- Saves snapshot + rows in `followers` and `following`
- Returns lists and snapshot metadata

### `GET /compare?instagramUsername=target_username`

Returns:

- `nonFollowers = following - followers`
- `mutuals = intersection(following, followers)`
- `newFollowers = latestFollowers - previousFollowers`
- `lostFollowers = previousFollowers - latestFollowers`

Also returns counts and snapshot references.

## Frontend Pages

- `/`
  - Username input
  - Warning for private accounts
  - Optional custom Instagram login inputs
  - `Scrape` button
  - Loading/error states
  - Redirect/link to dashboard on success
- `/dashboard?instagramUsername=<name>`
  - Non-followers list
  - Mutuals list
  - New followers list
  - Lost followers list
  - Optional custom login for re-scrape
  - Re-scrape button with loading state

## Notes

- Instagram can trigger challenge/2FA. Run headed mode (`PLAYWRIGHT_HEADLESS=false`) for first login.
- Session state is saved at `backend/.session/instagram-storage.json`.
- Proxy is optional via `PLAYWRIGHT_PROXY_SERVER`.
- Followers and following totals are usually different from each other. The scraper validates each list against its own displayed Instagram count.
- On some accounts, displayed profile totals can include entries not retrievable in relationship API/list responses for the logged-in session. In those cases, `verification.missingCount` may be greater than `0` even when pagination reached end.
