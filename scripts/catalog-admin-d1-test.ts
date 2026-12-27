import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { createNodeSqliteD1Adapter, type D1LikeDatabase } from '../deploy/cloudflare-staging/d1-sqlite-adapter';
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
const KID = 'catalog-test-key-1';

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

async function reqJson(
  env: WorkerEnv,
  method: string,
  urlPath: string,
  opts: { body?: unknown; token?: string; headers?: Record<string, string> } = {}
): Promise<{ status: number; json: Record<string, unknown> }> {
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
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

function makeEnv(db: D1LikeDatabase): WorkerEnv {
  return {
    DB: db,
    ENVIRONMENT: 'staging',
    ROOT_ADMIN_EMAIL: ROOT_ADMIN,
    FIREBASE_PROJECT_ID: PROJECT_ID,
    CATALOG_SOURCE: 'd1',
    ENABLE_NATIVE_BUNDLES: 'false',
    ENABLE_NATIVE_BUNDLE_SP6: 'false',
    DISABLE_LIVE_TRACKING: 'true',
    ALLOWED_ORIGINS: 'https://staging.boricart.com.ng',
    JWKS_OVERRIDE: { keys: [publicJwk as JsonWebKey & { kid?: string; alg?: string; use?: string }] },
  };
}

async function run() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boricart-cat-d1-'));
  const dbPath = path.join(tmpDir, 'staging-catalog.sqlite');
  let passed = 0;
  const check = (name: string) => {
    passed++;
    console.log(`PASS [${passed}]: ${name}`);
  };

  try {
    let adapter = await createNodeSqliteD1Adapter(dbPath, SCHEMA_SQL);
    let db = adapter.db;
    // Seed staff admins
    const now = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO staff_admins (email, uid, role, status, display_name, updated_at)
         VALUES (?, ?, ?, 'active', ?, ?)`
      )
      .bind(ROOT_ADMIN, 'uid_admin', 'overall_admin', 'Sola Admin', now)
      .run();
    await db
      .prepare(
        `INSERT INTO staff_admins (email, uid, role, status, display_name, updated_at)
         VALUES (?, ?, ?, 'active', ?, ?)`
      )
      .bind('keeper@boricart.test', 'uid_keeper', 'store_keeper', 'Store Keeper', now)
      .run();
    await db
      .prepare(
        `INSERT INTO staff_admins (email, uid, role, status, display_name, updated_at)
         VALUES (?, ?, ?, 'active', ?, ?)`
      )
      .bind('dispatch@boricart.test', 'uid_disp', 'order_dispatcher', 'Dispatcher', now)
      .run();
    await db
      .prepare(
        `INSERT INTO staff_admins (email, uid, role, status, display_name, updated_at)
         VALUES (?, ?, ?, 'suspended', ?, ?)`
      )
      .bind('suspended@boricart.test', 'uid_susp', 'overall_admin', 'Suspended Admin', now)
      .run();

    // 1. Apply additive migration TWICE to verify idempotency and confirm all 8 original tables intact
    await db.exec!(MIGRATION_0002_SQL);
    await db.exec!(MIGRATION_0002_SQL);
    const tablesRes = await db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all<{ name: string }>();
    const tableNames = new Set(tablesRes.results.map((r) => r.name));
    for (const orig of [
      'orders',
      'inventory_packs',
      'inventory_reservations',
      'abandoned_leads',
      'webhook_nonces',
      'tracking_outbox',
      'staff_admins',
      'audit_logs',
    ]) {
      assert.ok(tableNames.has(orig), `Original table missing: ${orig}`);
    }
    for (const added of ['categories', 'catalog_products', 'bundle_components', 'bundle_package_tiers']) {
      assert.ok(tableNames.has(added), `Added catalog table missing: ${added}`);
    }
    const env = makeEnv(db);
    const health = await reqJson(env, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.catalogBackend, 'd1_catalog');
    assert.equal(health.json.nativeBundlesLocked, true);
    assert.equal(health.json.sp6Locked, true);
    check('Idempotent additive migration preserves all 8 original tables and adds 4 catalog tables');

    // Tokens
    const adminToken = signTestJwt({ sub: 'uid_admin', email: ROOT_ADMIN, email_verified: true });
    const unverifiedToken = signTestJwt({ sub: 'uid_admin', email: ROOT_ADMIN, email_verified: false });
    const keeperToken = signTestJwt({ sub: 'uid_keeper', email: 'keeper@boricart.test', email_verified: true });
    const dispToken = signTestJwt({ sub: 'uid_disp', email: 'dispatch@boricart.test', email_verified: true });
    const suspToken = signTestJwt({ sub: 'uid_susp', email: 'suspended@boricart.test', email_verified: true });

    // 2. Role enforcement across admin catalog endpoints
    assert.equal((await reqJson(env, 'POST', '/api/admin/products', { body: { name: 'X' } })).status, 401);
    assert.equal((await reqJson(env, 'POST', '/api/admin/products', { token: unverifiedToken, body: { name: 'X' } })).status, 401);
    assert.equal((await reqJson(env, 'POST', '/api/admin/products', { token: keeperToken, body: { name: 'X' } })).status, 403);
    assert.equal((await reqJson(env, 'POST', '/api/admin/products', { token: dispToken, body: { name: 'X' } })).status, 403);
    assert.equal((await reqJson(env, 'POST', '/api/admin/products', { token: suspToken, body: { name: 'X' } })).status, 403);
    assert.equal((await reqJson(env, 'GET', '/api/admin/categories', { token: keeperToken })).status, 403);
    check('Strict role enforcement: unauth/unverified 401, store_keeper/dispatcher/suspended 403');

    // 3. Category CRUD + duplicate slug rejection (draft/empty categories hidden publicly)
    const catRes = await reqJson(env, 'POST', '/api/admin/categories', {
      token: adminToken,
      body: { name: 'Home Care', slug: 'home-care', description: 'Everyday cleaning essentials' },
    });
    assert.equal(catRes.status, 201);
    const categoryId = String((catRes.json.category as Record<string, unknown>).id);
    const dupCat = await reqJson(env, 'POST', '/api/admin/categories', {
      token: adminToken,
      body: { name: 'Home Care Two', slug: 'home-care' },
    });
    assert.equal(dupCat.status, 409);
    const adminCats = await reqJson(env, 'GET', '/api/admin/categories', { token: adminToken });
    assert.equal(adminCats.status, 200);
    assert.equal((adminCats.json.categories as unknown[]).length, 1);
    const pubCats = await reqJson(env, 'GET', '/api/categories/public');
    assert.equal(pubCats.status, 200);
    assert.equal((pubCats.json.categories as unknown[]).length, 0);
    await reqJson(env, 'POST', `/api/admin/categories/${categoryId}/publish`, { token: adminToken, body: {} });
    check('Category CRUD persists, hides draft/empty categories publicly, and rejects duplicate slug (409)');

    // 4. Single Offer validation rejections + draft-first lifecycle
    assert.equal(
      (await reqJson(env, 'POST', '/api/admin/products', {
        token: adminToken,
        body: { name: 'AutoPub Fail', slug: 'autopub-fail', regularPrice: 10000, status: 'published' },
      })).json.code,
      'EXPLICIT_PUBLISH_REQUIRED'
    );
    assert.equal(
      (await reqJson(env, 'POST', '/api/admin/products', {
        token: adminToken,
        body: { name: 'Bad Price', slug: 'bad-price', regularPrice: -500 },
      })).status,
      400
    );
    assert.equal(
      (await reqJson(env, 'POST', '/api/admin/products', {
        token: adminToken,
        body: { name: 'Bad Promo', slug: 'bad-promo', regularPrice: 10000, promotionalPrice: 12000 },
      })).status,
      400
    );
    assert.equal(
      (await reqJson(env, 'POST', '/api/admin/products', {
        token: adminToken,
        body: { name: 'Reserved', slug: 'admin', regularPrice: 10000 },
      })).status,
      400
    );
    assert.equal(
      (await reqJson(env, 'POST', '/api/admin/products', {
        token: adminToken,
        body: {
          name: 'Bad Url',
          slug: 'bad-url',
          regularPrice: 10000,
          mainImage: 'javascript:alert(1)',
        },
      })).status,
      400
    );
    assert.equal(
      (await reqJson(env, 'POST', '/api/admin/products', {
        token: adminToken,
        body: {
          name: 'Fake Discount',
          slug: 'fake-discount',
          regularPrice: 10000,
          headline: 'Save 50% off today only!',
        },
      })).json.code,
      'UNVERIFIED_DISCOUNT_CLAIM'
    );

    // Create Single Product A (zero stock initially -> publish must be blocked!)
    const singleARes = await reqJson(env, 'POST', '/api/admin/products', {
      token: adminToken,
      body: {
        name: 'Microfiber Shoe Brush',
        slug: 'microfiber-shoe-brush',
        sku: 'BC-BRUSH-01',
        offerType: 'single',
        categoryId,
        regularPrice: 10000,
        costPrice: 3500,
        adSpend: 1200,
        stockQuantity: 0,
        mainImage: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=600',
        shortDescription: 'Soft bristle shoe brush for daily care.',
      },
    });
    assert.equal(singleARes.status, 201);
    const singleAId = String((singleARes.json.product as Record<string, unknown>).id);
    assert.equal((singleARes.json.product as Record<string, unknown>).status, 'draft');

    // Draft hidden on public routes (404)
    assert.equal((await reqJson(env, 'GET', '/api/catalog/public/microfiber-shoe-brush')).status, 404);

    // Explicit publish blocked while stock === 0
    const blockedPub = await reqJson(env, 'POST', `/api/admin/products/${singleAId}/publish`, { token: adminToken });
    assert.equal(blockedPub.status, 400);
    assert.equal(blockedPub.json.code, 'MISSING_STOCK');

    // Duplicate slug / SKU rejected
    assert.equal(
      (await reqJson(env, 'POST', '/api/admin/products', {
        token: adminToken,
        body: { name: 'Dup Brush', slug: 'microfiber-shoe-brush', sku: 'BC-BRUSH-02', regularPrice: 9000 },
      })).status,
      409
    );

    // Edit stock to 10 & explicit publish succeeds
    const editA = await reqJson(env, 'PATCH', `/api/admin/products/${singleAId}`, {
      token: adminToken,
      body: { stockQuantity: 10 },
    });
    assert.equal(editA.status, 200);
    const pubA = await reqJson(env, 'POST', `/api/admin/products/${singleAId}/publish`, { token: adminToken });
    assert.equal(pubA.status, 200);
    assert.equal((pubA.json.product as Record<string, unknown>).status, 'published');

    // Cannot DELETE a live published product
    const delLive = await reqJson(env, 'DELETE', `/api/admin/products/${singleAId}`, { token: adminToken });
    assert.equal(delLive.status, 409);

    // Create Single Product B (₦25,000 exact free-delivery boundary test)
    const singleBRes = await reqJson(env, 'POST', '/api/admin/products', {
      token: adminToken,
      body: {
        name: 'Deluxe Sneaker Spray',
        slug: 'deluxe-sneaker-spray',
        sku: 'BC-SPRAY-01',
        offerType: 'single',
        categoryId,
        regularPrice: 25000,
        stockQuantity: 6,
        mainImage: 'https://images.unsplash.com/photo-1584735175315-9d5df23860e6?w=600',
      },
    });
    assert.equal(singleBRes.status, 201);
    const singleBId = String((singleBRes.json.product as Record<string, unknown>).id);
    assert.equal((await reqJson(env, 'POST', `/api/admin/products/${singleBId}/publish`, { token: adminToken })).status, 200);

    // Create Single Product C (₦24,999 below-threshold delivery test)
    const singleCRes = await reqJson(env, 'POST', '/api/admin/products', {
      token: adminToken,
      body: {
        name: 'Compact Care Kit',
        slug: 'compact-care-kit',
        sku: 'BC-COMPACT-01',
        offerType: 'single',
        categoryId,
        regularPrice: 24999,
        stockQuantity: 5,
        mainImage: 'https://images.unsplash.com/photo-1560769629-975ec94e6a86?w=600',
      },
    });
    assert.equal(singleCRes.status, 201);
    const singleCId = String((singleCRes.json.product as Record<string, unknown>).id);
    assert.equal((await reqJson(env, 'POST', `/api/admin/products/${singleCId}/publish`, { token: adminToken })).status, 200);

    check('Single Offer draft-first creation, strict validation, explicit publish, and draft-only delete verified');

    // 5. Bundle Offer lifecycle with linked component SKUs (zero double-counting)
    const badBundleSelf = await reqJson(env, 'POST', '/api/admin/products', {
      token: adminToken,
      body: {
        id: 'bnd_self',
        name: 'Self Bundle',
        slug: 'self-bundle',
        offerType: 'bundle',
        regularPrice: 22000,
        bundleComponents: [{ componentProductId: 'bnd_self', quantity: 1 }],
      },
    });
    assert.equal(badBundleSelf.status, 400);
    assert.equal(badBundleSelf.json.code, 'CIRCULAR_BUNDLE');

    // Create valid component bundle: 2x Brush (stock 10) + 1x Spray (stock 6) -> effective max = MIN(5, 6) = 5
    const bundleRes = await reqJson(env, 'POST', '/api/admin/products', {
      token: adminToken,
      body: {
        name: 'Complete Shoe Care Bundle',
        slug: 'complete-shoe-care-bundle',
        sku: 'BC-BND-CARE',
        offerType: 'bundle',
        categoryId,
        regularPrice: 22000,
        mainImage: 'https://images.unsplash.com/photo-1525966222134-fcfa99b8ae77?w=600',
        bundleComponents: [
          { componentProductId: singleAId, quantity: 2 },
          { componentProductId: singleBId, quantity: 1 },
        ],
        packageOffers: [
          { packageId: 'qw-20-packs', title: '20 Packs', units: 20, priceNgn: 42000, isFreeDelivery: true, sortOrder: 0 },
          { packageId: 'qw-10-packs', title: '10 Packs', units: 10, priceNgn: 32000, isFreeDelivery: true, sortOrder: 1 },
          { packageId: 'qw-5-packs', title: '5 Packs', units: 5, priceNgn: 22000, isFreeDelivery: true, sortOrder: 2 },
        ],
      },
    });
    assert.equal(bundleRes.status, 201);
    const bundleProd = bundleRes.json.product as Record<string, unknown>;
    const bundleId = String(bundleProd.id);
    assert.equal(bundleProd.stockQuantity, 0); // bundle row itself does NOT double-count stock
    assert.equal(bundleProd.effectiveAvailableStock, 5); // MIN(10/2, 6/1) = 5

    // Reject nested bundle inside another bundle
    const nestedRes = await reqJson(env, 'POST', '/api/admin/products', {
      token: adminToken,
      body: {
        name: 'Nested Bundle',
        slug: 'nested-bundle',
        offerType: 'bundle',
        regularPrice: 50000,
        bundleComponents: [{ componentProductId: bundleId, quantity: 1 }],
      },
    });
    assert.equal(nestedRes.status, 400);
    assert.equal(nestedRes.json.code, 'NESTED_BUNDLE_FORBIDDEN');

    // Reject archiving a component currently linked inside a bundle
    const archInUse = await reqJson(env, 'POST', `/api/admin/products/${singleAId}/archive`, { token: adminToken });
    assert.equal(archInUse.status, 409);

    // Explicitly publish the bundle
    assert.equal((await reqJson(env, 'POST', `/api/admin/products/${bundleId}/publish`, { token: adminToken })).status, 200);

    // Verify SP-6 preview bundle stays draft & native SP-6 checkout stays locked closed
    const sp6Draft = await reqJson(env, 'POST', '/api/admin/products', {
      token: adminToken,
      body: {
        name: 'SP-6 Probiotic Toothpaste Preview',
        slug: 'sp6-preview-draft',
        sku: 'BC-SP6-PREV',
        offerType: 'bundle',
        categoryId,
        regularPrice: 23000,
        stockQuantity: 30,
        mainImage: 'https://images.unsplash.com/photo-1559591937-abc3a5d292f4?w=600',
        packageOffers: [
          { packageId: 'sp6-10-tubes', title: '10 Tubes', units: 10, priceNgn: 44000, isFreeDelivery: true, sortOrder: 0 },
          { packageId: 'sp6-6-tubes', title: '6 Tubes', units: 6, priceNgn: 34000, isFreeDelivery: true, sortOrder: 1 },
          { packageId: 'sp6-3-tubes', title: '3 Tubes', units: 3, priceNgn: 23000, isFreeDelivery: true, sortOrder: 2 },
        ],
      },
    });
    assert.equal(sp6Draft.status, 201);
    assert.equal((await reqJson(env, 'POST', '/api/offers/sp6/orders', { body: { packageId: 'sp6-3-tubes' } })).status, 403);
    check('Bundle Offer linked SKU validation, zero double-counting, QW/SP-6 tiers, and locked SP-6 checkout verified');

    // 6. Public catalog/detail privacy stripping & 404 on draft/unknown
    const pubList = await reqJson(env, 'GET', '/api/catalog/public');
    assert.equal(pubList.status, 200);
    const pubProducts = pubList.json.products as Array<Record<string, unknown>>;
    assert.equal(pubProducts.length, 4); // Single A, B, C + Care Bundle (NOT SP-6 draft!)
    const pubBundleDetail = await reqJson(env, 'GET', '/api/catalog/public/complete-shoe-care-bundle');
    assert.equal(pubBundleDetail.status, 200);
    const pbd = pubBundleDetail.json.product as Record<string, unknown>;
    assert.equal(pbd.costPrice, undefined);
    assert.equal(pbd.adSpend, undefined);
    assert.equal(pbd.createdBy, undefined);
    assert.equal(pbd.publishedBy, undefined);
    assert.equal((await reqJson(env, 'GET', '/api/catalog/public/sp6-preview-draft')).status, 404);
    assert.equal((await reqJson(env, 'GET', '/api/catalog/public/non-existent-slug')).status, 404);
    check('Public catalog returns published only, strips private margins/authors, and 404s draft/unknown slugs');

    // 7. Reload persistence: close & reopen SQLite file
    adapter.close();
    adapter = await createNodeSqliteD1Adapter(dbPath);
    db = adapter.db;
    const envReloaded = makeEnv(db);
    const afterReload = await reqJson(envReloaded, 'GET', '/api/catalog/public/complete-shoe-care-bundle');
    assert.equal(afterReload.status, 200);
    assert.equal((afterReload.json.product as Record<string, unknown>).effectiveAvailableStock, 5);
    assert.equal(((afterReload.json.product as Record<string, unknown>).packageOffers as unknown[]).length, 3);
    check('Reload persistence verified across SQLite close and reopen');

    // 8. Order delivery policy + atomic component SKU deduction without double-counting + oversell rollback
    // 8a. ₦24,999 single -> ₦5,000 flat fee
    const ord24999 = await reqJson(envReloaded, 'POST', '/api/orders/public', {
      headers: { 'Idempotency-Key': 'idem_24999_key' },
      body: {
        customerName: 'Ada Obi',
        phone: '08031234567',
        state: 'Lagos',
        city: 'Ikeja',
        deliveryAddress: '10 Allen Ave',
        items: [{ productId: singleCId, quantity: 1 }],
      },
    });
    assert.equal(ord24999.status, 201);
    assert.equal(ord24999.json.deliveryFee, 5000);
    assert.equal(ord24999.json.totalAmount, 29999);

    // 8b. ₦25,000 single -> ₦0 free delivery
    const ord25000 = await reqJson(envReloaded, 'POST', '/api/orders/public', {
      headers: { 'Idempotency-Key': 'idem_25000_key' },
      body: {
        customerName: 'Bola Ade',
        phone: '08031234568',
        state: 'FCT - Abuja',
        city: 'Wuse',
        deliveryAddress: '5 Aminu Kano Crescent',
        items: [{ productId: singleBId, quantity: 1 }],
      },
    });
    assert.equal(ord25000.status, 201);
    assert.equal(ord25000.json.deliveryFee, 0);
    assert.equal(ord25000.json.totalAmount, 25000);
    // Single B stock went from 6 -> 5

    // 8c. ₦22,000 approved bundle x2 -> ₦0 free delivery, deducts 4 brushes (10->6) and 2 sprays (5->3)
    const ordBundle = await reqJson(envReloaded, 'POST', '/api/orders/public', {
      headers: { 'Idempotency-Key': 'idem_bnd_2_key' },
      body: {
        customerName: 'Chidi Eze',
        phone: '08031234569',
        state: 'Rivers',
        city: 'Port Harcourt',
        deliveryAddress: '20 Aba Rd',
        items: [{ productId: bundleId, quantity: 2, packageId: 'qw-5-packs' }],
      },
    });
    assert.equal(ordBundle.status, 201);
    assert.equal(ordBundle.json.deliveryFee, 0);
    assert.equal(ordBundle.json.totalAmount, 44000);

    const brushAfter = await db.prepare('SELECT stock_quantity FROM catalog_products WHERE id = ?').bind(singleAId).first<{ stock_quantity: number }>();
    const sprayAfter = await db.prepare('SELECT stock_quantity FROM catalog_products WHERE id = ?').bind(singleBId).first<{ stock_quantity: number }>();
    const bndAfter = await db.prepare('SELECT stock_quantity FROM catalog_products WHERE id = ?').bind(bundleId).first<{ stock_quantity: number }>();
    assert.equal(brushAfter?.stock_quantity, 6);
    assert.equal(sprayAfter?.stock_quantity, 3);
    assert.equal(bndAfter?.stock_quantity, 0); // bundle row stays 0 — zero double-counting!

    // 8d. Oversell bundle (qty 4 needs 8 brushes, only 6 left) -> atomic rollback 409
    const oversell = await reqJson(envReloaded, 'POST', '/api/orders/public', {
      headers: { 'Idempotency-Key': 'idem_oversell_key' },
      body: {
        customerName: 'Dapo Kalu',
        phone: '08031234570',
        state: 'Lagos',
        city: 'Yaba',
        deliveryAddress: '1 Herbert Macaulay',
        items: [{ productId: bundleId, quantity: 4, packageId: 'qw-5-packs' }],
      },
    });
    assert.equal(oversell.status, 409);
    assert.equal(oversell.json.code, 'INSUFFICIENT_STOCK');
    const brushUnchanged = await db.prepare('SELECT stock_quantity FROM catalog_products WHERE id = ?').bind(singleAId).first<{ stock_quantity: number }>();
    assert.equal(brushUnchanged?.stock_quantity, 6);
    check('Delivery boundaries (₦24,999→₦5,000, ₦25,000→₦0, ₦22,000 bundle→₦0) + atomic component deduction + oversell rollback verified');

    // 9. Storefront card contract check ('View Details' only, no 'Add to Cart' or useCart on cards)
    const productCardSrc = fs.readFileSync(path.resolve('src/components/common/ProductCard.tsx'), 'utf8');
    const bundleCardSrc = fs.readFileSync(path.resolve('src/components/bundles/BundleOfferCard.tsx'), 'utf8');
    assert.ok(productCardSrc.includes('View Details'), 'ProductCard must render View Details');
    assert.ok(!productCardSrc.includes('Add to Cart'), 'ProductCard must not render Add to Cart');
    assert.ok(!productCardSrc.includes('useCart'), 'ProductCard must not call useCart');
    assert.ok(bundleCardSrc.includes('View Details'), 'BundleOfferCard must render View Details');
    assert.ok(!bundleCardSrc.includes('View Bundle Offer'), 'BundleOfferCard should use consistent View Details CTA');
    check('Storefront listing card contract verified (View Details only, zero Add to Cart on cards)');

    adapter.close();
    console.log(`\nALL ${passed} CATALOG ADMIN D1 TESTS PASSED`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('CATALOG ADMIN D1 TEST FAILED:', err);
  process.exit(1);
});
