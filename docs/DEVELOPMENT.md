# GAVREN — Development guide

## What the product does
GAVREN helps a multi-hub rural manufacturing enterprise **promise** only what it can make, **inspect** quality at the hub before shipping, and **prove** its delivery record to buyers.

## Layout
- `src/engine/` — the Promise Engine. Pure TypeScript: no I/O, no React, no `Math.random`. Runs on the server for every stored promise, and in a browser Web Worker for what-if views.
  - `simulate.ts` — daily flow model (`runCore`) and analysis (`analyse`: on-time probability, P50/P80, exact safe quantity, bottleneck share, fan curves).
  - `rng.ts` — counter-based random numbers `u(seed, stream, run, hub, stage, day, slot)`. This makes fixes comparable (common random numbers). Never replace it with a stream RNG.
  - `levers.ts` — fix ladder. `repromise.ts` — logs → frozen actuals + blended rates. `sensitivity.ts` — most sensitive inputs. `validate.ts` — input checks.
  - `scenario.ts` — **synthetic** demo scenario.
  - `engine.test.ts` — acceptance tests. Must stay green.
- `src/contracts/` — shared types and Zod schemas for every API.
- `src/server/` — `db/` (PostgreSQL client, migrations runner, test helpers), `auth/` (sessions), `core/` (orders, promises, hubs, logs, re-promise), `quality/` (sampling plans, inspections, photos, delivery, reliability, buyer view, share links), `whatsapp/` (webhook boundary), `seed/` (synthetic demo data), `http.ts` (API helpers).
- `db/migrations/` — SQL schema, applied automatically on first use.
- `src/lib/` — client helpers: `api.ts`, `engine.worker.ts`, `useEngine.ts`, `display.ts` (rounding rules), `parse.ts` (rule-based order parsing).
- `src/components/` — design system (`ui.tsx`), app shell, `core/` (orders, promise, hubs, logs), `quality/`, `buyer/`, `reliability/`.
- `src/app/` — pages: `/` dashboard, `/orders`, `/orders/[id]`, `/log`, `/inspect`, `/setup`, `/reliability`, `/hubs`, `/login`, public `/b/[token]`; `api/*` routes.
- `scripts/` — `seed.ts` (demo data), `e2e-lifecycle.mjs` (end-to-end check).

## Rules
1. Safe quantity = largest whole q such that the share of runs reaching q is at least the threshold. Exact order statistic, never an interpolated percentile.
2. A unit moves between buffers exactly once. Logged work is frozen and never re-simulated.
3. The verdict uses the unrounded probability. Display: probability to the nearest 5%, quantities rounded down to 50, dates as P50–P80.
4. Every input has a data class: REPORTED / PUBLIC_REFERENCE / ASSUMED / OBSERVED. Never invent sponsor data. Synthetic data is always labelled.
5. Optional language-model parsing only reads a pasted buyer message, with rules and manual entry as fallback. Everything works without an API key.
6. No individual artisan ranking, surveillance or speed leaderboards. Logs are per stage and group.
7. `validateEngineInput` runs before every simulation and `validateLogs` before every re-promise. Bad data is rejected with a message, never clamped silently.
8. Re-promise finds "today" from the last log date, not the number of logs.
9. Quality sampling values must come from a published standard (ISO 2859-1 / ANSI/ASQ Z1.4) or an explicit buyer agreement.

## Model assumptions
- A unit can pass through several stages on the same day.
- Absences are independent day to day (no festival clusters unless entered as holidays).
- One material delivery per hub; `deliveryQty` is raw pieces, `pending` and `materialUsable` are usable pieces.
- Rework counts as a reject. One order at a time. Bottleneck = the hub that finished last (ties split).
- The decline rule (safe quantity under half the order) is a demo policy, not a derived result.

## Commands
- `npm run dev` — local app at http://localhost:3000
- `npm test` — unit tests
- `npm run build` — production build

## Configuration
Copy `.env.example` to `.env.local`. Never commit `.env.local`. Server-only keys must never use the `NEXT_PUBLIC_` prefix.
