import http from 'http';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  runNativeQuickWipeSuite,
  runNativeSp6Suite,
} from '../server/nativeQuickWipeRunner';
import { createBoricartApp } from '../server/createApp';
import { InMemoryTransactionalBackend } from '../server/orderStore';
import {
  QUICKWIPE_BUNDLE_OFFER,
  SP6_BUNDLE_OFFER,
  getPremiumBundleBySlug,
  getVisiblePremiumBundles,
  resolveVerifiedBundleMedia,
} from '../src/data/premiumBundles';
import { evaluateServerCartDeliveryPolicy } from '../server/pricing';
import { INITIAL_PRODUCTS } from '../src/data/initialCatalog';
import { SUPPORT_PHONE_DISPLAY } from '../src/constants/supportConfig';

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg);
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

async function main() {
  console.log('\n=== Native QuickWipe Bundle (/offers/quickwipe) Verification Suite ===\n');

  const suite = await runNativeQuickWipeSuite();
  for (const c of suite.checks) {
    console.log(`[${c.passed ? 'PASS' : 'FAIL'}] ${c.id} — ${c.title}\n       ${c.evidence}`);
  }
  let failed = suite.failedCount;
  let passed = suite.passedCount;

  async function extra(id: string, title: string, fn: () => Promise<string>) {
    try {
      const evidence = await fn();
      passed += 1;
      console.log(`[PASS] ${id} — ${title}\n       ${evidence}`);
    } catch (err: any) {
      failed += 1;
      console.log(`[FAIL] ${id} — ${title}\n       ${err?.message || String(err)}`);
    }
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boricart-native-guard-'));
  try {
    await extra(
      'NQ-06',
      'Production defaults fail closed: feature flag OFF (403), unverified staging (503), dev runner 404',
      async () => {
        const prevEnv = process.env.NODE_ENV;
        const prevFlag = process.env.ENABLE_NATIVE_BUNDLES;
        const prevStage = process.env.NATIVE_BUNDLES_FIRESTORE_STAGING_VERIFIED;
        process.env.NODE_ENV = 'production';
        delete process.env.ENABLE_NATIVE_BUNDLES;
        delete process.env.NATIVE_BUNDLES_FIRESTORE_STAGING_VERIFIED;

        const backend = new InMemoryTransactionalBackend();
        const { app } = createBoricartApp({
          uploadsDir: path.join(tmpDir, 'u1'),
          orderStoreOptions: { backendMode: 'memory_test_fixture', backend },
          disableAiCalls: true,
        });
        const { server, baseUrl } = await startServer(app);
        try {
          const st = await reqJson(baseUrl, 'GET', '/api/offers/quickwipe/status');
          assert(st.status === 200 && st.json.enabled === false && st.json.liveDataBlocked === true, 'Status must report disabled + liveDataBlocked=true');

          const off = await reqJson(baseUrl, 'POST', '/api/offers/quickwipe/orders', {
            headers: { 'Idempotency-Key': 'prod-flag-off-1' },
            body: { packageId: 'qw-5-packs', customerName: 'Test User', phone: '08000009100', state: 'Lagos', city: 'Ikeja', deliveryAddress: '1 Test Road, Ikeja' },
          });
          assert(off.status === 403 && off.json.code === 'FEATURE_DISABLED', `Expected 403 FEATURE_DISABLED, got ${off.status}`);

          process.env.ENABLE_NATIVE_BUNDLES = 'true';
          const unverified = await reqJson(baseUrl, 'POST', '/api/offers/quickwipe/orders', {
            headers: { 'Idempotency-Key': 'prod-stage-off-1' },
            body: { packageId: 'qw-5-packs', customerName: 'Test User', phone: '08000009100', state: 'Lagos', city: 'Ikeja', deliveryAddress: '1 Test Road, Ikeja' },
          });
          assert(unverified.status === 503 && unverified.json.code === 'STAGING_NOT_VERIFIED', `Expected 503 STAGING_NOT_VERIFIED, got ${unverified.status}`);

          const devRun = await reqJson(baseUrl, 'POST', '/api/dev/quickwipe-native/run');
          assert(devRun.status === 404, `Expected 404 for dev runner in production, got ${devRun.status}`);
        } finally {
          await closeServer(server);
          if (prevEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevEnv;
          if (prevFlag === undefined) delete process.env.ENABLE_NATIVE_BUNDLES; else process.env.ENABLE_NATIVE_BUNDLES = prevFlag;
          if (prevStage === undefined) delete process.env.NATIVE_BUNDLES_FIRESTORE_STAGING_VERIFIED; else process.env.NATIVE_BUNDLES_FIRESTORE_STAGING_VERIFIED = prevStage;
        }
        return 'Flag off=403 FEATURE_DISABLED, unverified staging=503 STAGING_NOT_VERIFIED, dev runner=404.';
      }
    );

    await extra(
      'NQ-07',
      'Cross-origin rejected (403), honeypot rejected (400), zero silent inventory seeding, singles & SP6 intact',
      async () => {
        const backend = new InMemoryTransactionalBackend();
        const { app, orderStore } = createBoricartApp({
          uploadsDir: path.join(tmpDir, 'u2'),
          orderStoreOptions: { backendMode: 'memory_test_fixture', backend },
          disableAiCalls: true,
        });
        const { server, baseUrl } = await startServer(app);
        try {
          const xorig = await reqJson(baseUrl, 'POST', '/api/offers/quickwipe/orders', {
            headers: {
              Origin: 'https://evil.example',
              'Idempotency-Key': 'xorig-test-1234',
            },
            body: { packageId: 'qw-5-packs', customerName: 'Test User', phone: '08000009200', state: 'Lagos', city: 'Ikeja', deliveryAddress: '1 Test Road, Ikeja' },
          });
          assert(xorig.status === 403 && xorig.json.code === 'ORIGIN_MISMATCH', `Expected 403 ORIGIN_MISMATCH, got ${xorig.status}`);

          const hp = await reqJson(baseUrl, 'POST', '/api/offers/quickwipe/orders', {
            headers: { 'Idempotency-Key': 'hp-test-12345' },
            body: { packageId: 'qw-5-packs', customerName: 'Bot User', phone: '08000009201', state: 'Lagos', city: 'Ikeja', deliveryAddress: '1 Bot Way, Ikeja', website_url: 'http://spam.test' },
          });
          assert(hp.status === 400, `Expected 400 honeypot, got ${hp.status}`);

          const ok = await reqJson(baseUrl, 'POST', '/api/offers/quickwipe/orders', {
            headers: { 'Idempotency-Key': `noseed-${crypto.randomBytes(4).toString('hex')}` },
            body: { packageId: 'qw-5-packs', customerName: 'TEST DO NOT FULFIL - NoSeed', phone: '08000009202', state: 'Lagos', city: 'Ikeja', deliveryAddress: '1 Test Road, Ikeja' },
          });
          assert(ok.status === 201 && ok.json.inventoryTracking === 'unseeded_awaiting_staging', 'Must NOT silently seed inventory');
          const inv = await orderStore.getPackInventory('pilot-quickwipe');
          assert(inv === null, 'Pack inventory record must remain null when not explicitly seeded');

          // Single catalog & SP6 untouched
          const cache = JSON.parse(fs.readFileSync(path.resolve('custom_products_cache.json'), 'utf-8'));
          const sp6Matches = cache.filter((p: any) =>
            JSON.stringify({ id: p.id, name: p.name, slug: p.slug, sku: p.sku, desc: p.description })
              .toLowerCase()
              .includes('sp6')
          ).length;
          const qwMatches = cache.filter((p: any) =>
            JSON.stringify({ id: p.id, name: p.name, slug: p.slug, sku: p.sku, desc: p.description })
              .toLowerCase()
              .includes('quickwipe')
          ).length;
          assert(cache.length === 12 && sp6Matches === 0 && qwMatches === 0, 'Catalog cache must stay untouched');
        } finally {
          await closeServer(server);
        }
        return 'Cross-origin=403, honeypot=400, inventory=unseeded (null), custom_products_cache.json=12 items (0 SP6 / 0 QuickWipe).';
      }
    );

    await extra(
      'NQ-08',
      'Bundle funnel registry: highest-to-lowest tiers (20->10->5), verified-only media lookup & 07073917746 support',
      async () => {
        const loaded = getPremiumBundleBySlug('quickwipe');
        if (!loaded || loaded.id !== QUICKWIPE_BUNDLE_OFFER.id) {
          throw new Error('getPremiumBundleBySlug("quickwipe") must resolve');
        }
        assert(loaded.packages.length === 3, 'Expected 3 confirmed pack tiers');
        assert(
          loaded.packages[0].unitsCount === 20 &&
            loaded.packages[0].priceNgn === 42000 &&
            loaded.packages[1].unitsCount === 10 &&
            loaded.packages[1].priceNgn === 32000 &&
            loaded.packages[2].unitsCount === 5 &&
            loaded.packages[2].priceNgn === 22000,
          'Packages must be sorted highest to lowest: 20 packs ₦42,000, 10 packs ₦32,000, 5 packs ₦22,000'
        );
        assert(loaded.howItWorks.length >= 3, 'How it works must have at least 3 steps');
        assert(loaded.problemPoints.length >= 3 && loaded.benefits.length >= 3 && loaded.safetyNotes.length >= 2, 'Funnel problem/benefits/safety lists must be populated');
        assert(SUPPORT_PHONE_DISPLAY === '07073917746', 'Official support phone must remain 07073917746');

        // Without a QuickWipe catalog entry, never borrow unrelated photos or placeholder portraits
        const offlineMedia = resolveVerifiedBundleMedia(loaded, INITIAL_PRODUCTS);
        assert(
          offlineMedia.hasPhotography === false &&
            offlineMedia.hasVideo === false &&
            offlineMedia.reviews.length === 0,
          'Must return empty photography/video/reviews when no QuickWipe assets exist'
        );

        // Reject placeholder portrait paths even if present in catalog, accept real product photo + verified video
        const syntheticCatalogEntry = {
          ...INITIAL_PRODUCTS[0],
          id: 'cat-shoe-wipes',
          name: 'QuickWipe Shoe Wipes',
          slug: 'quickwipe-shoe-wipes',
          status: 'published' as const,
          mainImage: '/assets/aistudio/image_11326346.png',
          images: ['https://cdn.example.test/quickwipe-pack-1.jpg', 'https://cdn.example.test/quickwipe-pack-2.jpg'],
          videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
        };
        const matchedMedia = resolveVerifiedBundleMedia(loaded, [syntheticCatalogEntry]);
        assert(
          matchedMedia.hasPhotography === true &&
            matchedMedia.images.length === 2 &&
            matchedMedia.images.every((i) => i.src.startsWith('https://cdn.example.test/')) &&
            matchedMedia.hasVideo === true,
          'Must filter out fallback placeholder portraits and preserve verified product photos & video'
        );

        return 'Packages sorted 20(₦42k)->10(₦32k)->5(₦22k); zero fake media in offline cache; verified matcher filters placeholders cleanly.';
      }
    );

    console.log('\n=== Native SP-6 Preview Draft (/offers/sp6) Verification Suite ===\n');

    const sp6Suite = await runNativeSp6Suite();
    for (const c of sp6Suite.checks) {
      console.log(`[${c.passed ? 'PASS' : 'FAIL'}] ${c.id} — ${c.title}\n       ${c.evidence}`);
    }
    passed += sp6Suite.passedCount;
    failed += sp6Suite.failedCount;

    await extra(
      'SP6-06',
      'Production lock: SP-6 stays disabled (403) even if global ENABLE_NATIVE_BUNDLES=true & QuickWipe staging verified; dev runner=404',
      async () => {
        const prevEnv = process.env.NODE_ENV;
        const prevFlag = process.env.ENABLE_NATIVE_BUNDLES;
        const prevStage = process.env.NATIVE_BUNDLES_FIRESTORE_STAGING_VERIFIED;
        const prevSp6Flag = process.env.ENABLE_NATIVE_BUNDLE_SP6;
        const prevSp6Stage = process.env.NATIVE_BUNDLE_SP6_STAGING_VERIFIED;

        process.env.NODE_ENV = 'production';
        process.env.ENABLE_NATIVE_BUNDLES = 'true';
        process.env.NATIVE_BUNDLES_FIRESTORE_STAGING_VERIFIED = 'true';
        delete process.env.ENABLE_NATIVE_BUNDLE_SP6;
        delete process.env.NATIVE_BUNDLE_SP6_STAGING_VERIFIED;

        const backend = new InMemoryTransactionalBackend();
        const { app } = createBoricartApp({
          uploadsDir: path.join(tmpDir, 'u-sp6-prod'),
          orderStoreOptions: { backendMode: 'memory_test_fixture', backend },
          disableAiCalls: true,
        });
        const { server, baseUrl } = await startServer(app);
        try {
          const sp6Status = await reqJson(baseUrl, 'GET', '/api/offers/sp6/status');
          assert(
            sp6Status.status === 200 &&
              sp6Status.json.enabled === false &&
              sp6Status.json.devPreviewOnly === true &&
              sp6Status.json.liveDataBlocked === true,
            'SP-6 status must report enabled=false and liveDataBlocked=true in production without per-offer approval'
          );

          const sp6Order = await reqJson(baseUrl, 'POST', '/api/offers/sp6/orders', {
            headers: { 'Idempotency-Key': 'sp6-prod-lock-check-1' },
            body: {
              packageId: 'sp6-6-tubes',
              customerName: 'Prod Lock Check',
              phone: '08000009650',
              state: 'Lagos',
              city: 'Ikeja',
              deliveryAddress: '1 Test Street, Ikeja',
            },
          });
          assert(
            sp6Order.status === 403 && sp6Order.json.code === 'FEATURE_DISABLED',
            `Expected 403 FEATURE_DISABLED for SP-6 in prod, got ${sp6Order.status}`
          );

          const sp6DevRun = await reqJson(baseUrl, 'POST', '/api/dev/sp6-native/run');
          assert(sp6DevRun.status === 404, `Expected 404 for /api/dev/sp6-native/run in prod, got ${sp6DevRun.status}`);
        } finally {
          await closeServer(server);
          if (prevEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevEnv;
          if (prevFlag === undefined) delete process.env.ENABLE_NATIVE_BUNDLES; else process.env.ENABLE_NATIVE_BUNDLES = prevFlag;
          if (prevStage === undefined) delete process.env.NATIVE_BUNDLES_FIRESTORE_STAGING_VERIFIED; else process.env.NATIVE_BUNDLES_FIRESTORE_STAGING_VERIFIED = prevStage;
          if (prevSp6Flag === undefined) delete process.env.ENABLE_NATIVE_BUNDLE_SP6; else process.env.ENABLE_NATIVE_BUNDLE_SP6 = prevSp6Flag;
          if (prevSp6Stage === undefined) delete process.env.NATIVE_BUNDLE_SP6_STAGING_VERIFIED; else process.env.NATIVE_BUNDLE_SP6_STAGING_VERIFIED = prevSp6Stage;
        }
        return 'Even with ENABLE_NATIVE_BUNDLES=true + staging verified, SP-6 stayed locked in prod (403 FEATURE_DISABLED) and dev runner returned 404.';
      }
    );

    await extra(
      'SP6-07',
      'SP-6 compliance: tiers 10->6->3, zero discounts/medical cures/unverified photos, hidden from store cards, singles rule intact',
      async () => {
        const sp6 = getPremiumBundleBySlug('sp6');
        if (!sp6 || sp6.id !== SP6_BUNDLE_OFFER.id) {
          throw new Error('getPremiumBundleBySlug("sp6") must resolve');
        }
        assert(sp6.status === 'preview_draft', 'SP-6 must remain preview_draft');
        assert(
          sp6.packages.length === 3 &&
            sp6.packages[0].unitsCount === 10 &&
            sp6.packages[0].priceNgn === 44000 &&
            sp6.packages[1].unitsCount === 6 &&
            sp6.packages[1].priceNgn === 34000 &&
            sp6.packages[2].unitsCount === 3 &&
            sp6.packages[2].priceNgn === 23000,
          'SP-6 packages must sort 10 tubes ₦44,000 -> 6 tubes ₦34,000 -> 3 tubes ₦23,000'
        );

        const prevViteFlag = process.env.VITE_ENABLE_NATIVE_BUNDLES;
        process.env.VITE_ENABLE_NATIVE_BUNDLES = 'true';
        try {
          const visible = getVisiblePremiumBundles();
          assert(
            !visible.some((b) => b.slug === 'sp6'),
            'SP-6 preview_draft must NOT appear in visible Bundle Offers storefront cards'
          );
        } finally {
          if (prevViteFlag === undefined) delete process.env.VITE_ENABLE_NATIVE_BUNDLES;
          else process.env.VITE_ENABLE_NATIVE_BUNDLES = prevViteFlag;
        }

        const sp6Media = resolveVerifiedBundleMedia(sp6, INITIAL_PRODUCTS);
        assert(
          sp6Media.hasPhotography === false &&
            sp6Media.hasVideo === false &&
            sp6Media.reviews.length === 0,
          'SP-6 must render zero unverified images, videos, or reviews'
        );

        const positiveCopy = [
          sp6.headline,
          sp6.subheadline,
          sp6.podRuleSummary,
          sp6.depositRuleSummary,
          ...sp6.benefits.map((b) => `${b.title} ${b.description}`),
          ...sp6.howToUse,
          ...sp6.howItWorks.map((s) => `${s.title} ${s.description}`),
          ...sp6.packages.map((p) => `${p.label} ${p.badgeText || ''} ${p.note}`),
        ]
          .join(' ')
          .toLowerCase();

        assert(!positiveCopy.includes('% off') && !positiveCopy.includes('buy ') && !positiveCopy.includes('5,000'), 'Forbidden discount or ₦5,000 savings claim found in SP-6 copy');
        assert(!positiveCopy.includes('hole') && !positiveCopy.includes('gum disease') && !positiveCopy.includes('cure'), 'Forbidden unverified dental medical claim found in positive SP-6 copy');

        // Confirm Single Offers delivery policy completely intact (₦24,999 -> ₦5,000; ₦25,000 -> ₦0)
        const belowSingle = evaluateServerCartDeliveryPolicy(
          [{ ...INITIAL_PRODUCTS[0], isFreeDelivery: false, deliveryDiscountPercent: 0 }],
          24999,
          undefined,
          'Lagos'
        );
        const freeSingle = evaluateServerCartDeliveryPolicy(
          [{ ...INITIAL_PRODUCTS[0], isFreeDelivery: false, deliveryDiscountPercent: 0 }],
          25000,
          undefined,
          'Kano'
        );
        assert(belowSingle.deliveryFee === 5000 && freeSingle.deliveryFee === 0, 'Single Offers delivery rule (₦5k < ₦25k, ₦0 >= ₦25k) must remain intact');

        return 'SP-6 sorted 10(₦44k)->6(₦34k)->3(₦23k), preview_draft hidden from storefront cards, zero fake photos/discounts/cures, singles delivery ₦24,999->₦5k / ₦25,000->₦0 intact.';
      }
    );
  } finally {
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
  console.error('Native QuickWipe verification failed:', err);
  process.exit(1);
});
