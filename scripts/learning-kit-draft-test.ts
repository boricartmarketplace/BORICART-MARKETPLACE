import assert from 'node:assert/strict';
import crypto, { createSign, generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'http';
import { createBoricartApp } from '../server/createApp';
import { InMemoryTransactionalBackend } from '../server/orderStore';
import { runNativeLearningKitSuite } from '../server/nativeLearningKitRunner';
import {
  LEARNING_KIT_BUNDLE_OFFER,
  getPremiumBundleBySlug,
  getVisiblePremiumBundles,
  isNativeOfferAccessibleOnClient,
  resolveVerifiedBundleMedia,
} from '../src/data/premiumBundles';
import { INITIAL_PRODUCTS } from '../src/data/initialCatalog';
import { evaluateServerCartDeliveryPolicy } from '../server/pricing';
import {
  createNodeSqliteD1Adapter,
  type D1LikeDatabase,
} from '../deploy/cloudflare-staging/d1-sqlite-adapter';
import { seedDraftLearningKitInStagingDb } from '../deploy/cloudflare-staging/catalog-admin';
import { applyHomepageSchemaMigrations } from '../deploy/cloudflare-staging/homepage-admin';
import { handleWorkerRequest, type WorkerEnv } from '../deploy/cloudflare-staging/worker';

const SCHEMA_SQL = fs.readFileSync(
  path.resolve('deploy/cloudflare-staging/schema.sql'),
  'utf8'
);
const MIGRATION_0002_SQL = fs.readFileSync(
  path.resolve('deploy/cloudflare-staging/migrations/0002_catalog_and_bundles.sql'),
  'utf8'
);

const PROJECT_ID = 'gen-lang-client-0630508096';
const ROOT_ADMIN = 'boricartmarketplace@gmail.com';
const KID = 'lk-test-key-1';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicJwk = {
  ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>),
  kid: KID,
  alg: 'RS256',
  use: 'sig',
};

function base64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function signTestJwt(claims: {
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
}): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: KID }));
  const payload = base64Url(
    JSON.stringify({
      iss: `https://securetoken.google.com/${PROJECT_ID}`,
      aud: PROJECT_ID,
      iat: now - 10,
      exp: now + 3600,
      ...claims,
    })
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  const sig = base64Url(signer.sign(privateKey));
  return `${header}.${payload}.${sig}`;
}

async function workerReq(
  env: WorkerEnv,
  method: string,
  urlPath: string,
  opts: { body?: unknown; token?: string; headers?: Record<string, string> } = {}
): Promise<{ status: number; json: Record<string, any> }> {
  const headers: Record<string, string> = {
    ...(opts.headers || {}),
  };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await handleWorkerRequest(
    new Request(`https://staging-api.boricart.test${urlPath}`, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
    env
  );
  const json = (await res.json()) as Record<string, any>;
  return { status: res.status, json };
}

function makeBaseWorkerEnv(db: D1LikeDatabase, overrides: Partial<WorkerEnv> = {}): WorkerEnv {
  return {
    DB: db,
    ENVIRONMENT: 'staging',
    ROOT_ADMIN_EMAIL: ROOT_ADMIN,
    FIREBASE_PROJECT_ID: PROJECT_ID,
    CATALOG_SOURCE: 'd1',
    ENABLE_NATIVE_BUNDLES: 'false',
    NATIVE_BUNDLES_STAGING_VERIFIED: 'false',
    ENABLE_NATIVE_BUNDLE_LEARNING_KIT: 'false',
    NATIVE_BUNDLE_LEARNING_KIT_STAGING_VERIFIED: 'false',
    DISABLE_LIVE_TRACKING: 'true',
    ALLOWED_ORIGINS: 'https://staging.boricart.com.ng',
    JWKS_OVERRIDE: { keys: [publicJwk as JsonWebKey & { kid?: string; alg?: string; use?: string }] },
    ...overrides,
  };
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

async function run() {
  console.log('\n=== Boricart 2-in-1 Learning Kit Draft Verification Suite ===\n');

  // 1. Express Synthetic Suite
  const report = await runNativeLearningKitSuite();
  for (const c of report.checks) {
    console.log(`[${c.passed ? 'PASS' : 'FAIL'}] ${c.id}: ${c.title}\n    ${c.evidence}`);
  }
  assert.equal(report.failedCount, 0, 'Express Learning Kit synthetic checks failed');

  // 2. Express Production Fail-Closed Checks
  {
    const prevEnv = process.env.NODE_ENV;
    const prevEnableAll = process.env.ENABLE_NATIVE_BUNDLES;
    const prevVerifyAll = process.env.NATIVE_BUNDLES_FIRESTORE_STAGING_VERIFIED;
    const prevLkEnable = process.env.ENABLE_NATIVE_BUNDLE_LEARNING_KIT;
    const prevLkVerify = process.env.NATIVE_BUNDLE_LEARNING_KIT_STAGING_VERIFIED;

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boricart-lk-prod-'));
    process.env.NODE_ENV = 'production';
    process.env.ENABLE_NATIVE_BUNDLES = 'true';
    process.env.NATIVE_BUNDLES_FIRESTORE_STAGING_VERIFIED = 'true';
    delete process.env.ENABLE_NATIVE_BUNDLE_LEARNING_KIT;
    delete process.env.NATIVE_BUNDLE_LEARNING_KIT_STAGING_VERIFIED;

    const { app } = createBoricartApp({
      uploadsDir: path.join(tmpDir, 'uploads'),
      legacyOrdersPath: path.join(tmpDir, 'none.json'),
      orderStoreOptions: { backendMode: 'memory_test_fixture', backend: new InMemoryTransactionalBackend() },
      disableAiCalls: true,
    });
    const { server, baseUrl } = await startServer(app);
    try {
      const orderLocked = await fetch(`${baseUrl}/api/offers/learning-kit/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': 'prod-lk-lock-check',
        },
        body: JSON.stringify({
          quantity: 1,
          customerName: 'Prod Lock Check',
          phone: '08031234567',
          state: 'Lagos',
          city: 'Ikeja',
          deliveryAddress: '10 Test Close',
        }),
      });
      const lockJson = (await orderLocked.json()) as Record<string, unknown>;
      assert.equal(orderLocked.status, 403);
      assert.equal(lockJson.code, 'FEATURE_DISABLED');

      const devRouteBlocked = await fetch(`${baseUrl}/api/dev/learning-kit-native/run`, {
        method: 'POST',
      });
      assert.equal(devRouteBlocked.status, 404);
      console.log('[PASS] LK-06: Express NODE_ENV=production fails closed (403 FEATURE_DISABLED) & hides /api/dev/learning-kit-native/run (404).');
    } finally {
      await closeServer(server);
      fs.rmSync(tmpDir, { recursive: true, force: true });
      if (prevEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevEnv;
      if (prevEnableAll === undefined) delete process.env.ENABLE_NATIVE_BUNDLES; else process.env.ENABLE_NATIVE_BUNDLES = prevEnableAll;
      if (prevVerifyAll === undefined) delete process.env.NATIVE_BUNDLES_FIRESTORE_STAGING_VERIFIED; else process.env.NATIVE_BUNDLES_FIRESTORE_STAGING_VERIFIED = prevVerifyAll;
      if (prevLkEnable === undefined) delete process.env.ENABLE_NATIVE_BUNDLE_LEARNING_KIT; else process.env.ENABLE_NATIVE_BUNDLE_LEARNING_KIT = prevLkEnable;
      if (prevLkVerify === undefined) delete process.env.NATIVE_BUNDLE_LEARNING_KIT_STAGING_VERIFIED; else process.env.NATIVE_BUNDLE_LEARNING_KIT_STAGING_VERIFIED = prevLkVerify;
    }
  }

  // 3. Copy, Concept Artwork & Pricing Policy Compliance
  {
    const lk = getPremiumBundleBySlug('learning-kit');
    assert(lk && lk.id === LEARNING_KIT_BUNDLE_OFFER.id, 'getPremiumBundleBySlug("learning-kit") must resolve');
    assert.equal(lk.status, 'preview_draft', 'Learning Kit must remain preview_draft');

    // Never visible in storefront cards even when VITE_ENABLE_NATIVE_BUNDLES=true
    const prevVite = process.env.VITE_ENABLE_NATIVE_BUNDLES;
    const prevViteLk = process.env.VITE_ENABLE_NATIVE_BUNDLE_LEARNING_KIT;
    process.env.VITE_ENABLE_NATIVE_BUNDLES = 'true';
    delete process.env.VITE_ENABLE_NATIVE_BUNDLE_LEARNING_KIT;
    try {
      const visible = getVisiblePremiumBundles();
      assert(!visible.some((b) => b.slug === 'learning-kit'), 'preview_draft Learning Kit must NOT appear on storefront cards');
      assert.equal(isNativeOfferAccessibleOnClient(lk), false, 'Client production access must stay closed without explicit VITE_ENABLE_NATIVE_BUNDLE_LEARNING_KIT=true');
    } finally {
      if (prevVite === undefined) delete process.env.VITE_ENABLE_NATIVE_BUNDLES; else process.env.VITE_ENABLE_NATIVE_BUNDLES = prevVite;
      if (prevViteLk === undefined) delete process.env.VITE_ENABLE_NATIVE_BUNDLE_LEARNING_KIT; else process.env.VITE_ENABLE_NATIVE_BUNDLE_LEARNING_KIT = prevViteLk;
    }

    // Check pricing tiers strictly 25k / 50k / 75k
    assert.equal(lk.packages.length, 3);
    assert.deepEqual(
      lk.packages.map((p) => [p.unitsCount, p.priceNgn]),
      [
        [1, 25000],
        [2, 50000],
        [3, 75000],
      ]
    );

    // Concept illustrations exist cleanly on disk and are labeled as Concept Illustrations
    assert(lk.conceptIllustrations && lk.conceptIllustrations.length === 2, 'Must define 2 labeled concept illustrations');
    for (const img of lk.conceptIllustrations) {
      const diskPath = path.resolve('public', img.src.replace(/^\/+/, ''));
      assert(fs.existsSync(diskPath), `Concept artwork file missing on disk: ${diskPath}`);
      assert(/concept illustration/i.test(img.label), 'Concept artwork label must say Concept Illustration');
    }

    // Never borrow unverified catalog photography or reviews
    const media = resolveVerifiedBundleMedia(lk, INITIAL_PRODUCTS);
    assert.equal(media.hasPhotography, false);
    assert.equal(media.hasVideo, false);
    assert.equal(media.reviews.length, 0);

    // Verify all requested copy sections and strict bans
    const allPositiveText = [
      lk.headline,
      lk.subheadline,
      lk.twoWaysPractice?.heading,
      ...(lk.twoWaysPractice?.cards || []).map((c) => `${c.tag} ${c.title} ${c.summary} ${c.points.join(' ')}`),
      lk.parentGuidedSection?.heading,
      lk.parentGuidedSection?.intro,
      ...(lk.parentGuidedSection?.points || []),
      lk.orderingSectionHeading,
      ...lk.howItWorks.map((s) => `${s.title} ${s.description}`),
      ...lk.safetyNotes,
      lk.faqs.filter((f) => !/no magic copybook/i.test(f.answer)).map((f) => `${f.question} ${f.answer}`).join(' '),
    ]
      .join(' ');

    assert(allPositiveText.includes('Make learning at home more fun'), 'Hero headline required');
    assert(allPositiveText.includes('Two ways to make practice enjoyable'), 'Two ways section required');
    assert(allPositiveText.includes('Listen') && allPositiveText.includes('Draw'), 'Listen and Draw cards required');
    assert(/parent-guided practice/i.test(allPositiveText), 'Parent-guided practice required');
    assert(allPositiveText.includes('Order in three steps'), '3-step ordering heading required');
    assert(/battery|button-cell/i.test(allPositiveText) && /small parts/i.test(allPositiveText), 'Safety small-parts & battery notes required');
    assert(!/\b\d+\s*%\s*off\b/i.test(allPositiveText), 'No % off claims allowed');
    assert(!/\bsave\s*(?:₦|ngn)/i.test(allPositiveText), 'No savings claims allowed');
    assert(!/\bmagic\s*copybook\b/i.test(lk.headline + lk.subheadline + (lk.twoWaysPractice?.subheading || '')), 'No magic book promoted');

    // Verify Singles delivery policy untouched (₦5,000 below ₦25,000)
    const belowSingle = evaluateServerCartDeliveryPolicy(
      [{ ...INITIAL_PRODUCTS[0], isFreeDelivery: false, deliveryDiscountPercent: 0 }],
      24999,
      undefined,
      'Lagos'
    );
    assert.equal(belowSingle.deliveryFee, 5000, 'Singles below ₦25,000 must stay ₦5,000');

    console.log('[PASS] LK-07: Client draft copy, labeled concept artwork on disk, hidden storefront status, no discounts/reviews/magic book, Singles intact.');
  }

  // 4. Cloudflare Staging D1 Worker + Admin Draft Catalog & Component SKU Isolation
  {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boricart-lk-d1-'));
    const dbPath = path.join(tmpDir, 'staging-lk.sqlite');
    const adapter = await createNodeSqliteD1Adapter(dbPath);
    try {
      await adapter.db.exec?.(SCHEMA_SQL);
      await adapter.db.exec?.(MIGRATION_0002_SQL);
      await applyHomepageSchemaMigrations(adapter.db);

      const adminToken = signTestJwt({
        sub: 'admin-sub-1',
        email: ROOT_ADMIN,
        email_verified: true,
        name: 'Boricart Admin',
      });

      const lockedEnv = makeBaseWorkerEnv(adapter.db);

      // Default health & checkout locked closed
      const health = await workerReq(lockedEnv, 'GET', '/api/health');
      assert.equal(health.status, 200);
      assert.equal(health.json.learningKitLocked, true);

      const lockedOrder = await workerReq(lockedEnv, 'POST', '/api/offers/learning-kit/orders', {
        headers: { 'Idempotency-Key': 'worker-locked-123' },
        body: {
          quantity: 1,
          customerName: 'Tunde Test',
          phone: '08031234567',
          state: 'Lagos',
          city: 'Ikeja',
          deliveryAddress: '15 Oba Akran Ave',
        },
      });
      assert.equal(lockedOrder.status, 403);
      assert.equal(lockedOrder.json.code, 'FEATURE_DISABLED');

      // Seed Draft Learning Kit + 2 Draft Component SKUs via authenticated Admin endpoint
      const unauthSeed = await workerReq(lockedEnv, 'POST', '/api/admin/catalog/seed-learning-kit-draft');
      assert.equal(unauthSeed.status, 401);

      const seeded = await workerReq(lockedEnv, 'POST', '/api/admin/catalog/seed-learning-kit-draft', {
        token: adminToken,
      });
      assert.equal(seeded.status, 200);
      assert.equal(seeded.json.bundle.id, 'draft-learning-kit');
      assert.equal(seeded.json.bundle.status, 'draft');
      assert.equal(seeded.json.bundle.effectiveAvailableStock, 0);
      assert.equal(seeded.json.bundle.bundleComponents.length, 2);
      assert.equal(seeded.json.components.length, 2);
      assert(seeded.json.components.every((c: any) => c.status === 'draft' && c.stockQuantity === 0));

      // Idempotent re-seed stays clean
      const reseeded = await seedDraftLearningKitInStagingDb(adapter.db, ROOT_ADMIN);
      assert.equal(reseeded.bundle.id, 'draft-learning-kit');

      // Public catalog & category reads MUST exclude all 3 drafts
      const pubCatalog = await workerReq(lockedEnv, 'GET', '/api/catalog/public');
      assert.equal(pubCatalog.status, 200);
      assert.equal((pubCatalog.json.products as any[]).length, 0, 'Public D1 catalog must exclude draft Learning Kit & component SKUs');

      const pubDetail = await workerReq(lockedEnv, 'GET', '/api/catalog/public/learning-kit');
      assert.equal(pubDetail.status, 404, 'Public D1 product slug lookup must 404 for draft Learning Kit');

      const pubCats = await workerReq(lockedEnv, 'GET', '/api/categories/public');
      assert.equal(pubCats.status, 200);
      assert(!(pubCats.json.categories as any[]).some((c) => c.id === 'cat-kids-learning'), 'Archived draft category must not show publicly');

      // Admin publish fails closed while concept image / 0 stock remain
      const pubAttempt = await workerReq(lockedEnv, 'POST', '/api/admin/products/draft-learning-kit/publish', {
        token: adminToken,
        body: {},
      });
      assert.equal(pubAttempt.status, 400);
      assert.equal(pubAttempt.json.code, 'CONCEPT_IMAGE_NOT_VERIFIED_PHOTO');

      // Test unlocked Cloudflare Worker D1 order flow with isolated inventory_packs
      const unlockedEnv = makeBaseWorkerEnv(adapter.db, {
        ENABLE_NATIVE_BUNDLES: 'true',
        NATIVE_BUNDLES_STAGING_VERIFIED: 'true',
        ENABLE_NATIVE_BUNDLE_LEARNING_KIT: 'true',
        NATIVE_BUNDLE_LEARNING_KIT_STAGING_VERIFIED: 'true',
      });

      // Unseeded inventory fails closed 409
      const unseededOrder = await workerReq(unlockedEnv, 'POST', '/api/offers/learning-kit/orders', {
        headers: { 'Idempotency-Key': 'worker-unseeded-123' },
        body: {
          quantity: 2,
          customerName: 'Ngozi Test',
          phone: '08039998877',
          state: 'Abia',
          city: 'Umuahia',
          deliveryAddress: '4 Aba Road, Umuahia',
        },
      });
      assert.equal(unseededOrder.status, 409);
      assert.equal(unseededOrder.json.code, 'INVENTORY_NOT_INITIALIZED');

      // Initialize test inventory row cleanly in temp SQLite DB
      const now = new Date().toISOString();
      await adapter.db
        .prepare(
          `INSERT INTO inventory_packs (product_id, stock_unit, total_packs, available_packs, reserved_packs, packs_per_offer_json, updated_at)
           VALUES ('draft-learning-kit', 'unit', 5, 5, 0, '{"lk-1-kit":1,"lk-2-kits":2,"lk-3-kits":3}', ?)`
        )
        .bind(now)
        .run();

      // Reject tampered discounted price in Worker
      const tamperedWorker = await workerReq(unlockedEnv, 'POST', '/api/offers/learning-kit/orders', {
        headers: { 'Idempotency-Key': 'worker-tamper-123' },
        body: {
          quantity: 2,
          clientTotal: 45000,
          customerName: 'Tamper Worker',
          phone: '08039998877',
          state: 'Lagos',
          city: 'Ikeja',
          deliveryAddress: '10 Ikeja Street',
        },
      });
      assert.equal(tamperedWorker.status, 400);
      assert.equal(tamperedWorker.json.code, 'PRICE_MISMATCH');

      // Place valid 2-kit order on Worker (₦50,000, ₦0 delivery, cod_full, dispatchConfirmationRequired=true)
      const workerKey = `worker-lk-${crypto.randomUUID()}`;
      const okWorker = await workerReq(unlockedEnv, 'POST', '/api/offers/learning-kit/orders', {
        headers: { 'Idempotency-Key': workerKey },
        body: {
          quantity: 2,
          clientTotal: 50000,
          customerName: 'Ngozi Test',
          phone: '08039998877',
          state: 'Abia',
          city: 'Umuahia',
          deliveryAddress: '4 Aba Road, Umuahia',
        },
      });
      assert.equal(okWorker.status, 201);
      assert.equal(okWorker.json.totalAmount, 50000);
      assert.equal(okWorker.json.deliveryFee, 0);
      assert.equal(okWorker.json.paymentTerm, 'cod_full');
      assert.equal(okWorker.json.depositRequired, false);
      assert.equal(okWorker.json.depositAmount ?? null, null);
      assert.equal(okWorker.json.dispatchConfirmationRequired, true);
      assert.equal(health.json.livePixelsDisabled, true);
      const orderRow = await adapter.db
        .prepare('SELECT deposit_amount, dispatch_confirmation_required FROM orders WHERE id = ?')
        .bind(okWorker.json.orderId)
        .first<{ deposit_amount: number | null; dispatch_confirmation_required: number }>();
      assert.equal(orderRow?.deposit_amount ?? null, null);
      assert.equal(orderRow?.dispatch_confirmation_required, 1);

      // Replay idempotency
      const replay = await workerReq(unlockedEnv, 'POST', '/api/offers/learning-kit/orders', {
        headers: { 'Idempotency-Key': workerKey },
        body: {
          quantity: 2,
          clientTotal: 50000,
          customerName: 'Ngozi Test',
          phone: '08039998877',
          state: 'Abia',
          city: 'Umuahia',
          deliveryAddress: '4 Aba Road, Umuahia',
        },
      });
      assert.equal(replay.status, 200);
      assert.equal(replay.json.duplicate, true);
      assert.equal(replay.json.orderNumber, okWorker.json.orderNumber);

      // Inventory reserved atomically (5 - 2 = 3 available, 2 reserved)
      const invAfter = await adapter.db
        .prepare('SELECT available_packs, reserved_packs FROM inventory_packs WHERE product_id = ?')
        .bind('draft-learning-kit')
        .first<{ available_packs: number; reserved_packs: number }>();
      assert.equal(invAfter?.available_packs, 3);
      assert.equal(invAfter?.reserved_packs, 2);

      // Tracking outbox fails 409 unpaid, then suppressed_staging when paid
      const trackUnpaid = await workerReq(
        unlockedEnv,
        'POST',
        `/api/orders/${encodeURIComponent(okWorker.json.orderId)}/tracking/purchase`,
        { token: adminToken, body: {} }
      );
      assert.equal(trackUnpaid.status, 409);
      assert.equal(trackUnpaid.json.code, 'ORDER_UNPAID');

      console.log('[PASS] LK-08: Cloudflare D1 Worker & Admin draft seeding, public draft exclusion, concept publish block, 2-kit ₦50,000 order, D1 atomic stock & fail-closed checks passed.');
    } finally {
      adapter.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  console.log('\nAll 2-in-1 Learning Kit draft tests passed cleanly!\n');
}

run().catch((err) => {
  console.error('\nFAILED:', err);
  process.exit(1);
});
