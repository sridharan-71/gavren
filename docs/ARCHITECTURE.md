# GAVREN — Architecture

GAVREN is one Next.js 15 (App Router) application. The browser never computes or stores a promise of record: the server runs the engine, stores the result in PostgreSQL, and every page reads from the database.

## Layers

| Layer | Where | Notes |
|---|---|---|
| Engine | `src/engine/` | Pure TypeScript Monte Carlo (seeded, counter-based RNG). No I/O. Used by the server for every stored promise, and by a browser Web Worker only for "what if" views (fix ladder, sensitivity). |
| Contracts | `src/contracts/index.ts` | Shared types and Zod schemas for every API body and response. |
| Database | `src/server/db/` | `getDb()` → hosted Postgres when `DATABASE_URL` is set, otherwise embedded PGlite in `GAVREN_DATA_DIR`. Migrations in `db/migrations/*.sql`: applied automatically to the local database; on a hosted database only by `npm run db:migrate` (single transaction, advisory lock). The app refuses to run on a hosted database with pending migrations. See `docs/DEPLOYMENT.md`. |
| Core services | `src/server/core/` | All business rules. Every function takes `(db, enterpriseId, input, actor)` and filters by `enterpriseId`; another enterprise's id gives `NOT_FOUND`. Routes and pages are thin. |
| HTTP | `src/server/http.ts`, `src/app/api/**` | `handle()` wraps each route: `{data}` or `{error:{code,message,details}}`. Idempotent replays return 200 with `Idempotent-Replay: true`. All DB routes are `runtime = "nodejs"` and `dynamic = "force-dynamic"`, so `next build` never opens the database. |
| Auth | `src/server/auth/session.ts`, `src/server/core/auth.ts`, `src/middleware.ts` | scrypt password hashes; HMAC-signed `gavren_session` cookie (12 h). Middleware (edge) only checks the cookie exists and redirects pages to `/login`; the signature is verified on the server by `requireSession()` / `getSession()`. Public: `/login`, `/b/*`, `/api/b/*`, `/api/auth/login`, `/api/whatsapp/webhook`. |
| WhatsApp | `src/server/whatsapp/` | Signed webhook, allowlist, tiny grammar, confirm-with-YES. |
| UI | `src/app/**`, `src/components/**` | Server components load data with the core services; client components call the JSON API and then `router.refresh()`. |

## Core services (`src/server/core`)

- `orders.ts` — create (idempotent on `clientEventId`; deadline must fall inside the forecast horizon), list with latest promise, status moves `draft → promised → in_production → delivered`, or `cancelled`. `promised` needs a stored promise; `in_production` needs every hub to have accepted.
- `promises.ts` — `computePromise`: base input = enterprise `engine_config` with the order's qty / start / deadline / threshold. `initial` simulates from the start; `repromise` rebuilds `DayLog[]` from stored rows (`toDayLogs`), calls the engine's `fromLogs` (frozen actuals + blended rates) and simulates from "today". Optional fix-ladder lever ids are applied with `standardLevers`/`combine`. Stores decision, offer label, P(on time), Q_safe, P50, P80, seed, runs, full inputs, levers, plain-English reason, plus the engine output (`detail`) and frozen state (`state`, migration 0003) so pages draw results without re-running the engine. A hub with no rows on a logged day is counted by the engine as no work; that is reported in the promise's warnings.
- `toDayLogs.ts` — pure conversion of stored rows into the engine's `DayLog[]` (hub codes A/B/C = engine hubs 0/1/2; a stage with no row = no work; material = sum per hub-day).
- `assignments.ts` — each kit needs one part from every hub, so allocation asks every hub for its part (default qty = order qty; capacity hint from setup means). Propose (idempotent; one derived id per hub), accept/decline (decline needs a reason). A declined hub can be asked again; the decline stays in `event_log` and on the order page. When the last hub accepts a promised order, it moves to production.
- `logs.ts` — daily stage and pack rows. Each row is idempotent on its `clientEventId`; a new id for an existing (date, hub, stage) is a correction. The merged log is checked by the engine's `validateLogs` before anything is written (rejected ≤ done, flow between stages, team size, packed ≤ finished, working days only, no future days).
- `config.ts` — GET/PUT engine setup, checked with `validateEngineInput` and the hub count.
- `hubs.ts` — hubs and WhatsApp coordinators (phone numbers masked in every response).
- `detail.ts` — read models: order detail, activity feed, dashboard, all promises.
- `util.ts` — `appendEvent` (every state change writes `event_log`), ids, IST date.

## API (staff, cookie session)

`POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` ·
`GET|PUT /api/config` · `GET|POST /api/orders` · `GET|PATCH /api/orders/:id` ·
`GET|POST /api/orders/:id/promises` · `GET|POST /api/orders/:id/assignments` (GET includes the suggestion) ·
`POST /api/assignments/:id/decision` · `GET|POST /api/orders/:id/logs` · `GET /api/orders/:id/events` ·
`GET /api/hubs`, `POST /api/hubs/coordinators`, `PATCH /api/hubs/coordinators/:id`.
Rows posted from the browser are always recorded with source `web`.

## WhatsApp boundary

`GET /api/whatsapp/webhook` answers Meta's handshake when `hub.verify_token` equals `WHATSAPP_VERIFY_TOKEN`.
`POST` verifies `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with `WHATSAPP_APP_SECRET`, constant-time) before parsing; missing secret, header or match → 401. Each message id is stored once in `wa_inbound` (duplicates ignored). Senders not in `coordinator` (active) are ignored silently. Commands:

```
LOG <ref> <hub> s<stage> done <n> rej <n> [present <n>] [mat <n>]
ACCEPT <ref>
DECLINE <ref> <reason>
YES | NO | HELP
```

A command creates a `pending_update` (30 minutes) and the reply asks for YES. YES applies it through the same core functions as the web (`postLogs`, `decideAssignment`) with source `whatsapp`. If `present` is omitted the full team is assumed and the confirmation says so. Replies are sent via the Cloud API only when `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_ACCESS_TOKEN` are set; otherwise each is recorded as `whatsapp.outbound_skipped`. The order page also offers a `wa.me` link that only opens WhatsApp with a pre-filled request; the operator sends it.

## Pages

`/login` · `/` dashboard (live demo order, active orders with latest P(on time), hubs not yet answered, recent declines) · `/orders`, `/orders/new`, `/orders/:id` (Promise with history and fix ladder, Hubs, Daily log, Quality panel from the quality stream, Activity) · `/log`, `/log/:id` (phone-first entry, per hub, Tamil labels) · `/setup` · `/hubs` · `/promises` · `/reliability` and `/b/*` (quality stream).

## Demo data

`src/server/seed/core.ts` `seedCore(db, {demoEmail, demoPassword})` is idempotent (fixed request ids). It creates the enterprise "Demo craft enterprise (synthetic)", the demo user, hubs A/B/C and the setup from the synthetic demo scenario, three coordinators with fictional +1 555-01xx numbers, eight older delivered orders with real engine promises (on-time chances about 0.52–0.98), and the live order: promised, Hub B declined then asked again, all hubs accepted, five days of synthetic logs (`generateDemoLog`, Hub B weaving slower than plan) and a re-promise. Everything is `data_origin = 'synthetic'` and labelled in the UI. `npx tsx scripts/seed-core.ts` runs only this part; `npm run db:seed` runs the full seed.

## Tests

`npx vitest run` — engine tests plus server tests on a real in-memory PostgreSQL (`createTestDb`): idempotent create, enterprise isolation, status rules, promise = direct engine call for the same seed, levers, decline reason, log idempotency/corrections/impossible logs, re-promise reason and gap warnings, config validation, `toDayLogs`, webhook signature / dedupe / allowlist / confirm / expiry, outbound no-op, and seed idempotency.

## Security summary
- **Passwords:** scrypt with a random salt per password, compared in constant time.
- **Sessions:** HMAC-signed cookie (`SESSION_SECRET`).
  - The cookie is `HttpOnly`, `SameSite=Lax`, `Secure` in production, and lasts 12 hours.
  - It is verified on the server by every page and route. The middleware only checks that the cookie is present.
- **CSRF:** writes to the API from another site are refused with 403, judged by `Origin` and `Sec-Fetch-Site`. This is on top of `SameSite=Lax`. The WhatsApp webhook is checked by its signature instead.
- **Sign-in throttle:** stored in the database (`login_attempt`). Limits: 8 failures per email or 30 per IP in 15 minutes. Only a hash of the IP is stored.
- **Tenant isolation:**
  - Every staff query filters by the session's enterprise.
  - An id from another enterprise returns 404.
  - Tests cover this.
- **Buyer links:**
  - Each link is a 32-byte random token that can expire and be revoked.
  - It returns only the `BuyerOrderView` fields.
  - Photos are addressed by their position in the link (`/photos/1`), never by database id.
- **Photos:**
  - File type is checked from the file's content, not its name.
  - Limit of 4 MB each and 12 per lot.
  - EXIF, XMP and IPTC metadata (including GPS) is stripped.
  - Served with `nosniff` and a strict content security policy.
- **Headers:** HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy` and `Permissions-Policy` are set for every response.
- **Public demo mode (`DEMO_MODE=1`):** visitors without a session get the synthetic demo enterprise's identity (`src/server/auth/demo.ts`). The demo data is created once, under an advisory lock, on the first visit. Every other check still applies: enterprise scoping, CSRF, buyer-link minimisation. Anyone with the link can change the demo data, so use it only for demos.
