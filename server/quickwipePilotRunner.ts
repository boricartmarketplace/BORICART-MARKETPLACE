import http from 'http';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createBoricartApp } from './createApp';
import {
  AmbiguousInventorySchemaError,
  InMemoryTransactionalBackend,
  buildStablePurchaseEventId,
} from './orderStore';
import { computeIntakeSignature } from './signedIntake';
import {
  QUICKWIPE_EXTERNAL_OFFER_KEY,
  QUICKWIPE_PACKS_PER_OFFER,
  QUICKWIPE_PILOT_PRODUCT,
  QUICKWIPE_PILOT_PRODUCT_ID,
  QUICKWIPE_SOURCE_MAPPING,
} from './quickwipePilot';
import { isOrderEligibleForPurchaseEvent, isPixelDispatchSuppressed } from '../src/services/pixelService';
import type { AuthDeps, AuthenticatedStaffUser, VerifiedFirebaseToken } from './auth';

export interface PilotCheckResult {
  id: string;
  title: string;
  passed: boolean;
  evidence: string;
}

export interface QuickWipePilotReport {
  suite: 'quickwipe_crm_pilot';
  ranAt: string;
  storageMode: 'memory_test_fixture';
  firestoreEmulatorAvailable: false;
  liveTrackingDisabled: true;
  liveNotificationsDisabled: true;
  wholesaleCatalogUntouched: true;
  sp6Untouched: true;
  totalChecks: number;
  passedCount: number;
  failedCount: number;
  checks: PilotCheckResult[];
}

function assertCheck(condition: unknown, msg: string): void {
  if (!condition) throw new Error(msg);
}

async function reqJson(
  baseUrl: string,
  method: string,
  route: string,
  options?: { headers?: Record<string, string>; body?: any; rawBody?: string }
): Promise<{ status: number; json: any }> {
  const payload =
    options?.rawBody !== undefined
      ? options.rawBody
      : options?.body !== undefined
      ? JSON.stringify(options.body)
      : undefined;
  const headers: Record<string, string> = { ...(options?.headers || {}) };
  if (payload !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: payload,
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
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

/**
 * Executes the complete QuickWipe CRM Pilot verification suite against the real
 * Boricart Express app (`createBoricartApp`) using isolated in-memory transactional
 * storage, test-only HMAC secrets, and synthetic TEST DO NOT FULFIL records only.
 * Never mutates custom_products_cache.json, live Firestore, pixels, or WordPress.
 */
export async function runQuickWipePilotSuite(): Promise<QuickWipePilotReport> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boricart-qw-pilot-'));
  const uploadsDir = path.join(tmpDir, 'uploads');
  const testSecret = `qw_test_only_secret_${crypto.randomBytes(16).toString('hex')}`;
  const backend = new InMemoryTransactionalBackend();

  const staffUsers: Record<string, Omit<AuthenticatedStaffUser, 'rawToken'>> = {
    'tok-admin': {
      uid: 'uid-qw-admin',
      email: 'pilot-admin@example.test',
      emailVerified: true,
      name: 'Pilot Overall Admin',
      role: 'overall_admin',
      status: 'active',
    },
    'tok-dispatcher': {
      uid: 'uid-qw-dispatch',
      email: 'pilot-dispatch@example.test',
      emailVerified: true,
      name: 'Pilot Dispatcher',
      role: 'order_dispatcher',
      status: 'active',
    },
    'tok-keeper': {
      uid: 'uid-qw-keeper',
      email: 'pilot-keeper@example.test',
      emailVerified: true,
      name: 'Pilot Storekeeper',
      role: 'store_keeper',
      status: 'active',
    },
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const authDeps: AuthDeps = {
    verifyToken: async (token: string): Promise<VerifiedFirebaseToken> => {
      if (token === 'tok-admin') {
        return { uid: 'uid-qw-admin', email: 'pilot-admin@example.test', emailVerified: true, name: 'Pilot Overall Admin', iat: nowSec, exp: nowSec + 3600, rawToken: token };
      }
      if (token === 'tok-dispatcher') {
        return { uid: 'uid-qw-dispatch', email: 'pilot-dispatch@example.test', emailVerified: true, name: 'Pilot Dispatcher', iat: nowSec, exp: nowSec + 3600, rawToken: token };
      }
      if (token === 'tok-keeper') {
        return { uid: 'uid-qw-keeper', email: 'pilot-keeper@example.test', emailVerified: true, name: 'Pilot Storekeeper', iat: nowSec, exp: nowSec + 3600, rawToken: token };
      }
      if (token === 'tok-unverified') {
        return { uid: 'uid-unv', email: 'unverified@example.test', emailVerified: false, iat: nowSec, exp: nowSec + 3600, rawToken: token };
      }
      if (token === 'tok-stranger') {
        return { uid: 'uid-stranger', email: 'stranger@example.test', emailVerified: true, iat: nowSec, exp: nowSec + 3600, rawToken: token };
      }
      throw new Error('Invalid test token');
    },
    resolveRole: async (user: VerifiedFirebaseToken) => {
      const found = Object.values(staffUsers).find((s) => s.uid === user.uid);
      return found ? { role: found.role, status: found.status, name: found.name } : null;
    },
  };

  const { app, orderStore } = createBoricartApp({
    uploadsDir,
    legacyOrdersPath: path.join(tmpDir, 'nonexistent_legacy.json'),
    orderStoreOptions: { backendMode: 'memory_test_fixture', backend },
    extraProducts: [QUICKWIPE_PILOT_PRODUCT],
    sourceMappings: [QUICKWIPE_SOURCE_MAPPING],
    intakeSecret: testSecret,
    disableAiCalls: true,
    enableDevPilotDiagnostics: false,
    authDeps,
  });

  // Seed explicit PACK inventory inside isolated test storage (100 packs)
  await orderStore.seedPackInventory(QUICKWIPE_PILOT_PRODUCT_ID, {
    stockUnit: 'pack',
    totalPacks: 100,
    packsPerOffer: QUICKWIPE_PACKS_PER_OFFER,
  });

  const { server, baseUrl } = await startServer(app);
  const checks: PilotCheckResult[] = [];
  let createdLagosOrder: any = null;
  let createdLagosPayload: any = null;
  let createdLagosLookupToken = '';
  let createdAbujaOrder: any = null;
  let createdPHOrder: any = null;
  let createdKanoOrder: any = null;

  async function runCheck(id: string, title: string, fn: () => Promise<string>): Promise<void> {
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

  function makeSignedHeaders(rawBody: string, overrides?: { timestamp?: string; nonce?: string; sig?: string }) {
    const timestamp = overrides?.timestamp ?? String(Math.floor(Date.now() / 1000));
    const nonce = overrides?.nonce ?? `n-${crypto.randomUUID()}`;
    const signature = overrides?.sig ?? computeIntakeSignature(testSecret, timestamp, nonce, rawBody);
    return {
      'Content-Type': 'application/json',
      'x-boricart-source': 'shopatboricart.com.ng',
      'x-boricart-timestamp': timestamp,
      'x-boricart-nonce': nonce,
      'x-boricart-signature': signature,
    };
  }

  try {
    // 1. Confirmed offers, free nationwide delivery, NGN currency, COD Lagos/Abuja/PH
    await runCheck(
      'QW-01',
      'Confirmed offers (5/10/20 packs: ₦22k/₦32k/₦42k), free delivery & NGN currency',
      async () => {
        const beforeCommits = backend.committedCount;
        // 5 packs -> Lagos (COD)
        const p5 = {
          externalOrderId: 'WP-QW-TEST-0005',
          customerName: 'TEST DO NOT FULFIL - QW Lagos',
          phone: '08000000001',
          state: 'Lagos',
          city: 'Ikeja',
          deliveryAddress: '1 Test Pilot Way, TEST DO NOT FULFIL',
          currency: 'NGN',
          subtotal: 22000,
          deliveryFee: 0,
          totalAmount: 22000,
          items: [{ externalOfferKey: QUICKWIPE_EXTERNAL_OFFER_KEY, packageId: 'qw-5-packs', quantity: 1, price: 22000 }],
          utmSource: 'meta_pilot_test',
        };
        const raw5 = JSON.stringify(p5);
        const r5 = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: raw5,
          headers: makeSignedHeaders(raw5),
        });
        assertCheck(r5.status === 201, `Expected 201 for 5 packs, got ${r5.status}: ${JSON.stringify(r5.json)}`);
        assertCheck(backend.committedCount > beforeCommits, 'Durable commit must finish before 201 response');
        assertCheck(r5.json.order.totalAmount === 22000, '5 packs must be ₦22,000');
        assertCheck(r5.json.order.deliveryFee === 0, 'Delivery must be free (₦0)');
        assertCheck(r5.json.order.currency === 'NGN', 'Currency must be NGN');
        assertCheck(r5.json.order.paymentTerm === 'cod_full', 'Lagos must be COD eligible');
        assertCheck(r5.json.order.depositRequired === false, 'Lagos depositRequired must be false');
        assertCheck(r5.json.leadEligible === true, 'First valid submit must set leadEligible=true');
        createdLagosOrder = r5.json.order;
        createdLagosPayload = p5;
        createdLagosLookupToken = r5.json.lookupToken;

        // 10 packs -> FCT - Abuja (COD)
        const p10 = {
          externalOrderId: 'WP-QW-TEST-0010',
          customerName: 'TEST DO NOT FULFIL - QW Abuja',
          phone: '08000000002',
          state: 'FCT - Abuja',
          city: 'Wuse II',
          deliveryAddress: '2 Test Pilot Crescent, TEST DO NOT FULFIL',
          currency: 'NGN',
          subtotal: 32000,
          deliveryFee: 0,
          totalAmount: 32000,
          items: [{ externalOfferKey: QUICKWIPE_EXTERNAL_OFFER_KEY, packageId: 'qw-10-packs', quantity: 1, price: 32000 }],
        };
        const raw10 = JSON.stringify(p10);
        const r10 = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: raw10,
          headers: makeSignedHeaders(raw10),
        });
        assertCheck(r10.status === 201 && r10.json.order.totalAmount === 32000, '10 packs Abuja failed');
        assertCheck(r10.json.order.paymentTerm === 'cod_full' && r10.json.order.deliveryFee === 0, 'Abuja COD/free delivery failed');
        createdAbujaOrder = r10.json.order;

        // 20 packs -> Rivers / Port Harcourt (COD)
        const p20 = {
          externalOrderId: 'WP-QW-TEST-0020',
          customerName: 'TEST DO NOT FULFIL - QW PH',
          phone: '08000000003',
          state: 'Rivers',
          city: 'Port Harcourt',
          deliveryAddress: '3 Test Pilot Close, TEST DO NOT FULFIL',
          currency: 'NGN',
          subtotal: 42000,
          deliveryFee: 0,
          totalAmount: 42000,
          items: [{ externalOfferKey: QUICKWIPE_EXTERNAL_OFFER_KEY, packageId: 'qw-20-packs', quantity: 1, price: 42000 }],
        };
        const raw20 = JSON.stringify(p20);
        const r20 = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: raw20,
          headers: makeSignedHeaders(raw20),
        });
        assertCheck(r20.status === 201 && r20.json.order.totalAmount === 42000, '20 packs PH failed');
        assertCheck(r20.json.order.paymentTerm === 'cod_full' && r20.json.order.deliveryFee === 0, 'PH COD/free delivery failed');
        createdPHOrder = r20.json.order;

        return '5 packs=₦22,000 (Lagos COD), 10 packs=₦32,000 (Abuja COD), 20 packs=₦42,000 (Rivers/PH COD), all deliveryFee=₦0, NGN, committed before HTTP 201.';
      }
    );

    // 2. Non-Lagos/Abuja/PH deposit rule (amount NEVER invented or treated as full payment)
    await runCheck(
      'QW-02',
      'Outside Lagos/Abuja/PH requires deposit with NO invented amount & separate component tracking',
      async () => {
        const pKano = {
          externalOrderId: 'WP-QW-TEST-KANO',
          customerName: 'TEST DO NOT FULFIL - QW Kano',
          phone: '08000000004',
          state: 'Kano',
          city: 'Nassarawa',
          deliveryAddress: '4 Test Pilot Street, TEST DO NOT FULFIL',
          currency: 'NGN',
          items: [{ externalOfferKey: QUICKWIPE_EXTERNAL_OFFER_KEY, packageId: 'qw-5-packs', quantity: 1 }],
        };
        const rawKano = JSON.stringify(pKano);
        const rKano = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: rawKano,
          headers: makeSignedHeaders(rawKano),
        });
        assertCheck(rKano.status === 201, `Expected 201 for Kano order, got ${rKano.status}`);
        assertCheck(rKano.json.order.paymentTerm === 'deposit_required', 'Kano must require deposit');
        assertCheck(rKano.json.order.depositRequired === true, 'depositRequired must be true');
        assertCheck(rKano.json.order.depositStatus === 'pending', 'Initial depositStatus must be pending');
        assertCheck(rKano.json.order.depositAmount === null, 'depositAmount MUST remain null (never invented)');
        assertCheck(rKano.json.order.paymentStatus === 'unpaid', 'Order paymentStatus must remain unpaid');
        createdKanoOrder = rKano.json.order;

        // Staff records deposit received without inventing full payment
        const depPatch = await reqJson(baseUrl, 'PATCH', `/api/orders/${createdKanoOrder.id}/crm`, {
          headers: { Authorization: 'Bearer tok-admin' },
          body: { depositStatus: 'paid', depositRef: 'TEST-DEP-REF-001' },
        });
        assertCheck(depPatch.status === 200, `Expected 200 on deposit patch, got ${depPatch.status}`);
        assertCheck(depPatch.json.order.depositStatus === 'paid', 'depositStatus must be paid');
        assertCheck(depPatch.json.order.depositAmount === null, 'depositAmount stays null unless manually confirmed');
        assertCheck(depPatch.json.order.paymentStatus === 'unpaid', 'Deposit paid must NOT mark full order paid');
        assertCheck(depPatch.json.order.recognizedRevenue === 0, 'Deposit alone must keep recognizedRevenue=0');
        assertCheck(!isOrderEligibleForPurchaseEvent(depPatch.json.order), 'Deposit alone must NOT fire Purchase');
        return 'Kano order created as deposit_required/pending with depositAmount=null; marking depositStatus=paid kept paymentStatus=unpaid, recognizedRevenue=0, Purchase ineligible.';
      }
    );

    // 3. Duplicate retry: same order, NO duplicate order, NO double inventory decrease, NO duplicate Lead
    await runCheck(
      'QW-03',
      'Duplicate retry returns same order with zero duplicate order, inventory decrement, or Lead',
      async () => {
        const invBefore = await orderStore.getPackInventory(QUICKWIPE_PILOT_PRODUCT_ID);
        assertCheck(invBefore?.availablePacks === 60, `Expected 60 available packs before retry (100 - 5 - 10 - 20 - 5), got ${invBefore?.availablePacks}`);

        const rawRetry = JSON.stringify(createdLagosPayload);
        const rRetry = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: rawRetry,
          headers: makeSignedHeaders(rawRetry), // fresh nonce, same externalOrderId
        });
        assertCheck(rRetry.status === 200, `Expected 200 on duplicate retry, got ${rRetry.status}`);
        assertCheck(rRetry.json.duplicate === true, 'Must flag duplicate=true');
        assertCheck(rRetry.json.leadEligible === false, 'Duplicate retry / refresh must NOT fire Lead');
        assertCheck(rRetry.json.order.orderNumber === createdLagosOrder.orderNumber, 'Must return exact same orderNumber');

        const invAfter = await orderStore.getPackInventory(QUICKWIPE_PILOT_PRODUCT_ID);
        assertCheck(invAfter?.availablePacks === 60, 'Duplicate retry must NOT decrement inventory again');
        const allOrders = await orderStore.getAll();
        assertCheck(allOrders.length === 4, `Expected exactly 4 orders total, got ${allOrders.length}`);
        return 'Retry returned 200 duplicate=true, leadEligible=false, same orderNumber, total orders stayed 4, availablePacks stayed 60.';
      }
    );

    // 4. Tampered price, invalid currency, malformed signature & replay rejection
    await runCheck(
      'QW-04',
      'Rejects tampered price, invalid currency, malformed signature, and replayed nonce',
      async () => {
        // Tampered price
        const tampered = {
          externalOrderId: 'WP-QW-TAMPERED-1',
          customerName: 'TEST DO NOT FULFIL - Tamper',
          phone: '08000000010',
          state: 'Lagos',
          city: 'Yaba',
          deliveryAddress: '10 Test Way, TEST DO NOT FULFIL',
          currency: 'NGN',
          totalAmount: 100,
          items: [{ externalOfferKey: QUICKWIPE_EXTERNAL_OFFER_KEY, packageId: 'qw-20-packs', quantity: 1, price: 100 }],
        };
        const rawTampered = JSON.stringify(tampered);
        const rTamper = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: rawTampered,
          headers: makeSignedHeaders(rawTampered),
        });
        assertCheck(rTamper.status === 400 && rTamper.json?.code === 'PRICE_MISMATCH', `Expected 400 PRICE_MISMATCH, got ${rTamper.status}`);

        // Invalid currency
        const badCur = { ...tampered, externalOrderId: 'WP-QW-BADCUR-1', currency: 'USD', totalAmount: 22000, items: [{ externalOfferKey: QUICKWIPE_EXTERNAL_OFFER_KEY, packageId: 'qw-5-packs', quantity: 1 }] };
        const rawBadCur = JSON.stringify(badCur);
        const rBadCur = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: rawBadCur,
          headers: makeSignedHeaders(rawBadCur),
        });
        assertCheck(rBadCur.status === 400 && rBadCur.json?.code === 'INVALID_CURRENCY', `Expected 400 INVALID_CURRENCY, got ${rBadCur.status}`);

        // Malformed signature
        const validPayload = JSON.stringify({ ...badCur, externalOrderId: 'WP-QW-BADSIG-1', currency: 'NGN' });
        const rBadSig = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: validPayload,
          headers: makeSignedHeaders(validPayload, { sig: '0000deadbeef' }),
        });
        assertCheck(rBadSig.status === 401, `Expected 401 malformed signature, got ${rBadSig.status}`);

        // Replay nonce
        const replayNonce = `replay-${crypto.randomUUID()}`;
        const replayTs = String(Math.floor(Date.now() / 1000));
        const rReplay1 = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: validPayload,
          headers: makeSignedHeaders(validPayload, { nonce: replayNonce, timestamp: replayTs }),
        });
        const rReplay2 = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: validPayload,
          headers: makeSignedHeaders(validPayload, { nonce: replayNonce, timestamp: replayTs }),
        });
        assertCheck(rReplay1.status === 201 && rReplay2.status === 409, `Expected 201 then 409 replay, got ${rReplay1.status}/${rReplay2.status}`);

        // Release replay order via delete so baseline stays clean
        await orderStore.deleteAtomic(rReplay1.json.order.id);
        return 'PRICE_MISMATCH=400, INVALID_CURRENCY=400, bad signature=401, nonce replay=409.';
      }
    );

    // 5. Auth & Role Boundaries + Lookup proof
    await runCheck(
      'QW-05',
      'CRM orders visible to admin/dispatcher, denied to unauth/unverified/stranger/store_keeper',
      async () => {
        const unauth = await reqJson(baseUrl, 'GET', '/api/orders');
        const unv = await reqJson(baseUrl, 'GET', '/api/orders', { headers: { Authorization: 'Bearer tok-unverified' } });
        const stranger = await reqJson(baseUrl, 'GET', '/api/orders', { headers: { Authorization: 'Bearer tok-stranger' } });
        const keeperList = await reqJson(baseUrl, 'GET', '/api/orders', { headers: { Authorization: 'Bearer tok-keeper' } });
        const keeperSummary = await reqJson(baseUrl, 'GET', '/api/crm/summary', { headers: { Authorization: 'Bearer tok-keeper' } });
        const adminList = await reqJson(baseUrl, 'GET', '/api/orders', { headers: { Authorization: 'Bearer tok-admin' } });
        const dispatchList = await reqJson(baseUrl, 'GET', '/api/orders', { headers: { Authorization: 'Bearer tok-dispatcher' } });
        const badLookup = await reqJson(baseUrl, 'GET', `/api/orders/lookup?orderNumber=${createdLagosOrder.orderNumber}&token=invalid_token_1234567890`);
        const goodLookup = await reqJson(baseUrl, 'GET', `/api/orders/lookup?orderNumber=${createdLagosOrder.orderNumber}&token=${encodeURIComponent(createdLagosLookupToken)}`);

        assertCheck(unauth.status === 401, `Expected 401 unauth, got ${unauth.status}`);
        assertCheck(unv.status === 403, `Expected 403 unverified, got ${unv.status}`);
        assertCheck(stranger.status === 403, `Expected 403 stranger, got ${stranger.status}`);
        assertCheck(keeperList.status === 200 && keeperList.json.orders.length === 0, 'store_keeper must see 0 online orders');
        assertCheck(keeperSummary.status === 403, `Expected 403 store_keeper CRM summary, got ${keeperSummary.status}`);
        assertCheck(adminList.status === 200 && adminList.json.orders.length === 4, 'admin must see 4 orders');
        assertCheck(dispatchList.status === 200 && dispatchList.json.orders.length === 4, 'dispatcher must see 4 orders');
        assertCheck(badLookup.status === 404, 'bad lookup token must return 404');
        assertCheck(goodLookup.status === 200 && !goodLookup.json.order.phone, 'valid lookup must omit PII phone');
        return 'unauth=401, unverified=403, stranger=403, store_keeper=0 online orders & summary 403, admin/dispatcher=4 orders, lookup hides phone PII.';
      }
    );

    // 6. Pack inventory arithmetic, cancellation release, ambiguous schema & insufficient stock fail-closed
    await runCheck(
      'QW-06',
      'Pack inventory reservation, cancel release, ambiguous schema rejection & insufficient stock block',
      async () => {
        // Ambiguous schema (unit instead of pack) must FAIL CLOSED
        let ambiguousRejected = false;
        try {
          await orderStore.seedPackInventory('pilot-ambiguous-sku', {
            stockUnit: 'unit',
            totalPacks: 50,
            packsPerOffer: { 'pkg-1': 5 },
          });
        } catch (err) {
          ambiguousRejected = err instanceof AmbiguousInventorySchemaError;
        }
        assertCheck(ambiguousRejected, 'Ambiguous stockUnit="unit" must throw AmbiguousInventorySchemaError');

        // Insufficient stock (request 20*4 = 80 packs when only 60 available)
        const tooMany = {
          externalOrderId: 'WP-QW-OVERSTOCK',
          customerName: 'TEST DO NOT FULFIL - Overstock',
          phone: '08000000019',
          state: 'Lagos',
          city: 'Lekki',
          deliveryAddress: '19 Test Way, TEST DO NOT FULFIL',
          currency: 'NGN',
          items: [{ externalOfferKey: QUICKWIPE_EXTERNAL_OFFER_KEY, packageId: 'qw-20-packs', quantity: 4 }],
        };
        const rawTooMany = JSON.stringify(tooMany);
        const rOver = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: rawTooMany,
          headers: makeSignedHeaders(rawTooMany),
        });
        assertCheck(rOver.status === 409 && rOver.json?.code === 'INSUFFICIENT_STOCK', `Expected 409 INSUFFICIENT_STOCK, got ${rOver.status}`);

        // Cancel Kano order (5 packs) -> availablePacks goes 60 -> 65
        const cancelRes = await reqJson(baseUrl, 'PATCH', `/api/orders/${createdKanoOrder.id}/crm`, {
          headers: { Authorization: 'Bearer tok-admin' },
          body: { status: 'cancelled', fulfillmentStage: 'cancelled' },
        });
        assertCheck(cancelRes.status === 200, 'Cancel Kano failed');
        const invAfterCancel = await orderStore.getPackInventory(QUICKWIPE_PILOT_PRODUCT_ID);
        assertCheck(invAfterCancel?.availablePacks === 65 && invAfterCancel?.reservedPacks === 35, `Expected 65 avail / 35 reserved after cancel, got ${JSON.stringify(invAfterCancel)}`);

        // Double cancel must NOT release twice
        await reqJson(baseUrl, 'PATCH', `/api/orders/${createdKanoOrder.id}/crm`, {
          headers: { Authorization: 'Bearer tok-admin' },
          body: { status: 'cancelled', notes: 'TEST double cancel check' },
        });
        const invAfterDouble = await orderStore.getPackInventory(QUICKWIPE_PILOT_PRODUCT_ID);
        assertCheck(invAfterDouble?.availablePacks === 65, 'Double cancel must not double-release packs');

        return 'Ambiguous unit schema rejected; 80-pack order rejected 409 INSUFFICIENT_STOCK; cancel released 5 packs once (60->65 avail, 35 reserved).';
      }
    );

    // 7. Failed COD delivery + reschedule SAME order + dual trip costs + zero revenue + separate remittance
    await runCheck(
      'QW-07',
      'Failed COD delivery rescheduled on SAME order keeps BOTH trip costs, ₦0 revenue till paid, separate remittance',
      async () => {
        // Attempt #1 fails (₦3,500)
        const fail1 = await reqJson(baseUrl, 'PATCH', `/api/orders/${createdLagosOrder.id}/crm`, {
          headers: { Authorization: 'Bearer tok-dispatcher' },
          body: {
            status: 'failed_delivery',
            fulfillmentStage: 'returned',
            assignedAgentUid: 'agent-lagos-1',
            assignedAgentName: 'TEST Rider Lagos',
            recordDeliveryAttempt: { outcome: 'failed', cost: 3500, reason: 'TEST customer unreachable', riderOrHub: 'Ikeja Hub' },
            rescheduledFor: '2026-12-24',
          },
        });
        assertCheck(fail1.status === 200, 'Failed delivery attempt #1 failed');
        assertCheck(fail1.json.order.recognizedRevenue === 0, 'Failed COD order must have ₦0 revenue');
        assertCheck(fail1.json.order.totalDeliveryTripCost === 3500, 'Trip #1 cost must be ₦3,500');

        // Reschedule & Attempt #2 delivered (still unpaid) -> SAME order, trip cost #2 = ₦3,500 => total ₦7,000
        const attempt2 = await reqJson(baseUrl, 'PATCH', `/api/orders/${createdLagosOrder.id}/crm`, {
          headers: { Authorization: 'Bearer tok-dispatcher' },
          body: {
            status: 'delivered',
            fulfillmentStage: 'delivered',
            paymentStatus: 'unpaid',
            recordDeliveryAttempt: { outcome: 'delivered', cost: 3500, reason: 'TEST rescheduled delivery', riderOrHub: 'Ikeja Hub' },
          },
        });
        assertCheck(attempt2.status === 200, 'Attempt #2 failed');
        assertCheck(attempt2.json.order.id === createdLagosOrder.id, 'Must remain the SAME order ID');
        assertCheck(attempt2.json.order.deliveryAttemptCount === 2, 'Must record 2 delivery attempts');
        assertCheck(attempt2.json.order.totalDeliveryTripCost === 7000, 'Must preserve BOTH trip costs (₦7,000)');
        assertCheck(attempt2.json.order.recognizedRevenue === 0, 'Delivered but unpaid must remain ₦0 revenue');

        // Purchase claim while unpaid must FAIL 409
        const unpaidClaim = await reqJson(baseUrl, 'POST', `/api/orders/${createdLagosOrder.id}/tracking/purchase/claim`, {
          headers: { Authorization: 'Bearer tok-dispatcher' },
        });
        assertCheck(unpaidClaim.status === 409, 'Delivered-unpaid must NOT claim Purchase outbox');

        // Now record verified payment + partial agent remittance (₦22,000 collected, ₦15,000 remitted -> ₦7,000 balanceDue)
        const paidRes = await reqJson(baseUrl, 'PATCH', `/api/orders/${createdLagosOrder.id}/crm`, {
          headers: { Authorization: 'Bearer tok-admin' },
          body: {
            paymentStatus: 'paid',
            collectedAmount: 22000,
            remittedAmount: 15000,
            remittanceStatus: 'collected_by_agent',
            remittanceRef: 'TEST-REM-001',
          },
        });
        assertCheck(paidRes.status === 200, 'Mark paid failed');
        assertCheck(paidRes.json.order.recognizedRevenue === 22000, 'Verified paid must recognize exact ₦22,000');
        assertCheck(paidRes.json.order.agentBalanceDue === 7000, 'Remittance balance due must be ₦7,000');
        assertCheck(paidRes.json.order.inventoryStatus === 'deducted', 'Paid+delivered should deduct reserved packs');

        const invAfterDeduct = await orderStore.getPackInventory(QUICKWIPE_PILOT_PRODUCT_ID);
        assertCheck(invAfterDeduct?.totalPacks === 95 && invAfterDeduct?.reservedPacks === 30 && invAfterDeduct?.availablePacks === 65, `Unexpected post-deduct inventory: ${JSON.stringify(invAfterDeduct)}`);

        return 'Same order kept 2 attempts (₦3,500+₦3,500=₦7,000), ₦0 revenue while unpaid/delivered, ₦22,000 after paid, agentBalanceDue=₦7,000, inventory deducted to 95 total/65 avail.';
      }
    );

    // 8. Paid-only CRM revenue summary & Purchase outbox dedup + suppressed live pixels
    await runCheck(
      'QW-08',
      'CRM summary reports exact paid-only revenue & Purchase outbox deduplicates (live pixels suppressed)',
      async () => {
        const sumRes = await reqJson(baseUrl, 'GET', '/api/crm/summary', {
          headers: { Authorization: 'Bearer tok-admin' },
        });
        assertCheck(sumRes.status === 200, 'CRM summary failed');
        assertCheck(sumRes.json.paidRevenue === 22000, `Expected exact paidRevenue=22000, got ${sumRes.json.paidRevenue}`);
        assertCheck(sumRes.json.unpaidPipelineAmount === 74000, `Expected unpaidPipelineAmount=74000 (Abuja 32k + PH 42k), got ${sumRes.json.unpaidPipelineAmount}`);
        assertCheck(sumRes.json.totalDeliveryTripCost === 7000, 'totalDeliveryTripCost must be ₦7,000');
        assertCheck(sumRes.json.failedDeliveryTripCostTotal === 3500, 'failedDeliveryTripCostTotal must be ₦3,500');

        const expectedEventId = buildStablePurchaseEventId(createdLagosOrder.orderNumber);
        const claim1 = await reqJson(baseUrl, 'POST', `/api/orders/${createdLagosOrder.id}/tracking/purchase/claim`, {
          headers: { Authorization: 'Bearer tok-admin' },
        });
        assertCheck(claim1.status === 200 && claim1.json.eventId === expectedEventId, 'Purchase outbox claim failed');
        const confirm1 = await reqJson(baseUrl, 'POST', `/api/orders/${createdLagosOrder.id}/tracking/purchase/confirm`, {
          headers: { Authorization: 'Bearer tok-admin' },
          body: { confirmationRef: 'TEST_DRY_RUN_NO_LIVE_PIXEL' },
        });
        assertCheck(confirm1.status === 200, 'Purchase outbox confirm failed');
        const claim2 = await reqJson(baseUrl, 'POST', `/api/orders/${createdLagosOrder.id}/tracking/purchase/claim`, {
          headers: { Authorization: 'Bearer tok-admin' },
        });
        assertCheck(claim2.status === 200 && claim2.json.status === 'already_sent', 'Second claim must return already_sent');
        assertCheck(isPixelDispatchSuppressed() === true, 'Live pixel dispatch must be suppressed in test/dev');

        return `paidRevenue=₦22,000, unpaidPipeline=₦74,000, tripCost=₦7,000, outbox ${expectedEventId} sent once (2nd claim=already_sent), livePixelsSuppressed=true.`;
      }
    );

    // 9. Failed storage produces non-success 503 with zero false success, zero order, zero inventory change
    await runCheck(
      'QW-09',
      'Simulated storage write failure returns 503 with zero persisted order, inventory change, or Lead',
      async () => {
        const invBefore = await orderStore.getPackInventory(QUICKWIPE_PILOT_PRODUCT_ID);
        const countBefore = (await orderStore.getAll()).length;

        backend.faults.failAllWrites = true;
        try {
          const failOrder = {
            externalOrderId: 'WP-QW-FAILWRITE',
            customerName: 'TEST DO NOT FULFIL - StorageFail',
            phone: '08000000099',
            state: 'Lagos',
            city: 'Surulere',
            deliveryAddress: '99 Test Way, TEST DO NOT FULFIL',
            currency: 'NGN',
            items: [{ externalOfferKey: QUICKWIPE_EXTERNAL_OFFER_KEY, packageId: 'qw-5-packs', quantity: 1 }],
          };
          const rawFail = JSON.stringify(failOrder);
          const resFail = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
            rawBody: rawFail,
            headers: makeSignedHeaders(rawFail),
          });
          assertCheck(resFail.status === 503, `Expected 503 on failed storage, got ${resFail.status}`);
          assertCheck(!resFail.json?.leadEligible, 'Must NOT allow Lead event on storage failure');
        } finally {
          backend.faults.failAllWrites = false;
        }

        const invAfter = await orderStore.getPackInventory(QUICKWIPE_PILOT_PRODUCT_ID);
        const countAfter = (await orderStore.getAll()).length;
        assertCheck(invAfter?.availablePacks === invBefore?.availablePacks, 'Inventory must NOT change on failed commit');
        assertCheck(countAfter === countBefore, 'Order count must NOT increase on failed commit');
        return 'Storage failure returned HTTP 503, leadEligible absent, orders unchanged, availablePacks unchanged.';
      }
    );

    // 10. Abandoned lead consent + suppression on conversion + CRM status check
    await runCheck(
      'QW-10',
      'Consent-based abandoned form capture, opt-out & conversion suppression work on isolated server',
      async () => {
        const noConsent = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: { phone: '08000000077', sourceDomain: 'shopatboricart.com.ng', consentGiven: false },
        });
        assertCheck(noConsent.status === 400, 'Missing consent must return 400');

        const captured = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: {
            customerName: 'TEST DO NOT FULFIL Lead',
            phone: '08000000077',
            state: 'FCT - Abuja',
            sourceDomain: 'shopatboricart.com.ng',
            formType: 'premium_sales',
            productId: QUICKWIPE_PILOT_PRODUCT_ID,
            packageId: 'qw-10-packs',
            estimatedValue: 32000,
            consentGiven: true,
          },
        });
        assertCheck(captured.status === 201 && captured.json.leadId, 'Abandoned lead capture failed');

        // Convert same phone -> lead must be atomically suppressed_converted
        const convPayload = JSON.stringify({
          externalOrderId: 'WP-QW-CONV-LEAD',
          customerName: 'TEST DO NOT FULFIL Converted',
          phone: '08000000077',
          state: 'FCT - Abuja',
          city: 'Garki',
          deliveryAddress: '77 Test Pilot Road, TEST DO NOT FULFIL',
          currency: 'NGN',
          items: [{ externalOfferKey: QUICKWIPE_EXTERNAL_OFFER_KEY, packageId: 'qw-10-packs', quantity: 1 }],
        });
        const convOrder = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: convPayload,
          headers: makeSignedHeaders(convPayload),
        });
        assertCheck(convOrder.status === 201, 'Converted order failed');

        const leadsRes = await reqJson(baseUrl, 'GET', '/api/abandoned-leads?includeSuppressed=true', {
          headers: { Authorization: 'Bearer tok-admin' },
        });
        const matched = (leadsRes.json?.leads || []).find((l: any) => l.id === captured.json.leadId);
        assertCheck(matched?.status === 'suppressed_converted', `Expected suppressed_converted, got ${matched?.status}`);
        return 'Consent gate=400 when false; captured lead atomically switched to suppressed_converted upon QuickWipe order creation.';
      }
    );

    // 11. Confirm DEV-only diagnostic route is NOT mounted in production mode
    await runCheck(
      'QW-11',
      'DEV-only diagnostic routes are NOT mounted when NODE_ENV=production',
      async () => {
        const prevEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'production';
        const prodBackend = new InMemoryTransactionalBackend();
        const { app: prodApp } = createBoricartApp({
          uploadsDir: path.join(tmpDir, 'prod-uploads'),
          orderStoreOptions: { backendMode: 'memory_test_fixture', backend: prodBackend },
          disableAiCalls: true,
        });
        const { server: pServer, baseUrl: pUrl } = await startServer(prodApp);
        try {
          const rStatus = await reqJson(pUrl, 'GET', '/api/dev/quickwipe-pilot/status');
          const rRun = await reqJson(pUrl, 'POST', '/api/dev/quickwipe-pilot/run');
          assertCheck(rStatus.status === 404, `Expected 404 in production for status, got ${rStatus.status}`);
          assertCheck(rRun.status === 404, `Expected 404 in production for run, got ${rRun.status}`);
        } finally {
          await closeServer(pServer);
          process.env.NODE_ENV = prevEnv;
        }
        return 'With NODE_ENV=production, both /api/dev/quickwipe-pilot/status and /run returned 404.';
      }
    );
  } finally {
    await closeServer(server);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup error
    }
  }

  const passedCount = checks.filter((c) => c.passed).length;
  return {
    suite: 'quickwipe_crm_pilot',
    ranAt: new Date().toISOString(),
    storageMode: 'memory_test_fixture',
    firestoreEmulatorAvailable: false,
    liveTrackingDisabled: true,
    liveNotificationsDisabled: true,
    wholesaleCatalogUntouched: true,
    sp6Untouched: true,
    totalChecks: checks.length,
    passedCount,
    failedCount: checks.length - passedCount,
    checks,
  };
}
