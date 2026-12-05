# GAVREN demo walkthrough (about 3 minutes)

## Before you start
```bash
rm -rf .data && npm run db:seed   # fresh synthetic data; note the live order and buyer links it prints
npm run dev
```
- Sign in as `demo@gavren.local` / `gavren-demo`. On the public demo deployment (`DEMO_MODE=1`) there is no sign-in: open the URL and start.
- Open the buyer link in a second browser tab (or on a phone) **before** going on stage.
- Do not run `npm run test:e2e` on the demo database. It adds test orders.

## The story
Northwind Corporate Gifts orders 1,350 gift kits (bowl + coaster set + diya pair). Each part is made at a different village hub. All of this data is synthetic.

### 1. Wow moment, first 45 seconds: the promise changes because of real production
1. On **Home**, open the live demo order. Go to **Promise** → **Promise history**.
2. Point to the first row: "We committed at about an 80% chance of 1,350 kits by 20 Jan."
3. Point to the next row: "After five days of daily logs, the forecast dropped to about 15%."
4. Read the plain-English reason aloud: "Hub B weave is running at 84% of plan… safe quantity 1,350 → 1,250."
5. The line to say: "The enterprise knows on day 5, not in week 6, and it knows which hub to fix."
6. Show **What would help most** (the fix ladder): which extra people or days bring the order back, compared on the same simulated runs.

### 2. Buyer proof, about 30 seconds
1. Switch to the buyer tab: the read-only page shows the promise, progress by hub and inspection results with photo evidence.
2. Say: "No costs, no wages, no artisan names. The link expires and can be revoked."

### 3. How it got here, about 60 seconds
1. **Hubs**: Hub B declined with a reason (festival week) and was asked again. Every decision is in **Activity**.
2. **Daily log**: open it on a phone-width screen. Enter one stage, then save. A second save is harmless, because each entry is saved only once.
3. **Quality**: pick Hub A and enter a lot size of 2,000.
   - Before any counting, it shows "check 125 pieces", with the accept and reject numbers.
   - Enter defect counts and the lot is judged with plain reasons.
   - Attach a photo.

### 4. Prove, about 30 seconds
1. Open **Reliability**: the on-time rate with its 95% range, defect rate, and calibration ("when we said 80%, how often were we on time?").
2. Point out that it uses the Brier score.
3. Call out that it is synthetic data, and that the range is wide because there are only a few orders. That honesty is part of the method.

### 5. Close, about 15 seconds
- Hub coordinators can also reply on WhatsApp, and nothing is saved until they confirm with YES.
- Without a WhatsApp business number, the wa.me link only opens a prefilled message.

## Likely judge questions (answer honestly)
- **"Is this real Kottravai data?"** No. It is synthetic and labelled. The model takes real inputs through Setup.
- **"Where do the sampling numbers come from?"**
  - ISO 2859-1 tables, level II, cross-checked against several published copies. Sources are cited in `src/server/quality/aql.ts`.
  - Small-lot arrow cells (lots of 2 to 280) should be confirmed against a licensed copy of the standard.
  - Critical zero tolerance is our policy, not part of ISO.
- **"Is WhatsApp live?"**
  - The webhook is built and tested with signed test messages.
  - Going live needs a Meta business number and its credentials.
- **"Why should I trust the forecast?"**
  - Every promise stores its seed and inputs, so it can be reproduced exactly.
  - The reliability page shows how past promises came out.
