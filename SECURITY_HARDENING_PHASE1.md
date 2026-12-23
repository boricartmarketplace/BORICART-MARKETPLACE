# Boricart Phase 1 Security Hardening

Status: **Implemented in development workspace only.**
Not deployed, not published, no live Firestore data migrated, no external services touched.

## Summary of Changes

1. **Reversible Checkpoint & Repo Hygiene**
   - Pre-hardening backups saved to `.backups/phase1-pre-hardening/` (gitignored).
   - Updated `.gitignore` to ignore `.backups/`, `data/`, `orders_store.json`, `orders_store.json.tmp`, `*.tmp`, `*.sqlite*`, and `*.db`.
   - Updated `.env.example` with non-secret placeholders (`ORDERS_DATA_DIR`, `ALLOWED_ORIGINS`, `FIREBASE_PROJECT_ID`).

2. **Real Firebase Auth & Server-Verified Roles**
   - `server/auth.ts`: Verifies Firebase Auth ID tokens cryptographically (RS256 against Google public x509 signing certificates for `securetoken@system.gserviceaccount.com`—no IAM service account required) and resolves roles from Firestore `/admins/{uid}` using the caller's own Bearer token (bootstrapped root owner `boricartmarketplace@gmail.com` requires `email_verified === true`).
   - `src/context/AuthContext.tsx`: Removed demo/instant login, public admin registration, and all legacy localStorage session/credential/order keys (`boricart_admin_session`, `boricart_admin_role`, `boricart_admin_base_role`, `boricart_staff_credentials`, `boricart_customer_orders`, `boricart_staff_members`). Purges those keys automatically on mount. Role switching in the UI is preview-only for verified `overall_admin`.
   - `src/pages/admin/AdminLogin.tsx`: Removed instant/demo access buttons, hardcoded password auto-fill, and public admin registration tab.
   - `src/pages/admin/StaffFormModal.tsx`: Removed plaintext password field; added optional Firebase User UID field.

3. **Hardened Firestore Rules & Schema Blueprint (Local Files Only — Not Deployed)**
   - `firestore.rules`: Default-deny catch-all; requires verified email + active `/admins/{uid}` for privileged operations.
     - `products`: Public read of published items only; `store_keeper` create-only; `overall_admin` update/delete.
     - `products_private`: Staff-only (cost, sourcing, ad spend, offline stats).
     - `categories`: Public read; `store_keeper` create-only; `overall_admin` update/delete.
     - `orders`: Zero public read/list/create/update/delete; staff-scoped read; offline-only direct create; dispatcher updates restricted to `status`, `paymentStatus`, `notes`, `updatedAt`; `overall_admin` delete.
     - `settings`: Public `get` only on `general`; admin-only `list`/write.
     - `settings_private`: Admin-only.
     - `admins` / `staff`: Zero public access; admin-only write.
     - `audit_logs`: Append-only.
     - `visits`: Strict public create-only; admin-only read.
   - `firebase-blueprint.json`: Updated schema blueprint to match hardened collections and roles (`overall_admin`, `store_keeper`, `order_dispatcher`).

4. **Hardened Backend API & Durable Private Order Store**
   - `server/securityHeaders.ts`: Security headers (iframe-safe, API `Cache-Control: no-store, private`) and strict same-origin / allowlisted CORS (`ALLOWED_ORIGINS`, `APP_URL`, `boricart.com.ng`).
   - `server/pricing.ts`: Server-side catalog sanitization (`sanitizePublicProduct`), public checkout pricing/delivery (`pricePublicOrder`, enforcing `> ₦15,000` free delivery, `deliveryDiscountPercent`, `deliveryFeeOverride`, `stateDeliveryFees`, and `packageOffers`), and offline POS calculation (`priceOfflinePosOrder`).
   - `server/orderStore.ts`: Atomic temp-write + rename storage under `ORDERS_DATA_DIR` (default `data/private/orders.json`, mode `0700`/`0600`), non-destructive legacy read of `orders_store.json`, append-only `audit.log`, SHA-256 `lookupTokenHash` with constant-time comparison, idempotency index, and per-IP/phone rate limiting.
   - `server/createApp.ts` & `server.ts`:
     - `GET /api/auth/me`: Verified staff identity and role.
     - `GET /api/catalog/public`: Published catalog sanitized of private fields.
     - `POST /api/orders/public`: Public checkout with validation, rate limiting, idempotency, server-side pricing/delivery, forced `status: 'pending'`, `paymentStatus: 'unpaid'`, `channel: 'online'`, sanitized response (no PII/cost/profit/hash), and one-time `lookupToken`.
     - `GET /api/orders/lookup`: Requires `orderNumber` + unguessable `token`; rate limited; returns minimal non-PII summary.
     - `GET /api/orders`: Staff-only; `filterOrderForRole` redacts cost/profit for `order_dispatcher` and limits `store_keeper` to `channel === 'offline'` (redacting other cashiers' walk-in PII).
     - `POST /api/orders`: `overall_admin` or `store_keeper` offline POS only; server computes COGS/ad spend/net profit and stamps `cashierUid`/`cashierEmail` from token.
     - `PATCH /api/orders/:id`: `overall_admin` or `order_dispatcher` (dispatcher cannot revert to `pending` or alter amounts/items).
     - `DELETE /api/orders/:id`: `overall_admin` only.
     - `POST /api/upload-media`: `overall_admin` or `store_keeper`; magic-byte validation, path confinement, rate limiting.
     - `POST /api/sync-product-meta`: `overall_admin` or `store_keeper`; `store_keeper` blocked (`403`) from overwriting existing product metadata; strips private fields.
     - `POST /api/gemini/generate-sales-page`: `overall_admin` or `store_keeper`; rate limited.
   - `api/sync-product-meta.ts` & `api/gemini/generate-sales-page.ts`: Matching server-side Firebase Bearer token and role checks for serverless deployments.

5. **Client Checkout, Tracking & Admin Integration**
   - `src/firebase/services.ts`: Added `createPublicOrder`, `lookupPublicOrder`, `createOfflineOrder`, `authFetch`, `stripPrivateProductFields`, and `generateClientRequestId`. Removed browser `localStorage` order/staff persistence and unauthenticated fallbacks.
   - `src/services/pixelService.ts`: Added `shouldTrackPurchaseOnce` guard so duplicate submissions/retries never double-fire purchase events.
   - `src/pages/CheckoutPage.tsx` & `src/pages/ProductDetailPage.tsx`: Both route public orders through `createPublicOrder` with stable idempotency keys, pass `{ isDuplicate }` to `trackPurchase`, and forward `lookupToken` to confirmation.
   - `src/pages/OrderConfirmationPage.tsx`: Displays sanitized confirmation and adds an Order Status Lookup form requiring `orderNumber` + tracking token.
   - `src/pages/admin/OfflinePosModal.tsx` & `src/pages/admin/OfflineSalesTab.tsx`: Both route manual/counter offline sales through `createOfflineOrder` with idempotency keys and server-side profit calculation.
   - `src/App.tsx` & `src/pages/admin/AdminDashboard.tsx`: Gate order fetching and page visits on verified admin sessions.
   - `src/services/aiSalesPageService.ts`: Sends Firebase Bearer ID token.

## Reversible Rollback Plan

Original pre-hardening copies of all modified files are saved in `.backups/phase1-pre-hardening/`.
To roll back locally:
1. Copy the desired file(s) from `.backups/phase1-pre-hardening/<relative-path>` back to `<relative-path>`.
2. Remove newly added server files only if reverting completely (`server/auth.ts`, `server/createApp.ts`, `server/orderStore.ts`, `server/pricing.ts`, `server/securityHeaders.ts`).
3. Leave `orders_store.json` and `custom_products_cache.json` untouched—neither file was modified during Phase 1.

## Non-Destructive Migration Plan (Not Executed)

When ready for production cutover, perform these steps in order with a full Firestore backup exported first:
1. **Export existing Firestore collections** (`products`, `categories`, `settings`, `orders`, `admins`, `staff`) to a private backup bucket.
2. **Split private product fields** into `products_private/{productId}`:
   - Move `costPrice`, `sourcingType`, `importedCostPrice`, `localCostPrice`, `adSpend`, `offlinePrice`, `offlineSoldCount` to `products_private/{productId}`.
   - Verify storefront renders correctly without those fields on `products/{productId}`.
3. **Split private settings** into `settings_private/{docId}`:
   - Keep only non-secret storefront display fields in `settings/general`.
   - Move any secret/internal settings or webhook keys into `settings_private`.
4. **Provision real Firebase Auth staff accounts & `/admins/{uid}` docs**:
   - Ensure `boricartmarketplace@gmail.com` is created/verified in Firebase Auth.
   - For each staff member (`store_keeper`, `order_dispatcher`, additional `overall_admin`), create/invite their Firebase Auth account and write `/admins/{firebaseAuthUid}` with `{ name, email, role, status: 'active' }`.
   - Retire legacy email-keyed docs only after verifying every staff member can sign in and access their allowed tabs.
5. **Migrate legacy order records (if any)**:
   - Copy any non-empty `orders_store.json` to `${ORDERS_DATA_DIR}/orders.json` (mode `0600`) after verifying backups. Do not delete the legacy file until verified.
   - Note: `orders_store.json` in this workspace is currently `[]` (2 bytes).

## Firestore Security Rules Deployment Plan (Not Executed)

Do **not** deploy `firestore.rules` until steps 1–4 above are complete:
1. Run the hardened `firestore.rules` against the **Firebase Emulator Suite** with anonymous, unverified, `store_keeper`, `order_dispatcher`, and `overall_admin` test contexts.
2. Confirm `boricartmarketplace@gmail.com` signs in cleanly and reads/writes all admin tabs.
3. Confirm one `store_keeper` and one `order_dispatcher` account pass both allowed and denied actions.
4. Deploy rules via `firebase deploy --only firestore:rules` (or AI Studio deploy tool) during a low-traffic window, keeping the previous rules file ready for immediate rollback.

## Production Rollout Prerequisites

- **Firebase Auth Providers**: Enable Email/Password in Firebase Console if staff will sign in with passwords (Google Sign-In works once authorized domains include your live domain(s)).
- **Authorized Domains**: Add both production storefront domains to Firebase Auth → Settings → Authorized domains.
- **Environment Variables**: Set `ALLOWED_ORIGINS` (comma-separated live origins), `FIREBASE_PROJECT_ID`, and `ORDERS_DATA_DIR` on the production host.
- **Durable Storage**: Mount a persistent volume for `ORDERS_DATA_DIR` (ephemeral container disks lose local JSON files on restart), **or** plan Phase 2 migration to a persistent server-side database / IAM-backed Firebase Admin SDK on an owned GCP project.
- **External Integrations (Phase 2)**: WordPress/Sniper/Meta webhook ingestion, server-side CAPI events, and automated monitoring are deferred to Phase 2.
