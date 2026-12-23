import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createNodeSqliteD1Adapter } from '../deploy/cloudflare-staging/d1-sqlite-adapter';
import {
  handleWorkerRequest,
  type WorkerCatalogItem,
  type WorkerEnv,
} from '../deploy/cloudflare-staging/worker';
import { NIGERIAN_STATES } from '../src/constants/deliveryConstants';

const PROJECT_ID = 'gen-lang-client-0630508096';

function toBase64Url(input: ArrayBuffer | Uint8Array | string): string {
  const bytes =
    typeof input === 'string'
      ? new TextEncoder().encode(input)
      : input instanceof Uint8Array
      ? input
      : new Uint8Array(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function generateTestKeyPair() {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  );
  const publicJwk = (await crypto.subtle.exportKey('jwk', keyPair.publicKey)) as JsonWebKey & {
    kid?: string;
    alg?: string;
    use?: string;
  };
  publicJwk.kid = 'test-key-1';
  publicJwk.alg = 'RS256';
  publicJwk.use = 'sig';
  return { privateKey: keyPair.privateKey, jwks: { keys: [publicJwk] } };
}

async function signJwt(
  privateKey: CryptoKey,
  claims: Record<string, unknown>,
  kid = 'test-key-1'
): Promise<string> {
  const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const payload = toBase64Url(JSON.stringify(claims));
  const data = new TextEncoder().encode(`${header}.${payload}`);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, data);
  return `${header}.${payload}.${toBase64Url(sig)}`;
}

async function callWorker(
  env: WorkerEnv,
  method: string,
  urlPath: string,
  opts?: { body?: unknown; headers?: Record<string, string> }
) {
  const headers: Record<string, string> = { ...(opts?.headers || {}) };
  let body: string | undefined;
  if (opts?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const req = new Request(`https://staging.boricart.workers.dev${urlPath}`, {
    method,
    headers,
    body,
  });
  const res = await handleWorkerRequest(req, env);
  const json = (await res.json()) as Record<string, any>;
  return { status: res.status, headers: res.headers, json };
}

const TEST_CATALOG: WorkerCatalogItem[] = [
  {
    id: 'syn-single-24999',
    slug: 'syn-single-24999',
    name: 'Synthetic Item 24999',
    regularPrice: 24999,
    status: 'published',
    productType: 'physical',
    isFreeDelivery: false,
    reviewsList: [
      {
        id: 'rev-fake-1',
        author: 'Fake Reviewer',
        comment: 'Seeded fake review that must be stripped',
        verifiedBuyer: true,
      },
      {
        id: 'verified-101',
        author: 'Verified Buyer',
        comment: 'Authentic verified order review',
        verifiedBuyer: true,
      },
    ],
    // Private financials injected to verify stripping
    ...({ costPrice: 9000, adSpend: 1200, offlinePrice: 21000 } as Record<string, unknown>),
  },
  {
    id: 'syn-single-25000',
    slug: 'syn-single-25000',
    name: 'Synthetic Item 25000',
    regularPrice: 25000,
    status: 'published',
    productType: 'physical',
    isFreeDelivery: false,
  },
  {
    id: 'syn-bundle-22000',
    slug: 'syn-bundle-22000',
    name: 'Synthetic Approved Bundle 22000',
    regularPrice: 22000,
    status: 'published',
    productType: 'bundle',
    isFreeDelivery: true,
  },
  {
    id: 'syn-draft-hidden',
    slug: 'syn-draft-hidden',
    name: 'Hidden Draft Product',
    regularPrice: 5000,
    status: 'draft',
  },
];

async function main() {
  let passed = 0;
  let failed = 0;

  async function runCheck(id: string, title: string, fn: () => Promise<string>) {
    try {
      const evidence = await fn();
      console.log(`[PASS] ${id} — ${title}\n       ${evidence}`);
      passed += 1;
    } catch (err) {
      console.log(`[FAIL] ${id} — ${title}\n       ${(err as Error).message}`);
      failed += 1;
    }
  }

  console.log('=== Cloudflare Workers + D1 ($0 Free-Tier Staging) Verification ===\n');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boricart-d1-stage-'));
  const dbPath = path.join(tmpDir, 'staging.sqlite');
  const schemaSql = fs.readFileSync(
    path.resolve('deploy/cloudflare-staging/schema.sql'),
    'utf8'
  );
  const { db, close } = await createNodeSqliteD1Adapter(dbPath, schemaSql);
  const { privateKey, jwks } = await generateTestKeyPair();

  const makeToken = (email: string, sub: string, emailVerified = true, expOffset = 3600) => {
    const now = Math.floor(Date.now() / 1000);
    return signJwt(privateKey, {
      iss: `https://securetoken.google.com/${PROJECT_ID}`,
      aud: PROJECT_ID,
      iat: now,
      exp: now + expOffset,
      sub,
      email,
      email_verified: emailVerified,
      name: email.split('@')[0],
    });
  };

  const baseEnv: WorkerEnv = {
    DB: db,
    ENVIRONMENT: 'staging',
    ALLOWED_ORIGINS: 'https://staging.boricart.workers.dev',
    FIREBASE_PROJECT_ID: PROJECT_ID,
    ROOT_ADMIN_EMAIL: 'boricartmarketplace@gmail.com',
    ENABLE_NATIVE_BUNDLES: 'false',
    NATIVE_BUNDLES_STAGING_VERIFIED: 'false',
    ENABLE_NATIVE_BUNDLE_SP6: 'false',
    NATIVE_BUNDLE_SP6_STAGING_VERIFIED: 'false',
    DISABLE_LIVE_TRACKING: 'true',
    DISABLE_AI_BILLING: 'true',
    CATALOG_OVERRIDE: TEST_CATALOG,
    JWKS_OVERRIDE: jwks,
  };

  try {
    await runCheck(
      'D1-01',
      'Fail-closed without D1 binding (503 STORAGE_NOT_CONFIGURED, zero memory fallback)',
      async () => {
        const unconfEnv: WorkerEnv = { ...baseEnv, DB: undefined };
        const health = await callWorker(unconfEnv, 'GET', '/api/health');
        assert.equal(health.status, 200);
        assert.equal(health.json.storageConfigured, false);
        assert.equal(health.json.storageBackend, 'unconfigured');
        assert.equal(health.json.nativeBundlesLocked, true);
        assert.equal(health.json.sp6Locked, true);
        assert.equal(health.json.supportPhone, '07073917746');

        const writeRes = await callWorker(unconfEnv, 'POST', '/api/orders/public', {
          headers: { 'Idempotency-Key': 'no-db-test-key-01' },
          body: {
            items: [{ productId: 'syn-single-25000', quantity: 1 }],
            customerName: 'Test User',
            phone: '08000001111',
            state: 'Lagos',
            deliveryAddress: '1 Test Road',
          },
        });
        assert.equal(writeRes.status, 503);
        assert.equal(writeRes.json.code, 'STORAGE_NOT_CONFIGURED');
        return 'Unbound env.DB reported storageConfigured=false and failed closed with 503 STORAGE_NOT_CONFIGURED.';
      }
    );

    await runCheck(
      'D1-02',
      'Public catalog strips drafts, private financials, and seeded rev-* fake reviews',
      async () => {
        const res = await callWorker(baseEnv, 'GET', '/api/catalog/public');
        assert.equal(res.status, 200);
        assert.equal(res.json.count, 3);
        const item = res.json.products.find((p: any) => p.id === 'syn-single-24999');
        assert.ok(item);
        assert.equal(item.costPrice, undefined);
        assert.equal(item.adSpend, undefined);
        assert.equal(item.offlinePrice, undefined);
        assert.equal(item.reviewsList.length, 1);
        assert.equal(item.reviewsList[0].id, 'verified-101');
        return 'Hidden draft excluded; costPrice/adSpend/offlinePrice stripped; rev-fake-1 stripped.';
      }
    );

    await runCheck(
      'D1-03',
      'Authoritative delivery pricing across states: ₦24,999->₦5,000, ₦25,000->₦0, ₦22,000 bundle->₦0, no state=400, forged total=400',
      async () => {
        // Missing state rejected
        const noState = await callWorker(baseEnv, 'POST', '/api/orders/public', {
          headers: { 'Idempotency-Key': 'state-missing-001' },
          body: {
            items: [{ productId: 'syn-single-24999', quantity: 1 }],
            customerName: 'State Test',
            phone: '08011112222',
            state: '',
            deliveryAddress: '10 Sample Street',
          },
        });
        assert.equal(noState.status, 400);

        // Check representative states incl. Lagos, Kano, FCT - Abuja
        for (const st of ['Lagos', 'Kano', 'FCT - Abuja']) {
          assert.ok(NIGERIAN_STATES.includes(st));
          const below = await callWorker(baseEnv, 'POST', '/api/orders/public', {
            headers: { 'Idempotency-Key': `below-${st.replace(/\W/g, '')}-001` },
            body: {
              items: [{ productId: 'syn-single-24999', quantity: 1 }],
              customerName: 'Price Test',
              phone: '08011112223',
              state: st,
              deliveryAddress: '12 Sample Street',
            },
          });
          assert.equal(below.status, 201);
          assert.equal(below.json.deliveryFee, 5000);
          assert.equal(below.json.totalAmount, 29999);

          const exact = await callWorker(baseEnv, 'POST', '/api/orders/public', {
            headers: { 'Idempotency-Key': `exact-${st.replace(/\W/g, '')}-001` },
            body: {
              items: [{ productId: 'syn-single-25000', quantity: 1 }],
              customerName: 'Price Test',
              phone: '08011112224',
              state: st,
              deliveryAddress: '12 Sample Street',
            },
          });
          assert.equal(exact.status, 201);
          assert.equal(exact.json.deliveryFee, 0);
          assert.equal(exact.json.totalAmount, 25000);
        }

        const bundle = await callWorker(baseEnv, 'POST', '/api/orders/public', {
          headers: { 'Idempotency-Key': 'bundle-22k-free-001' },
          body: {
            items: [{ productId: 'syn-bundle-22000', quantity: 1 }],
            customerName: 'Bundle Buyer',
            phone: '08011112225',
            state: 'Kano',
            deliveryAddress: '14 Kano Road',
          },
        });
        assert.equal(bundle.status, 201);
        assert.equal(bundle.json.deliveryFee, 0);
        assert.equal(bundle.json.totalAmount, 22000);

        const forged = await callWorker(baseEnv, 'POST', '/api/orders/public', {
          headers: { 'Idempotency-Key': 'forged-total-001' },
          body: {
            items: [{ productId: 'syn-single-24999', quantity: 1 }],
            clientTotal: 1000,
            customerName: 'Forged Buyer',
            phone: '08011112226',
            state: 'Lagos',
            deliveryAddress: '15 Bad Street',
          },
        });
        assert.equal(forged.status, 400);
        assert.equal(forged.json.code, 'PRICE_MISMATCH');
        return '₦24,999->₦5,000, ₦25,000->₦0 (Lagos/Kano/FCT), ₦22,000 bundle->₦0, missing state & forged total rejected (400).';
      }
    );

    await runCheck(
      'D1-04',
      'Idempotency dedupe persists exactly one row in SQLite on replay',
      async () => {
        const key = 'idem-replay-key-0001';
        const payload = {
          items: [{ productId: 'syn-single-25000', quantity: 1 }],
          customerName: 'Replay User',
          phone: '08022223333',
          state: 'Lagos',
          deliveryAddress: '20 Replay Close',
        };
        const first = await callWorker(baseEnv, 'POST', '/api/orders/public', {
          headers: { 'Idempotency-Key': key },
          body: payload,
        });
        const second = await callWorker(baseEnv, 'POST', '/api/orders/public', {
          headers: { 'Idempotency-Key': key },
          body: payload,
        });
        assert.equal(first.status, 201);
        assert.equal(first.json.duplicate, false);
        assert.equal(second.status, 200);
        assert.equal(second.json.duplicate, true);
        assert.equal(second.json.orderNumber, first.json.orderNumber);

        const countRow = await db
          .prepare('SELECT COUNT(*) AS cnt FROM orders WHERE idempotency_key = ?')
          .bind(key)
          .first<{ cnt: number }>();
        assert.equal(countRow?.cnt, 1);
        return 'Replay returned 200 duplicate=true with identical orderNumber; SQLite row count = 1.';
      }
    );

    await runCheck(
      'D1-05',
      'Locked native bundle routes return 403 FEATURE_DISABLED; SP-6 stays locked even if global flags enabled',
      async () => {
        const qwLocked = await callWorker(baseEnv, 'POST', '/api/offers/quickwipe/orders', {
          headers: { 'Idempotency-Key': 'qw-locked-001' },
          body: { packageId: 'qw-5-packs', customerName: 'Lock Test', phone: '08033334444', state: 'Lagos', deliveryAddress: '1 Test' },
        });
        assert.equal(qwLocked.status, 403);
        assert.equal(qwLocked.json.code, 'FEATURE_DISABLED');

        const globalOnlyEnv: WorkerEnv = {
          ...baseEnv,
          ENABLE_NATIVE_BUNDLES: 'true',
          NATIVE_BUNDLES_STAGING_VERIFIED: 'true',
        };
        const sp6StillLocked = await callWorker(globalOnlyEnv, 'POST', '/api/offers/sp6/orders', {
          headers: { 'Idempotency-Key': 'sp6-locked-001' },
          body: { packageId: 'sp6-3-tubes', customerName: 'Lock Test', phone: '08033334444', state: 'Lagos', deliveryAddress: '1 Test' },
        });
        assert.equal(sp6StillLocked.status, 403);
        assert.equal(sp6StillLocked.json.code, 'FEATURE_DISABLED');
        return 'QuickWipe & SP-6 locked closed (403); SP-6 stayed 403 even with global flags enabled.';
      }
    );

    await runCheck(
      'D1-06',
      'Atomic pack/tube inventory reservation & full CHECK >= 0 transaction rollback on oversell',
      async () => {
        const now = new Date().toISOString();
        await db
          .prepare(
            "INSERT INTO inventory_packs (product_id, stock_unit, total_packs, available_packs, reserved_packs, updated_at) VALUES ('pilot-quickwipe', 'pack', 12, 12, 0, ?)"
          )
          .bind(now)
          .run();

        const stagingUnlockedEnv: WorkerEnv = {
          ...baseEnv,
          ENABLE_NATIVE_BUNDLES: 'true',
          NATIVE_BUNDLES_STAGING_VERIFIED: 'true',
        };

        const okOrder = await callWorker(stagingUnlockedEnv, 'POST', '/api/offers/quickwipe/orders', {
          headers: { 'Idempotency-Key': 'qw-inv-ok-0001' },
          body: {
            packageId: 'qw-10-packs',
            customerName: 'Inv Buyer',
            phone: '08044445555',
            state: 'Lagos',
            deliveryAddress: '5 Marina Road',
          },
        });
        assert.equal(okOrder.status, 201);
        assert.equal(okOrder.json.deliveryFee, 0);
        assert.equal(okOrder.json.paymentTerm, 'cod_full');

        // Only 2 packs left -> ordering 5 packs MUST fail 409 and leave zero partial order
        const overOrder = await callWorker(stagingUnlockedEnv, 'POST', '/api/offers/quickwipe/orders', {
          headers: { 'Idempotency-Key': 'qw-inv-fail-0001' },
          body: {
            packageId: 'qw-5-packs',
            customerName: 'Over Buyer',
            phone: '08044445556',
            state: 'Kano',
            deliveryAddress: '6 Kano Street',
          },
        });
        assert.equal(overOrder.status, 409);
        assert.equal(overOrder.json.code, 'INSUFFICIENT_STOCK');

        const invAfter = await db
          .prepare("SELECT available_packs, reserved_packs FROM inventory_packs WHERE product_id = 'pilot-quickwipe'")
          .first<{ available_packs: number; reserved_packs: number }>();
        assert.equal(invAfter?.available_packs, 2);
        assert.equal(invAfter?.reserved_packs, 10);

        const partialCount = await db
          .prepare("SELECT COUNT(*) AS cnt FROM orders WHERE idempotency_key = 'qw-inv-fail-0001'")
          .first<{ cnt: number }>();
        assert.equal(partialCount?.cnt, 0);

        // Also verify SP-6 unlocked rejects uninitialized inventory (no silent seeding)
        const sp6UnlockedEnv: WorkerEnv = {
          ...stagingUnlockedEnv,
          ENABLE_NATIVE_BUNDLE_SP6: 'true',
          NATIVE_BUNDLE_SP6_STAGING_VERIFIED: 'true',
        };
        const sp6NoInv = await callWorker(sp6UnlockedEnv, 'POST', '/api/offers/sp6/orders', {
          headers: { 'Idempotency-Key': 'sp6-no-inv-0001' },
          body: {
            packageId: 'sp6-3-tubes',
            customerName: 'SP6 Test',
            phone: '08044445557',
            state: 'Kano',
            deliveryAddress: '7 Kano Road',
          },
        });
        assert.equal(sp6NoInv.status, 409);
        assert.equal(sp6NoInv.json.code, 'INVENTORY_NOT_INITIALIZED');
        return '10-pack reservation committed (2 left, 10 reserved); oversell rolled back (409, 0 partial rows); missing SP-6 stock refused (409).';
      }
    );

    await runCheck(
      'D1-07',
      'Consent-gated abandoned leads, PII redaction on opt-out, and scoped conversion suppression',
      async () => {
        const noConsent = await callWorker(baseEnv, 'POST', '/api/abandoned-leads', {
          body: { phone: '08055556666', productId: 'syn-single-25000', consentGiven: false },
        });
        assert.equal(noConsent.status, 400);
        assert.equal(noConsent.json.code, 'CONSENT_REQUIRED');

        const leadA = await callWorker(baseEnv, 'POST', '/api/abandoned-leads', {
          body: {
            phone: '08055556666',
            customerName: 'Ada Tester',
            productId: 'syn-single-25000',
            consentGiven: true,
            estimatedValue: 25000,
          },
        });
        const leadB = await callWorker(baseEnv, 'POST', '/api/abandoned-leads', {
          body: {
            phone: '08055556666',
            customerName: 'Ada Tester',
            productId: 'syn-bundle-22000',
            consentGiven: true,
            estimatedValue: 22000,
          },
        });
        assert.equal(leadA.status, 201);
        assert.equal(leadB.status, 201);

        // Converting product A suppresses ONLY lead A, leaving lead B open
        const conv = await callWorker(baseEnv, 'POST', '/api/orders/public', {
          headers: { 'Idempotency-Key': 'conv-scope-0001' },
          body: {
            items: [{ productId: 'syn-single-25000', quantity: 1 }],
            customerName: 'Ada Tester',
            phone: '08055556666',
            state: 'Lagos',
            deliveryAddress: '10 Scope Street',
          },
        });
        assert.equal(conv.status, 201);

        const rowA = await db
          .prepare('SELECT status, converted_order_number FROM abandoned_leads WHERE id = ?')
          .bind(leadA.json.id)
          .first<{ status: string; converted_order_number: string }>();
        const rowB = await db
          .prepare('SELECT status FROM abandoned_leads WHERE id = ?')
          .bind(leadB.json.id)
          .first<{ status: string }>();
        assert.equal(rowA?.status, 'converted');
        assert.equal(rowA?.converted_order_number, conv.json.orderNumber);
        assert.equal(rowB?.status, 'open');

        // Opt-out redacts PII on lead B
        const optOut = await callWorker(baseEnv, 'POST', '/api/abandoned-leads/opt-out', {
          body: { leadId: leadB.json.id, optOutToken: leadB.json.optOutToken },
        });
        assert.equal(optOut.status, 200);
        const redacted = await db
          .prepare('SELECT status, phone, customer_name FROM abandoned_leads WHERE id = ?')
          .bind(leadB.json.id)
          .first<{ status: string; phone: string | null; customer_name: string | null }>();
        assert.equal(redacted?.status, 'opted_out');
        assert.equal(redacted?.phone, null);
        assert.equal(redacted?.customer_name, null);
        return 'Consent required (400); conversion suppressed only matching product lead; opt-out redacted phone & name to NULL.';
      }
    );

    await runCheck(
      'D1-08',
      'Order lookup token uses SHA-256 hash & returns minimal non-PII summary',
      async () => {
        const order = await callWorker(baseEnv, 'POST', '/api/orders/public', {
          headers: { 'Idempotency-Key': 'lookup-test-0001' },
          body: {
            items: [{ productId: 'syn-single-25000', quantity: 1 }],
            customerName: 'Private Name',
            phone: '08066667777',
            state: 'Lagos',
            deliveryAddress: '99 Secret Address',
          },
        });
        const bad = await callWorker(
          baseEnv,
          'GET',
          `/api/orders/lookup?orderNumber=${order.json.orderNumber}&token=wrong-token-1234567890`
        );
        assert.equal(bad.status, 404);

        const good = await callWorker(
          baseEnv,
          'GET',
          `/api/orders/lookup?orderNumber=${order.json.orderNumber}&token=${order.json.lookupToken}`
        );
        assert.equal(good.status, 200);
        assert.equal(good.json.orderNumber, order.json.orderNumber);
        assert.equal(good.json.phone, undefined);
        assert.equal(good.json.deliveryAddress, undefined);
        assert.equal(good.json.customerName, undefined);
        return 'Wrong token=404; valid token=200 with zero phone/address/name exposure.';
      }
    );

    await runCheck(
      'D1-09',
      'Web Crypto RS256 Firebase JWT verification, staff role scoping & paid-only once-only tracking outbox',
      async () => {
        const now = new Date().toISOString();
        await db
          .prepare(
            "INSERT INTO staff_admins (email, role, status, display_name, updated_at) VALUES ('dispatcher@boricart.test', 'order_dispatcher', 'active', 'Dispatch', ?)"
          )
          .bind(now)
          .run();
        await db
          .prepare(
            "INSERT INTO staff_admins (email, role, status, display_name, updated_at) VALUES ('keeper@boricart.test', 'store_keeper', 'active', 'Store', ?)"
          )
          .bind(now)
          .run();
        await db
          .prepare(
            "INSERT INTO staff_admins (email, role, status, display_name, updated_at) VALUES ('suspended@boricart.test', 'overall_admin', 'suspended', 'Old', ?)"
          )
          .bind(now)
          .run();

        const unauth = await callWorker(baseEnv, 'GET', '/api/orders');
        assert.equal(unauth.status, 401);

        const unverifiedTok = await makeToken('boricartmarketplace@gmail.com', 'u-unv', false);
        const unvRes = await callWorker(baseEnv, 'GET', '/api/orders', {
          headers: { Authorization: `Bearer ${unverifiedTok}` },
        });
        assert.equal(unvRes.status, 401);

        const suspendedTok = await makeToken('suspended@boricart.test', 'u-sus', true);
        const susRes = await callWorker(baseEnv, 'GET', '/api/orders', {
          headers: { Authorization: `Bearer ${suspendedTok}` },
        });
        assert.equal(susRes.status, 403);

        const keeperTok = await makeToken('keeper@boricart.test', 'u-keep', true);
        const keeperOrders = await callWorker(baseEnv, 'GET', '/api/orders', {
          headers: { Authorization: `Bearer ${keeperTok}` },
        });
        assert.equal(keeperOrders.status, 200);
        assert.equal(keeperOrders.json.orders.length, 0); // No offline orders exist

        const dispTok = await makeToken('dispatcher@boricart.test', 'u-disp', true);
        const dispOrders = await callWorker(baseEnv, 'GET', '/api/orders', {
          headers: { Authorization: `Bearer ${dispTok}` },
        });
        assert.equal(dispOrders.status, 200);
        assert.ok(dispOrders.json.orders.length > 0);
        assert.equal(dispOrders.json.orders[0].cost_total, undefined);
        assert.equal(dispOrders.json.orders[0].recognized_revenue, undefined);

        const targetOrderId = dispOrders.json.orders[0].id;
        // Dispatcher cannot mark order paid
        const dispPay = await callWorker(baseEnv, 'PATCH', `/api/orders/${targetOrderId}/crm`, {
          headers: { Authorization: `Bearer ${dispTok}` },
          body: { paymentStatus: 'paid' },
        });
        assert.equal(dispPay.status, 403);

        const adminTok = await makeToken('boricartmarketplace@gmail.com', 'u-owner', true);
        // Unpaid order cannot fire Purchase tracking
        const unpaidTrack = await callWorker(
          baseEnv,
          'POST',
          `/api/orders/${targetOrderId}/tracking/purchase`,
          { headers: { Authorization: `Bearer ${adminTok}` } }
        );
        assert.equal(unpaidTrack.status, 409);
        assert.equal(unpaidTrack.json.code, 'ORDER_UNPAID');

        // Mark paid as overall_admin -> once-only suppressed_staging outbox entry
        const markPaid = await callWorker(baseEnv, 'PATCH', `/api/orders/${targetOrderId}/crm`, {
          headers: { Authorization: `Bearer ${adminTok}` },
          body: { status: 'delivered', paymentStatus: 'paid' },
        });
        assert.equal(markPaid.status, 200);

        const track1 = await callWorker(
          baseEnv,
          'POST',
          `/api/orders/${targetOrderId}/tracking/purchase`,
          { headers: { Authorization: `Bearer ${adminTok}` } }
        );
        assert.equal(track1.status, 201);
        assert.equal(track1.json.alreadyTracked, false);
        assert.equal(track1.json.outboxStatus, 'suppressed_staging');

        const track2 = await callWorker(
          baseEnv,
          'POST',
          `/api/orders/${targetOrderId}/tracking/purchase`,
          { headers: { Authorization: `Bearer ${adminTok}` } }
        );
        assert.equal(track2.status, 200);
        assert.equal(track2.json.alreadyTracked, true);

        const summary = await callWorker(baseEnv, 'GET', '/api/crm/summary', {
          headers: { Authorization: `Bearer ${adminTok}` },
        });
        assert.equal(summary.status, 200);
        assert.ok(summary.json.paidRevenue > 0);
        assert.ok(summary.json.unpaidPipelineAmount > 0);
        return 'RS256 verified via Web Crypto; unauth=401, unverified=401, suspended=403, store_keeper=offline-only, dispatcher=margins stripped, unpaid tracking=409, paid=once-only suppressed_staging.';
      }
    );

    await runCheck(
      'D1-10',
      'Static hygiene check: zero hardcoded secrets, zero unsafe SQL interpolation in deploy/cloudflare-staging/',
      async () => {
        const files = ['worker.ts', 'd1-sqlite-adapter.ts', 'schema.sql', 'wrangler.toml.example'];
        for (const f of files) {
          const content = fs.readFileSync(path.join('deploy/cloudflare-staging', f), 'utf8');
          assert.ok(!/AIzaSy[A-Za-z0-9_-]{20,}/.test(content), `Found hardcoded API key in ${f}`);
          assert.ok(!/BEGIN PRIVATE KEY/.test(content), `Found private key in ${f}`);
          assert.ok(!/innerHTML/.test(content), `Found innerHTML in ${f}`);
          assert.ok(!/\.prepare\(`[^`]*\$\{/.test(content), `Found interpolated SQL in ${f}`);
        }
        return 'All staging files free of hardcoded keys, private keys, innerHTML, and SQL string interpolation.';
      }
    );
  } finally {
    close();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }

  console.log(`\nSummary: ${passed}/${passed + failed} checks passed (${failed} failed).`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
