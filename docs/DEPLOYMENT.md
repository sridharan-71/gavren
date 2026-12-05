# Deploying GAVREN (GitHub → Vercel → hosted PostgreSQL)

GAVREN is a standard Next.js 15 app. In production it needs **two things**: a hosted PostgreSQL database and a session secret. No other services are required.

## 1. How production works
| Concern | Local development | Production (Vercel) |
|---|---|---|
| Database | Embedded PostgreSQL (PGlite) in `./.data/` | Hosted PostgreSQL via `DATABASE_URL` (pooled connection) |
| Schema | Migrations applied automatically on first use | Applied **only** by `npm run db:migrate` (see §4). The app refuses to run on an out-of-date schema rather than changing it from many serverless instances at once. |
| Connections | One process | Each function instance keeps a small pool (`PG_POOL_MAX`, default 3). Use the provider's **pooled** connection string. |
| Photos | Stored in the database (`bytea`) | Same, so nothing depends on the server's disk. The browser resizes photos to at most 1,600 px before upload and the server enforces 4 MB, under Vercel's 4.5 MB request limit. Camera metadata (GPS) is stripped. |
| Sessions | HMAC-signed cookie, dev secret | HMAC-signed cookie with `SESSION_SECRET`; `Secure`, `HttpOnly`, `SameSite=Lax`, 12-hour lifetime |
| Sign-in throttle | Database table `login_attempt` | Same (works across instances) |

If `DATABASE_URL` is missing on Vercel, the app returns an error instead of silently writing to a temporary disk.

## 2. Environment variables
Set these in **Vercel → your project → Settings → Environment Variables**. Mark secrets as *Sensitive*. None of them may start with `NEXT_PUBLIC_`.

| Variable | Required? | Purpose | Where to get it |
|---|---|---|---|
| `DATABASE_URL` | **Yes** (Production, Preview) | Pooled PostgreSQL connection string used by the app | Neon: set automatically by the Vercel integration, or Neon Console → Connect → *Pooled connection*. Supabase: Project → Connect → *Transaction pooler* (port 6543). |
| `SESSION_SECRET` | **Yes** | Signs staff session cookies. 32+ random characters. Changing it signs everyone out. | Run `openssl rand -hex 32` on your Mac |
| `DATABASE_URL_UNPOOLED` or `MIGRATION_DATABASE_URL` | Recommended (on your Mac, for migrations) | Direct (non-pooled) connection used by `db:migrate` / `db:seed` | Neon integration sets `DATABASE_URL_UNPOOLED`; or Neon Console → Connect → turn *Connection pooling* off. Supabase: *Direct connection* / *Session pooler*. |
| `DATABASE_CA_CERT` | Only if TLS verification fails | CA certificate (PEM) of your database provider, for providers whose certificate is not from a public CA (for example Supabase) | Provider dashboard (Supabase: Database settings → SSL configuration → download certificate) |
| `DEMO_MODE` | No | `1` = public demo: no sign-in page, every visitor uses the synthetic demo enterprise, which is created automatically on the first visit (no seeding needed). Anyone with the link can change the demo data. Unset it to require sign-in. | — |
| `PG_POOL_MAX` | No | Connections per instance (default 3) | — |
| `DEMO_EMAIL`, `DEMO_PASSWORD` | Only when seeding production | Demo staff account created by `npm run db:seed` | Choose them; use a strong password |
| `DEMO_SHARE_TOKEN` | No | Fixed buyer-link token (40+ base64url characters) for a stable demo URL | `openssl rand -base64 32 \| tr '+/' '-_' \| tr -d '='` |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | No | Optional parsing of pasted buyer messages (signed-in staff only). Without it, rule-based parsing is used. | Provider console |
| `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN` | No | WhatsApp Cloud API webhook and replies | Meta for Developers → your app → WhatsApp |

Vercel sets `VERCEL` and `NODE_ENV=production` itself; do not set them.

## 3. Create the database (recommended: Neon free plan)
Neon's certificates are signed by a public CA, so no `DATABASE_CA_CERT` is needed.

**Option A: through Vercel (simplest).** After importing the project (§5), open **Storage → Create Database → Neon (Postgres)**, choose the free plan and a region (pick the one closest to India, for example Singapore), and connect it to the project for *Production* and *Preview*. Vercel adds `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct).

**Option B: Neon directly.** Create a project at neon.com. In **Connect**, copy the *pooled* string into Vercel as `DATABASE_URL`, and keep the *direct* string for migrations on your Mac.

Either way: set the Vercel function region to the same area as the database (**Settings → Functions → Function Region**) to keep queries fast.

## 4. Apply migrations and (optionally) seed — from your Mac
With `DEMO_MODE=1` you only need the migrations: the demo data is created on the first visit.

Run these in the project folder. Paste the connection strings only into your own terminal; never commit them.
```bash
# 1. Schema (safe to repeat; never drops data; concurrent runs wait on a lock)
MIGRATION_DATABASE_URL='postgresql://…direct…' npm run db:migrate

# 2. Optional, for a demo deployment: synthetic demo enterprise + demo account
MIGRATION_DATABASE_URL='postgresql://…direct…' \
DEMO_EMAIL='you@example.com' DEMO_PASSWORD='a-long-unique-password' \
NODE_ENV=production npm run db:seed
```
`db:seed` is idempotent: running it again adds nothing. It prints the live demo order path and a buyer link.
If you use Vercel's Neon integration, you can instead run `npx vercel env pull .env.production.local` and `set -a; source .env.production.local; set +a` before the commands above (that file is git-ignored; delete it afterwards).

When you add a new migration later: commit it, run `npm run db:migrate` against production **before** (or right after) the deployment that needs it. Until then, the app shows an error instead of running on an old schema.

## 5. Deploy on Vercel
1. Sign in at vercel.com with your GitHub account.
2. **Add New… → Project → Import** the `gavren` repository (grant Vercel access to that repo if asked).
3. Framework preset: **Next.js** (auto-detected). Leave Build Command (`next build`), Output Directory and Install Command (`npm install`) as default. Root directory: the repository root.
4. Before the first deploy, add `SESSION_SECRET` (and `DATABASE_URL` if you created the database outside Vercel) under **Environment Variables** for *Production* and *Preview*.
5. Click **Deploy**. The build does not need the database.
6. Connect the database (§3, option A) if not done, run migrations (§4), then **Deployments → … → Redeploy** so the functions pick up the new variables.
7. No `vercel.json` is needed.

## 6. Verify the deployment
Open the production URL (`https://<project>.vercel.app`) and check:
1. `/` redirects to `/login`; signing in with the seeded account works.
2. Home shows the live demo order; its **Promise history** shows the initial promise and the re-promise with a reason.
3. **Orders → New order** saves; **Calculate promise** returns a result.
4. **Quality → Inspect a lot** shows the sample size before counting; a phone photo uploads.
5. **Buyer link → Create**, open it in a private window: it loads without sign-in and shows no buyer name, costs or contact details. **Stop** the link: it now shows "not available".
6. **Reliability** loads.
7. Response headers include `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`.

Optional automated check (creates a test order, so use a Neon *branch* or a non-demo database):
```bash
BASE_URL=https://<project>.vercel.app E2E_EMAIL='…' E2E_PASSWORD='…' npm run test:e2e
```
It makes one deliberately wrong sign-in attempt (counted by the throttle) and leaves a test order and a revoked buyer link behind.

Preview deployments are protected by Vercel Authentication by default, so buyer links only work publicly on the production domain unless you change **Settings → Deployment Protection**.

## 7. Custom domain (optional)
**Settings → Domains → Add**, then create the DNS record Vercel shows (A record or CNAME) at your registrar. HTTPS certificates are issued automatically. Buyer links use whatever domain the page is opened on.

## 8. Operations and safety
- **Never** run a reset or drop against production. The migration runner only applies new files.
- Back-ups: Neon keeps point-in-time history (restore window depends on the plan); Supabase has daily backups on paid plans.
- Rotating `SESSION_SECRET` signs every user out (sessions are stateless, 12-hour cookies; signing out clears the cookie on that device).
- Photos live in the database. That is fine for demo and pilot volumes; for thousands of photos, move them to object storage (Vercel Blob / S3) behind the same API routes.
- Logs: Vercel → Project → Logs. The API logs only error messages, never request bodies or secrets.
