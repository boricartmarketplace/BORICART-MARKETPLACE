# Boricart $0 Free-Tier Staging Target (Cloudflare Workers + D1)

This directory contains a **reversible, zero-cost staging target** for Boricart prepared strictly inside this isolated development workspace. **Nothing has been deployed**, and no DNS, GitHub, billing, live Firebase rules/records, WordPress/Sniper SP-6, or QuickWipe checkout has been touched.

## $0 Free-Tier Limits & Constraints

| Service | Free Allowance | Usage Notes |
| --- | --- | --- |
| Cloudflare Workers (with Static Assets) | 100,000 requests/day | Runs `worker.ts` + serves `dist/` SPA fallback with zero Node billing |
| Cloudflare Pages (alternative static hosting) | Unlimited bandwidth, 500 builds/month | Uses `public/_redirects` and `public/_headers` |
| Cloudflare D1 (SQLite) | 5M reads/day, 100k writes/day, 5 GB storage | Binds as `env.DB`; zero silent in-memory fallback |
| Firebase Auth + Firestore (existing) | Read-only REST catalog read + JWKS token verify | Zero Admin SDK private keys, zero writes to live Firestore |
| AI APIs / Paid Add-ons | Disabled (`DISABLE_AI_BILLING = "true"`) | Zero Gemini/OpenAI calls on the staging runtime |

## Preserved Business Rules

- **Single Offers delivery:** Flat **₦5,000** across all 36 Nigerian states & FCT - Abuja below **₦25,000**; **₦0** at **₦25,000+**.
- **Approved Bundle Offers delivery:** Always **₦0** (including the 5-pack QuickWipe ₦22,000 tier).
- **Official Support & WhatsApp:** `07073917746` (`+2347073917746`, `wa.me/2347073917746`).
- **Existing Single-Product Catalog:** `custom_products_cache.json` is untouched. Public catalog reads strip private cost/margin fields and unverified/seeded reviews.
- **Native Bundle Write Routes:** Both `/api/offers/quickwipe/orders` and `/api/offers/sp6/orders` stay **locked closed (`403 FEATURE_DISABLED`)** until isolated staging tests pass.

## Environment Variable Names Only (Never Commit Values)

Set via `wrangler.toml` `[vars]` or `npx wrangler secret put <NAME>`:

- `ENVIRONMENT` (`"staging"`)
- `ALLOWED_ORIGINS` (comma-separated allowed browser origins)
- `ROOT_ADMIN_EMAIL` (owner email resolving to `overall_admin`)
- `FIREBASE_PROJECT_ID` (public Firebase project ID)
- `FIRESTORE_DATABASE_ID` (public Firestore database ID for read-only catalog reads)
- `ENABLE_NATIVE_BUNDLES` (`"false"` until QuickWipe staging passes)
- `NATIVE_BUNDLES_STAGING_VERIFIED` (`"false"` until D1 staging verification completes)
- `ENABLE_NATIVE_BUNDLE_SP6` (`"false"` — separate SP-6 lock)
- `NATIVE_BUNDLE_SP6_STAGING_VERIFIED` (`"false"` — separate SP-6 staging gate)
- `DISABLE_LIVE_TRACKING` (`"true"` — keeps outbox events `suppressed_staging`)
- `DISABLE_AI_BILLING` (`"true"`)

## Exact Staging Commands (NOT Run in This Workspace)

```bash
# 1. Verify locally against real SQLite using Node 22 built-in node:sqlite
npx tsx scripts/cloudflare-d1-staging-test.ts

# 2. Build the frontend bundle
npm run build

# 3. Copy config template and install wrangler on your own machine when ready
cp deploy/cloudflare-staging/wrangler.toml.example deploy/cloudflare-staging/wrangler.toml
npx wrangler login

# 4. Create an isolated STAGING D1 database (Free tier) and paste its database_id into wrangler.toml
npx wrangler d1 create boricart-staging-db

# 5. Apply schema to the isolated staging D1 database
npx wrangler d1 execute boricart-staging-db --remote --file=deploy/cloudflare-staging/schema.sql

# 6. Optional local dry-run preview before any remote staging upload
npx wrangler dev --config deploy/cloudflare-staging/wrangler.toml

# 7. Deploy to the isolated *.workers.dev staging URL ONLY (does NOT touch boricart.com.ng DNS)
npx wrangler deploy --config deploy/cloudflare-staging/wrangler.toml
```

## Rollback Plan

1. **Instant code rollback:** Run `npx wrangler rollback --config deploy/cloudflare-staging/wrangler.toml` (or re-select the previous deployment in Cloudflare Dashboard -> Workers & Pages -> Deployments).
2. **D1 data rollback:** Export before any schema or cutover change via `npx wrangler d1 export boricart-staging-db --remote --output=backup.sql`, and use Cloudflare D1 Time Travel (`npx wrangler d1 time-travel restore boricart-staging-db --timestamp=<ISO>`) if needed.
3. **Zero live-site risk:** The live domain `boricart.com.ng`, WordPress `shopatboricart.com.ng/sp6/`, Sniper CRM, and live Firebase records/rules remain untouched until explicit owner approval after staging passes.

## Ready vs. Not Ready Checklist

### Ready in Workspace
- Clean catalog baseline with zero fabricated reviews or invented testimonials.
- Pure Web Standards Cloudflare Worker (`worker.ts`) with fail-closed `503` when D1 is unbound.
- Strict D1 SQLite schema (`schema.sql`) with atomic `CHECK (available_packs >= 0)` inventory rollback, idempotency, consent-gated abandoned leads, PII redaction on opt-out, and `tracking_outbox`.
- Web Crypto RS256 Firebase ID token verification + D1 `staff_admins` role scoping.
- Native bundle write routes (`quickwipe`, `sp6`) locked closed (`403 FEATURE_DISABLED`) by default.
- Verified flat `₦5,000` / `₦25,000` delivery rules and `07073917746` support across code and worker.

### Not Ready / Blockers Before Any Live Cutover
1. **Owner-verified product photography** for QuickWipe and SP-6 packaging (no substitute stock photos).
2. **SP-6 pricing confirmation** against the existing live WordPress campaign before unlocking SP-6.
3. **Real Cloudflare staging deploy & smoke test** against a live isolated `boricart-staging-db` D1 instance (`wrangler` not installed in this container).
4. **Seed real `staff_admins` rows** in staging/production D1 and verify Firebase Auth allowed domains include the staging `*.workers.dev` origin.
5. **Confirm `custom_products_cache.json` / Firestore product sync** and verify whether seeded reviews inside Firestore should be cleared or hidden server-side (worker already strips unverified reviews on `/api/catalog/public`).
6. **Explicit owner sign-off** before touching DNS, GitHub, live pixels, or migrating SP-6 off WordPress/Sniper.
