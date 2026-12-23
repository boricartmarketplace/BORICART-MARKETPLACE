# WordPress Integration Guide — `shopatboricart.com.ng` Signed Order Intake

> **Status: Example Integration Guide Only (NOT Deployed).**
> Do **not** activate this snippet on live WordPress forms until Phase 2 production prerequisites (`ORDERS_STORAGE_BACKEND=firestore`, IAM/ADC access, and `SHOPATBORICART_WEBHOOK_SECRET`) are verified in staging.

This guide connects `shopatboricart.com.ng` premium bundle forms to the Boricart backend using a signed server-to-server webhook. Secrets stay strictly on the server—never place webhook secrets inside browser JavaScript, HTML forms, or `VITE_` environment variables.

## 1. Endpoint & Authentication Headers

- **Method & URL:** `POST https://<BORICART_API_HOST>/api/integrations/shopatboricart/orders`
- **Content-Type:** `application/json`
- **Required Headers:**
  - `X-Boricart-Source`: `shopatboricart.com.ng`
  - `X-Boricart-Timestamp`: Unix epoch seconds (10 digits). Requests outside `±300s` (5 minutes) are rejected with `401`.
  - `X-Boricart-Nonce`: Unique random string (`16–128` chars, `[A-Za-z0-9_-]`). Reused nonces are rejected with `409`.
  - `X-Boricart-Signature`: `sha256=<hex_hmac_sha256>` computed over `${timestamp}.${nonce}.${rawBody}` using `SHOPATBORICART_WEBHOOK_SECRET`.
  - `Idempotency-Key` *(recommended)*: Stable per-order key such as `wp-order-<FORM_ENTRY_ID>`. Retries with a fresh nonce and the same `externalOrderId` or `Idempotency-Key` return `200 { duplicate: true }` without creating duplicate orders.

## 2. Explicit Source & Product Mapping

`shopatboricart.com.ng` orders are strictly separated from public `boricart.com.ng` marketplace single/bundle offers. Only keys registered in `server/productMapping.ts` (or injected via `sourceMappings`) are accepted:

| External Offer Key (`externalOfferKey`) | Target Product ID | Offer Type | Notes |
| --- | --- | --- | --- |
| `mold-remover-gel-premium-bundle` | `bori-mold-remover-gel` | `premium_bundle` | Requires a valid server-configured `packageId` |
| `spin-scrubber-pro-premium-bundle` | `bori-spin-scrubber` | `premium_bundle` | Optional `packageId` |

Prices, delivery fees, discounts, payment status (`unpaid`), order status (`pending`), and profit margins are **always computed on the Boricart server**. Client-supplied prices/totals/status/roles are ignored.

## 3. WordPress `wp-config.php` Placeholders

Define these constants outside theme files and source control:

```php
define('BORICART_INTAKE_URL', 'https://<BORICART_API_HOST>/api/integrations/shopatboricart/orders');
define('BORICART_WEBHOOK_SECRET', '<GENERATE_32_PLUS_BYTE_RANDOM_SECRET>');
```

## 4. Example PHP Server-Side Sender Snippet (Placeholder)

Use inside a private mu-plugin (e.g. `wp-content/mu-plugins/boricart-intake.php`) **after** your form plugin validates and stores the local submission:

```php
<?php
// Example only — do NOT hardcode real secrets or run against live customer forms before staging tests.

function boricart_send_signed_order(array $order_payload) {
    if (!defined('BORICART_INTAKE_URL') || !defined('BORICART_WEBHOOK_SECRET')) {
        return new WP_Error('boricart_config_missing', 'Boricart intake config is missing.');
    }

    $raw_body  = wp_json_encode($order_payload, JSON_UNESCAPED_SLASHES);
    $timestamp = (string) time();
    $nonce     = bin2hex(random_bytes(16)); // 32 hex chars (URL-safe)
    $sig_input = $timestamp . '.' . $nonce . '.' . $raw_body;
    $signature = 'sha256=' . hash_hmac('sha256', $sig_input, BORICART_WEBHOOK_SECRET);

    $idempotency_key = isset($order_payload['externalOrderId'])
        ? 'wp-' . preg_replace('/[^A-Za-z0-9._:-]/', '-', $order_payload['externalOrderId'])
        : 'wp-' . $nonce;

    $response = wp_remote_post(BORICART_INTAKE_URL, [
        'timeout' => 15,
        'headers' => [
            'Content-Type'         => 'application/json',
            'X-Boricart-Source'    => 'shopatboricart.com.ng',
            'X-Boricart-Timestamp' => $timestamp,
            'X-Boricart-Nonce'     => $nonce,
            'X-Boricart-Signature' => $signature,
            'Idempotency-Key'      => $idempotency_key,
        ],
        'body' => $raw_body,
    ]);

    if (is_wp_error($response)) {
        return $response;
    }

    $status_code = wp_remote_retrieve_response_code($response);
    $body        = json_decode(wp_remote_retrieve_body($response), true);

    if ($status_code < 200 || $status_code >= 300) {
        return new WP_Error('boricart_intake_failed', $body['error'] ?? 'Intake rejected.', [
            'status' => $status_code,
        ]);
    }

    return $body;
}

// Example payload structure (synthetic fake test data only)
$example_payload = [
    'externalOrderId' => 'SB-TEST-10001',
    'customerName'    => 'Test Buyer',
    'phone'           => '08000000001',
    'whatsappNumber'  => '08000000001',
    'state'           => 'FCT - Abuja',
    'city'            => 'Wuse 2',
    'deliveryAddress' => 'Plot 1 Test Crescent, Sample Plaza',
    'items'           => [
        [
            'externalOfferKey' => 'mold-remover-gel-premium-bundle',
            'packageId'        => 'offer-2',
            'quantity'         => 1,
        ],
    ],
    'utmSource'   => 'facebook',
    'utmMedium'   => 'paid_social',
    'utmCampaign' => 'premium_bundle_test',
    'notes'       => 'Preferred afternoon delivery',
];
```

## 5. Tracking & Retry Rules

1. **Retries:** Retry `5xx` or network timeouts with exponential backoff using a **brand-new `X-Boricart-Nonce`**, fresh `X-Boricart-Timestamp`, recomputed signature, and the **exact same `externalOrderId`**.
2. **Error Codes:**
   - `201`: Created (first persistence). Response includes `order.trackingLeadEventId` (`lead_<ORDER_NUMBER>`).
   - `200 { duplicate: true }`: Already recorded safely (do **not** fire a second ad event).
   - `400`: Invalid payload, Nigerian state, or unmapped/cross-source `externalOfferKey`.
   - `401`: Invalid/missing HMAC signature, malformed headers, or stale timestamp.
   - `403`: Wrong `X-Boricart-Source` header.
   - `409`: Replayed nonce.
   - `503`: Server missing `SHOPATBORICART_WEBHOOK_SECRET` or production storage (`ORDERS_STORAGE_BACKEND=firestore`).
3. **Ad Tracking Boundary:** On successful COD form submission, record **`Lead` once** using `lead_<ORDER_NUMBER>`—**never `Purchase`**. `Purchase` may only be recorded once after the order is actually paid or delivered, using `purchase_<ORDER_NUMBER>`.

## 6. Pre-Cutover Checklist

- [ ] Confirm NTP clock sync on WordPress hosting (skew `< 60s`).
- [ ] Store `SHOPATBORICART_WEBHOOK_SECRET` in host secrets/environment only.
- [ ] Verify every live `shopatboricart.com.ng` bundle SKU is registered in `server/productMapping.ts`.
- [ ] Run end-to-end staging test with synthetic contacts before enabling live form hooks.
- [ ] Rotate the shared secret immediately if ever pasted in chat, logs, or version control.
