# Phase 2 Release Readiness — Boricart Development Workspace

> **Workspace-Only Changes:** Zero production deploys, zero rule deployments, zero GitHub pushes, zero live data migrations, zero new paid services, and zero changes to external WordPress, Sniper, or Meta accounts.

## 1. Summary of Phase 2 Deliverables & Audit Fixes Implemented

1. **Awaited Transactional Server-Only Order Storage (`server/orderStore.ts`)**
   - Eliminated `fireAndLogPersist()` and ALL per-process authority `Map`s (`ordersMap`, `orderNumberIndex`, `idempotencyIndex`, `externalOrderIndex`, `abandonedLeadsMap`, `abandonedDedupeIndex`, `nonceCache`, `auditEvents`).
   - Every write (order create/update/delete, source-scoped idempotency lock, external order lock, order-number index, abandoned-lead opt-in/opt-out/suppression, CRM assignment/remittance, Purchase tracking outbox, webhook nonce reservation, and audit log) is **awaited and durably committed inside a transaction before any HTTP success response**.
   - On storage failure, endpoints return non-success (`503 STORAGE_UNAVAILABLE`) with zero order record and **no `Lead` event**.
   - Production Firestore REST v1 backend (`ORDERS_STORAGE_BACKEND=firestore`) uses `beginTransaction`, `batchGet`, `commit` with `currentDocument: { exists: false }` / `updateTime`, `rollback`, paginated `listDocuments`, and deterministic SHA-256 hashed document IDs across:
     - `orders_server`
     - `orders_idempotency`
     - `orders_external`
     - `orders_number`
     - `webhook_nonces`
     - `abandoned_leads`
     - `abandoned_phone_index`
     - `tracking_outbox`
     - `audit_logs_server`
   - Invalid `ORDERS_STORAGE_BACKEND` values or missing production Firestore configuration **fail closed (`503 STORAGE_NOT_CONFIGURED`)** with zero plaintext JSON fallback and zero browser `localStorage` PII.
   - `InMemoryTransactionalBackend` is used strictly in dev/test runs and enforces serialized async transactions with `exists: false` / `updateTime` preconditions and fault-injection hooks for testing.

2. **Atomic Replay & Idempotency Protection (`server/signedIntake.ts`, `server/createApp.ts`)**
   - Eliminated the TOCTOU nonce check-then-record race: `verifySignedIntakeRequest` is now `async` and invokes a single atomic `reserveNonce(nonceKey, ttlMs, nowMs)` transaction.
   - Duplicate valid retries return `200` with `duplicate: true` and the winning `orderNumber` + `trackingLeadEventId` — **with zero `lookupToken` or customer PII**.
   - CRM assignment checks (`expectedVersion` and `expectedAssignedUid`) execute inside `updateTransactional` and abort cleanly with `409 VERSION_CONFLICT` / `ASSIGNMENT_CONFLICT`.

3. **Verified-Payment-Only `Purchase` Tracking & Durable Outbox (`src/services/pixelService.ts`, `server/orderStore.ts`, `server/createApp.ts`, `src/pages/admin/CrmDashboardTab.tsx`)**
   - Qualified COD submissions emit **`Lead` once** (`lead_<ORDER_NUMBER>`) only **after** awaited durable persistence.
   - `Purchase` (`purchase_<ORDER_NUMBER>`) is now restricted strictly to **`paymentStatus === 'paid'`** on both client (`isOrderEligibleForPurchaseEvent`) and server (`claimPurchaseEvent` / `mark-purchase-tracked`). **Delivery alone while unpaid is strictly rejected (`409 ORDER_UNPAID`).**
   - Added durable retryable outbox endpoints (`GET /api/tracking/outbox`, `POST /api/orders/:id/tracking/purchase/claim`, `/confirm`, `/fail`) with lease expiry and exponential backoff so legitimate paid events are never silently lost.
   - Added `isPixelDispatchSuppressed()` guard so dev, preview, localhost, and test environments never load external tracking scripts or fire live Meta/Google/TikTok/Pinterest pixel calls.

4. **Real Retention Deletion / Redaction & Scheduled Cleanup (`server/orderStore.ts`, `scripts/cleanup-expired.ts`, `POST /api/admin/maintenance/cleanup`)**
   - `purgeExpiredAbandonedLeads(nowMs, hardDeleteAfterDays)` **actually redacts** expired contact fields (`phone`, `whatsappNumber`, `customerName`, `customerFirstName: 'Redacted'`), deletes entries from `abandoned_phone_index`, and hard-deletes tombstones past the grace window (default 30 days).
   - `purgeExpiredNonces(nowMs)` deletes expired replay nonces from `webhook_nonces`.
   - Scheduled cleanup runner provided at `scripts/cleanup-expired.ts` (for Cloud Run Job / cron) and manual trigger exposed to `overall_admin` at `POST /api/admin/maintenance/cleanup` (with a button in `CrmDashboardTab.tsx`).

5. **Locked Firestore Rules & Blueprint (`firestore.rules`, `firebase-blueprint.json`)**
   - Local-only deny-all rules (`allow read, write: if false;`) now cover all 9 server-only collections: `orders_server`, `abandoned_leads`, `audit_logs_server`, `webhook_nonces`, `orders_idempotency`, `orders_external`, `orders_number`, `abandoned_phone_index`, and `tracking_outbox` (**not deployed**).

## 2. Missing Catalog Data, Backups & Honesty Disclosure

Earlier external deletions removed the original `src/data/initialCatalog.ts`, `src/data/upgradedCatalogCopy.ts`, and `src/data/verifiedReviews.ts` files, as well as `.backups/phase1-pre-hardening/*` and `orders_store.json`.
- **Preserved verbatim:** All 12 existing product records in `custom_products_cache.json` (prices, images, categories, and their 4 existing embedded reviews each) are preserved untouched via the compilation fallback in `src/data/initialCatalog.ts`.
- **Pass-through copy fallback:** `src/data/upgradedCatalogCopy.ts` returns existing product copy unmodified rather than rewriting or inventing copy.
- **Zero fake reviews:** `src/data/verifiedReviews.ts` exports `NATIONWIDE_VERIFIED_REVIEWS = []` (empty) and `CustomerReviewsSection` hides itself when no reviews exist. **No fabricated reviews were generated.**
- **Unrecoverable without user external backups:** Original pre-deletion versions of `src/data/initialCatalog.ts`, `src/data/upgradedCatalogCopy.ts`, `src/data/verifiedReviews.ts`, `.backups/phase1-pre-hardening/*`, and `orders_store.json` cannot be reconstructed from this workspace and are **not** treated as verified originals.

## 3. Non-Destructive Legacy Data Migration Plan (Do NOT Run Yet)

1. Export a read-only backup of existing Firestore collections (`orders`, `products`, `categories`, `settings`, `admins`) and any external `orders_store.json` backup into an encrypted archive.
2. Run a dry-run staging import into `orders_server` plus deterministic `orders_number` / `orders_idempotency` / `orders_external` index docs, preserving original `orderNumber`, `createdAt`, items, prices, and attribution.
3. Reconcile record counts and total revenue (`online` vs `offline`) before cutting over reads.
4. Keep legacy records read-only for at least 30 days after cutover for rollback safety.

## 4. Rollback Plan

- **Application Code:** Revert to the prior build tag/commit; do not delete `orders_server`, `tracking_outbox`, or `abandoned_leads`.
- **Firestore Rules:** Re-publish the prior reviewed ruleset snapshot from Firebase Console if a regression blocks legitimate access.
- **Signed Intake:** Clear `SHOPATBORICART_WEBHOOK_SECRET` (intake fails closed with `503` without affecting `boricart.com.ng`).
- **Scheduled Cleanup:** Pause the Cloud Run Job / cron trigger if needed while preserving existing purged tombstones.

## 5. Production Rollout Prerequisites & Explicit Verification Gaps

- **No Firestore Emulator Available in This Workspace:** Real Google Cloud Firestore REST v1 transaction execution (`beginTransaction` / `batchGet` / `commit` / `rollback`, `currentDocument` preconditions, and multi-instance contention) was **NOT** verified against a live Firestore database or Firestore Emulator. All transaction, concurrency, and fault-injection tests ran against `InMemoryTransactionalBackend`.
- Before go-live:
  1. Test against a real staging Firestore database or Firestore Emulator with `ORDERS_STORAGE_BACKEND=firestore`.
  2. Configure production GCP IAM / ADC permissions for Firestore project `gen-lang-client-0630508096`, database `ai-studio-boricart-dbbcf3bb-8078-4f1c-8219-8c11f57f99de`.
  3. Generate and store a 32+ byte random `SHOPATBORICART_WEBHOOK_SECRET` strictly in server secrets (never `VITE_`).
  4. Schedule `npx tsx scripts/cleanup-expired.ts` (or authenticated cron call to `POST /api/admin/maintenance/cleanup`) for real automated retention purging.
  5. Verify live Meta/Google/TikTok Events Manager deduplication in a staging pixel (dev/test pixel dispatch is suppressed here).
  6. Review and deploy `firestore.rules` explicitly via approved release pipeline after staging rules-simulator checks.
