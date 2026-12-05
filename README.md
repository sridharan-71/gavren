# GAVREN

**Promise. Inspect. Prove.** An operations platform for rural manufacturing enterprises that make products across several village hubs.

GAVREN helps an enterprise:
- decide what it can safely promise a bulk buyer;
- split the work across hubs and get each hub's yes or no;
- keep the promise current as daily production comes in;
- inspect quality with published sampling plans;
- show the buyer read-only evidence of progress and quality.

> GAVREN is decision support, not a delivery guarantee. Forecasts are only as reliable as their inputs and calibration data. All demo numbers are **synthetic** and are labelled as such in the app.

## What it does
| Step | Feature |
|---|---|
| Order | Create and manage buyer orders (draft → promised → in production → delivered). |
| Promise | The server runs a seeded Monte Carlo simulation and gives the on-time chance, safe quantity by the deadline, likely and safe finish dates, and counter-offers. Every promise stores its seed and inputs, so it can be reproduced exactly. |
| Hubs | Each hub is asked for its part and accepts or declines. A decline needs a reason, and the hub can be asked again. |
| Daily log | Phone-friendly logging per hub and stage. Saving is safe to retry, and impossible numbers are refused. |
| Re-promise | Logged days are treated as fact. The forecast is recomputed with a plain-English reason, for example "Hub B weave is running at 84% of plan". |
| Inspect | ISO 2859-1 single sampling, normal inspection, level II, at AQL 1.0, 2.5 or 4.0. The sample size and accept/reject numbers are shown before counting starts. Photo evidence can be attached. Critical defects have zero tolerance, which is enterprise policy. |
| Prove | A reliability record: on-time rate and defect rate with Wilson 95% intervals, calibration of past promises, and a Brier score once there are 5 or more closed orders. |
| Buyer link | An expiring, revocable read-only page for the buyer. It shows promise, progress and inspection results only: no costs, wages, people's names or contacts. |
| WhatsApp | A webhook for hub coordinators. It checks the message signature, ignores duplicates, accepts only listed coordinators, and saves nothing until the coordinator replies YES. Without credentials, a wa.me link opens WhatsApp with a prefilled message; it does not send or read anything. |

## Run it locally
Requirements: Node.js 20 or later. (Installing from the lockfile works with npm 10 and 11. To add or upgrade dependencies, use npm 11, bundled with Node 24: npm 10.9 has a resolver bug with this project's test runner.) No database install is needed: an embedded PostgreSQL (PGlite) is stored in `./.data/`.
```bash
npm install
npm run db:seed      # creates the synthetic demo enterprise and prints the demo links
npm run dev          # http://localhost:3000
```
Sign in as `demo@gavren.local` / `gavren-demo`. These defaults work only when not in production.
For a sign-in-free public demo, set `DEMO_MODE=1` (see `.env.example`): visitors go straight into the synthetic demo enterprise.

Other commands:
```bash
npm test             # unit and database tests (Vitest, in-memory PostgreSQL)
npm run typecheck    # TypeScript
npm run lint         # ESLint
npm run db:migrate   # apply database migrations (needed for a hosted database)
npm run build        # production build
npm run test:e2e     # full lifecycle check against a running server (uses a scratch order)
```
To start again with clean demo data, delete `.data/` and run `npm run db:seed` again.

## Configuration
See [`.env.example`](.env.example). Nothing is needed for local development.

For production:
- `DATABASE_URL` (hosted PostgreSQL) and `SESSION_SECRET` are required.
- Optional extras: WhatsApp Cloud API, buyer-message parsing and a fixed demo link token.

Every variable is explained in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Deploying
GAVREN deploys to Vercel with a hosted PostgreSQL database (Neon free plan recommended). Steps, migrations and verification are in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Stack
Next.js 15 (App Router), TypeScript, Tailwind CSS v4, Zod, Vitest, and PostgreSQL (PGlite locally, `pg` for hosted databases). Authentication runs inside the app: scrypt password hashes and an HMAC-signed session cookie. The simulation engine is pure TypeScript and runs on the server for stored promises.

## Docs
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): data flow, database, auth, engine, WhatsApp boundary.
- [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md): engine rules and model assumptions.
- [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md): production setup on Vercel with hosted PostgreSQL.
- [`docs/DEMO.md`](docs/DEMO.md): the demo walkthrough.
- [`docs/TESTING.md`](docs/TESTING.md): test suites and latest results.
