# QuickWipe CRM Pilot — Staged Rollout Checklist & Form Integration Guide

> **Status:** Development workspace verification ONLY. Nothing has been deployed, published, pushed to GitHub, or connected to live Firestore, live Meta/TikTok/Google pixels, WordPress, Sniper, or real customer data.
> **Hard Scope Preserved:** Active **SP6** untouched. Wholesale catalog (`custom_products_cache.json`) untouched (QuickWipe is NOT yet in the wholesale cache). Zero fabricated reviews.

---

## 1. Confirmed QuickWipe Offers & Rules (Pilot Contract)

| Package ID | Offer Title | Packs | Price (`NGN`) | Delivery |
| :--- | :--- | ---: | ---: | :--- |
| `qw-5-packs` | QuickWipe 5 Packs | 5 | ₦22,000 | Free nationwide |
| `qw-10-packs` | QuickWipe 10 Packs | 10 | ₦32,000 | Free nationwide |
| `qw-20-packs` | QuickWipe 20 Packs | 20 | ₦42,000 | Free nationwide |

- **Full Pay on Delivery (`cod_full`):** **Lagos**, **FCT - Abuja**, and **Port Harcourt (Rivers) ONLY**. Towns elsewhere in Rivers State (e.g., Bonny, Bori, Ahoada, Omoku) are **not** eligible for full POD.
- **Deposit Required (`deposit_required`):** All other locations (including non-Port-Harcourt Rivers towns and all other Nigerian states). **Deposit amount is unknown (`null`)** — must NEVER be invented, auto-charged, or counted as full paid revenue. Staff records deposit status/reference separately while keeping `paymentStatus: "unpaid"` and `recognizedRevenue: 0` until full payment is verified.
- **Inventory Unit Contract:** Explicit `stockUnit: "pack"` and `packsPerOffer` mapping in `inventory_packs/{productId}`. Missing or ambiguous unit vs bundle schemas fail closed (`400 AMBIGUOUS_INVENTORY_SCHEMA`).
- **Separate General Marketplace Pricing & Delivery Threshold:** General marketplace (`boricart.com.ng`) Shoe Wipes single-unit pricing remains completely separate from QuickWipe bundle tiers (`5/10/20 packs`). Approved bundles always include free nationwide delivery; Single Offer orders qualify for free delivery at **₦25,000 or above** (below ₦25,000, a **flat ₦5,000** nationwide delivery fee applies across all 36 states & FCT Abuja and is displayed in cart/drawer before checkout).

---

## 2. Actual Server Endpoints

| Method & Path | Auth | Purpose |
| :--- | :--- | :--- |
| `POST /api/integrations/shopatboricart/orders` | HMAC-SHA256 + timestamp + durable nonce | Signed server-to-server QuickWipe order intake (`shopatboricart.com.ng`) |
| `GET /api/orders/lookup?orderNumber=...&token=...` | Unguessable lookup token | Minimal non-PII status lookup (omits phone/address) |
| `GET /api/orders` | Staff token (`overall_admin`, `order_dispatcher`, `store_keeper`) | List orders (`store_keeper` sees offline POS only) |
| `PATCH /api/orders/:id/crm` | Staff token (`overall_admin`, `order_dispatcher`) | Assign agent, record deposit component, log failed/rescheduled delivery attempt + trip cost, mark paid, release packs on cancel |
| `GET /api/crm/summary` | Staff token (`overall_admin`, `order_dispatcher`) | Exact `paidRevenue`, `unpaidPipelineAmount`, `totalDeliveryTripCost`, `failedDeliveryTripCostTotal`, deposit counts, remittances, outbox & abandoned counts |
| `GET /api/inventory/packs/:productId` | Staff token | Read-only explicit pack stock check |
| `POST /api/orders/:id/tracking/purchase/claim` | Staff token (`overall_admin`, `order_dispatcher`) | Claim durable `Purchase` outbox event (requires `paymentStatus === "paid"`) |
| `POST /api/orders/:id/tracking/purchase/confirm` | Staff token (`overall_admin`, `order_dispatcher`) | Confirm sent once (prevents duplicate dispatch) |
| `POST /api/orders/:id/tracking/purchase/fail` | Staff token (`overall_admin`, `order_dispatcher`) | Record retryable failure with backoff |
| `POST /api/abandoned-leads` | Public (explicit `consentGiven: true` required) | Consent-based unfinished checkout capture |
| `POST /api/abandoned-leads/opt-out` | Unguessable `optOutToken` | Immediate opt-out & PII redaction |
| `GET /api/abandoned-leads` | Staff token (`overall_admin`, `order_dispatcher`) | Review consented abandoned leads |
| `PATCH /api/abandoned-leads/:id` | Staff token (`overall_admin`, `order_dispatcher`) | Manual staff follow-up status update |
| `POST /api/admin/maintenance/cleanup` | `overall_admin` | Purge/redact expired abandoned leads & expired replay nonces |
| `GET /api/dev/quickwipe-pilot/status` | **DEV ONLY** | Unmounted (`404`) when `NODE_ENV=production` |
| `POST /api/dev/quickwipe-pilot/run` | **DEV ONLY** | Unmounted (`404`) when `NODE_ENV=production` |

---

## 3. Environment Variable Names Required (Names Only — No Values)

- `NODE_ENV` (`production` on staging/prod so DEV pilot diagnostics are unmounted)
- `ORDERS_STORAGE_BACKEND` (`firestore` — fails closed if missing/invalid in production)
- `FIREBASE_PROJECT_ID`
- `FIREBASE_DATABASE_ID`
- `SHOPATBORICART_WEBHOOK_SECRET` (shared HMAC signing secret stored server-side only; never in browser JS)
- `ABANDONED_LEAD_RETENTION_DAYS` (default `7`, capped `1..30`)
- `DISABLE_DEV_PILOT_DIAGNOSTICS` (`true` on staging/prod as defense-in-depth)
- `FIRESTORE_ACCESS_TOKEN` (optional override; on Cloud Run uses runtime metadata service account token)

---

## 4. Embeddable QuickWipe Form Design (No Live Pages Modified)

1. **Installable WordPress Plugin (`integrations/wordpress/boricart-quickwipe/`):**
   - Shortcode: `[boricart_quickwipe_form]`
   - Locked in **private staging mode by default** (`BORICART_QUICKWIPE_MODE = 'staging'`, `BORICART_QUICKWIPE_ALLOW_LIVE = false`, `BORICART_QUICKWIPE_TESTING = true`) — cannot reach live `boricart.com.ng` or `shopatboricart.com.ng` APIs.
   - Collects: Full Name, Phone, optional WhatsApp, State (36 states + `FCT - Abuja`), City/LGA, Street Address, Selected Offer (`5 packs ₦22,000` / `10 packs ₦32,000` / `20 packs ₦42,000`).
   - Shows dynamic payment-term hint (does NOT invent a deposit amount):
     - `Lagos`, `FCT - Abuja`, or `Rivers` with city matching **Port Harcourt**: *"Full Pay on Delivery. Free delivery."*
     - All other locations (including non-Port-Harcourt Rivers towns): *"Commitment deposit required before dispatch (amount confirmed by our team; nothing charged here). Free delivery."*
   - Separate unchecked optional consent checkbox for unfinished checkout recovery (debounced capture to `POST /wp-json/boricart-qw/v1/abandoned` -> `POST /api/abandoned-leads`, with opt-out button -> `POST /wp-json/boricart-qw/v1/opt-out`).
   - Server-side REST bridge uses `wp_verify_nonce`, honeypot, minimum fill-time, rate limits, and fixed approved endpoint allowlist.
2. **WordPress Server Bridge (Signs Server-to-Server):**
   - Reads secret strictly from `BORICART_QUICKWIPE_WEBHOOK_SECRET` (constant) or `SHOPATBORICART_WEBHOOK_SECRET` (env var) — never stored in `wp_options`, HTML, or JS.
   - Computes `sha256=` + `HMAC-SHA256(secret, timestamp + "." + nonce + "." + rawBody)` hex digest.
   - Sends headers: `X-Boricart-Source: shopatboricart.com.ng`, `X-Boricart-Timestamp`, `X-Boricart-Nonce` (fresh 32-char CSPRNG hex per attempt), `X-Boricart-Signature`, `Idempotency-Key: ext:<externalOrderId>`.
   - Retries preserve the same `externalOrderId` with a fresh nonce/timestamp/signature.
   - Shows thank-you **only** on confirmed durable `201` or `200 duplicate: true` response; live pixels and notifications stay disabled in testing/staging mode.

### Signed Request Example

```json
{
  "externalOrderId": "WP-QW-2026-000101",
  "customerName": "TEST DO NOT FULFIL - Sample Buyer",
  "phone": "08000000001",
  "state": "Lagos",
  "city": "Ikeja",
  "deliveryAddress": "1 Sample Street, Ikeja",
  "currency": "NGN",
  "subtotal": 32000,
  "deliveryFee": 0,
  "totalAmount": 32000,
  "items": [
    {
      "externalOfferKey": "quickwipe-premium-packs",
      "packageId": "qw-10-packs",
      "quantity": 1,
      "price": 32000
    }
  ],
  "utmSource": "facebook",
  "utmCampaign": "quickwipe_pilot"
}
```

### Expected Success Response (`201 Created`)

```json
{
  "success": true,
  "duplicate": false,
  "leadEligible": true,
  "lookupToken": "<opaque-random-token-returned-once>",
  "order": {
    "id": "order-...",
    "orderNumber": "SBA-...",
    "customerFirstName": "TEST",
    "state": "Lagos",
    "city": "Ikeja",
    "subtotal": 32000,
    "deliveryFee": 0,
    "deliveryMode": "free_delivery",
    "totalAmount": 32000,
    "currency": "NGN",
    "paymentMethod": "cash_on_delivery",
    "paymentStatus": "unpaid",
    "paymentTerm": "cod_full",
    "depositRequired": false,
    "depositStatus": "not_required",
    "depositAmount": null,
    "status": "pending",
    "sourceDomain": "shopatboricart.com.ng",
    "offerType": "premium_bundle",
    "trackingLeadEventId": "lead_SBA-..."
  }
}
```

---

## 5. Honest Status: Abandoned Forms, CRM & Emulator Limitations

- **Abandoned Forms (`POST/GET/PATCH /api/abandoned-leads` + `/opt-out`):** **Working in isolated server tests** — explicit consent gate (`400` when `consentGiven !== true`), deduplication, opt-out PII redaction, and atomic `suppressed_converted` transition on QuickWipe order creation are implemented and verified. **Not yet installed** on live WordPress, and scheduled retention cron (`POST /api/admin/maintenance/cleanup` / `scripts/cleanup-expired.ts`) is **not yet scheduled** in production.
- **CRM Summary & Workflow (`/api/orders/:id/crm`, `/api/crm/summary`):** **Working in isolated server tests** — exact `paidRevenue` vs `unpaidPipelineAmount`, separate deposit status (amount unknown / `null`), failed COD delivery reschedule on the **same order** retaining **both** delivery trip costs, separate agent remittance balances, pack reservation/release/deduction, and paid-only Purchase outbox deduplication all pass.
- **PHP Lint Limitation:** `php` CLI is **not installed** in this workspace, so run `php -l integrations/wordpress/boricart-quickwipe/boricart-quickwipe.php integrations/wordpress/boricart-quickwipe/config.sample.php` on a PHP 8.0+ host before activating in staging WordPress.
- **Firestore Emulator Limitation (NOT Run Here):** Java is **not installed** in this workspace, so the Firestore emulator could not run. Tests executed against the real Express app (`createBoricartApp`) backed by `InMemoryTransactionalBackend`. On an external machine with Java 11+ and Firebase CLI, run an **isolated localhost-only demo emulator** (cannot touch live Firebase):
  ```bash
  FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx firebase emulators:start --only firestore --project demo-boricart-pilot
  ```
  Verify `FIRESTORE_EMULATOR_HOST` starts strictly with `127.0.0.1:` or `localhost:` and project ID starts with `demo-` before running any staging rules/transaction test against it.
- **Not Yet in Production Catalog:** QuickWipe is intentionally isolated in `server/quickwipePilot.ts` and **not** registered in `custom_products_cache.json` or live `DEFAULT_SOURCE_MAPPINGS`.

---

## 6. Staged Validation & Rollback Plan

1. **Staging Setup (No Live Traffic):**
   - Deploy hardened `firestore.rules` (including deny-all `inventory_packs` and `inventory_reservations`) to a **staging** Firebase project.
   - Register the QuickWipe mapping in staging server config and seed `inventory_packs/pilot-quickwipe` with real verified pack count (`stockUnit: "pack"`).
   - Set `ORDERS_STORAGE_BACKEND=firestore`, `DISABLE_DEV_PILOT_DIAGNOSTICS=true`, and staging `SHOPATBORICART_WEBHOOK_SECRET` (matching WordPress `BORICART_QUICKWIPE_WEBHOOK_SECRET`).
2. **Staging Smoke Validation:**
   - Send signed test orders for Lagos/Abuja/Port Harcourt (full POD) and a non-Port-Harcourt location such as Bonny (Rivers) or Kano (`deposit_required`, `depositAmount: null`).
   - Verify Firestore documents committed, duplicate retry returns `200 duplicate: true` without double inventory decrement, invalid signature returns `401`, replay returns `409`, and `GET /api/dev/quickwipe-pilot/status` returns `404`.
   - Verify failed delivery + reschedule retains both trip costs with `paidRevenue: 0` until marked `paid`.
   - Confirm scheduled retention cleanup job runs daily against staging.
3. **Rollback Steps:**
   - Remove `quickwipe-premium-packs` from active `sourceMappings` (fail-closed rejection stops new intake immediately without affecting existing orders or SP6).
   - Deactivate the **Boricart QuickWipe CRM Bridge** plugin on staging WordPress so pages revert cleanly.
   - Revert server container revision to the prior known-good tag while preserving all Firestore collections (additive schema — no destructive migrations).
