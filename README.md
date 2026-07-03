# Finance

Personal finance web app replacing three spreadsheets (credit-card engine,
yearly cash flow, Santander PDF bill). Next.js 16 + Supabase (Postgres + Auth +
RLS), deployed on Vercel. UI in English, amounts in BRL.

## Status

- **Phase 0 — Setup**: ✅ Next.js + TypeScript + Tailwind, Supabase auth (Google
  OAuth), RLS schema, protected app shell.
- **Phase 1 — Cash flow**: ✅ yearly grid (editable per-month lines, outflows /
  inflows, totals, net, running balance), separate Investments section
  (deposit / withdrawal / yield / total invested).
- **Phase 2** — card engine + projection · **Phase 3** — PDF import ·
  **Phase 4** — dashboard · **Phase 5** — PWA + Android · **Phase 6** — history
  import + hardening. *(not started)*

## Quick local test (no cloud, no Google setup)

Runs the whole stack on your machine via the Supabase CLI (Docker). Uses
email + password sign-in (email confirmation is disabled locally, so sign-up
logs you straight in).

1. **Start Docker Desktop** (the daemon must be running).
2. From `finance-app/`:
   ```bash
   npx supabase start      # first run downloads images — takes a few minutes
   ```
   It prints an **API URL** and **anon key**. `.env.local` is already set to the
   CLI defaults; if `npx supabase status` shows a different anon key, paste it in.
   The database migrations in `supabase/migrations/` are applied automatically.
3. Run the app:
   ```bash
   npm install
   npm run dev
   ```
4. Open <http://127.0.0.1:3000> → **Create account** (any email + a 6+ char
   password) → you land on **Cash Flow** → click **Add default lines**.
   - Supabase Studio (browse your data): <http://127.0.0.1:54323>
   - Stop the stack when done: `npx supabase stop`

---

## One-time setup (cloud, for deployment)

### 1. Create a Supabase project
1. Go to <https://supabase.com> → **New project** (free tier).
2. In **Project Settings → API**, copy the **Project URL** and **anon public** key.
3. Copy `.env.local.example` to `.env.local` and paste them:
   ```
   NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR-ANON-KEY
   ```

### 2. Run the database migrations
In the Supabase dashboard → **SQL Editor**, run the files in order:
1. `supabase/migrations/0001_init.sql`
2. `supabase/migrations/0002_rls.sql`

(Or use the Supabase CLI: `supabase db push`.)

### 3. Enable Google sign-in
1. Supabase dashboard → **Authentication → Providers → Google** → enable.
2. Create OAuth credentials in the [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
   (OAuth client → Web application). Set the **Authorized redirect URI** to the
   value Supabase shows (`https://YOUR-PROJECT.supabase.co/auth/v1/callback`).
3. Paste the Google **Client ID** and **Client secret** into Supabase.
4. In Supabase → **Authentication → URL Configuration**, add your site URLs to
   the redirect allow-list: `http://localhost:3000/**` and, later, your Vercel
   URL (`https://your-app.vercel.app/**`).

## Run locally

```bash
npm install
npm run dev     # http://localhost:3000
```

Sign in with Google → you land on **Cash Flow**. Click **Add default lines** to
seed a starter set, then edit any month cell.

## Deploy (Vercel free tier)

1. Push this folder to a Git repo and import it in [Vercel](https://vercel.com).
2. Add the two `NEXT_PUBLIC_SUPABASE_*` env vars in the Vercel project settings.
3. Add the Vercel URL to Supabase's redirect allow-list (step 3.4 above).

## Notes

- **Privacy**: the Santander PDF (Phase 3) will be parsed **in the browser** and
  discarded — only structured, de-identified rows reach the database.
- **Cold start**: the Supabase free project pauses after ~7 days idle (a few
  seconds to wake). A keep-alive cron can avoid it if needed.
