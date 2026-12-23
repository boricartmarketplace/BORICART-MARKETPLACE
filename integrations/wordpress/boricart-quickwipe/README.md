# Boricart QuickWipe CRM Bridge (WordPress Plugin — Staging Pilot)

Private staging WordPress plugin linking `shopatboricart.com.ng/shoe-wipes-pack/` to the Boricart CRM backend with consent-based abandoned-cart recovery.

> **Safety Default:** Ships locked in **private staging mode** (`BORICART_QUICKWIPE_MODE = 'staging'`, `BORICART_QUICKWIPE_ALLOW_LIVE = false`, `BORICART_QUICKWIPE_TESTING = true`). It **cannot** reach live `boricart.com.ng` / `shopatboricart.com.ng` endpoints, fire live pixels, send notifications, or trigger fulfillment.

## Files
- `boricart-quickwipe.php` — Main WordPress plugin (`[boricart_quickwipe_form]`, REST bridge routes, CSRF/honeypot/fill-time/rate limits, server-side HMAC-SHA256 signing, host allowlist, strict Lagos/Abuja/Port Harcourt POD rule).
- `assets/quickwipe-form.js` — Minimal vanilla JS (5/10/20-pack selector, POD/deposit hint, debounced explicit-consent abandoned capture, opt-out button, retry-safe `externalOrderId`, thank-you only on confirmed durable `201`/`duplicate: true`).
- `assets/quickwipe-form.css` — Minimal responsive styles.
- `config.sample.php` — Safe staging-only `wp-config.php` constants template (placeholders only, no real secrets).
- `fixtures/quickwipe-test-fixture.json` — Synthetic `TEST DO NOT FULFIL` integration scenarios.

## Staging Installation (Do NOT deploy to live yet)
1. Confirm PHP syntax in a PHP 8.0+ environment before activating:
   ```bash
   php -l integrations/wordpress/boricart-quickwipe/boricart-quickwipe.php
   php -l integrations/wordpress/boricart-quickwipe/config.sample.php
   ```
   *(PHP CLI is not installed in the AI Studio workspace.)*
2. Upload the `boricart-quickwipe/` folder to `/wp-content/plugins/` on a **private staging** WordPress site.
3. Add the constants from `config.sample.php` to staging `wp-config.php`, setting `BORICART_QUICKWIPE_WEBHOOK_SECRET` to match the staging Boricart server's `SHOPATBORICART_WEBHOOK_SECRET`.
4. Activate **Boricart QuickWipe CRM Bridge** in WordPress Plugins.
5. Check **Settings -> QuickWipe CRM Bridge** to confirm `STAGING`, `Live API Calls Allowed: NO`, and `Endpoint Guard Status: Approved target configured`.
6. Place `[boricart_quickwipe_form]` on a private draft staging page.

## Key Contracts
- **Exact QuickWipe pack offers:** `qw-5-packs` (5 packs, ₦22,000), `qw-10-packs` (10 packs, ₦32,000), `qw-20-packs` (20 packs, ₦42,000), free nationwide delivery, `NGN`.
- **Separate general marketplace product:** `boricart.com.ng` Shoe Wipes single-unit pricing is completely separate and untouched.
- **Full Pay on Delivery (POD):** **Lagos**, **FCT - Abuja**, and **Port Harcourt (Rivers)** ONLY. Other towns in Rivers (e.g. Bonny, Bori, Ahoada) and all other states require a deposit (`depositAmount: null` — amount unknown, never invented or auto-charged).
- **Signed headers:** `X-Boricart-Source: shopatboricart.com.ng`, `X-Boricart-Timestamp`, `X-Boricart-Nonce` (fresh 32-char hex per attempt), `X-Boricart-Signature: sha256=<hmac-sha256(secret, timestamp.nonce.rawBody)>`.
- **Env var consistency:** Boricart server reads `SHOPATBORICART_WEBHOOK_SECRET`. WordPress plugin reads `BORICART_QUICKWIPE_WEBHOOK_SECRET` (or `SHOPATBORICART_WEBHOOK_SECRET` env var).
