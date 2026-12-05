# Testing

## Commands
```bash
npm run typecheck    # TypeScript
npm run lint         # ESLint
npm test             # unit + database tests (real in-memory PostgreSQL, no mocks of the database)
npm run build        # production build (does not need a database)
npm run test:e2e     # full lifecycle against a running server (BASE_URL, E2E_EMAIL, E2E_PASSWORD)
```

## Unit and database tests (119)
| File | Tests | Covers |
|---|---|---|
| `src/engine/engine.test.ts` | 11 | Simulation acceptance tests |
| `src/engine/integrity.test.ts` | 13 | Engine invariants and log validation |
| `src/lib/parse.test.ts` | 2 | Rule-based order parsing |
| `src/server/auth/demo.test.ts` | 3 | Demo mode switch; demo data created exactly once under concurrent first visits; re-promise ordered after the first promise |
| `src/server/auth/security.test.ts` | 7 | Cross-site write blocking; password hashing; tampered and expired sessions; database sign-in throttle (per email, per IP, IP stored hashed); migrations idempotent under concurrent runs |
| `src/server/core/core.test.ts` | 15 | Orders (idempotent create, status rules), tenant isolation, promises equal a direct engine call, levers, hub decisions, logs (idempotency, corrections, impossible numbers), re-promise reasons, config |
| `src/server/core/toDayLogs.test.ts` | 6 | Stored rows → engine day logs |
| `src/server/db/db.test.ts` | 3 | Migrations, constraints, transaction rollback |
| `src/server/db/lock.test.ts` | 1 | Local database refuses a second process; stale lock recovery |
| `src/server/quality/aql.test.ts` | 18 | ISO 2859-1 code letters, sample sizes, Ac/Re, arrows, 100% inspection, critical policy |
| `src/server/quality/photoMetadata.test.ts` | 3 | EXIF/XMP/IPTC and PNG text removal |
| `src/server/quality/reliability.test.ts` | 9 | Wilson intervals, calibration bins, Brier score (hand-computed) |
| `src/server/quality/services.test.ts` | 12 | Inspections, photos, delivery, share-link lifecycle, buyer-view data minimisation, tenant isolation |
| `src/server/seed/*.test.ts` | 3 | Seeds are idempotent |
| `src/server/whatsapp/whatsapp.test.ts` | 13 | Webhook signature, dedupe, allowlist, confirm flow, expiry, outbound no-op |

## End-to-end lifecycle (`scripts/e2e-lifecycle.mjs`, 32 checks)
Buyer order → feasibility promise → hub allocation → decline/re-ask/accept → daily log (with replay) → re-promise → spec items → inspection with photo → buyer link and buyer page (field allow-list, no internal ids) → delivery → reliability → link revocation → webhook signature rejection → signed-out redirect.

## Results on 5 Dec 2026
| Check | Result |
|---|---|
| Typecheck | clean |
| ESLint | 0 errors, 3 warnings (unused variables in `src/engine`, left unchanged to preserve the engine) |
| Unit + database tests | 16 files, 119 passed |
| E2E, demo mode (`DEMO_MODE=1`), production server, `pg` driver, fresh database with no seed step | 30/30 (sign-in checks replaced by demo checks); first visit created the demo data in about 3 s |
| Production build | compiled successfully without a database |
| `npm audit` | 0 vulnerabilities |
| E2E, production server, embedded database | 32/32 |
| E2E, production server, `pg` driver over TCP against a fresh PostgreSQL-compatible server (the hosted-database code path: `db:migrate`, `db:seed`, schema check) | 32/32 |
| E2E, development server | 32/32 |
| Photo upload in headless Chrome | 12.0 MB camera JPEG with EXIF → stored as 0.98 MB JPEG, no EXIF |
| Sign-in throttle over HTTP | 9th attempt refused after 8 failures, even with the right password |

### Not yet verified
- Against a real hosted PostgreSQL provider (Neon or Supabase): TLS and pooler behaviour.
- On Vercel itself: the deployed build, function region and environment variables.
