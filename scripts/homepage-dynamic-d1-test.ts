import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { createNodeSqliteD1Adapter, type D1LikeDatabase } from '../deploy/cloudflare-staging/d1-sqlite-adapter';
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
const MIGRATION_0003_SQL = fs.readFileSync(
  path.resolve('deploy/cloudflare-staging/migrations/0003_homepage_banners_and_categories.sql'),
  'utf8'
);
const MIGRATION_0004_SQL = fs.readFileSync(
  path.resolve('deploy/cloudflare-staging/migrations/0004_banner_image_mode_and_media.sql'),
  'utf8'
);

const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
]);
const VALID_WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

const PROJECT_ID = 'gen-lang-client-0630508096';
const ROOT_ADMIN = 'boricartmarketplace@gmail.com';
const KID = 'homepage-test-key-1';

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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boricart-home-d1-'));
  const dbPath = path.join(tmpDir, 'staging-home.sqlite');
  let passed = 0;
  const check = (name: string) => {
    passed++;
    console.log(`PASS [${passed}]: ${name}`);
  };

  try {
    let adapter = await createNodeSqliteD1Adapter(dbPath, SCHEMA_SQL);
    let db = adapter.db;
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

    // 1. Apply 0002 (idempotent) + raw 0003 + raw 0004 SQL migrations + repeated applyHomepageSchemaMigrations
    await db.exec!(MIGRATION_0002_SQL);
    await db.exec!(MIGRATION_0002_SQL);
    await db.exec!(MIGRATION_0003_SQL);
    await db.exec!(MIGRATION_0004_SQL);
    await applyHomepageSchemaMigrations(db);
    await applyHomepageSchemaMigrations(db);

    const tablesRes = await db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all<{ name: string }>();
    const tableNames = new Set(tablesRes.results.map((r) => r.name));
    for (const req of [
      'orders',
      'inventory_packs',
      'inventory_reservations',
      'abandoned_leads',
      'webhook_nonces',
      'tracking_outbox',
      'staff_admins',
      'audit_logs',
      'categories',
      'catalog_products',
      'bundle_components',
      'bundle_package_tiers',
      'homepage_banners',
      'staging_media_assets',
    ]) {
      assert.ok(tableNames.has(req), `Missing expected table: ${req}`);
    }

    const env = makeEnv(db);
    const health = await reqJson(env, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.homepageBannersMigrated, true);
    assert.equal(health.json.mediaAssetsEnabled, true);
    check('Additive idempotent 0002 + 0003 + 0004 migrations preserve all 14 tables');

    const adminToken = signTestJwt({ sub: 'uid_admin', email: ROOT_ADMIN, email_verified: true });
    const keeperToken = signTestJwt({ sub: 'uid_keeper', email: 'keeper@boricart.test', email_verified: true });
    const dispToken = signTestJwt({ sub: 'uid_disp', email: 'dispatch@boricart.test', email_verified: true });
    const suspToken = signTestJwt({ sub: 'uid_susp', email: 'suspended@boricart.test', email_verified: true });

    // 2. Role enforcement on all banner, category & media admin endpoints
    for (const [method, urlPath] of [
      ['GET', '/api/admin/banners'],
      ['POST', '/api/admin/banners'],
      ['POST', '/api/admin/banners/reorder'],
      ['GET', '/api/admin/categories'],
      ['POST', '/api/admin/categories'],
      ['POST', '/api/admin/categories/reorder'],
      ['GET', '/api/admin/media'],
      ['POST', '/api/admin/media'],
      ['DELETE', '/api/admin/media/med_dummy123'],
    ] as const) {
      assert.equal((await reqJson(env, method, urlPath)).status, 401);
      assert.equal((await reqJson(env, method, urlPath, { token: keeperToken })).status, 403);
      assert.equal((await reqJson(env, method, urlPath, { token: dispToken })).status, 403);
      assert.equal((await reqJson(env, method, urlPath, { token: suspToken })).status, 403);
    }
    check('Role enforcement: unauth 401, store_keeper/dispatcher/suspended 403 on banners, categories & media');
    // The hosted administrator login must use the same authentication and role checks.
    assert.equal((await reqJson(env, 'GET', '/api/auth/me')).status, 401);
    assert.equal((await reqJson(env, 'GET', '/api/auth/me', { token: 'invalid' })).status, 401);
    assert.equal((await reqJson(env, 'GET', '/api/auth/me', { token: suspToken })).status, 403);
    for (const [token, role] of [[adminToken, 'overall_admin'], [keeperToken, 'store_keeper'], [dispToken, 'order_dispatcher']]) {
      const me = await reqJson(env, 'GET', '/api/auth/me', { token });
      assert.equal(me.status, 200);
      assert.equal(me.json.role, role);
      assert.equal(me.json.status, 'active');
      assert.equal(me.json.emailVerified, true);
    }
    check('Staff login identity endpoint verifies valid tokens and active roles only');

    // 3. Empty public homepage state (0 banners, 0 categories)
    const emptyHp = await reqJson(env, 'GET', '/api/public/homepage');
    assert.equal(emptyHp.status, 200);
    assert.equal((emptyHp.json.banners as unknown[]).length, 0);
    assert.equal((emptyHp.json.categories as unknown[]).length, 0);
    assert.equal(emptyHp.json.bannersMigrated, true);
    assert.equal(emptyHp.json.categoriesMigrated, true);
    check('Empty public homepage returns 0 banners and 0 categories cleanly');

    // 4. Category CRUD, invalid/placeholder block, zero-product hiding, counts, delete restriction
    const badCat = await reqJson(env, 'POST', '/api/admin/categories', {
      token: adminToken,
      body: { name: 'ff', slug: 'ff', status: 'published' },
    });
    assert.equal(badCat.status, 400);
    assert.equal(badCat.json.code, 'INVALID_PUBLIC_CATEGORY');

    const catARes = await reqJson(env, 'POST', '/api/admin/categories', {
      token: adminToken,
      body: {
        name: 'Home Care',
        slug: 'home-care',
        description: 'Everyday cleaning essentials',
        image: 'https://shopatboricart.com.ng/img/home-care.jpg',
        imageAlt: 'Home care essentials',
        themePreset: 'sage',
        status: 'draft',
      },
    });
    assert.equal(catARes.status, 201);
    const catAId = String((catARes.json.category as Record<string, unknown>).id);
    assert.equal((catARes.json.category as Record<string, unknown>).status, 'draft');

    // Duplicate slug rejected
    const dupCat = await reqJson(env, 'POST', '/api/admin/categories', {
      token: adminToken,
      body: { name: 'Home Care Duplicate', slug: 'home-care' },
    });
    assert.equal(dupCat.status, 409);

    // Publish valid category with 0 products -> still hidden publicly!
    const pubCatARes = await reqJson(env, 'POST', `/api/admin/categories/${catAId}/publish`, {
      token: adminToken,
      body: {},
    });
    assert.equal(pubCatARes.status, 200);
    assert.equal((pubCatARes.json.category as Record<string, unknown>).status, 'published');
    const pubCatsZero = await reqJson(env, 'GET', '/api/categories/public');
    assert.equal((pubCatsZero.json.categories as unknown[]).length, 0);

    // Create second category & reorder
    const catBRes = await reqJson(env, 'POST', '/api/admin/categories', {
      token: adminToken,
      body: { name: 'Personal Care', slug: 'personal-care', iconName: 'Heart', themePreset: 'blue', status: 'published' },
    });
    assert.equal(catBRes.status, 201);
    const catBId = String((catBRes.json.category as Record<string, unknown>).id);
    assert.equal((catBRes.json.category as Record<string, unknown>).iconName, 'Heart');

    // Update iconName via PATCH and verify persistence
    const patchCatB = await reqJson(env, 'PATCH', `/api/admin/categories/${catBId}`, {
      token: adminToken,
      body: { iconName: 'Sparkles' },
    });
    assert.equal(patchCatB.status, 200);
    assert.equal((patchCatB.json.category as Record<string, unknown>).iconName, 'Sparkles');

    const catUnusedRes = await reqJson(env, 'POST', '/api/admin/categories', {
      token: adminToken,
      body: { name: 'Kitchen Tools', slug: 'kitchen-tools', themePreset: 'coral', status: 'draft' },
    });
    assert.equal(catUnusedRes.status, 201);
    const catUnusedId = String((catUnusedRes.json.category as Record<string, unknown>).id);

    // Add a DRAFT product in Home Care -> public still 0, admin shows total=1, published=0
    const prodARes = await reqJson(env, 'POST', '/api/admin/products', {
      token: adminToken,
      body: {
        name: 'QuickWipe Single Bottle',
        slug: 'quickwipe-single',
        categoryId: catAId,
        categoryName: 'Home Care',
        regularPrice: 12000,
        stockQuantity: 15,
        mainImage: 'https://shopatboricart.com.ng/img/qw-single.jpg',
        shortDescription: 'Practical surface spray for daily cleaning.',
      },
    });
    assert.equal(prodARes.status, 201);
    const prodAId = String((prodARes.json.product as Record<string, unknown>).id);

    const adminCatsBefore = await reqJson(env, 'GET', '/api/admin/categories', { token: adminToken });
    const adminCatA = (adminCatsBefore.json.categories as Array<Record<string, unknown>>).find((c) => c.id === catAId)!;
    assert.equal(adminCatA.totalProductCount, 1);
    assert.equal(adminCatA.publishedProductCount, 0);
    assert.equal(((await reqJson(env, 'GET', '/api/categories/public')).json.categories as unknown[]).length, 0);

    // Publish product A -> Home Care now appears publicly with count 1!
    const pubProdA = await reqJson(env, 'POST', `/api/admin/products/${prodAId}/publish`, {
      token: adminToken,
      body: {},
    });
    assert.equal(pubProdA.status, 200);

    // Add published product B in Personal Care
    const prodBRes = await reqJson(env, 'POST', '/api/admin/products', {
      token: adminToken,
      body: {
        name: 'SP-6 Oral Care Tube',
        slug: 'sp6-single-tube',
        categoryId: catBId,
        categoryName: 'Personal Care',
        regularPrice: 5000,
        stockQuantity: 30,
        mainImage: 'https://shopatboricart.com.ng/img/sp6-tube.jpg',
        shortDescription: 'Everyday probiotic toothpaste.',
      },
    });
    const prodBId = String((prodBRes.json.product as Record<string, unknown>).id);
    await reqJson(env, 'POST', `/api/admin/products/${prodBId}/publish`, { token: adminToken, body: {} });

    // Reorder Personal Care before Home Care
    const reorderCats = await reqJson(env, 'POST', '/api/admin/categories/reorder', {
      token: adminToken,
      body: { orderedIds: [catBId, catAId] },
    });
    assert.equal(reorderCats.status, 200);

    const pubCatsAfter = await reqJson(env, 'GET', '/api/categories/public');
    const pubCatList = pubCatsAfter.json.categories as Array<Record<string, unknown>>;
    assert.equal(pubCatList.length, 2);
    assert.equal(pubCatList[0].id, catBId);
    assert.equal(pubCatList[1].id, catAId);
    assert.equal(pubCatList[1].publishedProductCount, 1);

    // Cannot delete category referenced by product (409 CATEGORY_IN_USE)
    const delUsed = await reqJson(env, 'DELETE', `/api/admin/categories/${catAId}`, { token: adminToken });
    assert.equal(delUsed.status, 409);
    assert.equal(delUsed.json.code, 'CATEGORY_IN_USE');

    // Can delete unused category
    const delUnused = await reqJson(env, 'DELETE', `/api/admin/categories/${catUnusedId}`, { token: adminToken });
    assert.equal(delUnused.status, 200);
    assert.equal(delUnused.json.deleted, true);
    check('Category CRUD: draft/publish, placeholder rejection, zero-published hiding, reorder & 409 delete guard');

    // 5. Banner CRUD, strict validations, live derived price, publish/unpublish/archive/reorder/delete
    // Reject direct publish on create
    assert.equal(
      (await reqJson(env, 'POST', '/api/admin/banners', {
        token: adminToken,
        body: { heading: 'Direct Pub', targetType: 'product', targetRef: 'quickwipe-single', status: 'published' },
      })).json.code,
      'EXPLICIT_PUBLISH_REQUIRED'
    );
    // Reject unsafe image URLs
    assert.equal(
      (await reqJson(env, 'POST', '/api/admin/banners', {
        token: adminToken,
        body: { heading: 'Bad JS Img', targetType: 'shop', targetRef: 'all', imageUrl: 'javascript:alert(1)' },
      })).json.code,
      'INVALID_IMAGE_URL'
    );
    assert.equal(
      (await reqJson(env, 'POST', '/api/admin/banners', {
        token: adminToken,
        body: { heading: 'Bad SVG Img', targetType: 'shop', targetRef: 'all', imageUrl: 'data:image/svg+xml;base64,PHN2Zz4=' },
      })).json.code,
      'INVALID_IMAGE_URL'
    );
    // Reject external/unsafe route
    assert.equal(
      (await reqJson(env, 'POST', '/api/admin/banners', {
        token: adminToken,
        body: { heading: 'External Link', targetType: 'product', targetRef: 'https://evil.example/steal' },
      })).json.code,
      'INVALID_TARGET_ROUTE'
    );
    // Reject low WCAG contrast custom hex
    assert.equal(
      (await reqJson(env, 'POST', '/api/admin/banners', {
        token: adminToken,
        body: {
          heading: 'Low Contrast',
          targetType: 'shop',
          targetRef: 'all',
          themePreset: 'custom',
          bgColor: '#FFFFFF',
          fgColor: '#DDDDDD',
        },
      })).json.code,
      'LOW_CONTRAST'
    );
    // Reject invented discount copy
    assert.equal(
      (await reqJson(env, 'POST', '/api/admin/banners', {
        token: adminToken,
        body: { heading: 'Save 50% off today!', targetType: 'shop', targetRef: 'all' },
      })).json.code,
      'UNVERIFIED_DISCOUNT_CLAIM'
    );

    // Create draft banner 1 WITHOUT alt text -> publish blocked
    const b1Res = await reqJson(env, 'POST', '/api/admin/banners', {
      token: adminToken,
      body: {
        heading: 'QuickWipe Everyday Spray',
        subheading: 'Easy home cleaning.',
        eyebrow: 'Home Care',
        ctaLabel: 'View Details',
        imageUrl: 'https://shopatboricart.com.ng/img/qw-single.jpg',
        imageAlt: '',
        themePreset: 'gold',
        targetType: 'product',
        targetRef: 'quickwipe-single',
      },
    });
    assert.equal(b1Res.status, 201);
    const b1Id = String((b1Res.json.banner as Record<string, unknown>).id);
    const pubB1NoAlt = await reqJson(env, 'POST', `/api/admin/banners/${b1Id}/publish`, {
      token: adminToken,
      body: {},
    });
    assert.equal(pubB1NoAlt.status, 400);
    assert.equal(pubB1NoAlt.json.code, 'MISSING_ALT_TEXT');

    // Update alt text & publish banner 1 -> verify single-slide public response + derived price ₦12,000
    await reqJson(env, 'PATCH', `/api/admin/banners/${b1Id}`, {
      token: adminToken,
      body: { imageAlt: 'QuickWipe single spray bottle' },
    });
    const pubB1 = await reqJson(env, 'POST', `/api/admin/banners/${b1Id}/publish`, {
      token: adminToken,
      body: {},
    });
    assert.equal(pubB1.status, 200);

    const pubSingleBanner = await reqJson(env, 'GET', '/api/banners/public');
    assert.equal((pubSingleBanner.json.banners as unknown[]).length, 1);
    const firstPublicBnr = (pubSingleBanner.json.banners as Array<Record<string, unknown>>)[0];
    assert.equal(firstPublicBnr.derivedPriceNgn, 12000);
    assert.equal(firstPublicBnr.targetHref, '/product/quickwipe-single');
    assert.equal(firstPublicBnr.createdBy, undefined); // no private staff fields exposed!

    // Update linked product price -> verify banner derives NEW authoritative price live!
    await reqJson(env, 'PATCH', `/api/admin/products/${prodAId}`, {
      token: adminToken,
      body: { regularPrice: 13500 },
    });
    const afterPriceChange = await reqJson(env, 'GET', '/api/banners/public');
    assert.equal(
      (afterPriceChange.json.banners as Array<Record<string, unknown>>)[0].derivedPriceNgn,
      13500
    );

    // Create & publish banner 2 (custom WCAG-compliant colors), reorder 2 before 1
    const b2Res = await reqJson(env, 'POST', '/api/admin/banners', {
      token: adminToken,
      body: {
        heading: 'SP-6 Daily Oral Care',
        eyebrow: 'Personal Care',
        imageUrl: 'https://shopatboricart.com.ng/img/sp6-tube.jpg',
        imageAlt: 'SP-6 probiotic toothpaste tube',
        themePreset: 'custom',
        bgColor: '#124E57',
        fgColor: '#FFFFFF',
        btnBgColor: '#F5A623',
        btnFgColor: '#111111',
        targetType: 'product',
        targetRef: 'sp6-single-tube',
      },
    });
    assert.equal(b2Res.status, 201);
    const b2Id = String((b2Res.json.banner as Record<string, unknown>).id);
    await reqJson(env, 'POST', `/api/admin/banners/${b2Id}/publish`, { token: adminToken, body: {} });
    await reqJson(env, 'POST', '/api/admin/banners/reorder', {
      token: adminToken,
      body: { orderedIds: [b2Id, b1Id] },
    });

    const multiBanners = (await reqJson(env, 'GET', '/api/public/homepage')).json.banners as Array<Record<string, unknown>>;
    assert.equal(multiBanners.length, 2);
    assert.equal(multiBanners[0].id, b2Id);
    assert.equal(multiBanners[1].id, b1Id);

    // Delete published banner rejected (409 DELETE_DRAFT_ONLY)
    const delPubBnr = await reqJson(env, 'DELETE', `/api/admin/banners/${b1Id}`, { token: adminToken });
    assert.equal(delPubBnr.status, 409);
    assert.equal(delPubBnr.json.code, 'DELETE_DRAFT_ONLY');

    // Unpublish linked product -> banner automatically hidden from public!
    await reqJson(env, 'POST', `/api/admin/products/${prodAId}/unpublish`, { token: adminToken, body: {} });
    const hiddenLinked = (await reqJson(env, 'GET', '/api/banners/public')).json.banners as Array<Record<string, unknown>>;
    assert.equal(hiddenLinked.length, 1);
    assert.equal(hiddenLinked[0].id, b2Id);

    // Unpublish banner 1 and delete draft
    await reqJson(env, 'POST', `/api/admin/banners/${b1Id}/unpublish`, { token: adminToken, body: {} });
    const delDraftBnr = await reqJson(env, 'DELETE', `/api/admin/banners/${b1Id}`, { token: adminToken });
    assert.equal(delDraftBnr.status, 200);
    assert.equal(delDraftBnr.json.deleted, true);

    // Archive banner 2 -> public returns 0 banners
    await reqJson(env, 'POST', `/api/admin/banners/${b2Id}/archive`, { token: adminToken, body: {} });
    assert.equal(((await reqJson(env, 'GET', '/api/banners/public')).json.banners as unknown[]).length, 0);
    check('Banner CRUD: validations, contrast, false-savings guard, live derived price, lifecycle & auto-hide on unpublished target');

    // 5b. Staging Media Asset validation (magic-byte sniffing, >750KB rejection, multipart upload, full_image mode & 409 delete guard)
    const svgReject = await reqJson(env, 'POST', '/api/admin/media', {
      token: adminToken,
      body: {
        mimeType: 'image/svg+xml',
        dataBase64: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64'),
      },
    });
    assert.equal(svgReject.status, 400);
    assert.equal(svgReject.json.code, 'UNSUPPORTED_MEDIA_TYPE');

    const spoofReject = await reqJson(env, 'POST', '/api/admin/media', {
      token: adminToken,
      body: {
        mimeType: 'image/png',
        dataBase64: Buffer.from('<script>alert(1)</script>').toString('base64'),
      },
    });
    assert.equal(spoofReject.status, 400);
    assert.equal(spoofReject.json.code, 'INVALID_IMAGE_MAGIC_BYTES');

    const mismatchReject = await reqJson(env, 'POST', '/api/admin/media', {
      token: adminToken,
      body: {
        mimeType: 'image/jpeg',
        dataBase64: VALID_PNG_BYTES.toString('base64'),
      },
    });
    assert.equal(mismatchReject.status, 400);
    assert.equal(mismatchReject.json.code, 'MIME_MISMATCH');

    const tooBig = await reqJson(env, 'POST', '/api/admin/media', {
      token: adminToken,
      body: {
        mimeType: 'image/png',
        dataBase64: Buffer.concat([VALID_PNG_BYTES, Buffer.alloc(770 * 1024)]).toString('base64'),
      },
    });
    assert.equal(tooBig.status, 413);
    assert.equal(tooBig.json.code, 'FILE_TOO_LARGE');

    // Valid multipart/form-data desktop PNG upload
    const desktopFd = new FormData();
    desktopFd.append('file', new Blob([VALID_PNG_BYTES], { type: 'image/png' }), 'hero-1400x400.png');
    desktopFd.append('purpose', 'banner_desktop');
    desktopFd.append('altHint', 'Boricart Dry-Clean Spray Banner');
    const desktopUploadRaw = await handleWorkerRequest(
      new Request('https://staging-api.boricart.test/api/admin/media', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: desktopFd,
      }),
      env
    );
    assert.equal(desktopUploadRaw.status, 201);
    const desktopMediaJson = (await desktopUploadRaw.json()) as { asset: Record<string, unknown> };
    const desktopMediaId = String(desktopMediaJson.asset.id);
    const desktopMediaUrl = String(desktopMediaJson.asset.url);
    assert.ok(desktopMediaUrl.startsWith('/api/media/med_'));

    // Valid mobile WebP upload
    const mobileUploadRes = await reqJson(env, 'POST', '/api/admin/media', {
      token: adminToken,
      body: {
        mimeType: 'image/webp',
        purpose: 'banner_mobile',
        filename: 'hero-mobile-16x9.webp',
        dataBase64: VALID_WEBP_BYTES.toString('base64'),
      },
    });
    assert.equal(mobileUploadRes.status, 201);
    const mobileMediaUrl = String((mobileUploadRes.json.asset as Record<string, unknown>).url);

    // Public binary read route sets nosniff and exact bytes
    const publicMediaRes = await handleWorkerRequest(
      new Request(`https://staging-api.boricart.test${desktopMediaUrl}`, { method: 'GET' }),
      env
    );
    assert.equal(publicMediaRes.status, 200);
    assert.equal(publicMediaRes.headers.get('Content-Type'), 'image/png');
    assert.equal(publicMediaRes.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.deepEqual(Buffer.from(await publicMediaRes.arrayBuffer()), VALID_PNG_BYTES);

    // Untrusted external banner URL rejected (400 INVALID_IMAGE_URL)
    const untrustedUrlBanner = await reqJson(env, 'POST', '/api/admin/banners', {
      token: adminToken,
      body: {
        heading: 'Untrusted External Banner',
        targetType: 'shop',
        targetRef: 'all',
        imageUrl: 'https://untrusted-third-party.example/banner.jpg',
      },
    });
    assert.equal(untrustedUrlBanner.status, 400);
    assert.equal(untrustedUrlBanner.json.code, 'INVALID_IMAGE_URL');

    // Full-image mode defaults on create; cannot publish without desktop artwork
    const fullImgDraftNoArt = await reqJson(env, 'POST', '/api/admin/banners', {
      token: adminToken,
      body: {
        heading: 'Weekend Spray Banner',
        imageAlt: 'Weekend dry-clean spray desktop banner',
        targetType: 'product',
        targetRef: 'sp6-single-tube',
      },
    });
    assert.equal(fullImgDraftNoArt.status, 201);
    const fullBnrId = String((fullImgDraftNoArt.json.banner as Record<string, unknown>).id);
    assert.equal((fullImgDraftNoArt.json.banner as Record<string, unknown>).renderMode, 'full_image');
    const pubFullNoImg = await reqJson(env, 'POST', `/api/admin/banners/${fullBnrId}/publish`, {
      token: adminToken,
      body: {},
    });
    assert.equal(pubFullNoImg.status, 400);
    assert.equal(pubFullNoImg.json.code, 'MISSING_IMAGE');

    // Attach uploaded desktop + mobile artwork & publish full_image banner
    await reqJson(env, 'PATCH', `/api/admin/banners/${fullBnrId}`, {
      token: adminToken,
      body: {
        renderMode: 'full_image',
        imageUrl: desktopMediaUrl,
        mobileImageUrl: mobileMediaUrl,
        imageAlt: 'SP-6 Oral Care promotional hero artwork',
      },
    });
    const pubFullRes = await reqJson(env, 'POST', `/api/admin/banners/${fullBnrId}/publish`, {
      token: adminToken,
      body: {},
    });
    assert.equal(pubFullRes.status, 200);

    // Media in use cannot be deleted (409 MEDIA_IN_USE)
    const delInUseMedia = await reqJson(env, 'DELETE', `/api/admin/media/${desktopMediaId}`, {
      token: adminToken,
    });
    assert.equal(delInUseMedia.status, 409);
    assert.equal(delInUseMedia.json.code, 'MEDIA_IN_USE');

    // Unused uploaded media asset CAN be deleted cleanly
    const tempUploadRes = await reqJson(env, 'POST', '/api/admin/media', {
      token: adminToken,
      body: {
        mimeType: 'image/png',
        purpose: 'category',
        filename: 'unused-temp.png',
        dataBase64: VALID_PNG_BYTES.toString('base64'),
      },
    });
    assert.equal(tempUploadRes.status, 201);
    const tempMediaId = String((tempUploadRes.json.asset as Record<string, unknown>).id);
    const delUnusedMedia = await reqJson(env, 'DELETE', `/api/admin/media/${tempMediaId}`, {
      token: adminToken,
    });
    assert.equal(delUnusedMedia.status, 200);
    assert.equal(delUnusedMedia.json.deleted, true);
    check('Media store: magic-byte/MIME/size checks, binary GET + nosniff, full_image desktop+mobile banner & 409/200 delete guards');

    // 6. Persistence across SQLite close & reopen
    await reqJson(env, 'POST', `/api/admin/products/${prodAId}/publish`, { token: adminToken, body: {} });
    adapter.close();
    adapter = await createNodeSqliteD1Adapter(dbPath, SCHEMA_SQL);
    db = adapter.db;
    const reopenedEnv = makeEnv(db);
    const reopenedHp = await reqJson(reopenedEnv, 'GET', '/api/public/homepage');
    const reopenedBanners = reopenedHp.json.banners as Array<Record<string, unknown>>;
    const reopenedCats = reopenedHp.json.categories as Array<Record<string, unknown>>;
    assert.equal(reopenedCats.length, 2);
    assert.equal(reopenedCats.find((c) => c.id === catBId)?.iconName, 'Sparkles');
    assert.equal(reopenedBanners.length, 1);
    assert.equal(reopenedBanners[0].renderMode, 'full_image');
    assert.equal(reopenedBanners[0].imageUrl, desktopMediaUrl);
    assert.equal(reopenedBanners[0].mobileImageUrl, mobileMediaUrl);
    const reopenedMedia = await reqJson(reopenedEnv, 'GET', '/api/admin/media', { token: adminToken });
    assert.equal((reopenedMedia.json.assets as unknown[]).length, 2);
    check('D1 persistence verified across full SQLite close & reopen (full_image banner, iconName, media store)');

    // 7. Static UI contract checks (full_image clean artwork + inset carousel + single-row sliding category + no overflow/fake saves)
    const sliderSrc = fs.readFileSync(path.resolve('src/components/home/PromoShowcaseSlider.tsx'), 'utf8');
    assert.ok(sliderSrc.includes('rounded-[16px] sm:rounded-[22px] lg:rounded-[26px]'), 'Inset rounded card radius must stay');
    assert.ok(sliderSrc.includes('aspect-[16/9]'), 'Mobile 16:9 aspect must stay');
    assert.ok(sliderSrc.includes('lg:aspect-[2.85/1]'), 'Desktop promotional card uses the updated 2.85:1 ratio');
    assert.ok(sliderSrc.includes('displaySlides') && sliderSrc.includes('boricart-promo-card') && sliderSrc.includes('inert={!isCurrent}'), 'Carousel shows peek cards without exposing their controls to focus');
    const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
    assert.ok(css.includes('--promo-width: 86%') && css.includes('--promo-width: min(64%, 1050px)'), 'Mobile and desktop peek widths must be responsive');
    assert.ok(sliderSrc.includes('bannersSource'), 'Slider must distinguish d1 vs dev_preview vs unavailable');
    assert.ok(sliderSrc.includes("slide.renderMode === 'full_image'"), 'Slider must support primary full_image banner rendering');
    assert.ok(sliderSrc.includes('<picture') && sliderSrc.includes('slide.mobileImage'), 'Slider must use responsive <picture> for optional mobile artwork');

    const homeSrc = fs.readFileSync(path.resolve('src/pages/HomePage.tsx'), 'utf8');
    assert.ok(homeSrc.includes('flex flex-nowrap'), 'Category row must be single-row horizontal flex');
    assert.ok(homeSrc.includes('overflow-x-auto'), 'Category row must scroll horizontally');
    assert.ok(homeSrc.includes('overflow-x-clip'), 'Homepage root must clip horizontal overflow');
    assert.ok(homeSrc.includes('grid-cols-2 lg:grid-cols-4'), 'Product grid must remain 2 cols mobile / 4 cols desktop');
    assert.ok(!homeSrc.includes('md:grid md:grid-cols-6'), 'Category row must NOT wrap into desktop grid rows');
    assert.ok(homeSrc.includes('Scroll categories left') && homeSrc.includes('Scroll categories right'), 'Desktop arrow buttons required');
    assert.ok(homeSrc.includes('renderCategoryFallbackIcon'), 'Category cards must render backend iconName fallback');

    const adminBannersSrc = fs.readFileSync(path.resolve('src/pages/admin/HomepageBannersTab.tsx'), 'utf8');
    assert.ok(!adminBannersSrc.includes('localStorage.setItem'), 'HomepageBannersTab must NEVER fake localStorage saves');
    assert.ok(adminBannersSrc.includes('uploadStagingMediaAsset'), 'HomepageBannersTab must upload to real D1 media store');
    assert.ok(adminBannersSrc.includes("useState<'full_image' | 'composed'>('full_image')"), 'Full-image mode must be the default banner mode');
    check('Static UI contract checks passed (full_image artwork carousel, single-row category slider + icons, no fake saves)');

    console.log(`\nALL ${passed} DYNAMIC HOMEPAGE D1 TESTS PASSED`);
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
}

run().catch((err) => {
  console.error('HOMEPAGE DYNAMIC D1 TEST FAILED:', err);
  process.exit(1);
});
