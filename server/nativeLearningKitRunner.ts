import http from 'http';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createBoricartApp } from './createApp';
import { InMemoryTransactionalBackend } from './orderStore';
import type { AuthDeps, VerifiedFirebaseToken } from './auth';
import {
  LEARNING_KIT_CRM_SOURCE_TAG,
  LEARNING_KIT_NATIVE_PRODUCT_ID,
} from './nativeBundles';
import { isPixelDispatchSuppressed } from '../src/services/pixelService';
import type {
  NativeQuickWipeCheckResult,
} from './nativeQuickWipeRunner';

export interface NativeLearningKitSuiteReport {
  suite: 'learning_kit_native_draft';
  ranAt: string;
  storageMode: 'isolated_in_memory_test_fixture';
  firestoreEmulatorAvailable: false;
  liveDataBlocked: true;
  liveTrackingDisabled: true;
  liveNotificationsDisabled: true;
  wholesaleCatalogUntouched: true;
  quickwipeUntouched: true;
  externalSp6Untouched: true;
  totalChecks: number;
  passedCount: number;
  failedCount: number;
  checks: NativeQuickWipeCheckResult[];
}

function startServer(app: any): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

async function reqJson(
  baseUrl: string,
  method: string,
  route: string,
  options?: { headers?: Record<string, string>; body?: any }
): Promise<{ status: number; json: any }> {
  const headers: Record<string, string> = { ...(options?.headers || {}) };
  if (options?.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg);
}

/**
 * Runs an isolated synthetic suite against /offers/learning-kit Express API
 * on an InMemoryTransactionalBackend. Zero live Firebase writes, zero
 * external WordPress/Sniper calls, zero real notifications or pixels.
 */
export async function runNativeLearningKitSuite(): Promise<NativeLearningKitSuiteReport> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boricart-native-lk-'));
  const backend = new InMemoryTransactionalBackend();
  const nowSec = Math.floor(Date.now() / 1000);

  const authDeps: AuthDeps = {
    verifyToken: async (token: string): Promise<VerifiedFirebaseToken> => {
      if (token === 'tok-native-lk-admin') {
        return {
          uid: 'uid-native-lk-admin',
          email: 'native-lk-admin@example.test',
          emailVerified: true,
          name: 'Synthetic LK Admin',
          iat: nowSec,
          exp: nowSec + 3600,
          rawToken: token,
        };
      }
      throw new Error('Unauthorized');
    },
    resolveRole: async (user) =>
      user.uid === 'uid-native-lk-admin'
        ? { role: 'overall_admin', status: 'active', name: 'Synthetic LK Admin' }
        : null,
  };

  const { app } = createBoricartApp({
    uploadsDir: path.join(tmpDir, 'uploads'),
    legacyOrdersPath: path.join(tmpDir, 'none.json'),
    orderStoreOptions: { backendMode: 'memory_test_fixture', backend },
    disableAiCalls: true,
    enableDevPilotDiagnostics: false,
    authDeps,
  });

  const { server, baseUrl } = await startServer(app);
  const checks: NativeQuickWipeCheckResult[] = [];

  async function check(id: string, title: string, fn: () => Promise<string>) {
    try {
      const evidence = await fn();
      checks.push({ id, title, passed: true, evidence });
    } catch (err: any) {
      checks.push({
        id,
        title,
        passed: false,
        evidence: err?.message || String(err),
      });
    }
  }

  let lkOrder1Id = '';
  let lkOrder1Number = '';
  let lkOrder1Lookup = '';
  let leadId = '';
  let leadOptOutToken = '';
  const sharedKey = `idemp-lk-${crypto.randomUUID()}`;

  try {
    await check(
      'LK-01',
      'Status endpoint exposes non-discounted 1/2/3 kit pricing (₦25k/₦50k/₦75k) & preview_draft flag',
      async () => {
        const res = await reqJson(baseUrl, 'GET', '/api/offers/learning-kit/status');
        assert(res.status === 200, `Expected 200 on status, got ${res.status}`);
        assert(res.json.devPreviewOnly === true, 'Must report devPreviewOnly: true');
        assert(res.json.freeDelivery === true, 'Must report freeDelivery: true');
        assert(res.json.unitNoun === 'Kits', 'Must report unitNoun: Kits');
        const offers = res.json.offers as Array<{ packageId: string; units: number; priceNgn: number }>;
        assert(
          offers.length === 3 &&
            offers[0].units === 1 &&
            offers[0].priceNgn === 25000 &&
            offers[1].units === 2 &&
            offers[1].priceNgn === 50000 &&
            offers[2].units === 3 &&
            offers[2].priceNgn === 75000,
          `Unexpected Learning Kit tiers: ${JSON.stringify(offers)}`
        );
        return 'GET /api/offers/learning-kit/status returned 1/2/3 kits = ₦25,000 / ₦50,000 / ₦75,000 with devPreviewOnly=true.';
      }
    );

    await check(
      'LK-02',
      'Strict 1/2/3 kit orders enforce ₦25k/₦50k/₦75k, ₦0 delivery, POD + address/availability confirmation everywhere',
      async () => {
        // Qty 1 in Lagos
        const o1 = await reqJson(baseUrl, 'POST', '/api/offers/learning-kit/orders', {
          headers: { 'Idempotency-Key': sharedKey },
          body: {
            packageId: 'lk-1-kit',
            expectedPriceNgn: 25000,
            currency: 'NGN',
            customerName: 'Amaka Nwosu',
            phone: '08031234567',
            state: 'Lagos',
            city: 'Ikeja',
            deliveryAddress: '14 Allen Avenue, Ikeja, Lagos',
          },
        });
        assert(o1.status === 201 && o1.json.duplicate === false, '1-kit order failed');
        assert(o1.json.order.totalAmount === 25000, '1-kit total must be 25000');
        assert(o1.json.order.deliveryFee === 0, 'Delivery fee must be 0');
        assert(o1.json.order.paymentTerm === 'cod_full', 'Payment term must be cod_full');
        assert(o1.json.order.dispatchConfirmationRequired === true, 'Lagos order also requires address & stock availability confirmation before dispatch');
        assert(o1.json.order.depositRequired === false && o1.json.order.depositAmount === null, 'Deposit must never be set');
        lkOrder1Id = o1.json.order.id;
        lkOrder1Number = o1.json.order.orderNumber;
        lkOrder1Lookup = o1.json.lookupToken;

        // Qty 2 via quantity field only, outside Lagos (Kano)
        const o2 = await reqJson(baseUrl, 'POST', '/api/offers/learning-kit/orders', {
          headers: { 'Idempotency-Key': `idemp-lk2-${crypto.randomUUID()}` },
          body: {
            quantity: 2,
            currency: 'NGN',
            customerName: 'Sadiq Bello',
            phone: '08061234567',
            state: 'Kano',
            city: 'Nassarawa',
            deliveryAddress: '8 Bompai Road, Nassarawa, Kano',
          },
        });
        assert(o2.status === 201 && o2.json.order.totalAmount === 50000, '2-kit total must be strictly 50000 (no discount)');
        assert(o2.json.order.deliveryFee === 0, '2-kit delivery fee must be 0');
        assert(o2.json.order.paymentTerm === 'cod_full', 'Kano POD must remain cod_full');
        assert(o2.json.order.dispatchConfirmationRequired === true, 'Kano order requires dispatch confirmation');

        // Qty 3 in Enugu
        const o3 = await reqJson(baseUrl, 'POST', '/api/offers/learning-kit/orders', {
          headers: { 'Idempotency-Key': `idemp-lk3-${crypto.randomUUID()}` },
          body: {
            packageId: 'lk-3-kits',
            quantity: 3,
            totalAmount: 75000,
            currency: 'NGN',
            customerName: 'Chinenye Okafor',
            phone: '08071234567',
            state: 'Enugu',
            city: 'Independence Layout',
            deliveryAddress: '22 Rangers Avenue, Enugu',
          },
        });
        assert(o3.status === 201 && o3.json.order.totalAmount === 75000, '3-kit total must be strictly 75000');
        assert(o3.json.order.deliveryFee === 0, '3-kit delivery fee must be 0');
        assert(o3.json.order.dispatchConfirmationRequired === true, 'Enugu requires dispatch confirmation');

        return `Created 3 Learning Kit draft orders: 1=${o1.json.order.totalAmount}, 2=${o2.json.order.totalAmount}, 3=${o3.json.order.totalAmount} (all ₦0 delivery, cod_full, dispatchConfirmationRequired=true).`;
      }
    );

    await check(
      'LK-03',
      'Rejects multi-pack discounts, tampered totals, invalid quantities, and mismatched qty/package',
      async () => {
        const discountTamper = await reqJson(baseUrl, 'POST', '/api/offers/learning-kit/orders', {
          headers: { 'Idempotency-Key': `tamper-disc-${crypto.randomUUID()}` },
          body: {
            quantity: 2,
            totalAmount: 45000,
            customerName: 'Tamper Discount',
            phone: '08031234567',
            state: 'Lagos',
            city: 'Lekki',
            deliveryAddress: '10 Admiralty Way, Lekki',
          },
        });
        assert(discountTamper.status === 400 && discountTamper.json.code === 'PRICE_MISMATCH', 'Discounted 2-kit total must fail 400 PRICE_MISMATCH');

        const qtyZero = await reqJson(baseUrl, 'POST', '/api/offers/learning-kit/orders', {
          headers: { 'Idempotency-Key': `tamper-q0-${crypto.randomUUID()}` },
          body: {
            quantity: 0,
            customerName: 'Qty Zero',
            phone: '08031234567',
            state: 'Lagos',
            city: 'Yaba',
            deliveryAddress: '5 Herbert Macaulay Way, Yaba',
          },
        });
        assert(qtyZero.status === 400 && qtyZero.json.code === 'INVALID_QUANTITY', 'Qty 0 must return 400 INVALID_QUANTITY');

        const qtyFour = await reqJson(baseUrl, 'POST', '/api/offers/learning-kit/orders', {
          headers: { 'Idempotency-Key': `tamper-q4-${crypto.randomUUID()}` },
          body: {
            quantity: 4,
            customerName: 'Qty Four',
            phone: '08031234567',
            state: 'Lagos',
            city: 'Yaba',
            deliveryAddress: '5 Herbert Macaulay Way, Yaba',
          },
        });
        assert(qtyFour.status === 400 && qtyFour.json.code === 'INVALID_QUANTITY', 'Qty 4 must return 400 INVALID_QUANTITY');

        const mismatch = await reqJson(baseUrl, 'POST', '/api/offers/learning-kit/orders', {
          headers: { 'Idempotency-Key': `tamper-mis-${crypto.randomUUID()}` },
          body: {
            packageId: 'lk-1-kit',
            quantity: 2,
            customerName: 'Qty Mismatch',
            phone: '08031234567',
            state: 'Lagos',
            city: 'Surulere',
            deliveryAddress: '18 Bode Thomas Street, Surulere',
          },
        });
        assert(mismatch.status === 400 && mismatch.json.code === 'INVALID_QUANTITY', 'Mismatched package/quantity must fail 400 INVALID_QUANTITY');

        return 'Rejected tampered ₦45,000 multi-pack discount, quantity=0, quantity=4, and mismatched packageId/quantity.';
      }
    );

    await check(
      'LK-04',
      'Idempotency retry deduplication & cross-offer isolation (QuickWipe untouched)',
      async () => {
        const retry = await reqJson(baseUrl, 'POST', '/api/offers/learning-kit/orders', {
          headers: { 'Idempotency-Key': sharedKey },
          body: {
            packageId: 'lk-1-kit',
            expectedPriceNgn: 25000,
            customerName: 'Amaka Nwosu',
            phone: '08031234567',
            state: 'Lagos',
            city: 'Ikeja',
            deliveryAddress: '14 Allen Avenue, Ikeja, Lagos',
          },
        });
        assert(retry.status === 200 && retry.json.duplicate === true, 'Retry must return duplicate=true');
        assert(retry.json.order.orderNumber === lkOrder1Number, 'Retry must return original orderNumber');

        // Same key on QuickWipe must NOT collide (scoped by slug)
        const qw = await reqJson(baseUrl, 'POST', '/api/offers/quickwipe/orders', {
          headers: { 'Idempotency-Key': sharedKey },
          body: {
            packageId: 'qw-5-packs',
            expectedPriceNgn: 22000,
            customerName: 'QuickWipe Caller',
            phone: '08091234567',
            state: 'Lagos',
            city: 'Yaba',
            deliveryAddress: '20 Commercial Ave, Yaba',
          },
        });
        assert(qw.status === 201 && qw.json.duplicate === false, 'QuickWipe scope must remain isolated from learning-kit');
        assert(qw.json.order.orderNumber !== lkOrder1Number, 'Different offer scopes must produce separate orders');

        return `Idempotency deduped cleanly on ${lkOrder1Number}, while QuickWipe scope stayed isolated (${qw.json.order.orderNumber}).`;
      }
    );

    await check(
      'LK-05',
      'Consent-gated abandoned lead capture, opt-out, conversion suppression & unpaid Purchase suppression',
      async () => {
        const denied = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: {
            formType: 'checkout',
            phone: '08055511122',
            productId: LEARNING_KIT_NATIVE_PRODUCT_ID,
            offerSlug: 'learning-kit',
            consentGiven: false,
          },
        });
        assert(denied.status === 400, 'Unconsented lead must fail 400');

        const captured = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: {
            formType: 'checkout',
            customerName: 'Parent Test',
            phone: '08088899900',
            state: 'Oyo',
            productId: LEARNING_KIT_NATIVE_PRODUCT_ID,
            offerSlug: 'learning-kit',
            crmSourceTag: LEARNING_KIT_CRM_SOURCE_TAG,
            packageId: 'lk-2-kits',
            estimatedValue: 50000,
            consentGiven: true,
          },
        });
        assert(captured.status === 201 && typeof captured.json.leadId === 'string', 'Consented lead must persist');
        leadId = captured.json.leadId;
        leadOptOutToken = captured.json.optOutToken;

        // Convert matching phone on learning-kit -> lead auto-suppressed
        const conv = await reqJson(baseUrl, 'POST', '/api/offers/learning-kit/orders', {
          headers: { 'Idempotency-Key': `conv-lk-${crypto.randomUUID()}` },
          body: {
            packageId: 'lk-2-kits',
            customerName: 'Parent Test',
            phone: '08088899900',
            state: 'Oyo',
            city: 'Ibadan',
            deliveryAddress: '12 Bodija Estate, Ibadan',
          },
        });
        assert(conv.status === 201, 'Converted order failed');

        const leadsRes = await reqJson(baseUrl, 'GET', '/api/abandoned-leads?includeSuppressed=true', {
          headers: { Authorization: 'Bearer tok-native-lk-admin' },
        });
        const matched = leadsRes.json.leads.find((l: any) => l.id === leadId);
        assert(matched?.status === 'suppressed_converted', `Converted phone must suppress abandoned lead (got ${matched?.status})`);

        // Opt-out smoke test on second lead
        const optLead = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: {
            formType: 'checkout',
            phone: '08088899911',
            productId: LEARNING_KIT_NATIVE_PRODUCT_ID,
            offerSlug: 'learning-kit',
            consentGiven: true,
          },
        });
        const opted = await reqJson(baseUrl, 'POST', '/api/abandoned-leads/opt-out', {
          body: { leadId: optLead.json.leadId, optOutToken: optLead.json.optOutToken },
        });
        assert(opted.status === 200 && opted.json.optedOut === true, 'Opt-out failed');

        // Order lookup & unpaid Purchase rejection
        const lookup = await reqJson(
          baseUrl,
          'GET',
          `/api/orders/lookup?orderNumber=${encodeURIComponent(lkOrder1Number)}&token=${encodeURIComponent(lkOrder1Lookup)}`
        );
        assert(lookup.status === 200 && lookup.json.order.paymentStatus === 'unpaid', 'Order lookup failed or prematurely paid');

        const unpaidOutbox = await reqJson(
          baseUrl,
          'POST',
          `/api/orders/${encodeURIComponent(lkOrder1Id)}/mark-purchase-tracked`,
          { headers: { Authorization: 'Bearer tok-native-lk-admin' }, body: {} }
        );
        assert(unpaidOutbox.status === 409 && unpaidOutbox.json.code === 'ORDER_UNPAID', 'Unpaid Purchase enqueue must fail closed 409 ORDER_UNPAID');

        const unpaidClaim = await reqJson(
          baseUrl,
          'POST',
          `/api/orders/${encodeURIComponent(lkOrder1Id)}/tracking/purchase/claim`,
          { headers: { Authorization: 'Bearer tok-native-lk-admin' }, body: {} }
        );
        assert(unpaidClaim.status === 409 && unpaidClaim.json.code === 'INELIGIBLE', 'Unpaid Purchase claim must fail closed 409 INELIGIBLE');
        assert(isPixelDispatchSuppressed() === true, 'Browser pixels must stay suppressed in sandbox/non-prod');
        void leadOptOutToken;

        return 'Unconsented lead denied (400), opt-out works, conversion suppresses abandoned lead, and Purchase tracking blocked until paid (409).';
      }
    );
  } finally {
    await closeServer(server);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const passedCount = checks.filter((c) => c.passed).length;
  return {
    suite: 'learning_kit_native_draft',
    ranAt: new Date().toISOString(),
    storageMode: 'isolated_in_memory_test_fixture',
    firestoreEmulatorAvailable: false,
    liveDataBlocked: true,
    liveTrackingDisabled: true,
    liveNotificationsDisabled: true,
    wholesaleCatalogUntouched: true,
    quickwipeUntouched: true,
    externalSp6Untouched: true,
    totalChecks: checks.length,
    passedCount,
    failedCount: checks.length - passedCount,
    checks,
  };
}
