import http from 'http';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createBoricartApp } from '../server/createApp';
import { InMemoryTransactionalBackend } from '../server/orderStore';
import { computeIntakeSignature } from '../server/signedIntake';
import {
  QUICKWIPE_EXTERNAL_OFFER_KEY,
  QUICKWIPE_PACKS_PER_OFFER,
  QUICKWIPE_PILOT_PRODUCT,
  QUICKWIPE_PILOT_PRODUCT_ID,
  QUICKWIPE_SOURCE_MAPPING,
} from '../server/quickwipePilot';
import { isPixelDispatchSuppressed } from '../src/services/pixelService';
import type { Product } from '../src/types';
import type { AuthDeps, VerifiedFirebaseToken } from '../server/auth';

const PLUGIN_DIR = path.resolve('integrations/wordpress/boricart-quickwipe');
const FIXTURE_PATH = path.join(PLUGIN_DIR, 'fixtures/quickwipe-test-fixture.json');

interface HarnessResult {
  id: string;
  title: string;
  passed: boolean;
  detail: string;
}

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message);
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
  const res = await fetch(`${baseUrl}${route}`, { method, headers, body: payload });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

/**
 * Mirrors exact Boricart_QuickWipe_Bridge PHP signing headers.
 */
function buildWpSignedHeaders(
  secret: string,
  externalOrderId: string,
  rawBody: string,
  overrideNonce?: string
): Record<string, string> {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = overrideNonce || crypto.randomBytes(16).toString('hex'); // 32 hex chars
  const signature = computeIntakeSignature(secret, timestamp, nonce, rawBody);
  return {
    'Content-Type': 'application/json',
    'X-Boricart-Source': 'shopatboricart.com.ng',
    'X-Boricart-Timestamp': timestamp,
    'X-Boricart-Nonce': nonce,
    'X-Boricart-Signature': signature,
    'Idempotency-Key': `ext:${externalOrderId}`,
  };
}

async function main() {
  console.log('\n=== WordPress QuickWipe Bridge Integration Harness (ISOLATED STAGING FIXTURE) ===\n');
  console.log('NOTE: PHP CLI & Java/Firestore emulator are NOT installed in this workspace.');
  console.log('This harness runs static plugin contract checks + real Express route integration tests.\n');

  const results: HarnessResult[] = [];
  async function check(id: string, title: string, fn: () => Promise<string>): Promise<void> {
    try {
      const detail = await fn();
      results.push({ id, title, passed: true, detail });
      console.log(`[PASS] ${id} — ${title}\n       ${detail}`);
    } catch (err: any) {
      const detail = err?.message || String(err);
      results.push({ id, title, passed: false, detail });
      console.log(`[FAIL] ${id} — ${title}\n       ${detail}`);
    }
  }

  const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf-8'));
  const phpPath = path.join(PLUGIN_DIR, 'boricart-quickwipe.php');
  const jsPath = path.join(PLUGIN_DIR, 'assets/quickwipe-form.js');
  const cssPath = path.join(PLUGIN_DIR, 'assets/quickwipe-form.css');
  const sampleCfgPath = path.join(PLUGIN_DIR, 'config.sample.php');

  // 1. Static contract & security audit of WordPress plugin package
  await check(
    'WP-01',
    'Plugin files present, staging-locked default, shortcode, zero client secrets, zero unsafe DOM/pixels',
    async () => {
      assert(fs.existsSync(phpPath), 'Missing boricart-quickwipe.php');
      assert(fs.existsSync(jsPath), 'Missing assets/quickwipe-form.js');
      assert(fs.existsSync(cssPath), 'Missing assets/quickwipe-form.css');
      assert(fs.existsSync(sampleCfgPath), 'Missing config.sample.php');

      const php = fs.readFileSync(phpPath, 'utf-8');
      const js = fs.readFileSync(jsPath, 'utf-8');
      const sample = fs.readFileSync(sampleCfgPath, 'utf-8');

      assert(php.startsWith('<?php'), 'PHP file must start with <?php');
      assert(php.includes('boricart_quickwipe_form'), 'Missing shortcode [boricart_quickwipe_form]');
      assert(php.includes("SHOPATBORICART_WEBHOOK_SECRET"), 'PHP must reference SHOPATBORICART_WEBHOOK_SECRET');
      assert(!php.includes('SHOPATBORICART_INTAKE_SECRET'), 'Stale secret name found in PHP');
      assert(php.includes("'staging'"), 'Default mode must be staging');
      assert(php.includes("BORICART_QUICKWIPE_ALLOW_LIVE"), 'Missing allow_live guard constant');
      assert(php.includes('boricart_live_blocked_in_staging'), 'Missing staging live-host block');
      assert(php.includes('169.254.169.254'), 'Missing metadata host block');
      assert(php.includes('wp_verify_nonce'), 'Missing CSRF nonce verification');
      assert(php.includes('website_url'), 'Missing honeypot anti-spam trap');
      assert(php.includes('22000') && php.includes('32000') && php.includes('42000'), 'Missing exact pack prices');
      assert(php.includes('is_full_pod_eligible') && php.includes('port[\\s-]*harcourt'), 'Missing strict Port Harcourt city check');

      // Ensure wp_localize_script never leaks secret or api_base
      const locMatch = php.match(/wp_localize_script\([\s\S]*?\);/);
      assert(locMatch && !locMatch[0].includes('secret') && !locMatch[0].includes('api_base'), 'wp_localize_script must NOT expose secret or api_base');

      // Strip JS comments before auditing executable code patterns
      const jsCode = js.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      assert(!/\binnerHTML\b|\bouterHTML\b|document\.write/.test(jsCode), 'Unsafe DOM HTML injection found in JS');
      assert(!/\bfbq\(|\bttq\.|\bgtag\(|\bpintrk\(/.test(jsCode), 'Live pixel call found in plugin JS');
      assert(!jsCode.includes('SHOPATBORICART_WEBHOOK_SECRET') && !jsCode.includes('X-Boricart-Signature'), 'Secret/signing header found in browser JS');
      assert(!/localStorage|sessionStorage/.test(jsCode), 'Sensitive token storage in Web Storage found in JS');

      // Sample config safety
      assert(sample.includes("'staging'") && sample.includes('false'), 'config.sample.php must default to staging + allow_live=false');
      assert(sample.includes('<SET_STAGING_SHARED_SECRET_SERVER_SIDE_ONLY>'), 'config.sample.php must use placeholder only');

      // Balanced braces quick check on PHP
      const openBraces = (php.match(/\{/g) || []).length;
      const closeBraces = (php.match(/\}/g) || []).length;
      assert(openBraces === closeBraces, `Unbalanced PHP braces: ${openBraces} open vs ${closeBraces} close`);

      return `All 4 plugin files audited (${openBraces} balanced brace blocks); staging-locked, zero secrets/innerHTML/pixels in client JS.`;
    }
  );

  // Spin up real Express app with isolated storage + QuickWipe pilot fixture + separate marketplace Shoe Wipes single fixture
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boricart-wp-harness-'));
  const testSecret = `wp_harness_secret_${crypto.randomBytes(16).toString('hex')}`;
  const backend = new InMemoryTransactionalBackend();

  const mktSingle = fixture.separateMarketplaceSingleFixture;
  const marketplaceSingleProduct: Product = {
    id: mktSingle.productId,
    name: mktSingle.name,
    slug: mktSingle.slug,
    sku: 'FIX-MKT-SW-1',
    shortDescription: 'Isolated marketplace single-unit fixture.',
    description: 'Isolated test fixture keeping general marketplace single price separate.',
    regularPrice: mktSingle.regularPriceNgn,
    categoryId: 'cat-cleaning',
    categoryName: 'Cleaning',
    tags: ['fixture'],
    mainImage: '',
    images: [],
    stockQuantity: 40,
    stockStatus: 'in_stock',
    specifications: 'Single pack',
    usageInstructions: 'Fixture only.',
    productType: 'physical',
    offerMode: 'single',
    status: 'published',
    isFeatured: false,
    isBestSeller: false,
    createdAt: '2026-12-22T00:00:00.000Z',
    updatedAt: '2026-12-22T00:00:00.000Z',
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const authDeps: AuthDeps = {
    verifyToken: async (token: string): Promise<VerifiedFirebaseToken> => {
      if (token === 'tok-admin') {
        return { uid: 'uid-wp-admin', email: 'harness-admin@example.test', emailVerified: true, name: 'Harness Admin', iat: nowSec, exp: nowSec + 3600, rawToken: token };
      }
      throw new Error('Unauthorized');
    },
    resolveRole: async (user) =>
      user.uid === 'uid-wp-admin' ? { role: 'overall_admin', status: 'active', name: 'Harness Admin' } : null,
  };

  const { app, orderStore } = createBoricartApp({
    uploadsDir: path.join(tmpDir, 'uploads'),
    legacyOrdersPath: path.join(tmpDir, 'none.json'),
    orderStoreOptions: { backendMode: 'memory_test_fixture', backend },
    extraProducts: [QUICKWIPE_PILOT_PRODUCT, marketplaceSingleProduct],
    sourceMappings: [QUICKWIPE_SOURCE_MAPPING],
    intakeSecret: testSecret,
    disableAiCalls: true,
    enableDevPilotDiagnostics: false,
    authDeps,
  });

  await orderStore.seedPackInventory(QUICKWIPE_PILOT_PRODUCT_ID, {
    stockUnit: 'pack',
    totalPacks: 100,
    packsPerOffer: QUICKWIPE_PACKS_PER_OFFER,
  });

  const { server, baseUrl } = await startServer(app);
  let lagosOrderRes: any = null;
  let lagosRawBody = '';
  let lagosExternalId = '';

  try {
    // 2. All 5 fixture scenarios including Rivers Port Harcourt vs Bonny (Rivers non-PH)
    await check(
      'WP-02',
      'All 5 fixture orders via WP signing contract: Lagos/Abuja/PH full POD; Bonny (Rivers) & Kano deposit_required (amount=null)',
      async () => {
        const summaries: string[] = [];
        for (const sc of fixture.scenarios) {
          const payload = {
            externalOrderId: sc.externalOrderId,
            customerName: sc.customerName,
            phone: sc.phone,
            state: sc.state,
            city: sc.city,
            deliveryAddress: sc.deliveryAddress,
            currency: 'NGN',
            subtotal: sc.expectedTotalNgn,
            deliveryFee: 0,
            totalAmount: sc.expectedTotalNgn,
            items: [
              {
                externalOfferKey: QUICKWIPE_EXTERNAL_OFFER_KEY,
                packageId: sc.packageId,
                quantity: 1,
                price: sc.expectedTotalNgn,
              },
            ],
            utmSource: 'wp_harness',
          };
          const rawBody = JSON.stringify(payload);
          const res = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
            rawBody,
            headers: buildWpSignedHeaders(testSecret, sc.externalOrderId, rawBody),
          });
          assert(res.status === 201, `${sc.id}: expected 201, got ${res.status} (${JSON.stringify(res.json)})`);
          assert(res.json.order.totalAmount === sc.expectedTotalNgn, `${sc.id}: wrong total`);
          assert(res.json.order.deliveryFee === 0, `${sc.id}: delivery must be 0`);
          assert(res.json.order.paymentTerm === sc.expectedPaymentTerm, `${sc.id}: expected ${sc.expectedPaymentTerm}, got ${res.json.order.paymentTerm}`);
          assert(res.json.order.depositRequired === sc.expectedDepositRequired, `${sc.id}: wrong depositRequired`);
          assert(res.json.order.depositAmount === null, `${sc.id}: depositAmount must remain null`);
          assert(res.json.order.sourceDomain === 'shopatboricart.com.ng', `${sc.id}: wrong sourceDomain`);
          assert(res.json.order.offerType === 'premium_bundle', `${sc.id}: wrong offerType`);
          summaries.push(`${sc.id}=${res.json.order.paymentTerm}/₦${res.json.order.totalAmount}`);

          if (sc.id === 'lagos_pod_5') {
            lagosOrderRes = res.json;
            lagosRawBody = rawBody;
            lagosExternalId = sc.externalOrderId;
          }
        }
        return summaries.join(', ');
      }
    );

    // 3. Retry with SAME externalOrderId + FRESH nonce -> duplicate: true, no double inventory decrease
    await check(
      'WP-03',
      'Retry with same externalOrderId & fresh nonce deduplicates cleanly (no double decrement or Lead)',
      async () => {
        const invBefore = await orderStore.getPackInventory(QUICKWIPE_PILOT_PRODUCT_ID);
        assert(invBefore?.availablePacks === 50, `Expected 50 packs left (100 - 5 - 10 - 20 - 5 - 10), got ${invBefore?.availablePacks}`);

        const retry = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: lagosRawBody,
          headers: buildWpSignedHeaders(testSecret, lagosExternalId, lagosRawBody), // fresh CSPRNG nonce
        });
        assert(retry.status === 200, `Expected 200 retry, got ${retry.status}`);
        assert(retry.json.duplicate === true, 'Must flag duplicate=true');
        assert(retry.json.leadEligible === false, 'Retry must NOT fire Lead');
        assert(retry.json.order.orderNumber === lagosOrderRes.order.orderNumber, 'Must return same orderNumber');

        const invAfter = await orderStore.getPackInventory(QUICKWIPE_PILOT_PRODUCT_ID);
        assert(invAfter?.availablePacks === 50, 'Retry must NOT decrement inventory twice');
        return `Retry returned 200 duplicate=true, leadEligible=false, same ${retry.json.order.orderNumber}, availablePacks stayed 50.`;
      }
    );

    // 4. Separate general marketplace Shoe Wipes single-unit price preserved
    await check(
      'WP-04',
      'General marketplace Shoe Wipes single-unit price on boricart.com.ng remains completely separate',
      async () => {
        const pubRes = await reqJson(baseUrl, 'POST', '/api/orders/public', {
          body: {
            customerName: 'TEST DO NOT FULFIL - Marketplace Single',
            phone: '08000002001',
            state: 'Lagos',
            city: 'Yaba',
            deliveryAddress: '12 Marketplace Test Street, Yaba',
            items: [{ productId: mktSingle.productId, quantity: 1 }],
          },
        });
        assert(pubRes.status === 201, `Expected 201 public marketplace order, got ${pubRes.status}: ${JSON.stringify(pubRes.json)}`);
        assert(pubRes.json.order.sourceDomain === 'boricart.com.ng', 'Must stay on boricart.com.ng');
        assert(pubRes.json.order.offerType === 'single', 'Must stay offerType=single');
        assert(pubRes.json.order.subtotal === mktSingle.regularPriceNgn, `Expected single subtotal ₦${mktSingle.regularPriceNgn}, got ${pubRes.json.order.subtotal}`);
        return `Marketplace single order stayed on boricart.com.ng, offerType=single, subtotal=₦${pubRes.json.order.subtotal} (separate from ₦22k/₦32k/₦42k packs).`;
      }
    );

    // 5. Consent-based abandoned recovery -> opt-out -> fresh lead -> conversion suppression
    await check(
      'WP-05',
      'Abandoned recovery: explicit consent required, dedupe, opt-out redaction & conversion suppression',
      async () => {
        const noConsent = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: { phone: '08000003001', sourceDomain: 'shopatboricart.com.ng', consentGiven: false, packageId: 'qw-10-packs' },
        });
        assert(noConsent.status === 400, 'Expected 400 without consent');

        // Opt-out path
        const cap1 = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: {
            customerName: 'TEST DO NOT FULFIL OptOut',
            phone: '08000003001',
            state: 'Kano',
            sourceDomain: 'shopatboricart.com.ng',
            formType: 'premium_sales',
            productId: QUICKWIPE_PILOT_PRODUCT_ID,
            packageId: 'qw-10-packs',
            packageTitle: 'QuickWipe 10 Packs',
            estimatedValue: 32000,
            consentGiven: true,
          },
        });
        assert(cap1.status === 201 && cap1.json.optOutToken, 'Capture 1 failed');

        const optRes = await reqJson(baseUrl, 'POST', '/api/abandoned-leads/opt-out', {
          body: { leadId: cap1.json.leadId, optOutToken: cap1.json.optOutToken },
        });
        assert(optRes.status === 200 && optRes.json.optedOut === true, 'Opt-out failed');

        // Fresh consent + dedupe + conversion suppression
        const cap2 = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: {
            customerName: 'TEST DO NOT FULFIL Convert',
            phone: '08000003002',
            state: 'Lagos',
            sourceDomain: 'shopatboricart.com.ng',
            formType: 'premium_sales',
            productId: QUICKWIPE_PILOT_PRODUCT_ID,
            packageId: 'qw-5-packs',
            estimatedValue: 22000,
            consentGiven: true,
          },
        });
        const cap2Dup = await reqJson(baseUrl, 'POST', '/api/abandoned-leads', {
          body: {
            customerName: 'TEST DO NOT FULFIL Convert',
            phone: '08000003002',
            state: 'Lagos',
            sourceDomain: 'shopatboricart.com.ng',
            formType: 'premium_sales',
            productId: QUICKWIPE_PILOT_PRODUCT_ID,
            packageId: 'qw-5-packs',
            estimatedValue: 22000,
            consentGiven: true,
          },
        });
        assert(cap2.status === 201 && cap2Dup.status === 200 && cap2Dup.json.deduplicated === true, 'Dedupe failed');

        const convPayload = JSON.stringify({
          externalOrderId: 'WP-QW-FIX-SUPPRESS-1',
          customerName: 'TEST DO NOT FULFIL Convert',
          phone: '08000003002',
          state: 'Lagos',
          city: 'Ikeja',
          deliveryAddress: '20 Test Conversion Way, Ikeja',
          currency: 'NGN',
          items: [{ externalOfferKey: QUICKWIPE_EXTERNAL_OFFER_KEY, packageId: 'qw-5-packs', quantity: 1 }],
        });
        const convRes = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: convPayload,
          headers: buildWpSignedHeaders(testSecret, 'WP-QW-FIX-SUPPRESS-1', convPayload),
        });
        assert(convRes.status === 201, 'Conversion order failed');

        const adminLeads = await reqJson(baseUrl, 'GET', '/api/abandoned-leads?includeSuppressed=true', {
          headers: { Authorization: 'Bearer tok-admin' },
        });
        const opted = (adminLeads.json.leads || []).find((l: any) => l.id === cap1.json.leadId);
        const suppressed = (adminLeads.json.leads || []).find((l: any) => l.id === cap2.json.leadId);
        assert(opted?.status === 'opted_out' && !opted.phone, 'Opted-out lead must redact phone');
        assert(suppressed?.status === 'suppressed_converted', 'Converted lead must be suppressed_converted');
        return 'Consent gate=400, opt-out redacted phone, repeat capture deduplicated, order atomically set suppressed_converted.';
      }
    );

    // 6. Fail-closed on unavailable storage & missing signing secret + tampered/replay checks + pixels suppressed
    await check(
      'WP-06',
      'Fail-closed on storage outage (503), tampered price (400), bad sig (401), replay (409), pixels suppressed',
      async () => {
        // Replay check
        const replayNonce = crypto.randomBytes(16).toString('hex');
        const p = JSON.stringify({
          externalOrderId: 'WP-QW-FIX-REPLAY-1',
          customerName: 'TEST DO NOT FULFIL Replay',
          phone: '08000004001',
          state: 'Lagos',
          city: 'Ikeja',
          deliveryAddress: '1 Replay Test Street, Ikeja',
          currency: 'NGN',
          items: [{ externalOfferKey: QUICKWIPE_EXTERNAL_OFFER_KEY, packageId: 'qw-5-packs', quantity: 1 }],
        });
        const r1 = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: p,
          headers: buildWpSignedHeaders(testSecret, 'WP-QW-FIX-REPLAY-1', p, replayNonce),
        });
        const r2 = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: p,
          headers: buildWpSignedHeaders(testSecret, 'WP-QW-FIX-REPLAY-1', p, replayNonce),
        });
        assert(r1.status === 201 && r2.status === 409, `Expected 201/409 replay, got ${r1.status}/${r2.status}`);

        // Bad sig
        const badSig = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: p,
          headers: { ...buildWpSignedHeaders(testSecret, 'WP-QW-FIX-REPLAY-1', p), 'X-Boricart-Signature': 'sha256=' + '0'.repeat(64) },
        });
        assert(badSig.status === 401, `Expected 401 bad signature, got ${badSig.status}`);

        // Tampered price
        const tamperRaw = JSON.stringify({
          externalOrderId: 'WP-QW-FIX-TAMPER',
          customerName: 'TEST DO NOT FULFIL Tamper',
          phone: '08000004002',
          state: 'Lagos',
          city: 'Ikeja',
          deliveryAddress: '2 Tamper Test Street, Ikeja',
          currency: 'NGN',
          totalAmount: 500,
          items: [{ externalOfferKey: QUICKWIPE_EXTERNAL_OFFER_KEY, packageId: 'qw-20-packs', quantity: 1, price: 500 }],
        });
        const tamperRes = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
          rawBody: tamperRaw,
          headers: buildWpSignedHeaders(testSecret, 'WP-QW-FIX-TAMPER', tamperRaw),
        });
        assert(tamperRes.status === 400 && tamperRes.json.code === 'PRICE_MISMATCH', 'Expected 400 PRICE_MISMATCH');

        // Storage unavailable
        backend.faults.failAllWrites = true;
        try {
          const outRes = await reqJson(baseUrl, 'POST', '/api/integrations/shopatboricart/orders', {
            rawBody: p,
            headers: buildWpSignedHeaders(testSecret, 'WP-QW-FIX-OUTAGE', p),
          });
          assert(outRes.status === 503 && !outRes.json?.leadEligible, 'Expected 503 fail-closed on storage outage');
        } finally {
          backend.faults.failAllWrites = false;
        }

        assert(isPixelDispatchSuppressed() === true, 'Live pixel dispatch must remain suppressed in dev/test');
        return 'Replay=409, badSig=401, tampered=400 PRICE_MISMATCH, outage=503 fail-closed, livePixelsSuppressed=true.';
      }
    );

    // 7. Missing secret on server fails closed (503)
    await check(
      'WP-07',
      'Missing server signing secret fails closed (503) with zero false success',
      async () => {
        const prevEnv = process.env.SHOPATBORICART_WEBHOOK_SECRET;
        delete process.env.SHOPATBORICART_WEBHOOK_SECRET;
        const noSecretBackend = new InMemoryTransactionalBackend();
        const { app: noSecApp } = createBoricartApp({
          uploadsDir: path.join(tmpDir, 'nosec'),
          orderStoreOptions: { backendMode: 'memory_test_fixture', backend: noSecretBackend },
          extraProducts: [QUICKWIPE_PILOT_PRODUCT],
          sourceMappings: [QUICKWIPE_SOURCE_MAPPING],
          disableAiCalls: true,
          enableDevPilotDiagnostics: false,
        });
        const { server: nsServer, baseUrl: nsUrl } = await startServer(noSecApp);
        try {
          const body = JSON.stringify({ externalOrderId: 'WP-QW-NOSEC-1' });
          const res = await reqJson(nsUrl, 'POST', '/api/integrations/shopatboricart/orders', {
            rawBody: body,
            headers: buildWpSignedHeaders('any-secret', 'WP-QW-NOSEC-1', body),
          });
          assert(res.status === 503, `Expected 503 with missing secret, got ${res.status}`);
        } finally {
          await closeServer(nsServer);
          if (prevEnv !== undefined) process.env.SHOPATBORICART_WEBHOOK_SECRET = prevEnv;
        }
        return 'Missing SHOPATBORICART_WEBHOOK_SECRET returned 503 fail-closed.';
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

  const passed = results.filter((r) => r.passed).length;
  const failed = results.length - passed;
  console.log(`\nSummary: ${passed}/${results.length} checks passed (${failed} failed).`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Harness crashed:', err);
  process.exit(1);
});
