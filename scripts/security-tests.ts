import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';
import crypto from 'crypto';
import { createBoricartApp } from '../server/createApp';
import { InMemoryTransactionalBackend } from '../server/orderStore';
import type { VerifiedFirebaseToken } from '../server/auth';
import type { AdminRole } from '../src/types';
import { INITIAL_PRODUCTS } from '../src/data/initialCatalog';
import { NATIONWIDE_VERIFIED_REVIEWS } from '../src/data/verifiedReviews';
import {
  buildStableLeadEventId,
  buildStablePurchaseEventId,
  isOrderEligibleForPurchaseEvent,
  isPixelDispatchSuppressed,
  shouldTrackLeadOnce,
  shouldTrackPurchaseOnce,
  trackLead,
  trackPurchase,
} from '../src/services/pixelService';
import { computeIntakeSignature } from '../server/signedIntake';
import {
  evaluateServerDeliveryPolicy,
  FREE_DELIVERY_THRESHOLD as SERVER_FREE_DELIVERY_THRESHOLD,
  STANDARD_SINGLE_DELIVERY_FEE as SERVER_STANDARD_DELIVERY_FEE,
} from '../server/pricing';
import { DEFAULT_SETTINGS, NIGERIAN_STATES } from '../src/data/initialCatalog';
import {
  evaluateDeliveryPolicy,
  evaluateCartDeliveryPolicy,
  FREE_DELIVERY_THRESHOLD as CLIENT_FREE_DELIVERY_THRESHOLD,
  STANDARD_SINGLE_DELIVERY_FEE as CLIENT_STANDARD_DELIVERY_FEE,
} from '../src/constants/deliveryPolicy';
import { generateWhatsAppUrl } from '../src/components/common/WhatsAppButton';
import {
  SUPPORT_PHONE_DISPLAY,
  SUPPORT_PHONE_E164,
  SUPPORT_WHATSAPP_DIGITS,
  SUPPORT_WA_ME_URL,
  SUPPORT_TEL_HREF,
  resolveSupportPhoneDisplay,
  resolveSupportWhatsAppNumber,
} from '../src/constants/supportConfig';

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`PASS  ${name}`);
  } catch (err: any) {
    results.push({ name, passed: false, error: err?.message || String(err) });
    console.error(`FAIL  ${name}: ${err?.message || err}`);
  }
}

const TEST_TOKENS: Record<string, { user: VerifiedFirebaseToken; staff: { role: AdminRole; status: 'active' | 'suspended'; name?: string } | null }> = {
  'tok-admin': {
    user: {
      uid: 'uid-admin',
      email: 'boricartmarketplace@gmail.com',
      emailVerified: true,
      name: 'Root Admin',
      iat: Math.floor(Date.now() / 1000) - 10,
      exp: Math.floor(Date.now() / 1000) + 3600,
      rawToken: 'tok-admin',
    },
    staff: { role: 'overall_admin', status: 'active', name: 'Root Admin' },
  },
  'tok-keeper': {
    user: {
      uid: 'uid-keeper',
      email: 'keeper@boricart.test',
      emailVerified: true,
      name: 'Shop Keeper',
      iat: Math.floor(Date.now() / 1000) - 10,
      exp: Math.floor(Date.now() / 1000) + 3600,
      rawToken: 'tok-keeper',
    },
    staff: { role: 'store_keeper', status: 'active', name: 'Shop Keeper' },
  },
  'tok-dispatcher': {
    user: {
      uid: 'uid-dispatcher',
      email: 'dispatch@boricart.test',
      emailVerified: true,
      name: 'Order Dispatcher',
      iat: Math.floor(Date.now() / 1000) - 10,
      exp: Math.floor(Date.now() / 1000) + 3600,
      rawToken: 'tok-dispatcher',
    },
    staff: { role: 'order_dispatcher', status: 'active', name: 'Order Dispatcher' },
  },
  'tok-suspended': {
    user: {
      uid: 'uid-suspended',
      email: 'suspended@boricart.test',
      emailVerified: true,
      name: 'Suspended Staff',
      iat: Math.floor(Date.now() / 1000) - 10,
      exp: Math.floor(Date.now() / 1000) + 3600,
      rawToken: 'tok-suspended',
    },
    staff: { role: 'order_dispatcher', status: 'suspended', name: 'Suspended Staff' },
  },
  'tok-unverified': {
    user: {
      uid: 'uid-unverified',
      email: 'unverified@boricart.test',
      emailVerified: false,
      name: 'Unverified User',
      iat: Math.floor(Date.now() / 1000) - 10,
      exp: Math.floor(Date.now() / 1000) + 3600,
      rawToken: 'tok-unverified',
    },
    staff: { role: 'overall_admin', status: 'active', name: 'Unverified User' },
  },
  'tok-stranger': {
    user: {
      uid: 'uid-stranger',
      email: 'stranger@example.com',
      emailVerified: true,
      name: 'Random Buyer',
      iat: Math.floor(Date.now() / 1000) - 10,
      exp: Math.floor(Date.now() / 1000) + 3600,
      rawToken: 'tok-stranger',
    },
    staff: null,
  },
};

function authHeader(token: string) {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

async function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'boricart-sec-test-'));
  const dataDir = path.join(tmpRoot, 'private-data');
  const uploadsDir = path.join(tmpRoot, 'uploads');
  const customProductsPath = path.join(tmpRoot, 'custom_products.json');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(uploadsDir, { recursive: true });

  // Seed one published product < 25,000 (₦10,000) and one >= 25,000 (₦25,000) for deterministic pricing tests
  const baseProd = INITIAL_PRODUCTS[0];
  const lowPriceProduct = {
    ...baseProd,
    id: 'test-low-10000',
    slug: 'test-low-10000',
    name: 'Test Low Price Item',
    regularPrice: 12000,
    promotionalPrice: 10000,
    costPrice: 4000,
    importedCostPrice: 3800,
    localCostPrice: 4000,
    adSpend: 500,
    offlinePrice: 9500,
    offlineSoldCount: 7,
    isFreeDelivery: false,
    deliveryDiscountPercent: 0,
    deliveryFeeOverride: undefined,
    packageOffers: [],
    status: 'published',
  };
  const highPriceProduct = {
    ...baseProd,
    id: 'test-high-25000',
    slug: 'test-high-25000',
    name: 'Test High Price Item',
    regularPrice: 30000,
    promotionalPrice: 25000,
    costPrice: 10000,
    adSpend: 1000,
    isFreeDelivery: false,
    deliveryDiscountPercent: 0,
    deliveryFeeOverride: undefined,
    packageOffers: [],
    status: 'published',
  };
  const premiumBundleProduct = {
    ...baseProd,
    id: 'test-premium-bundle',
    slug: 'test-premium-bundle',
    name: 'Test Premium Bundle Item',
    regularPrice: 35000,
    promotionalPrice: 28000,
    costPrice: 12000,
    adSpend: 1500,
    isFreeDelivery: false,
    deliveryDiscountPercent: 0,
    offerMode: 'bundle',
    packageOffers: [
      {
        id: 'pkg-premium-2x',
        title: '2x Premium Combo',
        units: 2,
        price: 38000,
        originalPrice: 56000,
        isFreeDelivery: true,
      },
    ],
    status: 'published',
  };
  fs.writeFileSync(
    customProductsPath,
    JSON.stringify([lowPriceProduct, highPriceProduct, premiumBundleProduct]),
    'utf-8'
  );

  const TEST_INTAKE_SECRET = 'test-webhook-secret-phase2-only-synthetic';
  const authDeps = {
    verifyToken: async (raw: string) => {
      const entry = TEST_TOKENS[raw];
      if (!entry) throw new Error('Invalid test token');
      return entry.user;
    },
    resolveRole: async (user: VerifiedFirebaseToken) => {
      if (!user.emailVerified) return null;
      const entry = Object.values(TEST_TOKENS).find((e) => e.user.uid === user.uid);
      return entry ? entry.staff : null;
    },
  };

  const sharedMemoryBackend = new InMemoryTransactionalBackend();
  const { app, orderStore } = createBoricartApp({
    dataDir,
    uploadsDir,
    customProductsPath,
    legacyOrdersPath: path.join(tmpRoot, 'nonexistent-legacy-orders.json'),
    orderStoreOptions: { backendMode: 'memory_test_fixture', backend: sharedMemoryBackend },
    intakeSecret: TEST_INTAKE_SECRET,
    sourceMappings: [
      {
        externalKey: 'premium-combo-offer',
        productId: 'test-premium-bundle',
        allowedSources: ['shopatboricart.com.ng'],
        offerType: 'premium_bundle',
        requirePackageOffer: true,
        allowedPackageIds: ['pkg-premium-2x'],
        label: 'Synthetic Premium Combo Offer',
      },
      {
        externalKey: 'marketplace-only-low',
        productId: 'test-low-10000',
        allowedSources: ['boricart.com.ng'],
        offerType: 'single',
        label: 'Marketplace Only Item',
      },
    ],
    disableAiCalls: true,
    authDeps,
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    let createdOnlineOrderId = '';
    let createdOnlineOrderNumber = '';
    let createdLookupToken = '';
    let createdOfflineOrderId = '';

    await runTest('1. Unauthenticated requests rejected (401) across protected endpoints', async () => {
      const checks: Array<[string, string, any?]> = [
        ['GET', '/api/auth/me'],
        ['GET', '/api/orders'],
        ['POST', '/api/orders', { channel: 'offline', items: [] }],
        ['PATCH', '/api/orders/fake-id', { status: 'delivered' }],
        ['DELETE', '/api/orders/fake-id'],
        ['POST', '/api/upload-media', {}],
        ['POST', '/api/sync-product-meta', { id: 'p1', slug: 'p1', name: 'P1' }],
        ['POST', '/api/gemini/generate-sales-page', { productName: 'Test' }],
      ];
      for (const [method, endpoint, body] of checks) {
        const res = await fetch(`${baseUrl}${endpoint}`, {
          method,
          headers: body ? { 'Content-Type': 'application/json' } : undefined,
          body: body ? JSON.stringify(body) : undefined,
        });
        assert.strictEqual(res.status, 401, `${method} ${endpoint} expected 401, got ${res.status}`);
      }
    });

    await runTest('2. Unverified, unknown, and suspended users rejected (403)', async () => {
      for (const tok of ['tok-unverified', 'tok-stranger', 'tok-suspended']) {
        const rMe = await fetch(`${baseUrl}/api/auth/me`, { headers: authHeader(tok) });
        assert.strictEqual(rMe.status, 403, `/api/auth/me for ${tok} expected 403, got ${rMe.status}`);
        const rOrders = await fetch(`${baseUrl}/api/orders`, { headers: authHeader(tok) });
        assert.strictEqual(rOrders.status, 403, `/api/orders for ${tok} expected 403, got ${rOrders.status}`);
      }
    });

    await runTest('3. Public catalog sanitizes private cost/margin/offline fields', async () => {
      const res = await fetch(`${baseUrl}/api/catalog/public`);
      assert.strictEqual(res.status, 200);
      const data = await res.json();
      assert.ok(Array.isArray(data.products) && data.products.length >= 2);
      const prod = data.products.find((p: any) => p.id === 'test-low-10000');
      assert.ok(prod, 'Seeded low-price product missing');
      for (const privateField of [
        'costPrice',
        'sourcingType',
        'importedCostPrice',
        'localCostPrice',
        'adSpend',
        'offlinePrice',
        'offlineSoldCount',
      ]) {
        assert.strictEqual(prod[privateField], undefined, `Private field leaked: ${privateField}`);
      }
    });

    await runTest('4. Public checkout < 25,000 calculates server fee and strips forged fields & PII', async () => {
      const res = await fetch(`${baseUrl}/api/orders/public`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': 'idem-test-order-low-001',
        },
        body: JSON.stringify({
          customerName: 'Chidi Okafor',
          phone: '08012345678',
          state: 'Lagos',
          city: 'Ikeja',
          deliveryAddress: '12 Allen Avenue, Ikeja, Lagos',
          items: [{ productId: 'test-low-10000', quantity: 1, price: 1 }],
          // Forged privileged fields that MUST be ignored
          subtotal: 1,
          deliveryFee: 0,
          totalAmount: 1,
          status: 'delivered',
          paymentStatus: 'paid',
          paymentMethod: 'bank_transfer',
          channel: 'offline',
          costAmount: 0,
          netProfit: 999999,
          role: 'overall_admin',
        }),
      });
      assert.strictEqual(res.status, 201, `Expected 201, got ${res.status}`);
      const body = await res.json();
      assert.strictEqual(body.success, true);
      assert.strictEqual(body.duplicate, false);
      assert.ok(typeof body.lookupToken === 'string' && body.lookupToken.length >= 20);
      assert.strictEqual(body.order.subtotal, 10000);
      assert.strictEqual(body.order.deliveryFee, 5000, 'Expected flat ₦5,000 delivery fee for subtotal < 25,000');
      assert.strictEqual(body.order.totalAmount, 15000);
      assert.strictEqual(body.order.status, 'pending');
      assert.strictEqual(body.order.paymentStatus, 'unpaid');
      assert.strictEqual(body.order.paymentMethod, 'cash_on_delivery');
      assert.strictEqual(body.order.channel, 'online');
      // Ensure PII & internal fields not returned
      assert.strictEqual(body.order.phone, undefined);
      assert.strictEqual(body.order.deliveryAddress, undefined);
      assert.strictEqual(body.order.costAmount, undefined);
      assert.strictEqual(body.order.netProfit, undefined);
      assert.strictEqual(body.order.lookupTokenHash, undefined);

      createdOnlineOrderId = body.order.id;
      createdOnlineOrderNumber = body.order.orderNumber;
      createdLookupToken = body.lookupToken;
    });

    await runTest('5. Public checkout >= 25,000 grants free delivery server-side (24,999 -> ₦5,000 vs 25,000 -> ₦0)', async () => {
      const belowPolicy = evaluateServerDeliveryPolicy(24999, DEFAULT_SETTINGS, lowPriceProduct as any, 'Lagos');
      assert.strictEqual(belowPolicy.deliveryFee, 5000, '24,999 single subtotal must incur flat ₦5,000 fee');
      assert.strictEqual(belowPolicy.deliveryMode, 'self_arranged');
      const exactPolicy = evaluateServerDeliveryPolicy(25000, DEFAULT_SETTINGS, lowPriceProduct as any, 'Lagos');
      assert.strictEqual(exactPolicy.deliveryFee, 0, '25,000 single subtotal must qualify for free delivery');
      assert.strictEqual(exactPolicy.deliveryMode, 'free_delivery');

      const res = await fetch(`${baseUrl}/api/orders/public`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': 'idem-test-order-high-001',
        },
        body: JSON.stringify({
          customerName: 'Amina Bello',
          phone: '08098765432',
          state: 'FCT - Abuja',
          city: 'Gwarinpa',
          deliveryAddress: '45 Third Avenue, Gwarinpa, Abuja',
          items: [{ productId: 'test-high-25000', quantity: 1 }],
        }),
      });
      assert.strictEqual(res.status, 201);
      const body = await res.json();
      assert.strictEqual(body.order.subtotal, 25000);
      assert.strictEqual(body.order.deliveryFee, 0);
      assert.strictEqual(body.order.deliveryMode, 'free_delivery');
      assert.strictEqual(body.order.totalAmount, 25000);
    });

    await runTest('6. Duplicate submission with same Idempotency-Key returns same order without duplicating', async () => {
      const res = await fetch(`${baseUrl}/api/orders/public`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': 'idem-test-order-low-001',
        },
        body: JSON.stringify({
          customerName: 'Chidi Okafor',
          phone: '08012345678',
          state: 'Lagos',
          city: 'Ikeja',
          deliveryAddress: '12 Allen Avenue, Ikeja, Lagos',
          items: [{ productId: 'test-low-10000', quantity: 1 }],
        }),
      });
      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.duplicate, true);
      assert.strictEqual(body.order.orderNumber, createdOnlineOrderNumber);

      // Verify store only holds 2 orders total (low + high), not 3
      const listRes = await fetch(`${baseUrl}/api/orders`, { headers: authHeader('tok-admin') });
      const listBody = await listRes.json();
      assert.strictEqual(listBody.orders.length, 2);
    });

    await runTest('7. Purchase tracking fires exactly once and skips duplicates', async () => {
      const uniqueKey = `BOR-ONCE-${Date.now()}`;
      assert.strictEqual(shouldTrackPurchaseOnce(uniqueKey), true);
      assert.strictEqual(shouldTrackPurchaseOnce(uniqueKey), false);
      assert.strictEqual(shouldTrackPurchaseOnce(`${uniqueKey}-dup`, { isDuplicate: true }), false);
    });

    await runTest('8. Order lookup requires unguessable token and returns minimal non-PII summary', async () => {
      const rMissing = await fetch(`${baseUrl}/api/orders/lookup?orderNumber=${encodeURIComponent(createdOnlineOrderNumber)}`);
      assert.ok([400, 404].includes(rMissing.status), `Expected 400/404, got ${rMissing.status}`);

      const rWrong = await fetch(
        `${baseUrl}/api/orders/lookup?orderNumber=${encodeURIComponent(createdOnlineOrderNumber)}&token=wrongtokenwrongtokenwrongtoken`
      );
      assert.ok([400, 404].includes(rWrong.status), `Expected 400/404, got ${rWrong.status}`);

      const rOk = await fetch(
        `${baseUrl}/api/orders/lookup?orderNumber=${encodeURIComponent(createdOnlineOrderNumber)}&token=${encodeURIComponent(createdLookupToken)}`
      );
      assert.strictEqual(rOk.status, 200);
      const body = await rOk.json();
      assert.strictEqual(body.order.orderNumber, createdOnlineOrderNumber);
      assert.strictEqual(body.order.status, 'pending');
      assert.strictEqual(body.order.phone, undefined);
      assert.strictEqual(body.order.email, undefined);
      assert.strictEqual(body.order.deliveryAddress, undefined);
      assert.strictEqual(body.order.costAmount, undefined);
      assert.strictEqual(body.order.netProfit, undefined);
    });

    await runTest('9. Store keeper boundaries: offline POS allowed, online orders hidden, no product overwrite, no order edit/delete', async () => {
      // Allowed: create offline POS sale
      const rPos = await fetch(`${baseUrl}/api/orders`, {
        method: 'POST',
        headers: authHeader('tok-keeper'),
        body: JSON.stringify({
          channel: 'offline',
          customerName: 'Walk-in Buyer',
          items: [{ productId: 'test-low-10000', quantity: 2, price: 9500 }],
          paymentMethod: 'cash',
          salesChannel: 'walk_in',
          // Forged profit/cashier MUST be ignored
          costAmount: 0,
          netProfit: 999999,
          cashierUid: 'fake-uid',
        }),
      });
      assert.strictEqual(rPos.status, 201, `POS expected 201, got ${rPos.status}`);
      const posBody = await rPos.json();
      assert.strictEqual(posBody.order.subtotal, 19000);
      assert.strictEqual(posBody.order.costAmount, 8000); // 4000 * 2
      assert.strictEqual(posBody.order.adSpendAmount, 1000); // 500 * 2
      assert.strictEqual(posBody.order.netProfit, 10000); // 19000 - 8000 - 1000
      assert.strictEqual(posBody.order.cashierUid, 'uid-keeper');
      createdOfflineOrderId = posBody.order.id;

      // Allowed: read orders -> sees offline sale only (no online orders)
      const rList = await fetch(`${baseUrl}/api/orders`, { headers: authHeader('tok-keeper') });
      assert.strictEqual(rList.status, 200);
      const listBody = await rList.json();
      assert.strictEqual(listBody.orders.length, 1);
      assert.strictEqual(listBody.orders[0].channel, 'offline');

      // Allowed: sync NEW product meta
      const rNewMeta = await fetch(`${baseUrl}/api/sync-product-meta`, {
        method: 'POST',
        headers: authHeader('tok-keeper'),
        body: JSON.stringify({
          id: 'keeper-new-prod',
          slug: 'keeper-new-prod',
          name: 'Keeper Added Item',
          regularPrice: 12000,
          costPrice: 5000,
          status: 'published',
        }),
      });
      assert.strictEqual(rNewMeta.status, 200, `Expected 200 creating new product meta, got ${rNewMeta.status}`);

      // Denied: overwrite EXISTING product meta
      const rOverwrite = await fetch(`${baseUrl}/api/sync-product-meta`, {
        method: 'POST',
        headers: authHeader('tok-keeper'),
        body: JSON.stringify({
          id: 'test-low-10000',
          slug: 'test-low-10000',
          name: 'Hacked Name',
        }),
      });
      assert.strictEqual(rOverwrite.status, 403, `Expected 403 overwrite blocked, got ${rOverwrite.status}`);

      // Denied: update or delete order
      const rPatch = await fetch(`${baseUrl}/api/orders/${createdOnlineOrderId}`, {
        method: 'PATCH',
        headers: authHeader('tok-keeper'),
        body: JSON.stringify({ status: 'delivered' }),
      });
      assert.strictEqual(rPatch.status, 403);

      const rDel = await fetch(`${baseUrl}/api/orders/${createdOfflineOrderId}`, {
        method: 'DELETE',
        headers: authHeader('tok-keeper'),
      });
      assert.strictEqual(rDel.status, 403);
    });

    await runTest('10. Order dispatcher boundaries: redacted margins, status updates allowed, no POS/upload/meta/delete', async () => {
      const rList = await fetch(`${baseUrl}/api/orders`, { headers: authHeader('tok-dispatcher') });
      assert.strictEqual(rList.status, 200);
      const listBody = await rList.json();
      assert.ok(listBody.orders.length >= 2);
      for (const ord of listBody.orders) {
        assert.strictEqual(ord.costAmount, undefined, 'Dispatcher must not see costAmount');
        assert.strictEqual(ord.adSpendAmount, undefined, 'Dispatcher must not see adSpendAmount');
        assert.strictEqual(ord.netProfit, undefined, 'Dispatcher must not see netProfit');
      }

      // Allowed: update status to shipped
      const rPatch = await fetch(`${baseUrl}/api/orders/${createdOnlineOrderId}`, {
        method: 'PATCH',
        headers: authHeader('tok-dispatcher'),
        body: JSON.stringify({ status: 'shipped' }),
      });
      assert.strictEqual(rPatch.status, 200);
      const patchBody = await rPatch.json();
      assert.strictEqual(patchBody.order.status, 'shipped');

      // Denied: delete order, create offline POS, upload media, sync product meta
      assert.strictEqual(
        (await fetch(`${baseUrl}/api/orders/${createdOnlineOrderId}`, { method: 'DELETE', headers: authHeader('tok-dispatcher') })).status,
        403
      );
      assert.strictEqual(
        (await fetch(`${baseUrl}/api/orders`, { method: 'POST', headers: authHeader('tok-dispatcher'), body: JSON.stringify({ channel: 'offline', items: [] }) })).status,
        403
      );
      assert.strictEqual(
        (await fetch(`${baseUrl}/api/upload-media`, { method: 'POST', headers: authHeader('tok-dispatcher'), body: JSON.stringify({}) })).status,
        403
      );
      assert.strictEqual(
        (await fetch(`${baseUrl}/api/sync-product-meta`, { method: 'POST', headers: authHeader('tok-dispatcher'), body: JSON.stringify({ id: 'x', slug: 'x', name: 'X' }) })).status,
        403
      );
    });

    await runTest('11. Overall admin normal flow: sees cost/profit, updates & deletes order', async () => {
      const rList = await fetch(`${baseUrl}/api/orders`, { headers: authHeader('tok-admin') });
      assert.strictEqual(rList.status, 200);
      const listBody = await rList.json();
      const onlineOrd = listBody.orders.find((o: any) => o.id === createdOnlineOrderId);
      assert.ok(onlineOrd, 'Admin should see online order');
      assert.strictEqual(typeof onlineOrd.netProfit, 'number');
      assert.strictEqual(onlineOrd.lookupTokenHash, undefined);

      const rPatch = await fetch(`${baseUrl}/api/orders/${createdOnlineOrderId}`, {
        method: 'PATCH',
        headers: authHeader('tok-admin'),
        body: JSON.stringify({ status: 'delivered', paymentStatus: 'paid' }),
      });
      assert.strictEqual(rPatch.status, 200);
      assert.strictEqual((await rPatch.json()).order.paymentStatus, 'paid');

      const rDel = await fetch(`${baseUrl}/api/orders/${createdOnlineOrderId}`, {
        method: 'DELETE',
        headers: authHeader('tok-admin'),
      });
      assert.strictEqual(rDel.status, 200);
    });

    await runTest('12. Static security checks on firestore.rules and client source', async () => {
      const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf-8');
      assert.ok(!rules.includes('allow list: if true'), 'firestore.rules must not allow public list');
      assert.ok(rules.includes('allow read, write: if false'), 'firestore.rules must include default deny');

      const loginSrc = fs.readFileSync(path.resolve('src/pages/admin/AdminLogin.tsx'), 'utf-8');
      assert.ok(!loginSrc.includes('loginDemoAdmin'), 'AdminLogin must not reference loginDemoAdmin');
      assert.ok(!loginSrc.includes('boricart2026'), 'AdminLogin must not embed hardcoded password');

      const servicesSrc = fs.readFileSync(path.resolve('src/firebase/services.ts'), 'utf-8');
      assert.ok(!servicesSrc.includes('boricart_customer_orders'), 'services.ts must not store orders in localStorage');
      assert.ok(!servicesSrc.includes('boricart_staff_credentials'), 'services.ts must not store staff creds in localStorage');
    });

    await runTest('13. Production unconfigured storage fails closed (503) and writes zero plaintext JSON', async () => {
      const prodDir = path.join(tmpRoot, 'prod-unconfigured');
      fs.mkdirSync(prodDir, { recursive: true });
      const { app: prodApp } = createBoricartApp({
        dataDir: prodDir,
        uploadsDir,
        customProductsPath,
        orderStoreOptions: { backendMode: 'unconfigured_production' },
        disableAiCalls: true,
        authDeps,
      });
      const prodServer = prodApp.listen(0, '127.0.0.1');
      await new Promise<void>((resolve) => prodServer.once('listening', resolve));
      const prodPort = (prodServer.address() as AddressInfo).port;
      const prodBase = `http://127.0.0.1:${prodPort}`;
      try {
        const rPost = await fetch(`${prodBase}/api/orders/public`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'idem-prod-fail-001' },
          body: JSON.stringify({
            customerName: 'Test Fail Closed',
            phone: '08000000099',
            state: 'Lagos',
            city: 'Ikeja',
            deliveryAddress: '10 Test Close, Ikeja',
            items: [{ productId: 'test-low-10000', quantity: 1 }],
          }),
        });
        assert.strictEqual(rPost.status, 503, `Expected 503 fail-closed, got ${rPost.status}`);
        const postBody = await rPost.json();
        assert.strictEqual(postBody.code, 'STORAGE_NOT_CONFIGURED');

        const rGet = await fetch(`${prodBase}/api/orders`, { headers: authHeader('tok-admin') });
        assert.strictEqual(rGet.status, 503, `Expected 503 on GET /api/orders, got ${rGet.status}`);
        assert.strictEqual((await rGet.json()).code, 'STORAGE_NOT_CONFIGURED');

        // Confirm zero plaintext order JSON files created anywhere in prodDir
        const files = fs.readdirSync(prodDir);
        assert.strictEqual(files.filter((f) => f.endsWith('.json')).length, 0, 'No plaintext JSON files may be written');
      } finally {
        prodServer.close();
      }
    });

    let signedOrderId = '';
    let signedOrderNumber = '';

    await runTest('14. Signed shopatboricart.com.ng intake: HMAC, replay, source separation, pricing & idempotency', async () => {
      const endpoint = `${baseUrl}/api/integrations/shopatboricart/orders`;
      const basePayload = {
        externalOrderId: 'SB-SYNTH-9001',
        customerName: 'Fake Test Shopper',
        phone: '08000000123',
        state: 'FCT - Abuja',
        city: 'Wuse 2',
        deliveryAddress: '14 Synthetic Avenue, Wuse 2',
        items: [{ externalOfferKey: 'premium-combo-offer', packageId: 'pkg-premium-2x', quantity: 1 }],
        utmSource: 'facebook',
        utmCampaign: 'synth_bundle_camp',
        // Forged client values MUST be ignored
        subtotal: 1,
        deliveryFee: 5000,
        totalAmount: 1,
        status: 'delivered',
        paymentStatus: 'paid',
      };
      const rawBody = JSON.stringify(basePayload);
      const nowSec = String(Math.floor(Date.now() / 1000));
      const nonce1 = crypto.randomBytes(16).toString('hex');

      // Missing signature -> 401
      const rMissing = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Boricart-Source': 'shopatboricart.com.ng' },
        body: rawBody,
      });
      assert.strictEqual(rMissing.status, 401);

      // Wrong source -> 403
      const sigWrongSrc = computeIntakeSignature(TEST_INTAKE_SECRET, nowSec, nonce1, rawBody);
      const rWrongSrc = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Boricart-Source': 'boricart.com.ng',
          'X-Boricart-Timestamp': nowSec,
          'X-Boricart-Nonce': nonce1,
          'X-Boricart-Signature': sigWrongSrc,
        },
        body: rawBody,
      });
      assert.strictEqual(rWrongSrc.status, 403);

      // Bad HMAC -> 401
      const rBadSig = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Boricart-Source': 'shopatboricart.com.ng',
          'X-Boricart-Timestamp': nowSec,
          'X-Boricart-Nonce': nonce1,
          'X-Boricart-Signature': `sha256=${'0'.repeat(64)}`,
        },
        body: rawBody,
      });
      assert.strictEqual(rBadSig.status, 401);

      // Stale timestamp -> 401
      const staleTs = String(Math.floor(Date.now() / 1000) - 900);
      const staleNonce = crypto.randomBytes(16).toString('hex');
      const rStale = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Boricart-Source': 'shopatboricart.com.ng',
          'X-Boricart-Timestamp': staleTs,
          'X-Boricart-Nonce': staleNonce,
          'X-Boricart-Signature': computeIntakeSignature(TEST_INTAKE_SECRET, staleTs, staleNonce, rawBody),
        },
        body: rawBody,
      });
      assert.strictEqual(rStale.status, 401);

      // Cross-source / unmapped offer rejected -> 400
      const crossBody = JSON.stringify({
        ...basePayload,
        externalOrderId: 'SB-SYNTH-CROSS',
        items: [{ externalOfferKey: 'marketplace-only-low', quantity: 1 }],
      });
      const crossNonce = crypto.randomBytes(16).toString('hex');
      const rCross = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Boricart-Source': 'shopatboricart.com.ng',
          'X-Boricart-Timestamp': nowSec,
          'X-Boricart-Nonce': crossNonce,
          'X-Boricart-Signature': computeIntakeSignature(TEST_INTAKE_SECRET, nowSec, crossNonce, crossBody),
        },
        body: crossBody,
      });
      assert.strictEqual(rCross.status, 400, `Cross-source SKU must be rejected (400), got ${rCross.status}`);

      // Valid signed order -> 201, server priced 38,000 free delivery
      const validNonce = crypto.randomBytes(16).toString('hex');
      const validSig = computeIntakeSignature(TEST_INTAKE_SECRET, nowSec, validNonce, rawBody);
      const rValid = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Boricart-Source': 'shopatboricart.com.ng',
          'X-Boricart-Timestamp': nowSec,
          'X-Boricart-Nonce': validNonce,
          'X-Boricart-Signature': validSig,
        },
        body: rawBody,
      });
      assert.strictEqual(rValid.status, 201, `Expected 201, got ${rValid.status}`);
      const validJson = await rValid.json();
      assert.strictEqual(validJson.duplicate, false);
      assert.strictEqual(validJson.order.sourceDomain, 'shopatboricart.com.ng');
      assert.strictEqual(validJson.order.offerType, 'premium_bundle');
      assert.strictEqual(validJson.order.subtotal, 38000);
      assert.strictEqual(validJson.order.deliveryFee, 0);
      assert.strictEqual(validJson.order.status, 'pending');
      assert.strictEqual(validJson.order.paymentStatus, 'unpaid');
      assert.strictEqual(validJson.order.trackingLeadEventId, buildStableLeadEventId(validJson.order.orderNumber));
      signedOrderId = validJson.order.id;
      signedOrderNumber = validJson.order.orderNumber;

      // Reused nonce replay -> 409
      const rReplay = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Boricart-Source': 'shopatboricart.com.ng',
          'X-Boricart-Timestamp': nowSec,
          'X-Boricart-Nonce': validNonce,
          'X-Boricart-Signature': validSig,
        },
        body: rawBody,
      });
      assert.strictEqual(rReplay.status, 409, `Replay nonce expected 409, got ${rReplay.status}`);

      // Fresh nonce + same externalOrderId -> 200 duplicate: true
      const retryNonce = crypto.randomBytes(16).toString('hex');
      const rDup = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Boricart-Source': 'shopatboricart.com.ng',
          'X-Boricart-Timestamp': nowSec,
          'X-Boricart-Nonce': retryNonce,
          'X-Boricart-Signature': computeIntakeSignature(TEST_INTAKE_SECRET, nowSec, retryNonce, rawBody),
        },
        body: rawBody,
      });
      assert.strictEqual(rDup.status, 200);
      const dupJson = await rDup.json();
      assert.strictEqual(dupJson.duplicate, true);
      assert.strictEqual(dupJson.order.orderNumber, signedOrderNumber);
    });

    await runTest('15. Consent-based abandoned recovery: consent gate, dedupe, opt-out purge, expiry & conversion suppression', async () => {
      // Missing consent -> 400
      const rNoConsent = await fetch(`${baseUrl}/api/abandoned-leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          consentGiven: false,
          formType: 'general_store',
          phone: '08000000222',
        }),
      });
      assert.strictEqual(rNoConsent.status, 400);

      // Lead A: explicit consent + dedupe + opt-out purge
      const leadPayload = {
        consentGiven: true,
        consentVersion: 'v1-2026-12',
        consentText: 'Test consent text',
        sourceDomain: 'boricart.com.ng',
        formType: 'general_store',
        customerName: 'OptOut Test',
        phone: '08000000333',
        state: 'Lagos',
        productId: 'test-low-10000',
        productName: 'Test Low Price Item',
        estimatedValue: 10000,
      };
      const rLead1 = await fetch(`${baseUrl}/api/abandoned-leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(leadPayload),
      });
      assert.strictEqual(rLead1.status, 201);
      const l1 = await rLead1.json();
      assert.ok(l1.leadId && l1.optOutToken && l1.expiresAt);
      assert.strictEqual(l1.deduplicated, false);

      // Deduplicate repeat submit
      const rLeadDup = await fetch(`${baseUrl}/api/abandoned-leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(leadPayload),
      });
      assert.strictEqual(rLeadDup.status, 200);
      const lDup = await rLeadDup.json();
      assert.strictEqual(lDup.leadId, l1.leadId);
      assert.strictEqual(lDup.deduplicated, true);
      assert.strictEqual(lDup.attemptCount, 2);

      // Store keeper forbidden from reading abandoned leads
      assert.strictEqual(
        (await fetch(`${baseUrl}/api/abandoned-leads`, { headers: authHeader('tok-keeper') })).status,
        403
      );

      // Opt-out purges phone/whatsapp
      const rOptOut = await fetch(`${baseUrl}/api/abandoned-leads/opt-out`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId: l1.leadId, optOutToken: l1.optOutToken }),
      });
      assert.strictEqual(rOptOut.status, 200);

      // Lead B: will be suppressed when matching order completes
      const rLeadB = await fetch(`${baseUrl}/api/abandoned-leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...leadPayload,
          formType: 'premium_sales',
          phone: '08000000444',
          customerName: 'Convert Test',
        }),
      });
      assert.strictEqual(rLeadB.status, 201);
      const lB = await rLeadB.json();

      // Complete an order with the same phone -> auto-suppress Lead B
      const rOrderB = await fetch(`${baseUrl}/api/orders/public`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'idem-suppress-lead-b-01' },
        body: JSON.stringify({
          customerName: 'Convert Test',
          phone: '08000000444',
          state: 'Lagos',
          city: 'Ikeja',
          deliveryAddress: '10 Suppress Lane, Ikeja',
          items: [{ productId: 'test-low-10000', quantity: 1 }],
        }),
      });
      assert.strictEqual(rOrderB.status, 201);

      // Lead C: manual follow-up by dispatcher
      const rLeadC = await fetch(`${baseUrl}/api/abandoned-leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...leadPayload,
          phone: '08000000555',
          customerName: 'Manual Followup Test',
        }),
      });
      assert.strictEqual(rLeadC.status, 201);
      const lC = await rLeadC.json();

      const rFollow = await fetch(`${baseUrl}/api/abandoned-leads/${lC.leadId}`, {
        method: 'PATCH',
        headers: authHeader('tok-dispatcher'),
        body: JSON.stringify({ markContacted: true, notes: 'Called once manually' }),
      });
      assert.strictEqual(rFollow.status, 200);
      assert.strictEqual((await rFollow.json()).lead.status, 'contacted');

      // Check dispatcher list with suppressed included
      const rListAll = await fetch(`${baseUrl}/api/abandoned-leads?includeSuppressed=true`, {
        headers: authHeader('tok-dispatcher'),
      });
      assert.strictEqual(rListAll.status, 200);
      const allLeads = (await rListAll.json()).leads;
      const optOutRow = allLeads.find((x: any) => x.id === l1.leadId);
      const suppressedRow = allLeads.find((x: any) => x.id === lB.leadId);
      assert.strictEqual(optOutRow.status, 'opted_out');
      assert.strictEqual(optOutRow.phone, undefined);
      assert.strictEqual(suppressedRow.status, 'suppressed_converted');

      // Real retention purge redacts expired contact fields on storage and removes phone index
      const futureMs = Date.now() + 30 * 24 * 60 * 60 * 1000;
      const purgeRes = await orderStore.purgeExpiredAbandonedLeads(futureMs, 30);
      assert.ok(purgeRes.redactedCount >= 1, `Expected at least 1 expired lead redacted, got ${purgeRes.redactedCount}`);
      const storedExpired = await orderStore.getAbandonedLeadById(lC.leadId);
      assert.strictEqual(storedExpired?.status, 'expired');
      assert.strictEqual(storedExpired?.phone, undefined);
      assert.strictEqual(storedExpired?.whatsappNumber, undefined);
      assert.strictEqual(storedExpired?.customerName, undefined);
      assert.ok(storedExpired?.contactPurgedAt, 'Expected contactPurgedAt timestamp');

      // Hard-delete after retention grace period elapses
      const farFutureMs = futureMs + 31 * 24 * 60 * 60 * 1000;
      const hardRes = await orderStore.purgeExpiredAbandonedLeads(farFutureMs, 30);
      assert.ok(hardRes.hardDeletedCount >= 1, 'Expected expired tombstone to be hard-deleted');
      assert.strictEqual(await orderStore.getAbandonedLeadById(lC.leadId), null);
    });

    await runTest('16. Tracking separation: Lead fires once on COD; delivered-but-unpaid NEVER fires Purchase; verified paid fires once', async () => {
      const ordNum = `BOR-TRK-${Date.now()}`;
      assert.strictEqual(shouldTrackLeadOnce(ordNum), true);
      assert.strictEqual(shouldTrackLeadOnce(ordNum), false);

      const pendingOrder: any = {
        id: 'o-pending',
        orderNumber: ordNum,
        status: 'pending',
        paymentStatus: 'unpaid',
        totalAmount: 15000,
        items: [{ productId: 'p1', productName: 'Item', price: 15000, quantity: 1 }],
      };
      const leadRes = trackLead(pendingOrder);
      assert.strictEqual(leadRes.eventID, buildStableLeadEventId(ordNum));
      // Pending COD must NOT fire Purchase
      assert.strictEqual(isOrderEligibleForPurchaseEvent(pendingOrder), false);
      assert.strictEqual(trackPurchase(pendingOrder).fired, false);

      // CRITICAL: Delivered-but-unpaid MUST NOT fire Purchase (client or server)!
      const deliveredUnpaid = { ...pendingOrder, status: 'delivered', paymentStatus: 'unpaid' };
      assert.strictEqual(isOrderEligibleForPurchaseEvent(deliveredUnpaid), false);
      assert.strictEqual(trackPurchase(deliveredUnpaid).fired, false);

      // Verified paid order IS eligible and fires Purchase once with stable eventID
      const paidOrder = { ...pendingOrder, status: 'delivered', paymentStatus: 'paid' };
      assert.strictEqual(isOrderEligibleForPurchaseEvent(paidOrder), true);
      const firstPurchase = trackPurchase(paidOrder);
      assert.strictEqual(firstPurchase.fired, true);
      assert.strictEqual(firstPurchase.eventID, buildStablePurchaseEventId(ordNum));
      assert.strictEqual(trackPurchase(paidOrder).fired, false);

      // Server endpoint rejects pending/unpaid (409)
      const rRejectPending = await fetch(`${baseUrl}/api/orders/${signedOrderId}/mark-purchase-tracked`, {
        method: 'POST',
        headers: authHeader('tok-dispatcher'),
      });
      assert.strictEqual(rRejectPending.status, 409);

      // Server endpoint rejects DELIVERED-BUT-UNPAID (409)
      await fetch(`${baseUrl}/api/orders/${signedOrderId}`, {
        method: 'PATCH',
        headers: authHeader('tok-dispatcher'),
        body: JSON.stringify({ status: 'delivered', paymentStatus: 'unpaid' }),
      });
      const rRejectDeliveredUnpaid = await fetch(`${baseUrl}/api/orders/${signedOrderId}/mark-purchase-tracked`, {
        method: 'POST',
        headers: authHeader('tok-dispatcher'),
      });
      assert.strictEqual(rRejectDeliveredUnpaid.status, 409, 'Delivered-but-unpaid MUST be rejected with 409');
      const rRejectClaimUnpaid = await fetch(`${baseUrl}/api/orders/${signedOrderId}/tracking/purchase/claim`, {
        method: 'POST',
        headers: authHeader('tok-dispatcher'),
      });
      assert.strictEqual(rRejectClaimUnpaid.status, 409, 'Outbox claim for delivered-but-unpaid MUST be rejected with 409');

      // Mark verified paid, then claim -> confirm works once and duplicate returns alreadyTracked: true
      await fetch(`${baseUrl}/api/orders/${signedOrderId}`, {
        method: 'PATCH',
        headers: authHeader('tok-dispatcher'),
        body: JSON.stringify({ status: 'delivered', paymentStatus: 'paid' }),
      });
      const rTrack1 = await fetch(`${baseUrl}/api/orders/${signedOrderId}/mark-purchase-tracked`, {
        method: 'POST',
        headers: authHeader('tok-dispatcher'),
      });
      assert.strictEqual(rTrack1.status, 200);
      const t1 = await rTrack1.json();
      assert.strictEqual(t1.alreadyTracked, false);
      assert.strictEqual(t1.eventId, buildStablePurchaseEventId(signedOrderNumber));

      const rTrack2 = await fetch(`${baseUrl}/api/orders/${signedOrderId}/mark-purchase-tracked`, {
        method: 'POST',
        headers: authHeader('tok-dispatcher'),
      });
      assert.strictEqual(rTrack2.status, 200);
      assert.strictEqual((await rTrack2.json()).alreadyTracked, true);
    });

    await runTest('17. Unified CRM: duplicate-safe assignment (409), fulfillment, remittance balance & audit RBAC', async () => {
      // Assign order to Agent A
      const rAssignA = await fetch(`${baseUrl}/api/orders/${signedOrderId}/crm`, {
        method: 'PATCH',
        headers: authHeader('tok-dispatcher'),
        body: JSON.stringify({
          assignedAgentUid: 'agent-a',
          assignedAgentName: 'Agent Alpha',
          expectedAssignedUid: '',
        }),
      });
      assert.strictEqual(rAssignA.status, 200);

      // Conflicting assignment to Agent B without matching expectedAssignedUid -> 409
      const rConflict = await fetch(`${baseUrl}/api/orders/${signedOrderId}/crm`, {
        method: 'PATCH',
        headers: authHeader('tok-dispatcher'),
        body: JSON.stringify({
          assignedAgentUid: 'agent-b',
          assignedAgentName: 'Agent Beta',
          expectedAssignedUid: '',
        }),
      });
      assert.strictEqual(rConflict.status, 409, `Expected 409 on duplicate assignment conflict, got ${rConflict.status}`);

      // Update fulfillment + remittance -> balanceDue auto-computed
      const rRemit = await fetch(`${baseUrl}/api/orders/${signedOrderId}/crm`, {
        method: 'PATCH',
        headers: authHeader('tok-dispatcher'),
        body: JSON.stringify({
          fulfillmentStage: 'delivered',
          collectedAmount: 38000,
          remittedAmount: 25000,
        }),
      });
      assert.strictEqual(rRemit.status, 200);
      const remitOrder = (await rRemit.json()).order;
      assert.strictEqual(remitOrder.agentBalanceDue, 13000);

      // CRM summary aggregates source, attribution, and agent remittances
      const rSum = await fetch(`${baseUrl}/api/crm/summary`, { headers: authHeader('tok-dispatcher') });
      assert.strictEqual(rSum.status, 200);
      const sum = await rSum.json();
      assert.ok(sum.bySource['shopatboricart.com.ng']?.count >= 1);
      assert.ok(sum.bySource['boricart.com.ng']?.count >= 1);
      const agentRow = sum.agentRemittances.find((r: any) => r.agentUid === 'agent-a');
      assert.ok(agentRow && agentRow.balanceDue === 13000, 'Expected agent balanceDue 13000 in CRM summary');

      // Audit logs: overall_admin allowed, order_dispatcher denied (403)
      assert.strictEqual(
        (await fetch(`${baseUrl}/api/audit-logs`, { headers: authHeader('tok-dispatcher') })).status,
        403
      );
      const rAudit = await fetch(`${baseUrl}/api/audit-logs`, { headers: authHeader('tok-admin') });
      assert.strictEqual(rAudit.status, 200);
      assert.ok(Array.isArray((await rAudit.json()).events));
    });

    await runTest('18. Phase 2 static security checks: server-only rules & zero webhook secrets in browser code', async () => {
      const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf-8');
      for (const coll of [
        'orders_server',
        'abandoned_leads',
        'audit_logs_server',
        'webhook_nonces',
        'orders_idempotency',
        'orders_external',
        'orders_number',
        'abandoned_phone_index',
        'tracking_outbox',
      ]) {
        assert.ok(rules.includes(`match /${coll}/`), `firestore.rules missing ${coll} lock`);
      }

      const storeSrc = fs.readFileSync(path.resolve('server/orderStore.ts'), 'utf-8');
      assert.ok(!storeSrc.includes('fireAndLogPersist'), 'orderStore.ts must not use fireAndLogPersist');

      const envExample = fs.readFileSync(path.resolve('.env.example'), 'utf-8');
      assert.ok(!envExample.includes('VITE_SHOPATBORICART_WEBHOOK_SECRET'), 'Webhook secret must never have VITE_ prefix');
      assert.ok(envExample.includes('SHOPATBORICART_WEBHOOK_SECRET=""'));
      assert.ok(envExample.includes('ORDERS_STORAGE_BACKEND=""'));
    });

    await runTest('19. Failed durable write returns 503 STORAGE_UNAVAILABLE and persists no order or Lead event', async () => {
      const failBackend = new InMemoryTransactionalBackend();
      failBackend.faults.failAllWrites = true;
      const { app: failApp, orderStore: failStore } = createBoricartApp({
        dataDir,
        uploadsDir,
        customProductsPath,
        orderStoreOptions: { backendMode: 'memory_test_fixture', backend: failBackend },
        disableAiCalls: true,
        authDeps,
      });
      const srv = failApp.listen(0, '127.0.0.1');
      await new Promise<void>((resolve) => srv.once('listening', resolve));
      const failBase = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      try {
        const res = await fetch(`${failBase}/api/orders/public`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'idem-fail-write-001' },
          body: JSON.stringify({
            customerName: 'Fail Write User',
            phone: '08055551234',
            state: 'Lagos',
            city: 'Ikeja',
            deliveryAddress: '10 Fault Injection Street',
            items: [{ productId: 'test-low-10000', quantity: 1 }],
          }),
        });
        assert.strictEqual(res.status, 503, `Expected 503 on write failure, got ${res.status}`);
        const body = await res.json();
        assert.strictEqual(body.code, 'STORAGE_UNAVAILABLE');
        assert.strictEqual(body.order, undefined, 'Must not return order or trackingLeadEventId on write failure');
        failBackend.faults.failAllWrites = false;
        assert.strictEqual((await failStore.getAll()).length, 0, 'No order may exist after failed commit');
      } finally {
        srv.close();
      }
    });

    await runTest('20. Slow durable write is strictly awaited before HTTP 201 and Lead event', async () => {
      const slowBackend = new InMemoryTransactionalBackend();
      slowBackend.faults.writeDelayMs = 150;
      const { app: slowApp, orderStore: slowStore } = createBoricartApp({
        dataDir,
        uploadsDir,
        customProductsPath,
        orderStoreOptions: { backendMode: 'memory_test_fixture', backend: slowBackend },
        disableAiCalls: true,
        authDeps,
      });
      const srv = slowApp.listen(0, '127.0.0.1');
      await new Promise<void>((resolve) => srv.once('listening', resolve));
      const slowBase = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      try {
        const t0 = Date.now();
        const res = await fetch(`${slowBase}/api/orders/public`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'idem-slow-write-001' },
          body: JSON.stringify({
            customerName: 'Slow Write User',
            phone: '08055559876',
            state: 'Lagos',
            city: 'Yaba',
            deliveryAddress: '22 Latency Test Road, Yaba',
            items: [{ productId: 'test-low-10000', quantity: 1 }],
          }),
        });
        const elapsedMs = Date.now() - t0;
        assert.strictEqual(res.status, 201);
        assert.ok(elapsedMs >= 135, `Expected HTTP response to await slow commit (>=135ms), took ${elapsedMs}ms`);
        const body = await res.json();
        assert.ok(body.order.trackingLeadEventId);
        // Must ALREADY exist durably the instant HTTP resolves
        const persisted = await slowStore.getById(body.order.id);
        assert.ok(persisted, 'Order must already be persisted before HTTP 201 resolves');
        assert.strictEqual(persisted.orderNumber, body.order.orderNumber);
      } finally {
        srv.close();
      }
    });

    await runTest('21. Two independent instances racing same nonce, same idempotency key & conflicting assignment + replay after restart', async () => {
      const clusterBackend = new InMemoryTransactionalBackend();
      const mappings = [
        {
          externalKey: 'premium-combo-offer',
          productId: 'test-premium-bundle',
          allowedSources: ['shopatboricart.com.ng' as const],
          offerType: 'premium_bundle' as const,
          requirePackageOffer: true,
          allowedPackageIds: ['pkg-premium-2x'],
          label: 'Synthetic Premium Combo Offer',
        },
      ];
      const makeInstance = () =>
        createBoricartApp({
          dataDir,
          uploadsDir,
          customProductsPath,
          orderStoreOptions: { backendMode: 'memory_test_fixture', backend: clusterBackend },
          intakeSecret: TEST_INTAKE_SECRET,
          sourceMappings: mappings,
          disableAiCalls: true,
          authDeps,
        });

      const instA = makeInstance();
      const instB = makeInstance();
      const srvA = instA.app.listen(0, '127.0.0.1');
      const srvB = instB.app.listen(0, '127.0.0.1');
      await Promise.all([
        new Promise<void>((r) => srvA.once('listening', r)),
        new Promise<void>((r) => srvB.once('listening', r)),
      ]);
      const baseA = `http://127.0.0.1:${(srvA.address() as AddressInfo).port}`;
      const baseB = `http://127.0.0.1:${(srvB.address() as AddressInfo).port}`;

      try {
        // A) Race two instances with identical idempotency key
        const checkoutPayload = JSON.stringify({
          customerName: 'Race Checkout User',
          phone: '08077770001',
          state: 'Lagos',
          city: 'Ikeja',
          deliveryAddress: '7 Concurrency Avenue, Ikeja',
          items: [{ productId: 'test-low-10000', quantity: 1 }],
        });
        const [r1, r2] = await Promise.all([
          fetch(`${baseA}/api/orders/public`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'race-idem-shared-01' },
            body: checkoutPayload,
          }),
          fetch(`${baseB}/api/orders/public`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'race-idem-shared-01' },
            body: checkoutPayload,
          }),
        ]);
        const statuses = [r1.status, r2.status].sort();
        assert.deepStrictEqual(statuses, [200, 201], `Expected [200, 201] from concurrent idempotency race, got ${statuses}`);
        const b1 = await r1.json();
        const b2 = await r2.json();
        assert.strictEqual(b1.order.orderNumber, b2.order.orderNumber);
        assert.strictEqual(b1.order.trackingLeadEventId, b2.order.trackingLeadEventId);
        const dupBody = b1.duplicate ? b1 : b2;
        assert.strictEqual(dupBody.lookupToken, undefined, 'Duplicate retry must not disclose lookupToken');
        assert.strictEqual(dupBody.order.phone, undefined, 'Duplicate retry must not disclose phone');
        assert.strictEqual((await instA.orderStore.getAll()).length, 1);

        // B) Race two instances with identical signed webhook nonce
        const nowSec = String(Math.floor(Date.now() / 1000));
        const sharedNonce = crypto.randomBytes(16).toString('hex');
        const webhookBody = JSON.stringify({
          externalOrderId: 'SB-RACE-NONCE-1',
          customerName: 'Race Webhook Buyer',
          phone: '08077770002',
          state: 'FCT - Abuja',
          city: 'Wuse',
          deliveryAddress: '99 Race Close, Wuse, Abuja',
          items: [{ externalOfferKey: 'premium-combo-offer', packageId: 'pkg-premium-2x', quantity: 1 }],
        });
        const sig = computeIntakeSignature(TEST_INTAKE_SECRET, nowSec, sharedNonce, webhookBody);
        const hdrs = {
          'Content-Type': 'application/json',
          'X-Boricart-Source': 'shopatboricart.com.ng',
          'X-Boricart-Timestamp': nowSec,
          'X-Boricart-Nonce': sharedNonce,
          'X-Boricart-Signature': sig,
        };
        const [w1, w2] = await Promise.all([
          fetch(`${baseA}/api/integrations/shopatboricart/orders`, { method: 'POST', headers: hdrs, body: webhookBody }),
          fetch(`${baseB}/api/integrations/shopatboricart/orders`, { method: 'POST', headers: hdrs, body: webhookBody }),
        ]);
        const wStatuses = [w1.status, w2.status].sort();
        assert.deepStrictEqual(wStatuses, [201, 409], `Expected [201, 409] from concurrent nonce race, got ${wStatuses}`);

        // C) Race two instances attempting conflicting CRM assignment on the same order
        const targetOrderId = b1.order.id;
        const [a1, a2] = await Promise.all([
          fetch(`${baseA}/api/orders/${targetOrderId}/crm`, {
            method: 'PATCH',
            headers: authHeader('tok-dispatcher'),
            body: JSON.stringify({
              assignedAgentUid: 'agent-race-a',
              assignedAgentName: 'Agent Race A',
              expectedAssignedUid: '',
              expectedVersion: 1,
            }),
          }),
          fetch(`${baseB}/api/orders/${targetOrderId}/crm`, {
            method: 'PATCH',
            headers: authHeader('tok-dispatcher'),
            body: JSON.stringify({
              assignedAgentUid: 'agent-race-b',
              assignedAgentName: 'Agent Race B',
              expectedAssignedUid: '',
              expectedVersion: 1,
            }),
          }),
        ]);
        const aStatuses = [a1.status, a2.status].sort();
        assert.deepStrictEqual(aStatuses, [200, 409], `Expected [200, 409] from assignment version race, got ${aStatuses}`);

        // D) Simulated restart: brand new instance C attached to same durable backend rejects nonce replay & deduplicates idempotency
        const instC = makeInstance();
        const srvC = instC.app.listen(0, '127.0.0.1');
        await new Promise<void>((r) => srvC.once('listening', r));
        const baseC = `http://127.0.0.1:${(srvC.address() as AddressInfo).port}`;
        try {
          const rRestartNonce = await fetch(`${baseC}/api/integrations/shopatboricart/orders`, {
            method: 'POST',
            headers: hdrs,
            body: webhookBody,
          });
          assert.strictEqual(rRestartNonce.status, 409, 'Nonce replay must still be blocked after restart');

          const rRestartIdem = await fetch(`${baseC}/api/orders/public`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'race-idem-shared-01' },
            body: checkoutPayload,
          });
          assert.strictEqual(rRestartIdem.status, 200);
          const restartJson = await rRestartIdem.json();
          assert.strictEqual(restartJson.duplicate, true);
          assert.strictEqual(restartJson.order.orderNumber, b1.order.orderNumber);
          assert.strictEqual(restartJson.lookupToken, undefined);
        } finally {
          srvC.close();
        }
      } finally {
        srvA.close();
        srvB.close();
      }
    });

    await runTest('22. Paid Purchase outbox lifecycle: claim -> fail retry backoff -> reclaim -> confirm -> already_sent', async () => {
      const outboxBackend = new InMemoryTransactionalBackend();
      const { app: oApp, orderStore: oStore } = createBoricartApp({
        dataDir,
        uploadsDir,
        customProductsPath,
        orderStoreOptions: { backendMode: 'memory_test_fixture', backend: outboxBackend },
        disableAiCalls: true,
        authDeps,
      });
      const srv = oApp.listen(0, '127.0.0.1');
      await new Promise<void>((r) => srv.once('listening', r));
      const oBase = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      try {
        const rCreate = await fetch(`${oBase}/api/orders/public`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'outbox-order-001' },
          body: JSON.stringify({
            customerName: 'Outbox Test Buyer',
            phone: '08088881111',
            state: 'Lagos',
            city: 'Ikeja',
            deliveryAddress: '15 Outbox Drive, Ikeja',
            items: [{ productId: 'test-high-25000', quantity: 1 }],
          }),
        });
        const orderId = (await rCreate.json()).order.id;

        // Mark verified paid -> outbox entry auto-created durably as pending
        await fetch(`${oBase}/api/orders/${orderId}`, {
          method: 'PATCH',
          headers: authHeader('tok-admin'),
          body: JSON.stringify({ paymentStatus: 'paid', status: 'delivered' }),
        });

        const claim1 = await oStore.claimPurchaseEvent(orderId, 'worker-1', { nowMs: 1_000_000 });
        assert.strictEqual(claim1.status, 'claimed');

        // Concurrent claim while lease active -> currently_claimed
        const claimWhileLeased = await oStore.claimPurchaseEvent(orderId, 'worker-2', { nowMs: 1_001_000 });
        assert.strictEqual(claimWhileLeased.status, 'currently_claimed');

        // Simulate transient dispatch failure with 60s retry delay
        const failed = await oStore.recordPurchaseEventFailure(orderId, 'network timeout', {
          nowMs: 1_002_000,
          retryDelayMs: 60_000,
        });
        assert.strictEqual(failed?.status, 'failed_retryable');

        // Too early retry rejected
        const tooEarly = await oStore.claimPurchaseEvent(orderId, 'worker-2', { nowMs: 1_010_000 });
        assert.strictEqual(tooEarly.status, 'not_ready_retry');

        // After backoff elapses -> reclaim succeeds with incremented attempts
        const claim2 = await oStore.claimPurchaseEvent(orderId, 'worker-2', { nowMs: 1_070_000 });
        assert.strictEqual(claim2.status, 'claimed');
        if (claim2.status === 'claimed') {
          assert.strictEqual(claim2.outbox.attempts, 2);
        }

        // Confirm sent
        const sent = await oStore.confirmPurchaseEventSent(orderId, 'dev_dry_run_ok');
        assert.strictEqual(sent?.status, 'sent');

        // Duplicate claim returns already_sent
        const afterSent = await oStore.claimPurchaseEvent(orderId, 'worker-3', { nowMs: 2_000_000 });
        assert.strictEqual(afterSent.status, 'already_sent');
      } finally {
        srv.close();
      }
    });

    await runTest('23. Nonce expiry purge & invalid ORDERS_STORAGE_BACKEND fail-closed', async () => {
      const nonceRes1 = await orderStore.reserveNonce('shopatboricart.com.ng:exp-nonce-0001', 15_000, 100_000);
      assert.strictEqual(nonceRes1, true);
      const nonceDup = await orderStore.reserveNonce('shopatboricart.com.ng:exp-nonce-0001', 15_000, 105_000);
      assert.strictEqual(nonceDup, false);
      const purged = await orderStore.purgeExpiredNonces(200_000);
      assert.ok(purged >= 1, 'Expected expired nonce to be purged');

      const prevEnv = process.env.ORDERS_STORAGE_BACKEND;
      process.env.ORDERS_STORAGE_BACKEND = 'totally_invalid_backend';
      try {
        const { app: badApp } = createBoricartApp({
          dataDir,
          uploadsDir,
          customProductsPath,
          disableAiCalls: true,
          authDeps,
        });
        const srv = badApp.listen(0, '127.0.0.1');
        await new Promise<void>((r) => srv.once('listening', r));
        const badBase = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
        try {
          const rBad = await fetch(`${badBase}/api/orders`, { headers: authHeader('tok-admin') });
          assert.strictEqual(rBad.status, 503);
          assert.strictEqual((await rBad.json()).code, 'STORAGE_NOT_CONFIGURED');
        } finally {
          srv.close();
        }
      } finally {
        if (prevEnv === undefined) delete process.env.ORDERS_STORAGE_BACKEND;
        else process.env.ORDERS_STORAGE_BACKEND = prevEnv;
      }
    });

    await runTest('24. Dev pixel dispatch suppression & zero fabricated fallback reviews', async () => {
      assert.strictEqual(
        isPixelDispatchSuppressed(),
        true,
        'Live pixel calls must be suppressed in non-production / test runs'
      );
      assert.strictEqual(
        NATIONWIDE_VERIFIED_REVIEWS.length,
        0,
        'Verified reviews fallback must never fabricate fake reviews'
      );
    });

    await runTest('25. Single Offer flat ₦5,000 all 36 states + FCT & no state (<₦25k), ₦25k free, ₦22k bundle free & WhatsApp/support config', async () => {
      assert.strictEqual(SERVER_FREE_DELIVERY_THRESHOLD, 25000);
      assert.strictEqual(CLIENT_FREE_DELIVERY_THRESHOLD, 25000);
      assert.strictEqual(SERVER_STANDARD_DELIVERY_FEE, 5000);
      assert.strictEqual(CLIENT_STANDARD_DELIVERY_FEE, 5000);
      assert.strictEqual(DEFAULT_SETTINGS.freeDeliveryThreshold, 25000);
      assert.strictEqual(DEFAULT_SETTINGS.deliveryFee, 5000);
      assert.strictEqual(DEFAULT_SETTINGS.lagosDeliveryFee, 5000);
      assert.strictEqual(DEFAULT_SETTINGS.nationwideDeliveryFee, 5000);

      // Verify ALL 36 Nigerian states + FCT - Abuja + unselected state ('') return exact flat ₦5,000 at ₦24,999 and ₦0 at ₦25,000
      const allStatesAndEmpty = ['', ...NIGERIAN_STATES];
      assert.strictEqual(NIGERIAN_STATES.length, 37, 'Expected all 36 Nigerian states + FCT - Abuja');
      for (const stateName of allStatesAndEmpty) {
        const cBelow = evaluateDeliveryPolicy(24999, DEFAULT_SETTINGS, lowPriceProduct as any, stateName);
        const sBelow = evaluateServerDeliveryPolicy(24999, DEFAULT_SETTINGS, lowPriceProduct as any, stateName);
        assert.strictEqual(cBelow.deliveryFee, 5000, `Client 24,999 fee mismatch for state "${stateName}"`);
        assert.strictEqual(sBelow.deliveryFee, 5000, `Server 24,999 fee mismatch for state "${stateName}"`);
        assert.strictEqual(cBelow.isEligibleForBoricartDelivery, false);

        const cExact = evaluateDeliveryPolicy(25000, DEFAULT_SETTINGS, lowPriceProduct as any, stateName);
        const sExact = evaluateServerDeliveryPolicy(25000, DEFAULT_SETTINGS, lowPriceProduct as any, stateName);
        assert.strictEqual(cExact.deliveryFee, 0, `Client 25,000 free mismatch for state "${stateName}"`);
        assert.strictEqual(sExact.deliveryFee, 0, `Server 25,000 free mismatch for state "${stateName}"`);
        assert.strictEqual(cExact.isEligibleForBoricartDelivery, true);
      }

      // Even if legacy StoreSettings has stale variable fees (Lagos 2000, Nationwide 3500), calculations enforce flat ₦5,000
      const staleSettings = {
        ...DEFAULT_SETTINGS,
        deliveryFee: 2500,
        lagosDeliveryFee: 2000,
        nationwideDeliveryFee: 3500,
        freeDeliveryThreshold: 15000,
      };
      assert.strictEqual(evaluateDeliveryPolicy(20000, staleSettings as any, lowPriceProduct as any, 'Lagos').deliveryFee, 5000);
      assert.strictEqual(evaluateServerDeliveryPolicy(20000, staleSettings as any, lowPriceProduct as any, 'FCT - Abuja').deliveryFee, 5000);

      // HTTP public checkout at ₦20,000 (2x test-low-10000) across Lagos & FCT - Abuja incurs exact flat ₦5,000 (< ₦25,000)
      for (const [idx, stName] of ['Lagos', 'FCT - Abuja'].entries()) {
        const resMid = await fetch(`${baseUrl}/api/orders/public`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': `idem-test-order-20000-flat5k-${idx}`,
          },
          body: JSON.stringify({
            customerName: 'Ngozi Eze',
            phone: `0801111222${idx}`,
            state: stName,
            city: stName === 'Lagos' ? 'Surulere' : 'Wuse 2',
            deliveryAddress: '14 Bode Thomas Street, Main District',
            items: [{ productId: 'test-low-10000', quantity: 2 }],
          }),
        });
        assert.strictEqual(resMid.status, 201);
        const midBody = await resMid.json();
        assert.strictEqual(midBody.order.subtotal, 20000);
        assert.strictEqual(midBody.order.deliveryFee, 5000, `₦20,000 Single Offer order in ${stName} must incur flat ₦5,000`);
        assert.strictEqual(midBody.order.totalAmount, 25000);
        assert.strictEqual(midBody.order.deliveryMode, 'self_arranged');
      }

      // Approved bundle < ₦25,000 (e.g. ₦22,000 QuickWipe 5-pack or offerMode='bundle') MUST retain free delivery (₦0) across all states
      const bundleUnder25k = {
        ...premiumBundleProduct,
        isFreeDelivery: true,
        promotionalPrice: 22000,
        regularPrice: 22000,
      };
      for (const stateName of ['', 'Lagos', 'FCT - Abuja', 'Oyo', 'Kano']) {
        const bundlePolicyServer = evaluateServerDeliveryPolicy(22000, DEFAULT_SETTINGS, bundleUnder25k as any, stateName);
        const bundlePolicyClient = evaluateCartDeliveryPolicy(
          [{ product: bundleUnder25k as any, quantity: 1 }],
          22000,
          DEFAULT_SETTINGS,
          stateName
        );
        assert.strictEqual(bundlePolicyServer.deliveryFee, 0);
        assert.strictEqual(bundlePolicyServer.deliveryMode, 'free_delivery');
        assert.strictEqual(bundlePolicyClient.deliveryFee, 0);
        assert.strictEqual(bundlePolicyClient.isEligibleForBoricartDelivery, true);
      }

      // WhatsApp cart quote wording reflects flat ₦5,000 below threshold and Free Nationwide Delivery on ₦22k bundle
      const waSingleUrl = decodeURIComponent(
        generateWhatsAppUrl({
          cartItems: [{ product: lowPriceProduct as any, quantity: 1 }],
          subtotal: 10000,
        })
      );
      assert.ok(waSingleUrl.includes('5,000'), 'WhatsApp cart quote below ₦25,000 must state ₦5,000 flat fee');
      assert.ok(!/Location-Based/i.test(waSingleUrl), 'WhatsApp cart quote must not use old Location-Based phrasing');

      const waBundleUrl = decodeURIComponent(
        generateWhatsAppUrl({
          cartItems: [{ product: bundleUnder25k as any, quantity: 1 }],
          subtotal: 22000,
        })
      );
      assert.ok(/Free Nationwide Doorstep Delivery/i.test(waBundleUrl), 'WhatsApp cart quote for ₦22k bundle must state Free delivery');

      // Official Boricart support contact config
      assert.strictEqual(SUPPORT_PHONE_DISPLAY, '07073917746');
      assert.strictEqual(SUPPORT_PHONE_E164, '+2347073917746');
      assert.strictEqual(SUPPORT_WHATSAPP_DIGITS, '2347073917746');
      assert.strictEqual(SUPPORT_WA_ME_URL, 'https://wa.me/2347073917746');
      assert.strictEqual(SUPPORT_TEL_HREF, 'tel:+2347073917746');
      assert.strictEqual(resolveSupportPhoneDisplay('2348000000000'), '07073917746');
      assert.strictEqual(resolveSupportWhatsAppNumber('+2348140008921'), '+2347073917746');
    });
  } finally {
    server.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  const failed = results.filter((r) => !r.passed);
  console.log(`\nSecurity test summary: ${results.length - failed.length}/${results.length} passed.`);
  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
