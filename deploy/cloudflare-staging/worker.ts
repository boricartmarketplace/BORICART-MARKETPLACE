import type { D1LikeDatabase, D1LikePreparedStatement } from './d1-sqlite-adapter';
import { handleCrmWorkflowRoute } from './crm-workflow';
import { handleCrmFinance } from './crm-finance';
import { handleNativeFormAdmin,publicIntakeConfigured } from './crm-native-intake';
import { handleCrmStock } from './crm-stock';
import { handleCrmHr,hasHrAccess } from './crm-hr';
import {
  getD1CatalogProductForOrder,
  getPublicD1ProductBySlug,
  handleAdminCatalogRoute,
  hasCatalogMigration,
  listPublicD1Catalog,
  type OrderCatalogLookupResult,
} from './catalog-admin';
import {
  handleAdminHomepageBannersRoute,
  handleAdminMediaRoute,
  handleExtendedAdminCategoriesRoute,
  handlePublicMediaAssetRequest,
  hasHomepageBannersTable,
  hasStagingMediaTable,
  listPublicHomepageBanners,
  listPublicHomepageCategories,
} from './homepage-admin';
import {
  FREE_DELIVERY_THRESHOLD,
  NIGERIAN_STATES,
  STANDARD_SINGLE_DELIVERY_FEE,
} from '../../src/constants/deliveryConstants';
import { SUPPORT_PHONE_DISPLAY } from '../../src/constants/supportConfig';

/**
 * Boricart $0 Free-Tier Cloudflare Worker (Staging Target)
 *
 * - Pure Web Standards (zero Node-only deps, zero Express, zero AI SDK billing).
 * - Strictly fail-closed: if `env.DB` (D1) is unbound, every write/private route
 *   returns 503 STORAGE_NOT_CONFIGURED. Zero silent in-memory fallbacks.
 * - Native bundle write routes (`quickwipe`, `sp6`) stay locked closed (403
 *   FEATURE_DISABLED) until explicit staging verification flags are enabled.
 * - Live ad tracking pixels stay suppressed (`suppressed_staging`).
 * - Authorized read-only Firestore REST catalog fetch strips private financials
 *   and unverified/fabricated customer reviews.
 */

export interface VerifiedTokenClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

export interface WorkerCatalogItem {
  id: string;
  slug: string;
  name: string;
  sku?: string;
  categoryId?: string;
  categoryName?: string;
  shortDescription?: string;
  regularPrice: number;
  promotionalPrice?: number;
  mainImage?: string;
  images?: string[];
  stockQuantity?: number;
  stockStatus?: string;
  status: string;
  productType?: string;
  isFreeDelivery?: boolean;
  deliveryDiscountPercent?: number;
  packageOffers?: Array<{
    id: string;
    title: string;
    units: number;
    price: number;
    isFreeDelivery?: boolean;
  }>;
  reviewsList?: Array<{
    id?: string;
    author: string;
    location?: string;
    rating?: number;
    comment: string;
    date?: string;
    verifiedBuyer: boolean;
  }>;
}

export interface WorkerEnv {
  DB?: D1LikeDatabase;
  ASSETS?: { fetch(request: Request): Promise<Response> };
  ENVIRONMENT?: string;
  ALLOWED_ORIGINS?: string;
  ROOT_ADMIN_EMAIL?: string;
  FIREBASE_PROJECT_ID?: string;
  FIRESTORE_DATABASE_ID?: string;
  CATALOG_SOURCE?: string;
  ENABLE_NATIVE_BUNDLES?: string;
  NATIVE_BUNDLES_STAGING_VERIFIED?: string;
  ENABLE_NATIVE_BUNDLE_SP6?: string;
  NATIVE_BUNDLE_SP6_STAGING_VERIFIED?: string;
  ENABLE_NATIVE_BUNDLE_LEARNING_KIT?: string;
  NATIVE_BUNDLE_LEARNING_KIT_STAGING_VERIFIED?: string;
  DISABLE_LIVE_TRACKING?: string;
  DISABLE_AI_BILLING?: string;
  ENABLE_CRM_WORKFLOW?: string;
  ENABLE_PUBLIC_ORDER_FORMS?: string;
  PUBLIC_ORDER_TURNSTILE_SITE_KEY?: string;
  PUBLIC_ORDER_TURNSTILE_SECRET?: string;
  /** Test-only injection hooks (never set in Wrangler production/staging config). */
  CATALOG_OVERRIDE?: WorkerCatalogItem[];
  JWKS_OVERRIDE?: { keys: JsonWebKeyWithKid[] };
  FETCH_OVERRIDE?: typeof fetch;
}

interface JsonWebKeyWithKid extends JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

type StaffRole = 'overall_admin' | 'store_keeper' | 'order_dispatcher';

interface AuthenticatedStaff {
  uid: string;
  email: string;
  role: StaffRole;
  displayName: string;
}

interface BundlePackageSpec {
  packageId: string;
  title: string;
  units: number;
  priceNgn: number;
}

interface NativeBundleSpec {
  slug: string;
  productId: string;
  name: string;
  stockUnit: 'pack' | 'tube' | 'unit';
  crmSourceTag: string;
  orderNumberPrefix: string;
  devPreviewOnly: boolean;
  paymentPolicy:
    | 'quickwipe_pod_or_deposit'
    | 'sp6_nationwide_pod_confirm'
    | 'nationwide_pod_confirm_all';
  packages: BundlePackageSpec[];
}

const DEFAULT_PROJECT_ID = 'gen-lang-client-0630508096';
const DEFAULT_FIRESTORE_DB_ID = 'ai-studio-boricart-dbbcf3bb-8078-4f1c-8219-8c11f57f99de';
const DEFAULT_ROOT_ADMIN = 'boricartmarketplace@gmail.com';
const GOOGLE_SECURETOKEN_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const NIGERIAN_STATE_SET = new Set(NIGERIAN_STATES.map((s) => s.toLowerCase()));
const PREFERRED_HUB_STATES = new Set(['lagos', 'fct - abuja', 'rivers']);

const PRIVATE_PRODUCT_FIELDS = [
  'costPrice',
  'importedCostPrice',
  'localCostPrice',
  'adSpend',
  'offlinePrice',
  'offlineSoldCount',
  'supplierCost',
  'profitMargin',
];

const NATIVE_BUNDLES: Record<string, NativeBundleSpec> = {
  quickwipe: {
    slug: 'quickwipe',
    productId: 'pilot-quickwipe',
    name: 'QuickWipe Shoe Cleaning Wipes (Bundle Offer)',
    stockUnit: 'pack',
    crmSourceTag: 'native_quickwipe_pilot',
    orderNumberPrefix: 'BN',
    devPreviewOnly: false,
    paymentPolicy: 'quickwipe_pod_or_deposit',
    packages: [
      { packageId: 'qw-20-packs', title: 'QuickWipe 20 Packs', units: 20, priceNgn: 42000 },
      { packageId: 'qw-10-packs', title: 'QuickWipe 10 Packs', units: 10, priceNgn: 32000 },
      { packageId: 'qw-5-packs', title: 'QuickWipe 5 Packs', units: 5, priceNgn: 22000 },
    ],
  },
  sp6: {
    slug: 'sp6',
    productId: 'preview-sp6-toothpaste',
    name: 'SP-6 Probiotic Toothpaste (Bundle Preview Draft)',
    stockUnit: 'tube',
    crmSourceTag: 'native_sp6_preview',
    orderNumberPrefix: 'SP6N',
    devPreviewOnly: true,
    paymentPolicy: 'sp6_nationwide_pod_confirm',
    packages: [
      { packageId: 'sp6-10-tubes', title: 'SP-6 10 Tubes Bundle', units: 10, priceNgn: 44000 },
      { packageId: 'sp6-6-tubes', title: 'SP-6 6 Tubes Bundle', units: 6, priceNgn: 34000 },
      { packageId: 'sp6-3-tubes', title: 'SP-6 3 Tubes Bundle', units: 3, priceNgn: 23000 },
    ],
  },
  'learning-kit': {
    slug: 'learning-kit',
    productId: 'draft-learning-kit',
    name: '2-in-1 Learning Kit (Draft Bundle)',
    stockUnit: 'unit',
    crmSourceTag: 'native_learning_kit_draft',
    orderNumberPrefix: 'LKN',
    devPreviewOnly: true,
    paymentPolicy: 'nationwide_pod_confirm_all',
    packages: [
      { packageId: 'lk-1-kit', title: '1 × 2-in-1 Learning Kit', units: 1, priceNgn: 25000 },
      { packageId: 'lk-2-kits', title: '2 × 2-in-1 Learning Kits', units: 2, priceNgn: 50000 },
      { packageId: 'lk-3-kits', title: '3 × 2-in-1 Learning Kits', units: 3, priceNgn: 75000 },
    ],
  },
};

const VALID_ORDER_STATUSES = new Set([
  'pending',
  'confirmed',
  'dispatched',
  'delivered',
  'cancelled',
  'returned',
]);

let jwksCache: { keys: JsonWebKeyWithKid[]; expiresAt: number } | null = null;

function securityHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
    'Cache-Control': 'no-store',
    ...(extra || {}),
  };
}

function getCorsHeaders(request: Request, env: WorkerEnv): Record<string, string> {
  const origin = request.headers.get('Origin') || '';
  if (!origin) return {};
  const allowedList = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowedList.includes(origin)) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, Idempotency-Key',
      'Access-Control-Max-Age': '600',
      Vary: 'Origin',
    };
  }
  return {};
}

function jsonResponse(
  data: unknown,
  status: number,
  request: Request,
  env: WorkerEnv
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...securityHeaders(getCorsHeaders(request, env)),
    },
  });
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(input: string): Promise<string> {
  const enc = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(input));
  return bytesToHex(new Uint8Array(digest));
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function randomTokenHex(byteLength = 24): string {
  const arr = new Uint8Array(byteLength);
  crypto.getRandomValues(arr);
  return bytesToHex(arr);
}

function generateId(prefix: string): string {
  return `${prefix}_${randomTokenHex(10)}`;
}

function generateOrderNumber(prefix: string): string {
  const stamp = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const rand = randomTokenHex(3).toUpperCase();
  return `${prefix}-${stamp}-${rand}`;
}

function normalizePhoneDigits(raw: unknown): string {
  return String(raw || '').replace(/\D/g, '');
}

function isValidNigerianState(state: string): string | null {
  const clean = state.trim();
  const lower = clean.toLowerCase();
  if (lower === 'abuja' || lower === 'fct' || lower === 'fct abuja') {
    return 'FCT - Abuja';
  }
  if (!NIGERIAN_STATE_SET.has(lower)) return null;
  const canonical = NIGERIAN_STATES.find((s) => s.toLowerCase() === lower);
  return canonical || null;
}

function isPreferredHub(canonicalState: string, city?: string): boolean {
  if (PREFERRED_HUB_STATES.has(canonicalState.toLowerCase())) return true;
  if (String(city || '').toLowerCase().includes('port harcourt')) return true;
  return false;
}

function isNativeBundleUnlocked(env: WorkerEnv, spec: NativeBundleSpec): boolean {
  const globalUnlocked =
    env.ENABLE_NATIVE_BUNDLES === 'true' &&
    env.NATIVE_BUNDLES_STAGING_VERIFIED === 'true';
  if (!globalUnlocked) return false;
  if (spec.devPreviewOnly) {
    const slugKey = spec.slug.toUpperCase().replace(/[^A-Z0-9]/g, '_');
    const flagA = (env as Record<string, unknown>)[`ENABLE_NATIVE_BUNDLE_${slugKey}`];
    const flagB = (env as Record<string, unknown>)[`NATIVE_BUNDLE_${slugKey}_STAGING_VERIFIED`];
    return flagA === 'true' && flagB === 'true';
  }
  return true;
}

function base64UrlToUint8Array(input: string): Uint8Array {
  const padLen = (4 - (input.length % 4)) % 4;
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const bytes = base64UrlToUint8Array(segment);
  const text = new TextDecoder().decode(bytes);
  return JSON.parse(text) as T;
}

async function fetchGoogleJwks(env: WorkerEnv): Promise<JsonWebKeyWithKid[]> {
  if (env.JWKS_OVERRIDE?.keys) {
    return env.JWKS_OVERRIDE.keys;
  }
  const now = Date.now();
  if (jwksCache && jwksCache.expiresAt > now) {
    return jwksCache.keys;
  }
  const doFetch = env.FETCH_OVERRIDE || fetch;
  const res = await doFetch(GOOGLE_SECURETOKEN_JWKS_URL);
  if (!res.ok) {
    throw new Error(`JWKS fetch failed (${res.status})`);
  }
  const json = (await res.json()) as { keys?: JsonWebKeyWithKid[] };
  if (!Array.isArray(json.keys)) {
    throw new Error('Malformed JWKS response');
  }
  let maxAgeSec = 300;
  const cc = res.headers.get('Cache-Control') || '';
  const match = cc.match(/max-age=(\d+)/i);
  if (match) {
    maxAgeSec = Math.min(3600, Math.max(60, Number(match[1])));
  }
  jwksCache = { keys: json.keys, expiresAt: now + maxAgeSec * 1000 };
  return json.keys;
}

async function verifyFirebaseIdToken(
  token: string,
  env: WorkerEnv
): Promise<VerifiedTokenClaims | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;

  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;
  try {
    header = decodeBase64UrlJson(headerB64);
    payload = decodeBase64UrlJson(payloadB64);
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || !header.kid) return null;

  const projectId = env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID;
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  const nowSec = Math.floor(Date.now() / 1000);

  if (payload.iss !== expectedIssuer) return null;
  if (payload.aud !== projectId) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) return null;
  if (typeof payload.sub !== 'string' || !payload.sub.trim()) return null;
  if (payload.email_verified !== true) return null;
  if (typeof payload.email !== 'string' || !payload.email.trim()) return null;

  let keys: JsonWebKeyWithKid[];
  try {
    keys = await fetchGoogleJwks(env);
  } catch {
    return null;
  }

  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) return null;

  try {
    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    const signature = base64UrlToUint8Array(sigB64);
    const ok = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      signature as BufferSource,
      signingInput
    );
    if (!ok) return null;
  } catch {
    return null;
  }

  return {
    uid: payload.sub,
    email: payload.email.toLowerCase(),
    emailVerified: true,
    name: typeof payload.name === 'string' ? payload.name : undefined,
  };
}

async function authenticateStaff(
  request: Request,
  env: WorkerEnv
): Promise<{ staff?: AuthenticatedStaff; status?: number; error?: string; code?: string }> {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return { status: 401, error: 'Missing Bearer authentication token.', code: 'UNAUTHORIZED' };
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return { status: 401, error: 'Empty authentication token.', code: 'UNAUTHORIZED' };
  }
  const claims = await verifyFirebaseIdToken(token, env);
  if (!claims) {
    return {
      status: 401,
      error: 'Invalid, expired, or unverified authentication token.',
      code: 'INVALID_TOKEN',
    };
  }
  const rootEmail = (env.ROOT_ADMIN_EMAIL || DEFAULT_ROOT_ADMIN).toLowerCase();
  if (claims.email === rootEmail) {
    return {
      staff: {
        uid: claims.uid,
        email: claims.email,
        role: 'overall_admin',
        displayName: claims.name || 'Owner Admin',
      },
    };
  }
  if (!env.DB) {
    return {
      status: 503,
      error: 'Database binding is not configured.',
      code: 'STORAGE_NOT_CONFIGURED',
    };
  }
  const row = await env.DB.prepare(
    'SELECT email, role, status, display_name FROM staff_admins WHERE email = ?'
  )
    .bind(claims.email)
    .first<{ email: string; role: StaffRole; status: string; display_name: string }>();
  if (!row || row.status !== 'active') {
    return {
      status: 403,
      error: 'Authenticated account is not an active staff administrator.',
      code: 'FORBIDDEN',
    };
  }
  return {
    staff: {
      uid: claims.uid,
      email: claims.email,
      role: row.role,
      displayName: row.display_name || claims.name || claims.email,
    },
  };
}

function decodeFirestoreValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return null;
  const v = val as Record<string, unknown>;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) {
    const arr = (v.arrayValue as { values?: unknown[] })?.values || [];
    return arr.map(decodeFirestoreValue);
  }
  if ('mapValue' in v) {
    const fields = (v.mapValue as { fields?: Record<string, unknown> })?.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(fv);
    }
    return out;
  }
  return null;
}

function sanitizePublicProduct(raw: Record<string, unknown>): WorkerCatalogItem | null {
  if (raw.status !== 'published') return null;
  const copy: Record<string, unknown> = { ...raw };
  for (const field of PRIVATE_PRODUCT_FIELDS) {
    delete copy[field];
  }
  // Strip any unverified / seeded fake reviews on public read paths
  const rawReviews = Array.isArray(copy.reviewsList) ? copy.reviewsList : [];
  const verifiedOnly = rawReviews.filter(
    (r) =>
      Boolean(r) &&
      typeof r === 'object' &&
      (r as Record<string, unknown>).verifiedBuyer === true &&
      typeof (r as Record<string, unknown>).author === 'string' &&
      String((r as Record<string, unknown>).author).trim().length > 0 &&
      typeof (r as Record<string, unknown>).comment === 'string' &&
      String((r as Record<string, unknown>).comment).trim().length > 0 &&
      !String((r as Record<string, unknown>).id || '').startsWith('rev-')
  );
  return {
    id: String(copy.id || ''),
    slug: String(copy.slug || ''),
    name: String(copy.name || ''),
    sku: copy.sku ? String(copy.sku) : undefined,
    categoryId: copy.categoryId ? String(copy.categoryId) : undefined,
    categoryName: copy.categoryName ? String(copy.categoryName) : undefined,
    shortDescription: copy.shortDescription ? String(copy.shortDescription) : undefined,
    regularPrice: Number(copy.regularPrice || 0),
    promotionalPrice:
      typeof copy.promotionalPrice === 'number' && copy.promotionalPrice > 0
        ? copy.promotionalPrice
        : undefined,
    mainImage: copy.mainImage ? String(copy.mainImage) : undefined,
    images: Array.isArray(copy.images) ? copy.images.map(String) : undefined,
    stockQuantity:
      typeof copy.stockQuantity === 'number' ? copy.stockQuantity : undefined,
    stockStatus: copy.stockStatus ? String(copy.stockStatus) : undefined,
    status: 'published',
    productType: copy.productType ? String(copy.productType) : 'physical',
    isFreeDelivery: Boolean(copy.isFreeDelivery),
    deliveryDiscountPercent:
      typeof copy.deliveryDiscountPercent === 'number'
        ? copy.deliveryDiscountPercent
        : 0,
    packageOffers: Array.isArray(copy.packageOffers)
      ? (copy.packageOffers as WorkerCatalogItem['packageOffers'])
      : undefined,
    reviewsList: verifiedOnly as WorkerCatalogItem['reviewsList'],
  };
}

async function fetchPublicCatalog(env: WorkerEnv): Promise<WorkerCatalogItem[]> {
  if (Array.isArray(env.CATALOG_OVERRIDE)) {
    return env.CATALOG_OVERRIDE.map((item) =>
      sanitizePublicProduct(item as unknown as Record<string, unknown>)
    ).filter((x): x is WorkerCatalogItem => x !== null);
  }
  const projectId = env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID;
  const dbId = env.FIRESTORE_DATABASE_ID || DEFAULT_FIRESTORE_DB_ID;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/products?pageSize=100`;
  const doFetch = env.FETCH_OVERRIDE || fetch;
  const res = await doFetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    throw new Error(`Firestore read-only catalog returned ${res.status}`);
  }
  const json = (await res.json()) as {
    documents?: Array<{ name?: string; fields?: Record<string, unknown> }>;
  };
  const out: WorkerCatalogItem[] = [];
  for (const doc of json.documents || []) {
    const raw: Record<string, unknown> = {};
    const docId = (doc.name || '').split('/').pop() || '';
    raw.id = docId;
    for (const [k, v] of Object.entries(doc.fields || {})) {
      raw[k] = decodeFirestoreValue(v);
    }
    const clean = sanitizePublicProduct(raw);
    if (clean && clean.id) out.push(clean);
  }
  return out;
}

function evaluateAuthoritativeDelivery(
  subtotal: number,
  allApprovedFreeBundle: boolean
): { deliveryFee: number; deliveryMode: 'flat_5000' | 'free_threshold_25000' | 'free_approved_bundle' } {
  if (allApprovedFreeBundle) {
    return { deliveryFee: 0, deliveryMode: 'free_approved_bundle' };
  }
  if (subtotal >= FREE_DELIVERY_THRESHOLD) {
    return { deliveryFee: 0, deliveryMode: 'free_threshold_25000' };
  }
  return { deliveryFee: STANDARD_SINGLE_DELIVERY_FEE, deliveryMode: 'flat_5000' };
}

function requireDb(env: WorkerEnv, request: Request): D1LikeDatabase | Response {
  if (!env.DB) {
    return jsonResponse(
      {
        error:
          'Persistent D1 storage is not configured in this environment. Orders and private CRM routes fail closed.',
        code: 'STORAGE_NOT_CONFIGURED',
      },
      503,
      request,
      env
    );
  }
  return env.DB;
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

function sanitizeOrderForRole(
  row: Record<string, unknown>,
  role: StaffRole
): Record<string, unknown> {
  const base: Record<string, unknown> = { ...row };
  delete base.lookup_token_hash;
  if (role === 'order_dispatcher') {
    delete base.cost_total;
    delete base.recognized_revenue;
    delete base.agent_balance_due;
  }
  return base;
}

function isCheckConstraintError(err: unknown): boolean {
  const msg = String((err as Error)?.message || err || '');
  return (
    msg.toLowerCase().includes('check constraint') ||
    msg.toLowerCase().includes('constraint failed')
  );
}

export async function handleWorkerRequest(
  request: Request,
  env: WorkerEnv
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  // Handle CORS preflight strictly against allowlist
  if (method === 'OPTIONS' && path.startsWith('/api/')) {
    const cors = getCorsHeaders(request, env);
    if (!cors['Access-Control-Allow-Origin']) {
      return new Response(null, { status: 403, headers: securityHeaders() });
    }
    return new Response(null, { status: 204, headers: securityHeaders(cors) });
  }

  // Enforce allowlist for cross-origin browser requests to API
  const reqOrigin = request.headers.get('Origin');
  if (path.startsWith('/api/') && reqOrigin && reqOrigin !== url.origin) {
    const cors = getCorsHeaders(request, env);
    if (!cors['Access-Control-Allow-Origin']) {
      return jsonResponse(
        { error: 'Origin not allowed.', code: 'ORIGIN_FORBIDDEN' },
        403,
        request,
        env
      );
    }
  }

  // 1. Honest health status
  if (method === 'GET' && path === '/api/health') {
    const qwUnlocked = isNativeBundleUnlocked(env, NATIVE_BUNDLES.quickwipe);
    const sp6Unlocked = isNativeBundleUnlocked(env, NATIVE_BUNDLES.sp6);
    const lkUnlocked = isNativeBundleUnlocked(env, NATIVE_BUNDLES['learning-kit']);
    const hasD1Catalog = env.DB ? await hasCatalogMigration(env.DB) : false;
    const hasBanners = env.DB ? await hasHomepageBannersTable(env.DB) : false;
    const hasMedia = env.DB ? await hasStagingMediaTable(env.DB) : false;
    return jsonResponse(
      {
        ok: true,
        environment: env.ENVIRONMENT || 'staging',
        storageConfigured: Boolean(env.DB),
        storageBackend: env.DB ? 'd1_staging' : 'unconfigured',
        catalogBackend: hasD1Catalog ? 'd1_catalog' : 'firestore_readonly_rest',
        homepageBannersMigrated: hasBanners,
        mediaAssetsEnabled: hasMedia,
        nativeBundlesLocked: !qwUnlocked,
        sp6Locked: !sp6Unlocked,
        learningKitLocked: !lkUnlocked,
        livePixelsDisabled: env.DISABLE_LIVE_TRACKING !== 'false',
        aiBillingDisabled: true,
        supportPhone: SUPPORT_PHONE_DISPLAY,
        deliveryPolicy: {
          singleFlatFeeNgn: STANDARD_SINGLE_DELIVERY_FEE,
          freeThresholdNgn: FREE_DELIVERY_THRESHOLD,
          approvedBundleFeeNgn: 0,
        },
      },
      200,
      request,
      env
    );
  }

  // 2a. Public categories read-only endpoint (strictly published, visible, valid & non-empty D1 categories)
  if (method === 'GET' && path === '/api/categories/public') {
    if (env.DB) {
      const cats = await listPublicHomepageCategories(env.DB);
      if (cats !== null) {
        return jsonResponse({ categories: cats, count: cats.length, source: 'd1_catalog' }, 200, request, env);
      }
    }
    return jsonResponse({ categories: [], count: 0, source: 'unmigrated' }, 200, request, env);
  }

  // 2a-ii. Public homepage banners read-only endpoint (published & enabled only; derived prices)
  if (method === 'GET' && path === '/api/banners/public') {
    if (env.DB) {
      const banners = await listPublicHomepageBanners(env.DB);
      if (banners !== null) {
        return jsonResponse(
          {
            banners,
            count: banners.length,
            source: 'd1_homepage',
            deliveryPolicy: {
              singleFlatFeeNgn: STANDARD_SINGLE_DELIVERY_FEE,
              freeThresholdNgn: FREE_DELIVERY_THRESHOLD,
              approvedBundleFeeNgn: 0,
            },
          },
          200,
          request,
          env
        );
      }
    }
    return jsonResponse({ banners: [], count: 0, source: 'unmigrated' }, 200, request, env);
  }

  // 2a-iii. Combined public homepage payload (banners + categories + authoritative delivery policy)
  if (method === 'GET' && path === '/api/public/homepage') {
    if (!env.DB) {
      return jsonResponse(
        { error: 'Persistent D1 storage is not configured.', code: 'STORAGE_NOT_CONFIGURED' },
        503,
        request,
        env
      );
    }
    const [banners, categories] = await Promise.all([
      listPublicHomepageBanners(env.DB),
      listPublicHomepageCategories(env.DB),
    ]);
    return jsonResponse(
      {
        banners: banners ?? [],
        categories: categories ?? [],
        bannersMigrated: banners !== null,
        categoriesMigrated: categories !== null,
        source: banners !== null && categories !== null ? 'd1_homepage' : 'partial_migration',
        deliveryPolicy: {
          singleFlatFeeNgn: STANDARD_SINGLE_DELIVERY_FEE,
          freeThresholdNgn: FREE_DELIVERY_THRESHOLD,
          approvedBundleFeeNgn: 0,
        },
      },
      200,
      request,
      env
    );
  }

  // 2a-iv. Public read-only staging media asset binary delivery (strict MIME & nosniff)
  const publicMediaMatch = path.match(/^\/api\/media\/(med_[a-zA-Z0-9_-]{6,64})$/);
  if (method === 'GET' && publicMediaMatch) {
    if (!env.DB) {
      return jsonResponse(
        { error: 'Persistent D1 storage is not configured.', code: 'STORAGE_NOT_CONFIGURED' },
        503,
        request,
        env
      );
    }
    const asset = await handlePublicMediaAssetRequest(env.DB, publicMediaMatch[1]);
    if (!asset) {
      return jsonResponse({ error: 'Media asset not found.', code: 'NOT_FOUND' }, 404, request, env);
    }
    return new Response(asset.bytes as BufferSource, {
      status: 200,
      headers: securityHeaders({
        'Content-Type': asset.mimeType,
        'Cache-Control': 'public, max-age=31536000, immutable',
        ETag: `"${asset.sha256}"`,
        ...getCorsHeaders(request, env),
      }),
    });
  }

  // 2b. Public catalog read-only endpoint (prefers D1 published catalog when migrated; strips private data)
  if (method === 'GET' && path === '/api/catalog/public') {
    try {
      const filterType = url.searchParams.get('type');
      if (env.DB && (env.CATALOG_SOURCE === 'd1' || !Array.isArray(env.CATALOG_OVERRIDE))) {
        const d1Products = await listPublicD1Catalog(env.DB, filterType);
        if (d1Products !== null && (env.CATALOG_SOURCE === 'd1' || d1Products.length > 0)) {
          return jsonResponse(
            {
              products: d1Products,
              count: d1Products.length,
              source: 'd1_catalog',
              deliveryPolicy: {
                singleFlatFeeNgn: STANDARD_SINGLE_DELIVERY_FEE,
                freeThresholdNgn: FREE_DELIVERY_THRESHOLD,
                approvedBundleFeeNgn: 0,
              },
            },
            200,
            request,
            env
          );
        }
      }
      if (env.CATALOG_SOURCE === 'd1') {
        return jsonResponse({ error: 'Catalogue database is not configured.', code: 'STORAGE_NOT_CONFIGURED' }, 503, request, env);
      }
      const products = await fetchPublicCatalog(env);
      return jsonResponse(
        {
          products,
          count: products.length,
          source: Array.isArray(env.CATALOG_OVERRIDE)
            ? 'test_override'
            : 'firestore_readonly_rest',
          deliveryPolicy: {
            singleFlatFeeNgn: STANDARD_SINGLE_DELIVERY_FEE,
            freeThresholdNgn: FREE_DELIVERY_THRESHOLD,
            approvedBundleFeeNgn: 0,
          },
        },
        200,
        request,
        env
      );
    } catch (err) {
      return jsonResponse(
        {
          error: 'Could not read catalog from upstream read-only source.',
          code: 'CATALOG_UNAVAILABLE',
          detail: (err as Error)?.message || 'unknown',
        },
        502,
        request,
        env
      );
    }
  }

  // 2c. Public product detail endpoint by slug (published ONLY; 404 for draft/archived/unknown)
  const catalogSlugMatch = path.match(/^\/api\/catalog\/public\/([^/]+)$/);
  if (method === 'GET' && catalogSlugMatch) {
    const requestedSlug = decodeURIComponent(catalogSlugMatch[1]).trim().toLowerCase();
    if (env.DB && (await hasCatalogMigration(env.DB))) {
      const d1Prod = await getPublicD1ProductBySlug(env.DB, requestedSlug);
      if (d1Prod) {
        return jsonResponse(
          {
            product: d1Prod,
            source: 'd1_catalog',
            deliveryPolicy: {
              singleFlatFeeNgn: STANDARD_SINGLE_DELIVERY_FEE,
              freeThresholdNgn: FREE_DELIVERY_THRESHOLD,
              approvedBundleFeeNgn: 0,
            },
          },
          200,
          request,
          env
        );
      }
      if (env.CATALOG_SOURCE === 'd1') {
        return jsonResponse(
          { error: 'Published product not found.', code: 'NOT_FOUND' },
          404,
          request,
          env
        );
      }
    }
    try {
      const products = await fetchPublicCatalog(env);
      const found = products.find((p) => p.slug.toLowerCase() === requestedSlug);
      if (!found) {
        return jsonResponse({ error: 'Published product not found.', code: 'NOT_FOUND' }, 404, request, env);
      }
      return jsonResponse(
        {
          product: found,
          source: Array.isArray(env.CATALOG_OVERRIDE) ? 'test_override' : 'firestore_readonly_rest',
          deliveryPolicy: {
            singleFlatFeeNgn: STANDARD_SINGLE_DELIVERY_FEE,
            freeThresholdNgn: FREE_DELIVERY_THRESHOLD,
            approvedBundleFeeNgn: 0,
          },
        },
        200,
        request,
        env
      );
    } catch {
      return jsonResponse(
        { error: 'Could not read product from catalog source.', code: 'CATALOG_UNAVAILABLE' },
        502,
        request,
        env
      );
    }
  }

  // 3. Native bundle status endpoint (honest fail-closed lock state)
  const statusMatch = path.match(/^\/api\/offers\/([a-z0-9-]+)\/status$/i);
  if (method === 'GET' && statusMatch) {
    const slug = statusMatch[1].toLowerCase();
    const spec = NATIVE_BUNDLES[slug];
    if (!spec) {
      return jsonResponse({ error: 'Unknown offer slug.', code: 'NOT_FOUND' }, 404, request, env);
    }
    const unlocked = isNativeBundleUnlocked(env, spec) && Boolean(env.DB);
    return jsonResponse(
      {
        slug: spec.slug,
        enabled: unlocked,
        devPreviewOnly: spec.devPreviewOnly,
        testMode: true,
        liveDataBlocked: !unlocked,
        storageConfigured: Boolean(env.DB),
      },
      200,
      request,
      env
    );
  }

  // 4. Native bundle order submission (LOCKED CLOSED 403 FEATURE_DISABLED by default)
  const bundleOrderMatch = path.match(/^\/api\/offers\/([a-z0-9-]+)\/orders$/i);
  if (method === 'POST' && bundleOrderMatch) {
    const slug = bundleOrderMatch[1].toLowerCase();
    const spec = NATIVE_BUNDLES[slug];
    if (!spec) {
      return jsonResponse({ error: 'Unknown offer slug.', code: 'NOT_FOUND' }, 404, request, env);
    }
    if (!isNativeBundleUnlocked(env, spec)) {
      return jsonResponse(
        {
          error: `Native bundle checkout for "${spec.slug}" is locked closed until isolated persistent staging verification completes.`,
          code: 'FEATURE_DISABLED',
        },
        403,
        request,
        env
      );
    }
    const dbOrRes = requireDb(env, request);
    if (dbOrRes instanceof Response) return dbOrRes;
    const db = dbOrRes;

    const idempotencyKey = (request.headers.get('Idempotency-Key') || '').trim();
    if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      return jsonResponse(
        { error: 'Valid Idempotency-Key header is required.', code: 'MISSING_IDEMPOTENCY_KEY' },
        400,
        request,
        env
      );
    }

    const body = await readJsonBody(request);
    if (!body) {
      return jsonResponse({ error: 'Invalid JSON body.', code: 'INVALID_BODY' }, 400, request, env);
    }
    if (body.website || body.company || body.hp) {
      return jsonResponse({ error: 'Rejected spam submission.', code: 'HONEYPOT' }, 400, request, env);
    }

    const rawPackageId = String(body.packageId || '').trim();
    const hasQty = body.quantity !== undefined && body.quantity !== null && body.quantity !== '';
    const parsedQty = hasQty ? Number(body.quantity) : undefined;
    if (hasQty && (!Number.isInteger(parsedQty) || (parsedQty as number) < 1)) {
      return jsonResponse({ error: 'Quantity must be a positive integer.', code: 'INVALID_QUANTITY' }, 400, request, env);
    }

    let pkg = rawPackageId
      ? spec.packages.find((p) => p.packageId === rawPackageId)
      : undefined;
    if (!pkg && !rawPackageId && parsedQty !== undefined) {
      pkg = spec.packages.find((p) => p.units === parsedQty);
      if (!pkg) {
        return jsonResponse({ error: `Unsupported quantity: ${parsedQty}`, code: 'INVALID_QUANTITY' }, 400, request, env);
      }
    }
    if (!pkg) {
      return jsonResponse({ error: 'Invalid bundle packageId.', code: 'INVALID_PACKAGE' }, 400, request, env);
    }
    if (parsedQty !== undefined && parsedQty !== pkg.units) {
      return jsonResponse({ error: 'Quantity does not match selected packageId.', code: 'INVALID_QUANTITY' }, 400, request, env);
    }

    if (
      (body.clientTotal !== undefined && Number(body.clientTotal) !== pkg.priceNgn) ||
      (body.expectedPriceNgn !== undefined && Number(body.expectedPriceNgn) !== pkg.priceNgn) ||
      (body.totalAmount !== undefined && Number(body.totalAmount) !== pkg.priceNgn)
    ) {
      return jsonResponse(
        { error: 'Client price does not match authoritative bundle price.', code: 'PRICE_MISMATCH' },
        400,
        request,
        env
      );
    }

    const customerName = String(body.customerName || '').trim();
    const phoneDigits = normalizePhoneDigits(body.phone);
    const canonicalState = isValidNigerianState(String(body.state || ''));
    const city = String(body.city || '').trim();
    const deliveryAddress = String(body.deliveryAddress || '').trim();

    if (customerName.length < 2) {
      return jsonResponse({ error: 'Customer name is required.', code: 'INVALID_NAME' }, 400, request, env);
    }
    if (phoneDigits.length < 10 || phoneDigits.length > 15) {
      return jsonResponse({ error: 'Valid phone number is required.', code: 'INVALID_PHONE' }, 400, request, env);
    }
    if (!canonicalState) {
      return jsonResponse({ error: 'Select a valid Nigerian state.', code: 'INVALID_STATE' }, 400, request, env);
    }
    if (deliveryAddress.length < 5) {
      return jsonResponse({ error: 'Delivery address is required.', code: 'INVALID_ADDRESS' }, 400, request, env);
    }

    // Check idempotency replay before modifying inventory
    const existing = await db
      .prepare(
        'SELECT order_number, total_amount, delivery_fee, payment_term, dispatch_confirmation_required, status FROM orders WHERE source_domain = ? AND idempotency_key = ?'
      )
      .bind('boricart.com.ng', idempotencyKey)
      .first<Record<string, unknown>>();
    if (existing) {
      return jsonResponse(
        {
          duplicate: true,
          orderNumber: existing.order_number,
          totalAmount: existing.total_amount,
          deliveryFee: existing.delivery_fee,
          paymentTerm: existing.payment_term,
          dispatchConfirmationRequired: Boolean(existing.dispatch_confirmation_required),
          status: existing.status,
        },
        200,
        request,
        env
      );
    }

    // Fail closed if pack/tube inventory row has not been explicitly initialized
    const invRow = await db
      .prepare('SELECT product_id, stock_unit, available_packs FROM inventory_packs WHERE product_id = ?')
      .bind(spec.productId)
      .first<{ product_id: string; stock_unit: string; available_packs: number }>();
    if (!invRow) {
      return jsonResponse(
        {
          error: `Inventory for "${spec.productId}" is not initialized. Refusing to seed stock silently.`,
          code: 'INVENTORY_NOT_INITIALIZED',
        },
        409,
        request,
        env
      );
    }
    if (invRow.stock_unit !== spec.stockUnit) {
      return jsonResponse(
        { error: 'Inventory unit mismatch; failing closed.', code: 'INVENTORY_UNIT_MISMATCH' },
        409,
        request,
        env
      );
    }
    if (invRow.available_packs < pkg.units) {
      return jsonResponse(
        { error: `Insufficient ${spec.stockUnit} stock for selected bundle.`, code: 'INSUFFICIENT_STOCK' },
        409,
        request,
        env
      );
    }

    const now = new Date().toISOString();
    const orderId = generateId('ord');
    const orderNumber = generateOrderNumber(spec.orderNumberPrefix);
    const phoneHash = await sha256Hex(phoneDigits);
    const lookupToken = randomTokenHex(24);
    const lookupTokenHash = await sha256Hex(lookupToken);

    const preferred = isPreferredHub(canonicalState, city);
    const isDeposit = spec.paymentPolicy === 'quickwipe_pod_or_deposit' && !preferred;
    const dispatchConfirmReq =
      spec.paymentPolicy === 'nationwide_pod_confirm_all' ||
      (spec.paymentPolicy === 'sp6_nationwide_pod_confirm' && !preferred);
    const paymentTerm = isDeposit ? 'deposit_required' : 'cod_full';
    const itemsJson = JSON.stringify([
      {
        productId: spec.productId,
        productName: spec.name,
        packageId: pkg.packageId,
        packageTitle: pkg.title,
        units: pkg.units,
        price: pkg.priceNgn,
        quantity: 1,
      },
    ]);

    try {
      await db.batch([
        db
          .prepare(
            'UPDATE inventory_packs SET available_packs = available_packs - ?, reserved_packs = reserved_packs + ?, updated_at = ? WHERE product_id = ?'
          )
          .bind(pkg.units, pkg.units, now, spec.productId),
        db
          .prepare(
            `INSERT INTO orders (
              id, order_number, source_domain, offer_type, offer_slug, crm_source_tag,
              idempotency_key, customer_name, phone, state, city, delivery_address,
              items_json, subtotal, delivery_fee, delivery_mode, total_amount, currency,
              payment_method, payment_status, payment_term, deposit_required, deposit_status,
              deposit_amount, dispatch_confirmation_required, status, channel, sales_channel,
              inventory_reserved_packs, inventory_status, phone_hash, lookup_token_hash,
              created_at, updated_at
            ) VALUES (?, ?, 'boricart.com.ng', 'premium_bundle', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'free_approved_bundle', ?, 'NGN', 'cod', 'unpaid', ?, ?, ?, NULL, ?, 'pending', 'online', 'native_bundle', ?, 'reserved', ?, ?, ?, ?)`
          )
          .bind(
            orderId,
            orderNumber,
            spec.slug,
            spec.crmSourceTag,
            idempotencyKey,
            customerName,
            phoneDigits,
            canonicalState,
            city,
            deliveryAddress,
            itemsJson,
            pkg.priceNgn,
            pkg.priceNgn,
            paymentTerm,
            isDeposit ? 1 : 0,
            isDeposit ? 'pending' : 'not_required',
            dispatchConfirmReq ? 1 : 0,
            pkg.units,
            phoneHash,
            lookupTokenHash,
            now,
            now
          ),
        db
          .prepare(
            `INSERT INTO inventory_reservations (
              order_id, order_number, product_id, items_json, total_packs, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, 'reserved', ?, ?)`
          )
          .bind(orderId, orderNumber, spec.productId, itemsJson, pkg.units, now, now),
        db
          .prepare(
            `UPDATE abandoned_leads
             SET status = 'converted', converted_order_number = ?, converted_at = ?, updated_at = ?
             WHERE phone_hash = ? AND product_id = ? AND status IN ('open', 'new', 'contacted')`
          )
          .bind(orderNumber, now, now, phoneHash, spec.productId),
        db
          .prepare(
            `INSERT INTO audit_logs (id, at, action, target_id, source_domain, outcome, detail)
             VALUES (?, ?, 'bundle_order_created', ?, 'boricart.com.ng', 'ok', ?)`
          )
          .bind(generateId('aud'), now, orderId, `${spec.slug}:${pkg.packageId}`),
      ]);
    } catch (err) {
      if (isCheckConstraintError(err)) {
        return jsonResponse(
          { error: `Insufficient ${spec.stockUnit} stock (transaction rolled back).`, code: 'INSUFFICIENT_STOCK' },
          409,
          request,
          env
        );
      }
      throw err;
    }

    return jsonResponse(
      {
        duplicate: false,
        orderId,
        orderNumber,
        offerSlug: spec.slug,
        crmSourceTag: spec.crmSourceTag,
        subtotal: pkg.priceNgn,
        deliveryFee: 0,
        deliveryMode: 'free_approved_bundle',
        totalAmount: pkg.priceNgn,
        paymentTerm,
        depositRequired: isDeposit,
        dispatchConfirmationRequired: dispatchConfirmReq,
        lookupToken,
        status: 'pending',
      },
      201,
      request,
      env
    );
  }

  // 5. Public Single/Storefront order submission (server-authoritative pricing + D1 atomic)
  if (method === 'POST' && path === '/api/orders/public') {
    const dbOrRes = requireDb(env, request);
    if (dbOrRes instanceof Response) return dbOrRes;
    const db = dbOrRes;

    const idempotencyKey = (request.headers.get('Idempotency-Key') || '').trim();
    if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      return jsonResponse(
        { error: 'Valid Idempotency-Key header is required.', code: 'MISSING_IDEMPOTENCY_KEY' },
        400,
        request,
        env
      );
    }

    const body = await readJsonBody(request);
    if (!body) {
      return jsonResponse({ error: 'Invalid JSON body.', code: 'INVALID_BODY' }, 400, request, env);
    }
    if (body.website || body.company || body.hp) {
      return jsonResponse({ error: 'Rejected spam submission.', code: 'HONEYPOT' }, 400, request, env);
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 20) {
      return jsonResponse({ error: 'Order must contain 1 to 20 items.', code: 'INVALID_ITEMS' }, 400, request, env);
    }

    const customerName = String(body.customerName || '').trim();
    const phoneDigits = normalizePhoneDigits(body.phone);
    const canonicalState = isValidNigerianState(String(body.state || ''));
    const city = String(body.city || '').trim();
    const deliveryAddress = String(body.deliveryAddress || '').trim();

    if (customerName.length < 2) {
      return jsonResponse({ error: 'Customer name is required.', code: 'INVALID_NAME' }, 400, request, env);
    }
    if (phoneDigits.length < 10 || phoneDigits.length > 15) {
      return jsonResponse({ error: 'Valid phone number is required.', code: 'INVALID_PHONE' }, 400, request, env);
    }
    if (!canonicalState) {
      return jsonResponse({ error: 'Select a valid Nigerian state.', code: 'INVALID_STATE' }, 400, request, env);
    }
    if (deliveryAddress.length < 5) {
      return jsonResponse({ error: 'Delivery address is required.', code: 'INVALID_ADDRESS' }, 400, request, env);
    }

    // Check idempotency before writing
    const existing = await db
      .prepare(
        'SELECT order_number, subtotal, delivery_fee, delivery_mode, total_amount, status FROM orders WHERE source_domain = ? AND idempotency_key = ?'
      )
      .bind('boricart.com.ng', idempotencyKey)
      .first<Record<string, unknown>>();
    if (existing) {
      return jsonResponse(
        {
          duplicate: true,
          orderNumber: existing.order_number,
          subtotal: existing.subtotal,
          deliveryFee: existing.delivery_fee,
          deliveryMode: existing.delivery_mode,
          totalAmount: existing.total_amount,
          status: existing.status,
        },
        200,
        request,
        env
      );
    }

    const hasD1Catalog = await hasCatalogMigration(db);
    let fallbackCatalog: WorkerCatalogItem[] | null = null;
    const getFallbackCatalog = async (): Promise<Map<string, WorkerCatalogItem>> => {
      if (fallbackCatalog === null) {
        fallbackCatalog = await fetchPublicCatalog(env);
      }
      return new Map(fallbackCatalog.map((p) => [p.id, p]));
    };

    let subtotal = 0;
    let allFreeBundle = true;
    const normalizedItems: Array<{
      productId: string;
      productName: string;
      unitPrice: number;
      quantity: number;
      lineTotal: number;
      isFreeBundle: boolean;
      packageId?: string;
    }> = [];
    const d1LookupByItem = new Map<string, OrderCatalogLookupResult>();

    for (const rawItem of rawItems) {
      if (!rawItem || typeof rawItem !== 'object') {
        return jsonResponse({ error: 'Malformed order item.', code: 'INVALID_ITEMS' }, 400, request, env);
      }
      const it = rawItem as Record<string, unknown>;
      const productId = String(it.productId || '').trim();
      const qty = Math.floor(Number(it.quantity || 0));
      if (!productId || !Number.isFinite(qty) || qty < 1 || qty > 50) {
        return jsonResponse({ error: 'Invalid productId or quantity.', code: 'INVALID_ITEMS' }, 400, request, env);
      }

      let resolvedName = '';
      let unitPrice = 0;
      let isFreeBundle = false;
      let pkgId: string | undefined;

      const d1Prod = hasD1Catalog ? await getD1CatalogProductForOrder(db, productId) : null;
      if (d1Prod) {
        d1LookupByItem.set(productId, d1Prod);
        resolvedName = d1Prod.name;
        unitPrice =
          typeof d1Prod.promotionalPrice === 'number' && d1Prod.promotionalPrice > 0
            ? d1Prod.promotionalPrice
            : d1Prod.regularPrice;
        isFreeBundle = Boolean(d1Prod.isFreeDelivery || d1Prod.offerType === 'bundle');
        if (it.packageId) {
          const pkg = d1Prod.packageTiers.find((t) => t.packageId === String(it.packageId));
          if (!pkg) {
            return jsonResponse({ error: 'Invalid package offer ID.', code: 'INVALID_PACKAGE' }, 400, request, env);
          }
          unitPrice = pkg.priceNgn;
          pkgId = pkg.packageId;
          isFreeBundle = Boolean(isFreeBundle || pkg.isFreeDelivery);
        }
      } else {
        if (env.CATALOG_SOURCE === 'd1') {
          return jsonResponse(
            { error: `Unknown or unpublished product: ${productId}`, code: 'UNKNOWN_PRODUCT' },
            400,
            request,
            env
          );
        }
        let catalogById: Map<string, WorkerCatalogItem>;
        try {
          catalogById = await getFallbackCatalog();
        } catch {
          return jsonResponse(
            { error: 'Unable to verify authoritative product prices right now.', code: 'CATALOG_UNAVAILABLE' },
            502,
            request,
            env
          );
        }
        const product = catalogById.get(productId);
        if (!product) {
          return jsonResponse(
            { error: `Unknown or unpublished product: ${productId}`, code: 'UNKNOWN_PRODUCT' },
            400,
            request,
            env
          );
        }
        resolvedName = product.name;
        unitPrice =
          typeof product.promotionalPrice === 'number' && product.promotionalPrice > 0
            ? product.promotionalPrice
            : product.regularPrice;
        isFreeBundle = Boolean(product.isFreeDelivery || product.productType === 'bundle');
        if (it.packageId && Array.isArray(product.packageOffers)) {
          const pkg = product.packageOffers.find((p) => p.id === String(it.packageId));
          if (!pkg) {
            return jsonResponse({ error: 'Invalid package offer ID.', code: 'INVALID_PACKAGE' }, 400, request, env);
          }
          unitPrice = pkg.price;
          pkgId = pkg.id;
          isFreeBundle = Boolean(isFreeBundle || pkg.isFreeDelivery);
        }
      }

      if (it.clientUnitPrice !== undefined && Number(it.clientUnitPrice) !== unitPrice) {
        return jsonResponse(
          { error: 'Client unit price does not match server catalog price.', code: 'PRICE_MISMATCH' },
          400,
          request,
          env
        );
      }

      if (!isFreeBundle) allFreeBundle = false;
      const lineTotal = Math.round(unitPrice * qty);
      subtotal += lineTotal;
      normalizedItems.push({
        productId,
        productName: resolvedName,
        unitPrice,
        quantity: qty,
        lineTotal,
        isFreeBundle,
        packageId: pkgId,
      });
    }

    const { deliveryFee, deliveryMode } = evaluateAuthoritativeDelivery(subtotal, allFreeBundle);
    const totalAmount = subtotal + deliveryFee;

    if (
      (body.clientTotal !== undefined && Number(body.clientTotal) !== totalAmount) ||
      (body.totalAmount !== undefined && Number(body.totalAmount) !== totalAmount)
    ) {
      return jsonResponse(
        {
          error: 'Submitted total does not match server-calculated total.',
          code: 'PRICE_MISMATCH',
        },
        400,
        request,
        env
      );
    }

    const now = new Date().toISOString();
    const orderId = generateId('ord');
    const orderNumber = generateOrderNumber('BC');
    const phoneHash = await sha256Hex(phoneDigits);
    const lookupToken = randomTokenHex(24);
    const lookupTokenHash = await sha256Hex(lookupToken);

    const statements: D1LikePreparedStatement[] = [];
    let totalTrackedPacks = 0;
    let legacyPackReservations = 0;

    // Atomic stock deduction without double-counting:
    // - D1 bundles with linked components decrement ONLY their real component SKU rows in catalog_products
    // - D1 singles / non-component bundles decrement their own catalog_products row
    // - Non-D1 legacy items decrement inventory_packs if tracked
    for (const item of normalizedItems) {
      const d1Prod = d1LookupByItem.get(item.productId);
      if (d1Prod) {
        if (d1Prod.offerType === 'bundle' && d1Prod.bundleComponents.length > 0) {
          for (const comp of d1Prod.bundleComponents) {
            const unitsToDeduct = comp.quantity * item.quantity;
            totalTrackedPacks += unitsToDeduct;
            statements.push(
              db
                .prepare(
                  `UPDATE catalog_products
                   SET stock_quantity = stock_quantity - ?,
                       stock_status = CASE
                         WHEN stock_quantity - ? <= 0 THEN 'out_of_stock'
                         WHEN stock_quantity - ? <= 5 THEN 'low_stock'
                         ELSE 'in_stock'
                       END,
                       updated_at = ?
                   WHERE id = ?`
                )
                .bind(unitsToDeduct, unitsToDeduct, unitsToDeduct, now, comp.componentProductId)
            );
          }
        } else {
          totalTrackedPacks += item.quantity;
          statements.push(
            db
              .prepare(
                `UPDATE catalog_products
                 SET stock_quantity = stock_quantity - ?,
                     stock_status = CASE
                       WHEN stock_quantity - ? <= 0 THEN 'out_of_stock'
                       WHEN stock_quantity - ? <= 5 THEN 'low_stock'
                       ELSE 'in_stock'
                     END,
                     updated_at = ?
                 WHERE id = ?`
              )
              .bind(item.quantity, item.quantity, item.quantity, now, d1Prod.id)
          );
        }
      } else {
        const inv = await db
          .prepare('SELECT product_id, available_packs FROM inventory_packs WHERE product_id = ?')
          .bind(item.productId)
          .first<{ product_id: string; available_packs: number }>();
        if (inv) {
          totalTrackedPacks += item.quantity;
          legacyPackReservations += item.quantity;
          statements.push(
            db
              .prepare(
                'UPDATE inventory_packs SET available_packs = available_packs - ?, reserved_packs = reserved_packs + ?, updated_at = ? WHERE product_id = ?'
              )
              .bind(item.quantity, item.quantity, now, item.productId)
          );
        }
      }
    }

    const itemsJson = JSON.stringify(normalizedItems);
    const offerType = allFreeBundle ? 'premium_bundle' : 'single';
    statements.push(
      db
        .prepare(
          `INSERT INTO orders (
            id, order_number, source_domain, offer_type, crm_source_tag,
            idempotency_key, customer_name, phone, state, city, delivery_address,
            items_json, subtotal, delivery_fee, delivery_mode, total_amount, currency,
            payment_method, payment_status, payment_term, deposit_required, deposit_status,
            status, channel, sales_channel, inventory_reserved_packs, inventory_status,
            phone_hash, lookup_token_hash, created_at, updated_at
          ) VALUES (?, ?, 'boricart.com.ng', ?, 'storefront_single', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NGN', 'cod', 'unpaid', 'cod_full', 0, 'not_required', 'pending', 'online', 'web_storefront', ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          orderId,
          orderNumber,
          offerType,
          idempotencyKey,
          customerName,
          phoneDigits,
          canonicalState,
          city,
          deliveryAddress,
          itemsJson,
          subtotal,
          deliveryFee,
          deliveryMode,
          totalAmount,
          totalTrackedPacks,
          totalTrackedPacks > 0 ? 'reserved' : 'not_tracked',
          phoneHash,
          lookupTokenHash,
          now,
          now
        )
    );

    if (legacyPackReservations > 0) {
      statements.push(
        db
          .prepare(
            `INSERT INTO inventory_reservations (
              order_id, order_number, product_id, items_json, total_packs, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, 'reserved', ?, ?)`
          )
          .bind(orderId, orderNumber, normalizedItems[0].productId, itemsJson, legacyPackReservations, now, now)
      );
    }

    // Scoped abandoned-lead suppression per ordered product_id
    const distinctProdIds = Array.from(new Set(normalizedItems.map((i) => i.productId)));
    for (const prodId of distinctProdIds) {
      statements.push(
        db
          .prepare(
            `UPDATE abandoned_leads
             SET status = 'converted', converted_order_number = ?, converted_at = ?, updated_at = ?
             WHERE phone_hash = ? AND product_id = ? AND status IN ('open', 'new', 'contacted')`
          )
          .bind(orderNumber, now, now, phoneHash, prodId)
      );
    }

    statements.push(
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'public_order_created', ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(generateId('aud'), now, orderId, `${offerType}:${deliveryMode}`)
    );

    try {
      await db.batch(statements);
    } catch (err) {
      if (isCheckConstraintError(err)) {
        return jsonResponse(
          { error: 'Insufficient stock — transaction rolled back cleanly.', code: 'INSUFFICIENT_STOCK' },
          409,
          request,
          env
        );
      }
      throw err;
    }

    return jsonResponse(
      {
        duplicate: false,
        orderId,
        orderNumber,
        subtotal,
        deliveryFee,
        deliveryMode,
        totalAmount,
        state: canonicalState,
        lookupToken,
        status: 'pending',
      },
      201,
      request,
      env
    );
  }

  // 6. Order lookup (hashed token + minimal non-PII response)
  if (method === 'GET' && path === '/api/orders/lookup') {
    const dbOrRes = requireDb(env, request);
    if (dbOrRes instanceof Response) return dbOrRes;
    const db = dbOrRes;

    const orderNumber = (url.searchParams.get('orderNumber') || '').trim();
    const token = (url.searchParams.get('token') || '').trim();
    if (!orderNumber || token.length < 16) {
      return jsonResponse({ error: 'Order not found.', code: 'NOT_FOUND' }, 404, request, env);
    }

    const row = await db
      .prepare(
        'SELECT order_number, status, payment_status, delivery_fee, delivery_mode, total_amount, created_at, lookup_token_hash FROM orders WHERE order_number = ?'
      )
      .bind(orderNumber)
      .first<Record<string, unknown>>();
    if (!row) {
      return jsonResponse({ error: 'Order not found.', code: 'NOT_FOUND' }, 404, request, env);
    }

    const providedHash = await sha256Hex(token);
    if (!constantTimeEqualHex(providedHash, String(row.lookup_token_hash || ''))) {
      return jsonResponse({ error: 'Order not found.', code: 'NOT_FOUND' }, 404, request, env);
    }

    return jsonResponse(
      {
        orderNumber: row.order_number,
        status: row.status,
        paymentStatus: row.payment_status,
        deliveryFee: row.delivery_fee,
        deliveryMode: row.delivery_mode,
        totalAmount: row.total_amount,
        createdAt: row.created_at,
      },
      200,
      request,
      env
    );
  }

  // 7. Consent-gated abandoned cart leads
  if (method === 'POST' && path === '/api/abandoned-leads') {
    const dbOrRes = requireDb(env, request);
    if (dbOrRes instanceof Response) return dbOrRes;
    const db = dbOrRes;

    const body = await readJsonBody(request);
    if (!body) {
      return jsonResponse({ error: 'Invalid JSON body.', code: 'INVALID_BODY' }, 400, request, env);
    }
    if (body.consentGiven !== true) {
      return jsonResponse(
        { error: 'Explicit opt-in consent is required before saving follow-up details.', code: 'CONSENT_REQUIRED' },
        400,
        request,
        env
      );
    }
    const phoneDigits = normalizePhoneDigits(body.phone);
    const productId = String(body.productId || '').trim();
    if (phoneDigits.length < 10 || phoneDigits.length > 15 || !productId) {
      return jsonResponse({ error: 'Valid phone and productId are required.', code: 'INVALID_LEAD' }, 400, request, env);
    }

    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
    const phoneHash = await sha256Hex(phoneDigits);
    const dedupeKey = await sha256Hex(`${phoneHash}:${productId}`);
    const optOutToken = randomTokenHex(24);
    const optOutTokenHash = await sha256Hex(optOutToken);
    const consentTextHash = await sha256Hex(String(body.consentText || 'abandoned-cart-opt-in-v1'));

    const existing = await db
      .prepare('SELECT id, status FROM abandoned_leads WHERE dedupe_key = ?')
      .bind(dedupeKey)
      .first<{ id: string; status: string }>();

    if (existing) {
      if (existing.status === 'opted_out') {
        return jsonResponse(
          { error: 'This contact has opted out of reminders.', code: 'OPTED_OUT' },
          409,
          request,
          env
        );
      }
      return jsonResponse({ id: existing.id, duplicate: true, status: existing.status }, 200, request, env);
    }

    const leadId = generateId('lead');
    await db
      .prepare(
        `INSERT INTO abandoned_leads (
          id, dedupe_key, source_domain, form_type, customer_first_name, customer_name,
          phone, whatsapp_number, phone_hash, state, product_id, offer_slug, crm_source_tag,
          package_id, estimated_value, consent_given, consent_version, consent_timestamp,
          consent_text_hash, status, opt_out_token_hash, expires_at, created_at, updated_at
        ) VALUES (?, ?, 'boricart.com.ng', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'v1', ?, ?, 'open', ?, ?, ?, ?)`
      )
      .bind(
        leadId,
        dedupeKey,
        String(body.formType || 'checkout'),
        String(body.customerName || '').trim().split(/\s+/)[0] || '',
        String(body.customerName || '').trim(),
        phoneDigits,
        normalizePhoneDigits(body.whatsappNumber || phoneDigits),
        phoneHash,
        String(body.state || '').trim(),
        productId,
        body.offerSlug ? String(body.offerSlug) : null,
        body.crmSourceTag ? String(body.crmSourceTag) : null,
        body.packageId ? String(body.packageId) : null,
        Math.max(0, Math.round(Number(body.estimatedValue || 0))),
        now,
        consentTextHash,
        optOutTokenHash,
        expiresAt,
        now,
        now
      )
      .run();

    return jsonResponse({ id: leadId, duplicate: false, optOutToken, status: 'open' }, 201, request, env);
  }

  // 8. Abandoned cart opt-out & PII redaction
  if (method === 'POST' && path === '/api/abandoned-leads/opt-out') {
    const dbOrRes = requireDb(env, request);
    if (dbOrRes instanceof Response) return dbOrRes;
    const db = dbOrRes;

    const body = await readJsonBody(request);
    const leadId = String(body?.leadId || '').trim();
    const token = String(body?.optOutToken || '').trim();
    if (!leadId || token.length < 16) {
      return jsonResponse({ error: 'Invalid opt-out request.', code: 'INVALID_OPT_OUT' }, 400, request, env);
    }

    const row = await db
      .prepare('SELECT id, opt_out_token_hash FROM abandoned_leads WHERE id = ?')
      .bind(leadId)
      .first<{ id: string; opt_out_token_hash: string }>();
    if (!row) {
      return jsonResponse({ error: 'Lead not found.', code: 'NOT_FOUND' }, 404, request, env);
    }

    const providedHash = await sha256Hex(token);
    if (!constantTimeEqualHex(providedHash, row.opt_out_token_hash)) {
      return jsonResponse({ error: 'Invalid opt-out token.', code: 'FORBIDDEN' }, 403, request, env);
    }

    const now = new Date().toISOString();
    await db
      .prepare(
        `UPDATE abandoned_leads
         SET status = 'opted_out', phone = NULL, whatsapp_number = NULL,
             customer_name = NULL, customer_first_name = NULL,
             opted_out_at = ?, contact_purged_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(now, now, now, leadId)
      .run();

    return jsonResponse({ ok: true, id: leadId, status: 'opted_out', piiRedacted: true }, 200, request, env);
  }

  // Staff identity handshake shared with the storefront AuthProvider.
  // Use precisely the same cryptographically verified, server-side role check
  // as the protected staff endpoints, without granting or modifying any role.
  if (method === 'GET' && path === '/api/auth/me') {
    const auth = await authenticateStaff(request, env);
    if (!auth.staff) {
      return jsonResponse(
        { error: auth.error || 'Unauthorized', code: auth.code || 'UNAUTHORIZED' },
        auth.status || 401, request, env
      );
    }
    const { staff } = auth;
    if (!['overall_admin', 'store_keeper', 'order_dispatcher'].includes(staff.role)) {
      return jsonResponse({ error: 'Access denied.', code: 'FORBIDDEN' }, 403, request, env);
    }
    return jsonResponse({
      uid: staff.uid, email: staff.email, emailVerified: true,
      name: staff.displayName, role: staff.role, status: 'active',
      financeOwner: staff.role==='overall_admin'&&staff.email===(env.ROOT_ADMIN_EMAIL||DEFAULT_ROOT_ADMIN).toLowerCase(),
      hrAccess: await hasHrAccess(env.DB,staff.email),
    }, 200, request, env);
  }

  // Isolated CRM workflow. Never opens legacy checkout or tracking routes.
  if (path.startsWith('/api/admin/crm/')) {
    if (env.ENABLE_CRM_WORKFLOW !== 'true') return jsonResponse({error:'CRM workflow is not enabled.',code:'FEATURE_DISABLED'},403,request,env);
    const auth = await authenticateStaff(request, env);
    if (!auth.staff) return jsonResponse({error:auth.error||'Unauthorized',code:auth.code||'UNAUTHORIZED'},auth.status||401,request,env);
    const db = requireDb(env,request);
    if (db instanceof Response) return db;
    try {
      const body = method==='POST'||method==='PATCH'?await readJsonBody(request):null;
      const finance=path==='/api/admin/crm/finance'||path.startsWith('/api/admin/crm/finance/');
      const forms=path==='/api/admin/crm/forms'||path.startsWith('/api/admin/crm/forms/');
      const inventory=path==='/api/admin/crm/inventory'||path.startsWith('/api/admin/crm/inventory/');
      const hr=path==='/api/admin/crm/staff-management';
      if((finance||forms||inventory)&&(auth.staff.role!=='overall_admin'||auth.staff.email!==(env.ROOT_ADMIN_EMAIL||DEFAULT_ROOT_ADMIN).toLowerCase()))return jsonResponse({error:'Only the verified owner may access this section.',code:'FORBIDDEN'},403,request,env);
      const result=hr?await handleCrmHr(db,auth.staff,(env.ROOT_ADMIN_EMAIL||DEFAULT_ROOT_ADMIN).toLowerCase(),method,path,body):inventory?await handleCrmStock(db,auth.staff,method,path,url,body):finance?await handleCrmFinance(db,auth.staff,method,path,url,body):forms?await handleNativeFormAdmin(db,auth.staff,method,path,body,publicIntakeConfigured(env)):await handleCrmWorkflowRoute(db,auth.staff,method,path,url,body);
      return jsonResponse(result.body,result.status,request,env);
    } catch {
      return jsonResponse({error:'CRM storage request failed; no success was assumed.',code:'CRM_STORAGE_ERROR'},500,request,env);
    }
  }

  // 8b. Protected overall_admin media, banners, category & product/bundle CRUD routes
  if (
    path.startsWith('/api/admin/media') ||
    path.startsWith('/api/admin/banners') ||
    path.startsWith('/api/admin/categories') ||
    path.startsWith('/api/admin/products') ||
    path.startsWith('/api/admin/catalog')
  ) {
    const auth = await authenticateStaff(request, env);
    if (!auth.staff) {
      return jsonResponse(
        { error: auth.error || 'Unauthorized', code: auth.code || 'UNAUTHORIZED' },
        auth.status || 401,
        request,
        env
      );
    }
    const dbOrRes = requireDb(env, request);
    if (dbOrRes instanceof Response) return dbOrRes;
    const db = dbOrRes;
    // Handle media uploads BEFORE readJsonBody so multipart/form-data streams stay intact
    if (path.startsWith('/api/admin/media')) {
      const mediaRes = await handleAdminMediaRoute(db, auth.staff, method, path, request);
      if (mediaRes) {
        return jsonResponse(mediaRes.body, mediaRes.status, request, env);
      }
    }
    const body =
      method === 'POST' || method === 'PATCH' ? await readJsonBody(request) : null;
    if (path.startsWith('/api/admin/banners')) {
      const bannerRes = await handleAdminHomepageBannersRoute(db, auth.staff, method, path, body);
      if (bannerRes) {
        return jsonResponse(bannerRes.body, bannerRes.status, request, env);
      }
    }
    if (path.startsWith('/api/admin/categories')) {
      const catRes = await handleExtendedAdminCategoriesRoute(db, auth.staff, method, path, body);
      if (catRes) {
        return jsonResponse(catRes.body, catRes.status, request, env);
      }
    }
    const result = await handleAdminCatalogRoute(db, auth.staff, method, path, body);
    if (result) {
      return jsonResponse(result.body, result.status, request, env);
    }
  }

  // 9. Protected staff CRM routes
  if (
    path === '/api/orders' ||
    path === '/api/crm/summary' ||
    (method === 'GET' && path === '/api/abandoned-leads') ||
    /^\/api\/orders\/[^/]+\/crm$/.test(path) ||
    /^\/api\/orders\/[^/]+\/tracking\/purchase$/.test(path)
  ) {
    const auth = await authenticateStaff(request, env);
    if (!auth.staff) {
      return jsonResponse(
        { error: auth.error || 'Unauthorized', code: auth.code || 'UNAUTHORIZED' },
        auth.status || 401,
        request,
        env
      );
    }
    const dbOrRes = requireDb(env, request);
    if (dbOrRes instanceof Response) return dbOrRes;
    const db = dbOrRes;
    const { staff } = auth;
    if (env.ENABLE_CRM_WORKFLOW === 'true' && staff.role === 'order_dispatcher') {
      return jsonResponse({error:'Use assigned CRM workflow orders.',code:'FORBIDDEN'},403,request,env);
    }

    if (method === 'GET' && path === '/api/orders') {
      const result =
        staff.role === 'store_keeper'
          ? await db
              .prepare("SELECT * FROM orders WHERE channel = 'offline' ORDER BY created_at DESC LIMIT 200")
              .all<Record<string, unknown>>()
          : await db
              .prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT 200')
              .all<Record<string, unknown>>();
      return jsonResponse(
        {
          role: staff.role,
          orders: result.results.map((r) => sanitizeOrderForRole(r, staff.role)),
        },
        200,
        request,
        env
      );
    }

    if (method === 'GET' && path === '/api/crm/summary') {
      if (staff.role === 'store_keeper') {
        return jsonResponse(
          { error: 'Store keepers cannot access financial CRM summary.', code: 'FORBIDDEN' },
          403,
          request,
          env
        );
      }
      const rows = await db
        .prepare(
          'SELECT total_amount, payment_status, offer_slug, crm_source_tag FROM orders'
        )
        .all<{
          total_amount: number;
          payment_status: string;
          offer_slug: string | null;
          crm_source_tag: string;
        }>();
      let paidRevenue = 0;
      let unpaidPipelineAmount = 0;
      const byOfferSlug: Record<string, { count: number; paid: number; unpaid: number }> = {};
      const bySource: Record<string, { count: number; paid: number; unpaid: number }> = {};

      for (const r of rows.results) {
        const amt = Number(r.total_amount || 0);
        const paid = r.payment_status === 'paid';
        if (paid) paidRevenue += amt;
        else unpaidPipelineAmount += amt;

        const slugKey = r.offer_slug || 'single_offers';
        byOfferSlug[slugKey] = byOfferSlug[slugKey] || { count: 0, paid: 0, unpaid: 0 };
        byOfferSlug[slugKey].count += 1;
        if (paid) byOfferSlug[slugKey].paid += amt;
        else byOfferSlug[slugKey].unpaid += amt;

        const srcKey = r.crm_source_tag || 'unknown';
        bySource[srcKey] = bySource[srcKey] || { count: 0, paid: 0, unpaid: 0 };
        bySource[srcKey].count += 1;
        if (paid) bySource[srcKey].paid += amt;
        else bySource[srcKey].unpaid += amt;
      }

      return jsonResponse(
        {
          totalOrders: rows.results.length,
          paidRevenue,
          unpaidPipelineAmount,
          byOfferSlug,
          bySource,
        },
        200,
        request,
        env
      );
    }

    if (method === 'GET' && path === '/api/abandoned-leads') {
      if (staff.role === 'store_keeper') {
        return jsonResponse({ error: 'Forbidden.', code: 'FORBIDDEN' }, 403, request, env);
      }
      const rows = await db
        .prepare(
          'SELECT id, status, product_id, offer_slug, crm_source_tag, state, estimated_value, consent_given, created_at, converted_order_number, opted_out_at FROM abandoned_leads ORDER BY created_at DESC LIMIT 200'
        )
        .all<Record<string, unknown>>();
      return jsonResponse({ leads: rows.results }, 200, request, env);
    }

    const crmMatch = path.match(/^\/api\/orders\/([^/]+)\/crm$/);
    if (method === 'PATCH' && crmMatch) {
      if (staff.role === 'store_keeper') {
        return jsonResponse({ error: 'Forbidden.', code: 'FORBIDDEN' }, 403, request, env);
      }
      const orderId = crmMatch[1];
      const body = await readJsonBody(request);
      if (!body) {
        return jsonResponse({ error: 'Invalid JSON body.', code: 'INVALID_BODY' }, 400, request, env);
      }
      const order = await db
        .prepare('SELECT id, total_amount, status, payment_status FROM orders WHERE id = ?')
        .bind(orderId)
        .first<{ id: string; total_amount: number; status: string; payment_status: string }>();
      if (!order) {
        return jsonResponse({ error: 'Order not found.', code: 'NOT_FOUND' }, 404, request, env);
      }

      const nextStatus =
        body.status !== undefined ? String(body.status) : order.status;
      if (!VALID_ORDER_STATUSES.has(nextStatus)) {
        return jsonResponse({ error: 'Invalid order status.', code: 'INVALID_STATUS' }, 400, request, env);
      }
      const nextPaymentStatus =
        body.paymentStatus !== undefined ? String(body.paymentStatus) : order.payment_status;
      if (nextPaymentStatus !== 'paid' && nextPaymentStatus !== 'unpaid') {
        return jsonResponse({ error: 'Invalid paymentStatus.', code: 'INVALID_PAYMENT_STATUS' }, 400, request, env);
      }
      if (nextPaymentStatus === 'paid' && staff.role !== 'overall_admin') {
        return jsonResponse(
          { error: 'Only overall_admin may mark orders as paid.', code: 'FORBIDDEN' },
          403,
          request,
          env
        );
      }

      const now = new Date().toISOString();
      const recognizedRevenue = nextPaymentStatus === 'paid' ? order.total_amount : 0;

      await db.batch([
        db
          .prepare(
            'UPDATE orders SET status = ?, payment_status = ?, recognized_revenue = ?, updated_at = ? WHERE id = ?'
          )
          .bind(nextStatus, nextPaymentStatus, recognizedRevenue, now, orderId),
        db
          .prepare(
            `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
             VALUES (?, ?, 'order_crm_updated', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
          )
          .bind(
            generateId('aud'),
            now,
            staff.uid,
            staff.email,
            staff.role,
            orderId,
            `status=${nextStatus},payment=${nextPaymentStatus}`
          ),
      ]);

      return jsonResponse(
        {
          ok: true,
          orderId,
          status: nextStatus,
          paymentStatus: nextPaymentStatus,
          recognizedRevenue,
        },
        200,
        request,
        env
      );
    }

    const trackMatch = path.match(/^\/api\/orders\/([^/]+)\/tracking\/purchase$/);
    if (method === 'POST' && trackMatch) {
      if (staff.role !== 'overall_admin') {
        return jsonResponse({ error: 'Forbidden.', code: 'FORBIDDEN' }, 403, request, env);
      }
      const orderId = trackMatch[1];
      const order = await db
        .prepare(
          'SELECT id, order_number, source_domain, total_amount, payment_status, tracking_purchase_event_id FROM orders WHERE id = ?'
        )
        .bind(orderId)
        .first<{
          id: string;
          order_number: string;
          source_domain: string;
          total_amount: number;
          payment_status: string;
          tracking_purchase_event_id: string | null;
        }>();
      if (!order) {
        return jsonResponse({ error: 'Order not found.', code: 'NOT_FOUND' }, 404, request, env);
      }
      if (order.payment_status !== 'paid') {
        return jsonResponse(
          { error: 'Cannot record Purchase event for an unpaid order.', code: 'ORDER_UNPAID' },
          409,
          request,
          env
        );
      }
      if (order.tracking_purchase_event_id) {
        return jsonResponse(
          {
            ok: true,
            alreadyTracked: true,
            eventId: order.tracking_purchase_event_id,
          },
          200,
          request,
          env
        );
      }

      const eventId = `pur_${order.id}`;
      const now = new Date().toISOString();
      const outboxStatus = env.DISABLE_LIVE_TRACKING === 'false' ? 'queued' : 'suppressed_staging';

      await db.batch([
        db
          .prepare(
            `INSERT INTO tracking_outbox (
              event_id, event_type, order_id, order_number, source_domain,
              value, currency, status, attempts, created_at, updated_at
            ) VALUES (?, 'Purchase', ?, ?, ?, ?, 'NGN', ?, 0, ?, ?)`
          )
          .bind(eventId, order.id, order.order_number, order.source_domain, order.total_amount, outboxStatus, now, now),
        db
          .prepare('UPDATE orders SET tracking_purchase_event_id = ?, updated_at = ? WHERE id = ?')
          .bind(eventId, now, order.id),
      ]);

      return jsonResponse(
        {
          ok: true,
          alreadyTracked: false,
          eventId,
          outboxStatus,
          livePixelsDisabled: env.DISABLE_LIVE_TRACKING !== 'false',
        },
        201,
        request,
        env
      );
    }
  }

  // Fallback for unknown API paths
  if (path.startsWith('/api/')) {
    return jsonResponse({ error: 'API route not found.', code: 'NOT_FOUND' }, 404, request, env);
  }

  // Serve built SPA static assets when bound in Cloudflare Workers Assets
  if (env.ASSETS) {
    return env.ASSETS.fetch(request);
  }

  return new Response('Boricart staging worker active (no static ASSETS bound).', {
    status: 200,
    headers: securityHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }),
  });
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleWorkerRequest(request, env);
  },
};
