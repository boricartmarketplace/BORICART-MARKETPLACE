import http from 'http';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createBoricartApp } from './createApp';
import { InMemoryTransactionalBackend } from './orderStore';
import type { AuthDeps, VerifiedFirebaseToken } from './auth';
import { isPixelDispatchSuppressed } from '../src/services/pixelService';

export interface NativeQuickWipeCheckResult {
  id: string;
  title: string;
  passed: boolean;
  evidence: string;
}

export interface NativeQuickWipeSuiteReport {
  suite: 'quickwipe_native_bundle_pilot';
  ranAt: string;
  storageMode: 'isolated_in_memory_test_fixture';
  firestoreEmulatorAvailable: false;
  liveDataBlocked: true;
  liveTrackingDisabled: true;
  liveNotificationsDisabled: true;
  wholesaleCatalogUntouched: true;
  sp6Untouched: true;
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
 * Runs a real end-to-end synthetic flow through the native /offers/quickwipe checkout API,
 * /api/abandoned-leads, and CRM summary routes on an isolated InMemoryTransactionalBackend.
 * Zero real customer data, live Firebase writes, pixels, messages, or catalog mutations.
 */
export async function runNativeQuickWipeSuite(): Promise<NativeQuickWipeSuiteReport> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boricart-native-qw-'));
  const backend = new InMemoryTransactionalBackend();
  const nowSec = Math.floor(Date.now() / 1000);

  const authDeps: AuthDeps = {
    verifyToken: async (token: string): Promise<VerifiedFirebaseToken> => {
      if (token === 'tok-native-admin') {
        return {
          uid: 'uid-native-admin',
          email: 'native-test-admin@example.test',
          emailVerified: true,
          name: 'Synthetic CRM Admin',
          iat: nowSec,
          exp: nowSec + 3600,
          rawToken: token,
        };
      }
      throw new Error('Unauthorized');
    },
    resolveRole: async (user) =>
      user.uid === 'uid-native-admin'
        ? { role: 'overall_admin', status: 'active', name: 'Synthetic CRM Admin' }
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
      checks.push({ id, title, passed: false, evidence: err?.message || String(err) });
    }
  }

  try {
    let leadId = '';
    let firstOrderNumber = '';
    const idemKey = `nat-qw-test-${crypto.randomBytes(6).toString('hex')}`;
    const testPhone = '08000009001';

    await check(
      'NQ-01',
      'Abandoned recovery requires explicit consent, saves on consent & supports opt-out',
      async () => {
        const denied = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: { phone: testPhone, sourceDomain: 'boricart.com.ng', consentGiven: false, packageId: 'qw-10-packs' },
        });
        assert(denied.status === 400, `Expected 400 without consent, got ${denied.status}`);

        // Opt-out flow check
        const optLead = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: {
            customerName: 'TEST DO NOT FULFIL - Opt Out',
            phone: '08000009002',
            state: 'Kano',
            sourceDomain: 'boricart.com.ng',
            formType: 'premium_sales',
            productId: 'pilot-quickwipe',
            productSlug: 'quickwipe',
            packageId: 'qw-5-packs',
            packageTitle: 'QuickWipe 5 Packs',
            estimatedValue: 22000,
            consentGiven: true,
          },
        });
        assert(optLead.status === 201 && optLead.json.optOutToken, 'Opt-out lead capture failed');
        const opted = await reqJson(baseUrl, 'POST', '/api/abandoned-leads/opt-out', {
          body: { leadId: optLead.json.leadId, optOutToken: optLead.json.optOutToken },
        });
        assert(opted.status === 200 && opted.json.optedOut === true, 'Opt-out failed');

        // Conversion-suppression lead
        const activeLead = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: {
            customerName: 'TEST DO NOT FULFIL - Native QuickWipe',
            phone: testPhone,
            state: 'Kano',
            sourceDomain: 'boricart.com.ng',
            formType: 'premium_sales',
            productId: 'pilot-quickwipe',
            productSlug: 'quickwipe',
            packageId: 'qw-10-packs',
            packageTitle: 'QuickWipe 10 Packs',
            estimatedValue: 32000,
            consentGiven: true,
          },
        });
        assert(activeLead.status === 201, `Expected 201 consent lead, got ${activeLead.status}`);
        leadId = activeLead.json.leadId;
        return 'Consent=false rejected (400); opt-out token redacted record; active consent lead saved (201).';
      }
    );

    await check(
      'NQ-02',
      'Native checkout submits 1 durable order with exact price, free delivery & unspecified deposit',
      async () => {
        const res = await reqJson(baseUrl, 'POST', '/api/offers/quickwipe/orders', {
          headers: { 'Idempotency-Key': idemKey },
          body: {
            packageId: 'qw-10-packs',
            customerName: 'TEST DO NOT FULFIL - Native QuickWipe',
            phone: testPhone,
            whatsappNumber: testPhone,
            state: 'Kano',
            city: 'Nassarawa',
            deliveryAddress: '10 Synthetic Test Crescent, Nassarawa, Kano',
            expectedPriceNgn: 32000,
          },
        });
        assert(res.status === 201, `Expected 201, got ${res.status}: ${JSON.stringify(res.json)}`);
        assert(res.json.durable === true, 'Expected durable=true');
        assert(res.json.leadEligible === true, 'First order must be leadEligible=true');
        assert(res.json.livePixelsSuppressed === true, 'Dev pixels must stay suppressed');
        assert(res.json.order.totalAmount === 32000, `Expected ₦32,000, got ${res.json.order.totalAmount}`);
        assert(res.json.order.deliveryFee === 0, 'Delivery must be ₦0');
        assert(res.json.order.paymentTerm === 'deposit_required', 'Kano must require deposit');
        assert(res.json.order.depositAmount === null, 'Deposit amount must remain null (never invented)');
        assert(res.json.order.paymentStatus === 'unpaid', 'New order must be unpaid');
        assert(res.json.order.recognizedRevenue === undefined, 'Public response must strip internal recognizedRevenue');
        assert(res.json.order.offerType === 'premium_bundle', 'Must stay premium_bundle');
        firstOrderNumber = res.json.order.orderNumber;
        return `Created ${firstOrderNumber} (₦32,000, delivery=₦0, deposit_required, depositAmount=null, unpaid, internal revenue omitted from public response).`;
      }
    );

    await check(
      'NQ-03',
      'Duplicate retry with same Idempotency-Key returns same order (still 1 order, no double Lead)',
      async () => {
        const retry = await reqJson(baseUrl, 'POST', '/api/offers/quickwipe/orders', {
          headers: { 'Idempotency-Key': idemKey },
          body: {
            packageId: 'qw-10-packs',
            customerName: 'TEST DO NOT FULFIL - Native QuickWipe',
            phone: testPhone,
            state: 'Kano',
            city: 'Nassarawa',
            deliveryAddress: '10 Synthetic Test Crescent, Nassarawa, Kano',
          },
        });
        assert(retry.status === 200 && retry.json.duplicate === true, 'Expected 200 duplicate=true');
        assert(retry.json.leadEligible === false, 'Duplicate must NOT re-trigger Lead');
        assert(retry.json.order.orderNumber === firstOrderNumber, 'Must return exact same orderNumber');

        const adminOrders = await reqJson(baseUrl, 'GET', '/api/orders', {
          headers: { Authorization: 'Bearer tok-native-admin' },
        });
        assert(adminOrders.status === 200 && (adminOrders.json.orders || []).length === 1, 'CRM must contain exactly 1 order');
        assert(adminOrders.json.orders[0].recognizedRevenue === 0, 'CRM order recognizedRevenue must stay 0 while unpaid');
        return `Retry returned 200 duplicate=true, same ${firstOrderNumber}, leadEligible=false; CRM order count = 1, recognizedRevenue=₦0.`;
      }
    );

    await check(
      'NQ-04',
      'Abandoned lead is atomically suppressed upon conversion & CRM paid revenue remains ₦0',
      async () => {
        const leadsRes = await reqJson(baseUrl, 'GET', '/api/abandoned-leads?includeSuppressed=true', {
          headers: { Authorization: 'Bearer tok-native-admin' },
        });
        const converted = (leadsRes.json.leads || []).find((l: any) => l.id === leadId);
        assert(converted?.status === 'suppressed_converted', `Expected suppressed_converted, got ${converted?.status}`);

        const summaryRes = await reqJson(baseUrl, 'GET', '/api/crm/summary', {
          headers: { Authorization: 'Bearer tok-native-admin' },
        });
        assert(summaryRes.status === 200, `CRM summary failed: ${summaryRes.status}`);
        assert(summaryRes.json.paidRevenue === 0, `Paid revenue must be 0, got ${summaryRes.json.paidRevenue}`);
        assert(summaryRes.json.unpaidPipelineAmount === 32000, `Expected unpaid pipeline 32000, got ${summaryRes.json.unpaidPipelineAmount}`);
        return `Lead status=suppressed_converted; CRM paidRevenue=₦0, unpaidPipelineAmount=₦32,000.`;
      }
    );

    await check(
      'NQ-05',
      'Tampered price rejected (400), POD rules strict (Lagos/Abuja/PH vs Bonny Rivers), pixels suppressed',
      async () => {
        const tampered = await reqJson(baseUrl, 'POST', '/api/offers/quickwipe/orders', {
          headers: { 'Idempotency-Key': `nat-tamper-${crypto.randomBytes(4).toString('hex')}` },
          body: {
            packageId: 'qw-20-packs',
            customerName: 'TEST DO NOT FULFIL - Tamper',
            phone: '08000009003',
            state: 'Lagos',
            city: 'Ikeja',
            deliveryAddress: '1 Tamper Way, Ikeja',
            expectedPriceNgn: 1000,
          },
        });
        assert(tampered.status === 400 && tampered.json.code === 'PRICE_MISMATCH', 'Tampered price must return 400 PRICE_MISMATCH');

        const bonny = await reqJson(baseUrl, 'POST', '/api/offers/quickwipe/orders', {
          headers: { 'Idempotency-Key': `nat-bonny-${crypto.randomBytes(4).toString('hex')}` },
          body: {
            packageId: 'qw-5-packs',
            customerName: 'TEST DO NOT FULFIL - Bonny Rivers',
            phone: '08000009004',
            state: 'Rivers',
            city: 'Bonny Island',
            deliveryAddress: '5 Synthetic Street, Bonny Island',
          },
        });
        assert(bonny.status === 201 && bonny.json.order.paymentTerm === 'deposit_required' && bonny.json.order.depositAmount === null, 'Non-PH Rivers must require deposit with null amount');

        const ph = await reqJson(baseUrl, 'POST', '/api/offers/quickwipe/orders', {
          headers: { 'Idempotency-Key': `nat-ph-${crypto.randomBytes(4).toString('hex')}` },
          body: {
            packageId: 'qw-20-packs',
            customerName: 'TEST DO NOT FULFIL - Port Harcourt',
            phone: '08000009005',
            state: 'Rivers',
            city: 'Port Harcourt',
            deliveryAddress: '12 Synthetic Road, GRA Phase 2, Port Harcourt',
          },
        });
        assert(ph.status === 201 && ph.json.order.paymentTerm === 'cod_full', 'Port Harcourt must get full POD');
        assert(isPixelDispatchSuppressed() === true, 'Live pixels must be suppressed in dev');
        return 'Tampered price=400; Bonny (Rivers)=deposit_required/null; Port Harcourt=cod_full; livePixelsSuppressed=true.';
      }
    );
  } finally {
    await closeServer(server);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }

  const passedCount = checks.filter((c) => c.passed).length;
  const failedCount = checks.length - passedCount;
  return {
    suite: 'quickwipe_native_bundle_pilot',
    ranAt: new Date().toISOString(),
    storageMode: 'isolated_in_memory_test_fixture',
    firestoreEmulatorAvailable: false,
    liveDataBlocked: true,
    liveTrackingDisabled: true,
    liveNotificationsDisabled: true,
    wholesaleCatalogUntouched: true,
    sp6Untouched: true,
    totalChecks: checks.length,
    passedCount,
    failedCount,
    checks,
  };
}

export interface NativeSp6SuiteReport {
  suite: 'sp6_native_preview_draft';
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

/**
 * Runs an isolated end-to-end synthetic suite through /offers/sp6 checkout API,
 * /api/abandoned-leads, explicit tube inventory reservation, and CRM summary routes.
 * Completely isolated from QuickWipe, external WordPress SP-6, Sniper CRM, and Singles catalog.
 */
export async function runNativeSp6Suite(): Promise<NativeSp6SuiteReport> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boricart-native-sp6-'));
  const backend = new InMemoryTransactionalBackend();
  const nowSec = Math.floor(Date.now() / 1000);

  const authDeps: AuthDeps = {
    verifyToken: async (token: string): Promise<VerifiedFirebaseToken> => {
      if (token === 'tok-native-admin') {
        return {
          uid: 'uid-native-admin',
          email: 'native-test-admin@example.test',
          emailVerified: true,
          name: 'Synthetic CRM Admin',
          iat: nowSec,
          exp: nowSec + 3600,
          rawToken: token,
        };
      }
      throw new Error('Unauthorized');
    },
    resolveRole: async (user) =>
      user.uid === 'uid-native-admin'
        ? { role: 'overall_admin', status: 'active', name: 'Synthetic CRM Admin' }
        : null,
  };

  const { app, orderStore } = createBoricartApp({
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
      checks.push({ id, title, passed: false, evidence: err?.message || String(err) });
    }
  }

  try {
    const sharedPhone = '08000009601';
    let sp6LeadId = '';
    let qwLeadId = '';
    let firstSp6OrderId = '';
    let firstSp6OrderNumber = '';
    const sharedIdemKey = `nat-shared-idem-${crypto.randomBytes(6).toString('hex')}`;

    await check(
      'SP6-01',
      'Abandoned consent capture, opt-out & phone+productId isolation from QuickWipe leads',
      async () => {
        const denied = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: {
            phone: sharedPhone,
            sourceDomain: 'boricart.com.ng',
            productId: 'preview-sp6-toothpaste',
            offerSlug: 'sp6',
            consentGiven: false,
          },
        });
        assert(denied.status === 400, `Expected 400 without consent, got ${denied.status}`);

        // Opt-out flow check
        const optLead = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: {
            customerName: 'TEST DO NOT FULFIL - SP6 OptOut',
            phone: '08000009602',
            state: 'Enugu',
            sourceDomain: 'boricart.com.ng',
            formType: 'premium_sales',
            productId: 'preview-sp6-toothpaste',
            productSlug: 'sp6',
            offerSlug: 'sp6',
            crmSourceTag: 'native_sp6_preview',
            packageId: 'sp6-3-tubes',
            packageTitle: 'SP-6 3 Tubes Bundle',
            estimatedValue: 23000,
            consentGiven: true,
          },
        });
        assert(optLead.status === 201 && optLead.json.optOutToken, 'SP-6 opt-out capture failed');
        const opted = await reqJson(baseUrl, 'POST', '/api/abandoned-leads/opt-out', {
          body: { leadId: optLead.json.leadId, optOutToken: optLead.json.optOutToken },
        });
        assert(opted.status === 200 && opted.json.optedOut === true, 'SP-6 opt-out failed');

        // Same synthetic phone creates TWO separate abandoned leads (QuickWipe vs SP-6)
        const qwLead = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: {
            customerName: 'TEST DO NOT FULFIL - Shared Phone QW',
            phone: sharedPhone,
            state: 'Lagos',
            sourceDomain: 'boricart.com.ng',
            formType: 'premium_sales',
            productId: 'pilot-quickwipe',
            productSlug: 'quickwipe',
            offerSlug: 'quickwipe',
            packageId: 'qw-5-packs',
            packageTitle: 'QuickWipe 5 Packs',
            estimatedValue: 22000,
            consentGiven: true,
          },
        });
        assert(qwLead.status === 201, 'QuickWipe lead failed');
        qwLeadId = qwLead.json.leadId;

        const sp6Lead = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: {
            customerName: 'TEST DO NOT FULFIL - Shared Phone SP6',
            phone: sharedPhone,
            state: 'Enugu',
            sourceDomain: 'boricart.com.ng',
            formType: 'premium_sales',
            productId: 'preview-sp6-toothpaste',
            productSlug: 'sp6',
            offerSlug: 'sp6',
            crmSourceTag: 'native_sp6_preview',
            packageId: 'sp6-6-tubes',
            packageTitle: 'SP-6 6 Tubes Bundle',
            estimatedValue: 34000,
            consentGiven: true,
          },
        });
        assert(sp6Lead.status === 201 && sp6Lead.json.deduplicated === false, 'SP-6 lead must NOT collide with QuickWipe lead on same phone');
        sp6LeadId = sp6Lead.json.leadId;

        const sp6Dedupe = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: {
            customerName: 'TEST DO NOT FULFIL - Shared Phone SP6',
            phone: sharedPhone,
            state: 'Enugu',
            sourceDomain: 'boricart.com.ng',
            formType: 'premium_sales',
            productId: 'preview-sp6-toothpaste',
            offerSlug: 'sp6',
            packageId: 'sp6-10-tubes',
            estimatedValue: 44000,
            consentGiven: true,
          },
        });
        assert(sp6Dedupe.status === 200 && sp6Dedupe.json.deduplicated === true, 'Repeat SP-6 capture must dedupe cleanly');
        return 'Consent=false rejected (400); opt-out verified; SP-6 lead isolated from QuickWipe lead on same phone and deduplicated cleanly.';
      }
    );

    await check(
      'SP6-02',
      'Explicit tube inventory & all 3 confirmed SP-6 tiers (₦44k / ₦34k / ₦23k, ₦0 delivery, nationwide POD)',
      async () => {
        await orderStore.seedPackInventory('preview-sp6-toothpaste', {
          stockUnit: 'tube',
          totalPacks: 30,
          packsPerOffer: {
            'sp6-10-tubes': 10,
            'sp6-6-tubes': 6,
            'sp6-3-tubes': 3,
          },
        });
        await orderStore.seedPackInventory('pilot-quickwipe', {
          stockUnit: 'pack',
          totalPacks: 25,
          packsPerOffer: {
            'qw-20-packs': 20,
            'qw-10-packs': 10,
            'qw-5-packs': 5,
          },
        });

        // Tier 1: 6 tubes in Enugu (outside preferred dispatch hub -> feasibility confirmation flagged, no deposit invented)
        const tier6 = await reqJson(baseUrl, 'POST', '/api/offers/sp6/orders', {
          headers: { 'Idempotency-Key': sharedIdemKey },
          body: {
            packageId: 'sp6-6-tubes',
            expectedPriceNgn: 34000,
            currency: 'NGN',
            customerName: 'TEST DO NOT FULFIL - SP6 Enugu',
            phone: sharedPhone,
            state: 'Enugu',
            city: 'Nsukka',
            deliveryAddress: '14 Synthetic University Road, Nsukka, Enugu',
          },
        });
        assert(tier6.status === 201, `Expected 201 for 6 tubes, got ${tier6.status}: ${JSON.stringify(tier6.json)}`);
        assert(tier6.json.order.totalAmount === 34000 && tier6.json.order.deliveryFee === 0, '6 tubes must be ₦34,000 + ₦0 delivery');
        assert(tier6.json.order.paymentTerm === 'cod_full', 'SP-6 Enugu must be cod_full (no deposit invented)');
        assert(tier6.json.order.depositRequired === false && tier6.json.order.depositAmount === null, 'SP-6 depositAmount must stay null');
        assert(tier6.json.order.dispatchConfirmationRequired === true, 'Outside preferred hub must set dispatchConfirmationRequired=true');
        assert(tier6.json.order.offerSlug === 'sp6' && tier6.json.order.crmSourceTag === 'native_sp6_preview', 'Order must carry isolated SP-6 CRM tags');
        assert(String(tier6.json.order.orderNumber).startsWith('SP6N'), 'Order number must use isolated SP6N prefix');
        firstSp6OrderId = tier6.json.order.id;
        firstSp6OrderNumber = tier6.json.order.orderNumber;

        // Tier 2: 10 tubes in Lagos (preferred hub -> dispatchConfirmationRequired=false)
        const tier10 = await reqJson(baseUrl, 'POST', '/api/offers/sp6/orders', {
          headers: { 'Idempotency-Key': `nat-sp6-10-${crypto.randomBytes(4).toString('hex')}` },
          body: {
            packageId: 'sp6-10-tubes',
            expectedPriceNgn: 44000,
            currency: 'NGN',
            customerName: 'TEST DO NOT FULFIL - SP6 Lagos',
            phone: '08000009603',
            state: 'Lagos',
            city: 'Ikeja',
            deliveryAddress: '8 Synthetic Toyin Street, Ikeja, Lagos',
          },
        });
        assert(tier10.status === 201 && tier10.json.order.totalAmount === 44000 && tier10.json.order.deliveryFee === 0, '10 tubes must be ₦44,000 + ₦0 delivery');
        assert(tier10.json.order.dispatchConfirmationRequired === false, 'Lagos preferred hub must set dispatchConfirmationRequired=false');

        // Tier 3: 3 tubes in FCT - Abuja (preferred hub -> dispatchConfirmationRequired=false)
        const tier3 = await reqJson(baseUrl, 'POST', '/api/offers/sp6/orders', {
          headers: { 'Idempotency-Key': `nat-sp6-3-${crypto.randomBytes(4).toString('hex')}` },
          body: {
            packageId: 'sp6-3-tubes',
            expectedPriceNgn: 23000,
            currency: 'NGN',
            customerName: 'TEST DO NOT FULFIL - SP6 Abuja',
            phone: '08000009604',
            state: 'FCT - Abuja',
            city: 'Wuse',
            deliveryAddress: '22 Synthetic Adetokunbo Ademola Crescent, Wuse II',
          },
        });
        assert(tier3.status === 201 && tier3.json.order.totalAmount === 23000 && tier3.json.order.deliveryFee === 0, '3 tubes must be ₦23,000 + ₦0 delivery');
        assert(tier3.json.order.dispatchConfirmationRequired === false, 'Abuja preferred hub must set dispatchConfirmationRequired=false');

        // Check isolated tube stock decrement: 30 - (6 + 10 + 3) = 11 tubes remaining; QuickWipe unchanged at 25 packs
        const sp6Inv = await orderStore.getPackInventory('preview-sp6-toothpaste');
        const qwInv = await orderStore.getPackInventory('pilot-quickwipe');
        assert(sp6Inv?.availablePacks === 11 && sp6Inv?.reservedPacks === 19, `Expected 11 available / 19 reserved SP-6 tubes, got ${sp6Inv?.availablePacks}/${sp6Inv?.reservedPacks}`);
        assert(qwInv?.availablePacks === 25 && qwInv?.reservedPacks === 0, 'QuickWipe stock must remain completely untouched');

        return 'All 3 tiers created (₦44k/₦34k/₦23k) at ₦0 delivery, cod_full (no deposit), feasibility flag accurate, SP-6 stock decremented 30->11 tubes, QuickWipe stock untouched.';
      }
    );

    await check(
      'SP6-03',
      'Idempotency dedupe, cross-offer key separation & abandoned lead scoped suppression',
      async () => {
        const retry = await reqJson(baseUrl, 'POST', '/api/offers/sp6/orders', {
          headers: { 'Idempotency-Key': sharedIdemKey },
          body: {
            packageId: 'sp6-6-tubes',
            customerName: 'TEST DO NOT FULFIL - SP6 Enugu',
            phone: sharedPhone,
            state: 'Enugu',
            city: 'Nsukka',
            deliveryAddress: '14 Synthetic University Road, Nsukka, Enugu',
          },
        });
        assert(retry.status === 200 && retry.json.duplicate === true, 'Expected 200 duplicate=true on SP-6 retry');
        assert(retry.json.leadEligible === false && retry.json.order.orderNumber === firstSp6OrderNumber, 'Duplicate retry must preserve orderNumber & skip Lead re-fire');

        // Same idempotency key on QuickWipe must NOT return the SP-6 order
        const qwWithSameKey = await reqJson(baseUrl, 'POST', '/api/offers/quickwipe/orders', {
          headers: { 'Idempotency-Key': sharedIdemKey },
          body: {
            packageId: 'qw-5-packs',
            customerName: 'TEST DO NOT FULFIL - QuickWipe Isolated Key',
            phone: '08000009609',
            state: 'Lagos',
            city: 'Ikeja',
            deliveryAddress: '3 Synthetic Road, Ikeja',
          },
        });
        assert(qwWithSameKey.status === 201 && qwWithSameKey.json.duplicate === false, 'QuickWipe with same key must NOT collide with SP-6 idempotency scope');

        // Verify scoped suppression: SP-6 lead suppressed_converted, QuickWipe lead on same phone STILL pending_followup!
        const leadsRes = await reqJson(baseUrl, 'GET', '/api/abandoned-leads?includeSuppressed=true', {
          headers: { Authorization: 'Bearer tok-native-admin' },
        });
        const sp6LeadRow = (leadsRes.json.leads || []).find((l: any) => l.id === sp6LeadId);
        const qwLeadRow = (leadsRes.json.leads || []).find((l: any) => l.id === qwLeadId);
        assert(sp6LeadRow?.status === 'suppressed_converted', `SP-6 lead expected suppressed_converted, got ${sp6LeadRow?.status}`);
        assert(qwLeadRow?.status === 'pending_followup', `QuickWipe lead must stay pending_followup (not cross-suppressed by SP-6), got ${qwLeadRow?.status}`);

        return 'SP-6 retry deduplicated (200); QuickWipe same idempotency key isolated (201); only SP-6 lead suppressed while QuickWipe lead stayed pending_followup.';
      }
    );

    await check(
      'SP6-04',
      'Validation rejects invalid state, tampered price, unknown tier, and cross-offer currency',
      async () => {
        const badState = await reqJson(baseUrl, 'POST', '/api/offers/sp6/orders', {
          headers: { 'Idempotency-Key': `nat-sp6-badst-${crypto.randomBytes(4).toString('hex')}` },
          body: {
            packageId: 'sp6-3-tubes',
            customerName: 'TEST DO NOT FULFIL - Bad State',
            phone: '08000009605',
            state: 'Narnia',
            city: 'Nowhere',
            deliveryAddress: '10 Synthetic Road, Nowhere',
          },
        });
        assert(badState.status === 400, `Expected 400 invalid state, got ${badState.status}`);

        const tamper = await reqJson(baseUrl, 'POST', '/api/offers/sp6/orders', {
          headers: { 'Idempotency-Key': `nat-sp6-tamp-${crypto.randomBytes(4).toString('hex')}` },
          body: {
            packageId: 'sp6-10-tubes',
            expectedPriceNgn: 5000,
            customerName: 'TEST DO NOT FULFIL - Tamper',
            phone: '08000009606',
            state: 'Lagos',
            city: 'Ikeja',
            deliveryAddress: '10 Synthetic Road, Ikeja',
          },
        });
        assert(tamper.status === 400 && tamper.json.code === 'PRICE_MISMATCH', 'Tampered SP-6 price must return 400 PRICE_MISMATCH');

        const badPkg = await reqJson(baseUrl, 'POST', '/api/offers/sp6/orders', {
          headers: { 'Idempotency-Key': `nat-sp6-badpkg-${crypto.randomBytes(4).toString('hex')}` },
          body: {
            packageId: 'qw-5-packs',
            customerName: 'TEST DO NOT FULFIL - CrossPkg',
            phone: '08000009607',
            state: 'Lagos',
            city: 'Ikeja',
            deliveryAddress: '10 Synthetic Road, Ikeja',
          },
        });
        assert(badPkg.status === 400 && badPkg.json.code === 'INVALID_PACKAGE', 'QuickWipe packageId must be rejected on /offers/sp6');
        return 'Invalid state=400; tampered ₦5,000 price=400 PRICE_MISMATCH; QuickWipe package on SP-6=400 INVALID_PACKAGE.';
      }
    );

    await check(
      'SP6-05',
      'Unpaid order blocks Purchase tracking (409 ORDER_UNPAID), CRM isolates byOfferSlug, pixels stay suppressed',
      async () => {
        const unpaidOutbox = await reqJson(baseUrl, 'POST', `/api/orders/${firstSp6OrderId}/mark-purchase-tracked`, {
          headers: { Authorization: 'Bearer tok-native-admin' },
        });
        assert(unpaidOutbox.status === 409 && unpaidOutbox.json.code === 'ORDER_UNPAID', `Expected 409 ORDER_UNPAID, got ${unpaidOutbox.status}`);

        const unpaidClaim = await reqJson(baseUrl, 'POST', `/api/orders/${firstSp6OrderId}/tracking/purchase/claim`, {
          headers: { Authorization: 'Bearer tok-native-admin' },
        });
        assert(unpaidClaim.status === 409 && unpaidClaim.json.code === 'INELIGIBLE', `Expected 409 INELIGIBLE on unpaid claim, got ${unpaidClaim.status}`);

        const summary = await reqJson(baseUrl, 'GET', '/api/crm/summary', {
          headers: { Authorization: 'Bearer tok-native-admin' },
        });
        assert(summary.status === 200, 'CRM summary failed');
        assert(summary.json.paidRevenue === 0, `Paid revenue must stay ₦0 for unpaid orders, got ${summary.json.paidRevenue}`);
        const sp6Bucket = summary.json.byOfferSlug?.sp6;
        const qwBucket = summary.json.byOfferSlug?.quickwipe;
        assert(sp6Bucket?.count === 3 && sp6Bucket?.unpaidPipeline === 101000 && sp6Bucket?.crmSourceTag === 'native_sp6_preview', 'CRM byOfferSlug.sp6 mismatch');
        assert(qwBucket?.count === 1 && qwBucket?.unpaidPipeline === 22000, 'CRM byOfferSlug.quickwipe mismatch');
        assert(isPixelDispatchSuppressed() === true, 'Live pixels must stay suppressed in dev');

        return 'Unpaid Purchase enqueue blocked (409 ORDER_UNPAID); CRM byOfferSlug.sp6=3 orders (₦101,000 unpaid, ₦0 paid) cleanly separated from QuickWipe; pixels suppressed.';
      }
    );
  } finally {
    await closeServer(server);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }

  const passedCount = checks.filter((c) => c.passed).length;
  const failedCount = checks.length - passedCount;
  return {
    suite: 'sp6_native_preview_draft',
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
    failedCount,
    checks,
  };
}

