# Boricart Cloudflare D1 Catalog & Bundle Admin Runbook (Staging Only)

This runbook covers the **additive** `0002_catalog_and_bundles.sql` migration enabling authenticated `overall_admin` CRUD for **Single Offers**, **Categories**, and **Bundle Offers** (with linked real SKU components and package tiers) on the `$0` Cloudflare Workers + D1 staging backend.

> **Status:** Development / staging-only. Do **not** point live DNS, live QuickWipe/SP-6 WordPress checkouts, Sniper CRM, or production ads at this backend until hosted Cloudflare D1 + Firebase Auth + CORS tests pass and Sola signs off.

---

## 1. Additive Migration (Preserves All 8 Existing Tables)

`migrations/0002_catalog_and_bundles.sql` is purely additive and idempotent (`CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`). It does **not** alter or drop any of the 8 existing tables in `schema.sql`:

1. `orders`
2. `inventory_packs`
3. `inventory_reservations`
4. `abandoned_leads`
5. `webhook_nonces`
6. `tracking_outbox`
7. `staff_admins`
8. `audit_logs`

New tables added:
- `categories`
- `catalog_products`
- `bundle_components` (`CHECK (bundle_product_id <> component_product_id)`, `UNIQUE (bundle_product_id, component_product_id)`)
- `bundle_package_tiers` (`UNIQUE (bundle_product_id, package_id)`)

### Apply to Staging D1 (When Ready — Do Not Run Against Production)

```bash
# 1. Verify current staging tables first (should list the 8 existing tables)
npx wrangler d1 execute boricart-staging-db --remote \
  --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"

# 2. Apply additive catalog migration (safe to re-run — idempotent)
npx wrangler d1 execute boricart-staging-db --remote \
  --file deploy/cloudflare-staging/migrations/0002_catalog_and_bundles.sql

# 3. Verify all 12 tables exist (8 original + 4 new)
npx wrangler d1 execute boricart-staging-db --remote \
  --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
```

### Safe Rollback Note

Because `0002_catalog_and_bundles.sql` never alters existing tables:
- Setting `CATALOG_SOURCE` back to unset / `firestore_readonly_rest` immediately stops the Worker from serving or mutating D1 catalog tables.
- Orders, consent leads, staff records, inventory packs, and audit logs remain completely untouched.
- If a clean staging reset of the new tables is ever needed before launch, only the 4 new empty/staging tables (`bundle_package_tiers`, `bundle_components`, `catalog_products`, `categories`) would need to be dropped in reverse FK order.

---

## 2. Environment Variables Required on Hosted Staging

| Variable | Purpose | Staging Setting |
| --- | --- | --- |
| `DB` (D1 binding) | Isolated staging SQLite database (`boricart-staging-db`) | `9579b578-3a8f-4b52-bf28-c8bb0064545d` |
| `CATALOG_SOURCE` | Switch public catalog & order lookup to D1 | `d1` (after migration applied) |
| `ALLOWED_ORIGINS` | Exact CORS allowlist (include `DELETE` preflight) | Exact staging Pages/Worker origin(s) only |
| `ROOT_ADMIN_EMAIL` | Verified root `overall_admin` email | `boricartmarketplace@gmail.com` |
| `FIREBASE_PROJECT_ID` | Firebase Auth RS256 token `aud` / `iss` check | `gen-lang-client-0630508096` |
| `ENABLE_NATIVE_BUNDLES` | Keeps native QuickWipe checkout locked | `false` |
| `ENABLE_NATIVE_BUNDLE_SP6` | Keeps native SP-6 preview checkout locked | `false` |
| `DISABLE_LIVE_TRACKING` | Suppresses ad pixels/CAPI | `true` |
| `VITE_STAGING_API_URL` | Frontend build flag wiring Admin UI to D1 Worker | Set only for staging preview build |

---

## 3. API Endpoints & Authorization Matrix

| Endpoint | Method | Auth | Behavior |
| --- | --- | --- | --- |
| `/api/categories/public` | `GET` | Public | Active categories only |
| `/api/catalog/public` | `GET` | Public | `published` only (`?type=single|bundle`); strips private costs, margins, author emails, and unverified reviews |
| `/api/catalog/public/:slug` | `GET` | Public | `published` only; returns `404` for unknown, draft, or archived slugs |
| `/api/admin/categories` | `GET/POST` | `overall_admin` | List / create category (duplicate slug → `409`) |
| `/api/admin/categories/:id` | `PATCH` | `overall_admin` | Update / archive category |
| `/api/admin/products` | `GET/POST` | `overall_admin` | List all (incl. drafts/archived) / create **draft only** (`status:'published'` rejected with `400 EXPLICIT_PUBLISH_REQUIRED`) |
| `/api/admin/products/:id` | `GET/PATCH/DELETE` | `overall_admin` | Edit single/bundle/tiers/components; `DELETE` allowed on **draft & unused only** (`409` otherwise) |
| `/api/admin/products/:id/publish` | `POST` | `overall_admin` | Explicit publish; rejects zero/missing stock (`400 MISSING_STOCK`), unsafe image URL, or unverified discount claims |
| `/api/admin/products/:id/unpublish` | `POST` | `overall_admin` | Move back to `draft` (immediately hidden from public routes) |
| `/api/admin/products/:id/archive` | `POST` | `overall_admin` | Hide & lock (rejected `409` if linked inside a bundle) |

Non-`overall_admin` callers receive `401` (missing/invalid/unverified token) or `403` (`store_keeper`, `order_dispatcher`, suspended, or unknown staff).

---

## 4. What Works Locally vs. What Requires Hosted Cloudflare Staging

| Capability | Verified Locally (`node:sqlite` + TypeScript) | Requires Hosted Staging Verification |
| --- | --- | --- |
| Additive idempotent migration (`0002_catalog_and_bundles.sql`) | Verified (double-applied cleanly; 8 original tables intact) | Apply remotely to `boricart-staging-db` via `wrangler d1 execute` |
| `overall_admin` RS256 auth + lower-role `401`/`403` | Verified with synthetic RSA keypair + JWKS override | Real Firebase Auth ID token from `boricartmarketplace@gmail.com` against Google JWKS |
| Draft-first create, edit, explicit publish, unpublish, archive, draft-only delete | Verified end-to-end incl. close/reopen persistence | Test live Admin UI → Worker → remote D1 round-trip |
| Bundle linked SKU validation & zero double-counting deduction | Verified with atomic oversell rollback (`409`) | Load/concurrency test on hosted Cloudflare D1 |
| Public slug stripping & `404` on draft/archived | Verified | Verify CDN/CORS behavior with real browser origin |
| Storefront `'View Details'` navigation (no listing cart button) | Verified in source & build | Manual mobile/desktop visual smoke test |
| Native QuickWipe & SP-6 checkout locks | Verified (`403 FEATURE_DISABLED`) | Keep locked until stock/reconciliation sign-off |

---

## 5. Remaining Go-Live Gates (Not Live Yet)

1. Apply `0002_catalog_and_bundles.sql` to isolated `boricart-staging-db` via Cloudflare CLI/dashboard.
2. Deploy staging Worker with `CATALOG_SOURCE=d1`, exact `ALLOWED_ORIGINS`, and `ENABLE_NATIVE_BUNDLES=false`, `ENABLE_NATIVE_BUNDLE_SP6=false`.
3. Verify real Firebase ID token login from Admin Dashboard against hosted Worker and create/edit/publish a test single + bundle product.
4. Confirm WordPress SP-6 + Sniper and existing QuickWipe production checkout remain untouched until explicit migration approval.

---

## 6. Additive Migration `0003_homepage_banners_and_categories.sql` (Dynamic Homepage)

Adds the reusable `homepage_banners` table and extends `categories` with optional theme, alt text, visibility, and audit columns while preserving all 12 prior tables and `0002` status constraints.

```bash
# Apply additive homepage migration to isolated staging D1 (idempotent)
npx wrangler d1 execute boricart-staging-db --remote \
  --file deploy/cloudflare-staging/migrations/0003_homepage_banners_and_categories.sql

# Verify all 13 tables exist (8 original + 4 catalog + homepage_banners)
npx wrangler d1 execute boricart-staging-db --remote \
  --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
```

| Endpoint | Method | Auth | Behavior |
| --- | --- | --- | --- |
| `/api/banners/public` | `GET` | Public | Published, enabled banners whose linked target is active; derives price & delivery live from `catalog_products` |
| `/api/public/homepage` | `GET` | Public | Combined payload: public banners + visible public categories with `publishedProductCount > 0` |
| `/api/admin/banners` | `GET/POST` | `overall_admin` | List all / create **draft only** (rejects direct publish, unsafe image/route URLs, low WCAG contrast, false-savings copy) |
| `/api/admin/banners/:id` | `PATCH/DELETE` | `overall_admin` | Edit banner / delete **draft only** (`409` otherwise) |
| `/api/admin/banners/:id/publish\|unpublish\|archive` | `POST` | `overall_admin` | Explicit lifecycle transitions (publish requires alt text, image & valid published target) |
| `/api/admin/banners/reorder` | `POST` | `overall_admin` | Persist sort order (`orderedIds`) |
| `/api/admin/categories/:id/publish\|unpublish\|archive` | `POST` | `overall_admin` | Explicit lifecycle transitions (blocks invalid/placeholder names) |
| `/api/admin/categories/reorder` | `POST` | `overall_admin` | Persist sort order (`orderedIds`) |
| `/api/admin/categories/:id` | `DELETE` | `overall_admin` | Delete unused category only (`409 CATEGORY_IN_USE` when referenced by products) |

---

## 7. Additive Migration `0004_banner_image_mode_and_media.sql` (Full-Image Banner Mode & Media Store)

Adds `staging_media_assets` plus `render_mode` (`'full_image'` primary default / `'composed'` secondary) and `mobile_image_url` columns on `homepage_banners`. Leaves all prior 13 tables untouched.

```bash
# Apply additive media & full-image banner migration to isolated staging D1
npx wrangler d1 execute boricart-staging-db --remote \
  --file deploy/cloudflare-staging/migrations/0004_banner_image_mode_and_media.sql

# Verify all 14 tables exist (8 original + 4 catalog + homepage_banners + staging_media_assets)
npx wrangler d1 execute boricart-staging-db --remote \
  --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
```

| Endpoint | Method | Auth | Behavior |
| --- | --- | --- | --- |
| `/api/media/:id` | `GET` | Public | Serves validated PNG/JPEG/WebP binary with `X-Content-Type-Options: nosniff` |
| `/api/admin/media` | `GET/POST` | `overall_admin` | List or upload image (≤750 KB, magic-byte + MIME verified, 120 assets / 45 MB staging bound; blocks SVG & spoofed files) |
| `/api/admin/media/:id` | `DELETE` | `overall_admin` | Deletes asset only if unreferenced (`409 MEDIA_IN_USE` if used by banners, categories, or products) |


