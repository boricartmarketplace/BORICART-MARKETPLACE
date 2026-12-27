import type { D1LikeDatabase, D1LikePreparedStatement } from './d1-sqlite-adapter';
import {
  hasCatalogMigration,
  normalizeSlug,
  type ApiResult,
  type CatalogStaffActor,
} from './catalog-admin';
import {
  BANNER_THEME_PRESETS,
  CATEGORY_THEME_PRESETS,
  buildSafeInternalRoute,
  computeContrastRatio,
  isAccessibleContrast,
  isValidHexColor,
  type BannerThemePreset,
  type CategoryThemePreset,
} from '../../src/utils/themeContrast';
import {
  getCategoryCleanupReason,
  hasBannedClaimText,
  sanitizePublicClaimsText,
} from '../../src/utils/publicCatalogSanitizer';
import {
  FREE_DELIVERY_THRESHOLD,
  STANDARD_SINGLE_DELIVERY_FEE,
} from '../../src/constants/deliveryConstants';

/**
 * Boricart Cloudflare D1 Dynamic Homepage Banners & Category Merchandising Module
 *
 * - Strictly additive over schema.sql (8 tables) + 0002_catalog_and_bundles.sql (4 tables).
 * - Requires migrations/0003_homepage_banners_and_categories.sql (or idempotent helper below).
 * - All admin mutations enforce overall_admin role (401/403 enforced by worker + module).
 * - Banners NEVER store fictional prices or discount overrides; public responses derive
 *   authoritative price and delivery terms directly from `catalog_products`.
 * - Categories map `status='active' & is_visible=1` -> published, `active & 0` -> draft,
 *   and `archived` -> archived, staying 100% compatible with 0002's CHECK constraint.
 * - Deleting a category referenced by any product returns 409 CATEGORY_IN_USE (zero orphans).
 */

export interface PublicBannerView {
  id: string;
  renderMode: 'full_image' | 'composed';
  heading: string;
  subheading: string;
  eyebrow: string;
  ctaLabel: string;
  imageUrl: string;
  mobileImageUrl: string;
  imageAlt: string;
  themePreset: BannerThemePreset;
  bgColor: string | null;
  fgColor: string | null;
  accentColor: string | null;
  btnBgColor: string | null;
  btnFgColor: string | null;
  targetType: 'product' | 'bundle' | 'category' | 'shop';
  targetRef: string;
  targetHref: string;
  sortOrder: number;
  // Derived live from authoritative linked product/bundle — never manually faked
  linkedProductId: string | null;
  derivedPriceNgn: number | null;
  derivedPriceLabel: string | null;
  derivedDeliveryText: string;
  isFreeDelivery: boolean;
  publishedAt: string | null;
  updatedAt: string;
}

export interface AdminBannerView extends PublicBannerView {
  status: 'draft' | 'published' | 'archived';
  isEnabled: boolean;
  targetExists: boolean;
  targetPublished: boolean;
  publishedBy: string | null;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
}

export interface StagingMediaAssetView {
  id: string;
  url: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  byteSize: number;
  sha256: string;
  purpose: 'banner_desktop' | 'banner_mobile' | 'category' | 'catalog';
  originalFilename: string;
  altHint: string;
  createdBy: string;
  createdAt: string;
}

export interface PublicCategoryView {
  id: string;
  name: string;
  slug: string;
  description: string;
  image: string;
  imageAlt: string;
  iconName?: string;
  themePreset: CategoryThemePreset;
  bgColor: string | null;
  fgColor: string | null;
  sortOrder: number;
  publishedProductCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminCategoryView extends PublicCategoryView {
  status: 'draft' | 'published' | 'archived';
  rawDbStatus: 'active' | 'archived';
  isVisible: boolean;
  totalProductCount: number;
  cleanupReason: string | null;
  updatedBy: string | null;
}

export const MAX_MEDIA_RAW_BYTES = 750 * 1024; // 768,000 bytes (keeps base64 cleanly within D1 row/param limits)
const MAX_MEDIA_ASSET_COUNT = 120;
const MAX_MEDIA_TOTAL_BYTES = 45 * 1024 * 1024; // 45 MB hard staging bound
const TRUSTED_IMAGE_HOSTS = new Set([
  'boricart.com.ng',
  'www.boricart.com.ng',
  'shopatboricart.com.ng',
  'firebasestorage.googleapis.com',
  'images.unsplash.com',
]);
const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const FALSE_SAVINGS_PATTERNS = [
  /\b\d+\s*%\s*off\b/i,
  /\bsave\s*(?:₦|ngn\s*)\s*[\d,]+/i,
  /\bbuy\s+\d+\s+get\s+\d+/i,
  /\bspecial\s+discount\b/i,
  /\bflash\s+sale\b/i,
];

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function genId(prefix: string): string {
  const arr = new Uint8Array(8);
  crypto.getRandomValues(arr);
  return `${prefix}_${bytesToHex(arr)}`;
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = String((err as Error)?.message || err || '').toLowerCase();
  return msg.includes('unique constraint') || msg.includes('constraint failed');
}

export function isSafeHomepageImageUrl(url: unknown): boolean {
  const clean = String(url || '').trim();
  if (!clean) return false;
  const lower = clean.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.includes('svg+xml')) {
    return false;
  }
  if (/^\/api\/media\/med_[a-zA-Z0-9_-]{6,64}$/.test(clean)) {
    return true;
  }
  if (clean.startsWith('/assets/')) {
    return (
      !clean.startsWith('//') &&
      !clean.includes('\\') &&
      !clean.includes('..') &&
      !clean.includes('/assets/aistudio/image_')
    );
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:') return false;
    return TRUSTED_IMAGE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function detectImageMimeFromMagicBytes(
  bytes: Uint8Array
): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (bytes.byteLength < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return bytesToHex(new Uint8Array(digest));
}

export async function hasHomepageBannersTable(db: D1LikeDatabase): Promise<boolean> {
  try {
    const row = await db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'homepage_banners'"
      )
      .first<{ name: string }>();
    return Boolean(row?.name);
  } catch {
    return false;
  }
}

export async function hasStagingMediaTable(db: D1LikeDatabase): Promise<boolean> {
  try {
    const row = await db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'staging_media_assets'"
      )
      .first<{ name: string }>();
    return Boolean(row?.name);
  } catch {
    return false;
  }
}

async function getTableColumns(db: D1LikeDatabase, tableName: string): Promise<Set<string>> {
  const allowed = new Set(['categories', 'homepage_banners', 'catalog_products', 'staging_media_assets']);
  if (!allowed.has(tableName)) return new Set();
  const res = await db
    .prepare(`PRAGMA table_info(${tableName})`)
    .all<{ name: string }>();
  return new Set((res.results || []).map((r) => String(r.name)));
}

/**
 * Idempotent migration helper safe to run repeatedly on fresh or existing D1/SQLite DBs.
 * Adds `homepage_banners`, `staging_media_assets`, and additive columns on `categories`
 * and `homepage_banners` without touching any existing rows or tables.
 */
export async function applyHomepageSchemaMigrations(db: D1LikeDatabase): Promise<void> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS homepage_banners (
        id TEXT PRIMARY KEY,
        render_mode TEXT NOT NULL DEFAULT 'full_image' CHECK (render_mode IN ('full_image', 'composed')),
        heading TEXT NOT NULL,
        subheading TEXT NOT NULL DEFAULT '',
        eyebrow TEXT NOT NULL DEFAULT '',
        cta_label TEXT NOT NULL DEFAULT 'View Details',
        image_url TEXT NOT NULL DEFAULT '',
        mobile_image_url TEXT NOT NULL DEFAULT '',
        image_alt TEXT NOT NULL DEFAULT '',
        theme_preset TEXT NOT NULL DEFAULT 'gold' CHECK (theme_preset IN ('gold', 'teal', 'coral', 'sage', 'charcoal', 'custom')),
        bg_color TEXT,
        fg_color TEXT,
        accent_color TEXT,
        btn_bg_color TEXT,
        btn_fg_color TEXT,
        target_type TEXT NOT NULL CHECK (target_type IN ('product', 'bundle', 'category', 'shop')),
        target_ref TEXT NOT NULL DEFAULT '',
        is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
        sort_order INTEGER NOT NULL DEFAULT 0,
        published_at TEXT,
        published_by TEXT,
        created_by TEXT NOT NULL,
        updated_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    )
    .run();

  await db
    .prepare(
      `CREATE INDEX IF NOT EXISTS idx_homepage_banners_status_sort
       ON homepage_banners (status, is_enabled, sort_order)`
    )
    .run();

  const bannerCols = await getTableColumns(db, 'homepage_banners');
  if (bannerCols.size > 0) {
    if (!bannerCols.has('render_mode')) {
      await db
        .prepare("ALTER TABLE homepage_banners ADD COLUMN render_mode TEXT NOT NULL DEFAULT 'full_image'")
        .run();
    }
    if (!bannerCols.has('mobile_image_url')) {
      await db
        .prepare("ALTER TABLE homepage_banners ADD COLUMN mobile_image_url TEXT NOT NULL DEFAULT ''")
        .run();
    }
  }

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS staging_media_assets (
        id TEXT PRIMARY KEY,
        mime_type TEXT NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg', 'image/webp')),
        byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 768000),
        sha256 TEXT NOT NULL,
        purpose TEXT NOT NULL DEFAULT 'banner_desktop' CHECK (purpose IN ('banner_desktop', 'banner_mobile', 'category', 'catalog')),
        original_filename TEXT NOT NULL DEFAULT '',
        alt_hint TEXT NOT NULL DEFAULT '',
        data_base64 TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`
    )
    .run();

  await db
    .prepare(
      `CREATE INDEX IF NOT EXISTS idx_staging_media_created
       ON staging_media_assets (created_at DESC)`
    )
    .run();

  const cols = await getTableColumns(db, 'categories');
  if (cols.size > 0) {
    const additiveCols: Array<[string, string]> = [
      ['theme_preset', "TEXT NOT NULL DEFAULT 'gold'"],
      ['bg_color', 'TEXT'],
      ['fg_color', 'TEXT'],
      ['image_alt', "TEXT NOT NULL DEFAULT ''"],
      ['is_visible', 'INTEGER NOT NULL DEFAULT 1'],
      ['updated_by', 'TEXT'],
    ];
    for (const [colName, colDef] of additiveCols) {
      if (!cols.has(colName)) {
        await db.prepare(`ALTER TABLE categories ADD COLUMN ${colName} ${colDef}`).run();
      }
    }
  }
}

function formatNgn(amount: number): string {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

function validateBannerCopy(fields: Array<unknown>): string | null {
  for (const field of fields) {
    const text = String(field || '');
    if (!text) continue;
    for (const pat of FALSE_SAVINGS_PATTERNS) {
      if (pat.test(text)) {
        return 'Banner copy cannot contain invented discount, "% off", "save ₦", "flash sale", or "buy X get Y" claims. Prices are derived automatically from the linked product.';
      }
    }
    if (hasBannedClaimText(text)) {
      return 'Banner copy contains unverified health, certification, or guaranteed-cure claims.';
    }
  }
  return null;
}

function validateBannerColors(
  themePresetRaw: unknown,
  bgRaw: unknown,
  fgRaw: unknown,
  accentRaw: unknown,
  btnBgRaw: unknown,
  btnFgRaw: unknown
): {
  error?: ApiResult;
  themePreset: BannerThemePreset;
  bgColor: string | null;
  fgColor: string | null;
  accentColor: string | null;
  btnBgColor: string | null;
  btnFgColor: string | null;
} {
  const preset = String(themePresetRaw || 'gold').trim().toLowerCase() as BannerThemePreset;
  const validPreset =
    preset === 'custom' || preset in BANNER_THEME_PRESETS ? preset : null;
  if (!validPreset) {
    return {
      error: { status: 400, body: { error: 'Invalid banner themePreset.', code: 'INVALID_THEME' } },
      themePreset: 'gold',
      bgColor: null,
      fgColor: null,
      accentColor: null,
      btnBgColor: null,
      btnFgColor: null,
    };
  }
  if (validPreset !== 'custom') {
    return {
      themePreset: validPreset,
      bgColor: null,
      fgColor: null,
      accentColor: null,
      btnBgColor: null,
      btnFgColor: null,
    };
  }

  const bgColor = String(bgRaw || '').trim();
  const fgColor = String(fgRaw || '').trim();
  const accentColor = accentRaw ? String(accentRaw).trim() : null;
  const btnBgColor = btnBgRaw ? String(btnBgRaw).trim() : fgColor;
  const btnFgColor = btnFgRaw ? String(btnFgRaw).trim() : bgColor;

  if (!isValidHexColor(bgColor) || !isValidHexColor(fgColor)) {
    return {
      error: {
        status: 400,
        body: { error: 'Custom banner theme requires valid 6-digit hex colors (#RRGGBB) for background and text.', code: 'INVALID_COLOR' },
      },
      themePreset: 'custom',
      bgColor: null,
      fgColor: null,
      accentColor: null,
      btnBgColor: null,
      btnFgColor: null,
    };
  }
  if (!isAccessibleContrast(fgColor, bgColor, 4.5)) {
    const ratio = computeContrastRatio(fgColor, bgColor);
    return {
      error: {
        status: 400,
        body: {
          error: `Banner text contrast ratio is too low (${ratio}:1). Minimum WCAG AA ratio is 4.5:1.`,
          code: 'LOW_CONTRAST',
        },
      },
      themePreset: 'custom',
      bgColor: null,
      fgColor: null,
      accentColor: null,
      btnBgColor: null,
      btnFgColor: null,
    };
  }
  if (btnBgColor && btnFgColor) {
    if (!isValidHexColor(btnBgColor) || !isValidHexColor(btnFgColor)) {
      return {
        error: { status: 400, body: { error: 'Invalid button hex color.', code: 'INVALID_COLOR' } },
        themePreset: 'custom',
        bgColor: null,
        fgColor: null,
        accentColor: null,
        btnBgColor: null,
        btnFgColor: null,
      };
    }
    if (!isAccessibleContrast(btnFgColor, btnBgColor, 4.5)) {
      const ratio = computeContrastRatio(btnFgColor, btnBgColor);
      return {
        error: {
          status: 400,
          body: {
            error: `CTA button contrast ratio is too low (${ratio}:1). Minimum WCAG AA ratio is 4.5:1.`,
            code: 'LOW_CONTRAST',
          },
        },
        themePreset: 'custom',
        bgColor: null,
        fgColor: null,
        accentColor: null,
        btnBgColor: null,
        btnFgColor: null,
      };
    }
  }
  if (accentColor && !isValidHexColor(accentColor)) {
    return {
      error: { status: 400, body: { error: 'Invalid accent hex color.', code: 'INVALID_COLOR' } },
      themePreset: 'custom',
      bgColor: null,
      fgColor: null,
      accentColor: null,
      btnBgColor: null,
      btnFgColor: null,
    };
  }
  return {
    themePreset: 'custom',
    bgColor,
    fgColor,
    accentColor: accentColor || null,
    btnBgColor: btnBgColor || null,
    btnFgColor: btnFgColor || null,
  };
}

function validateCategoryColors(
  themePresetRaw: unknown,
  bgRaw: unknown,
  fgRaw: unknown
): {
  error?: ApiResult;
  themePreset: CategoryThemePreset;
  bgColor: string | null;
  fgColor: string | null;
} {
  const preset = String(themePresetRaw || 'gold').trim().toLowerCase() as CategoryThemePreset;
  if (preset !== 'custom' && !(preset in CATEGORY_THEME_PRESETS)) {
    return {
      error: { status: 400, body: { error: 'Invalid category themePreset.', code: 'INVALID_THEME' } },
      themePreset: 'gold',
      bgColor: null,
      fgColor: null,
    };
  }
  if (preset !== 'custom') {
    return { themePreset: preset, bgColor: null, fgColor: null };
  }
  const bgColor = String(bgRaw || '').trim();
  const fgColor = fgRaw ? String(fgRaw).trim() : '#111111';
  if (!isValidHexColor(bgColor) || !isValidHexColor(fgColor)) {
    return {
      error: { status: 400, body: { error: 'Custom category colors must be valid #RRGGBB hex values.', code: 'INVALID_COLOR' } },
      themePreset: 'custom',
      bgColor: null,
      fgColor: null,
    };
  }
  if (!isAccessibleContrast(fgColor, bgColor, 4.5)) {
    const ratio = computeContrastRatio(fgColor, bgColor);
    return {
      error: {
        status: 400,
        body: {
          error: `Category text contrast ratio is too low (${ratio}:1). Minimum WCAG AA ratio is 4.5:1.`,
          code: 'LOW_CONTRAST',
        },
      },
      themePreset: 'custom',
      bgColor: null,
      fgColor: null,
    };
  }
  return { themePreset: 'custom', bgColor, fgColor };
}

interface LinkedTargetResolution {
  targetExists: boolean;
  targetPublished: boolean;
  linkedProductId: string | null;
  derivedPriceNgn: number | null;
  derivedPriceLabel: string | null;
  derivedDeliveryText: string;
  isFreeDelivery: boolean;
  fallbackImage?: string;
}

async function resolveBannerTarget(
  db: D1LikeDatabase,
  targetType: 'product' | 'bundle' | 'category' | 'shop',
  targetRef: string
): Promise<LinkedTargetResolution> {
  const defaultSingleDelivery = `Free delivery at ${formatNgn(FREE_DELIVERY_THRESHOLD)}+ · Flat ${formatNgn(STANDARD_SINGLE_DELIVERY_FEE)} below`;

  if (targetType === 'shop') {
    const isBundleFilter = targetRef.toLowerCase() === 'bundle';
    return {
      targetExists: true,
      targetPublished: true,
      linkedProductId: null,
      derivedPriceNgn: null,
      derivedPriceLabel: isBundleFilter ? 'Free Delivery Bundles' : 'Explore Catalog',
      derivedDeliveryText: isBundleFilter ? 'Free nationwide delivery included' : defaultSingleDelivery,
      isFreeDelivery: isBundleFilter,
    };
  }

  const refLower = targetRef.trim().toLowerCase();
  if (targetType === 'product' || targetType === 'bundle') {
    const prod = await db
      .prepare(
        `SELECT id, slug, name, offer_type, regular_price, promotional_price, is_free_delivery, main_image, status
         FROM catalog_products
         WHERE LOWER(slug) = ? OR id = ?
         LIMIT 1`
      )
      .bind(refLower, targetRef.trim())
      .first<{
        id: string;
        slug: string;
        name: string;
        offer_type: string;
        regular_price: number;
        promotional_price: number | null;
        is_free_delivery: number;
        main_image: string;
        status: string;
      }>();

    if (!prod) {
      return {
        targetExists: false,
        targetPublished: false,
        linkedProductId: null,
        derivedPriceNgn: null,
        derivedPriceLabel: null,
        derivedDeliveryText: defaultSingleDelivery,
        isFreeDelivery: false,
      };
    }

    const tiersRes = await db
      .prepare('SELECT price_ngn, is_free_delivery FROM bundle_package_tiers WHERE bundle_product_id = ? ORDER BY price_ngn ASC')
      .bind(prod.id)
      .all<{ price_ngn: number; is_free_delivery: number }>();
    const tiers = tiersRes.results || [];
    const isBundle = prod.offer_type === 'bundle' || targetType === 'bundle';

    let derivedPrice =
      typeof prod.promotional_price === 'number' &&
      prod.promotional_price > 0 &&
      prod.promotional_price < prod.regular_price
        ? Number(prod.promotional_price)
        : Number(prod.regular_price);
    let derivedPriceLabel = formatNgn(derivedPrice);

    if (tiers.length > 0 && isBundle) {
      const minTierPrice = Math.min(...tiers.map((t) => Number(t.price_ngn)));
      derivedPrice = minTierPrice;
      derivedPriceLabel = `From ${formatNgn(minTierPrice)}`;
    }

    const isFreeDelivery = Boolean(isBundle || prod.is_free_delivery);
    return {
      targetExists: true,
      targetPublished: prod.status === 'published',
      linkedProductId: prod.id,
      derivedPriceNgn: derivedPrice,
      derivedPriceLabel,
      derivedDeliveryText: isFreeDelivery ? 'Free nationwide delivery included' : defaultSingleDelivery,
      isFreeDelivery,
      fallbackImage: prod.main_image || undefined,
    };
  }

  // targetType === 'category'
  const cat = await db
    .prepare('SELECT id, slug, status, image FROM categories WHERE LOWER(slug) = ? OR id = ? LIMIT 1')
    .bind(refLower, targetRef.trim())
    .first<{ id: string; slug: string; status: string; image: string }>();

  if (!cat) {
    return {
      targetExists: false,
      targetPublished: false,
      linkedProductId: null,
      derivedPriceNgn: null,
      derivedPriceLabel: null,
      derivedDeliveryText: defaultSingleDelivery,
      isFreeDelivery: false,
    };
  }
  return {
    targetExists: true,
    targetPublished: cat.status === 'active',
    linkedProductId: null,
    derivedPriceNgn: null,
    derivedPriceLabel: 'Browse Category',
    derivedDeliveryText: defaultSingleDelivery,
    isFreeDelivery: false,
    fallbackImage: cat.image || undefined,
  };
}

function buildBannerView(
  row: Record<string, unknown>,
  resolved: LinkedTargetResolution
): AdminBannerView {
  const renderMode =
    String(row.render_mode || 'full_image') === 'composed' ? 'composed' : 'full_image';
  const targetType = String(row.target_type || 'shop') as 'product' | 'bundle' | 'category' | 'shop';
  const targetRef = String(row.target_ref || '');
  const safeRoute = buildSafeInternalRoute(targetType, targetRef);
  const rawImg = String(row.image_url || '').trim();
  const safeImg = isSafeHomepageImageUrl(rawImg)
    ? rawImg
    : renderMode === 'composed' && resolved.fallbackImage && isSafeHomepageImageUrl(resolved.fallbackImage)
    ? resolved.fallbackImage
    : '';
  const rawMobileImg = String(row.mobile_image_url || '').trim();
  const safeMobileImg = isSafeHomepageImageUrl(rawMobileImg) ? rawMobileImg : '';

  return {
    id: String(row.id),
    renderMode,
    heading: sanitizePublicClaimsText(String(row.heading || '')) || String(row.heading || ''),
    subheading: sanitizePublicClaimsText(String(row.subheading || '')),
    eyebrow: sanitizePublicClaimsText(String(row.eyebrow || '')),
    ctaLabel: String(row.cta_label || 'View Details').trim() || 'View Details',
    imageUrl: safeImg,
    mobileImageUrl: safeMobileImg,
    imageAlt: String(row.image_alt || '').trim(),
    themePreset: String(row.theme_preset || 'gold') as BannerThemePreset,
    bgColor: row.bg_color ? String(row.bg_color) : null,
    fgColor: row.fg_color ? String(row.fg_color) : null,
    accentColor: row.accent_color ? String(row.accent_color) : null,
    btnBgColor: row.btn_bg_color ? String(row.btn_bg_color) : null,
    btnFgColor: row.btn_fg_color ? String(row.btn_fg_color) : null,
    targetType,
    targetRef,
    targetHref: safeRoute?.href || '/shop',
    sortOrder: Number(row.sort_order || 0),
    linkedProductId: resolved.linkedProductId,
    derivedPriceNgn: resolved.derivedPriceNgn,
    derivedPriceLabel: resolved.derivedPriceLabel,
    derivedDeliveryText: resolved.derivedDeliveryText,
    isFreeDelivery: resolved.isFreeDelivery,
    publishedAt: row.published_at ? String(row.published_at) : null,
    updatedAt: String(row.updated_at || ''),
    status: String(row.status || 'draft') as 'draft' | 'published' | 'archived',
    isEnabled: Boolean(row.is_enabled),
    targetExists: resolved.targetExists,
    targetPublished: resolved.targetPublished,
    publishedBy: row.published_by ? String(row.published_by) : null,
    createdBy: String(row.created_by || ''),
    updatedBy: String(row.updated_by || ''),
    createdAt: String(row.created_at || ''),
  };
}

function stripBannerToPublic(view: AdminBannerView): PublicBannerView {
  return {
    id: view.id,
    renderMode: view.renderMode,
    heading: view.heading,
    subheading: view.subheading,
    eyebrow: view.eyebrow,
    ctaLabel: view.ctaLabel,
    imageUrl: view.imageUrl,
    mobileImageUrl: view.mobileImageUrl,
    imageAlt: view.imageAlt,
    themePreset: view.themePreset,
    bgColor: view.bgColor,
    fgColor: view.fgColor,
    accentColor: view.accentColor,
    btnBgColor: view.btnBgColor,
    btnFgColor: view.btnFgColor,
    targetType: view.targetType,
    targetRef: view.targetRef,
    targetHref: view.targetHref,
    sortOrder: view.sortOrder,
    linkedProductId: view.linkedProductId,
    derivedPriceNgn: view.derivedPriceNgn,
    derivedPriceLabel: view.derivedPriceLabel,
    derivedDeliveryText: view.derivedDeliveryText,
    isFreeDelivery: view.isFreeDelivery,
    publishedAt: view.publishedAt,
    updatedAt: view.updatedAt,
  };
}

async function computeCategoryProductCounts(
  db: D1LikeDatabase
): Promise<Map<string, { published: number; total: number }>> {
  const map = new Map<string, { published: number; total: number }>();
  const rows = await db
    .prepare('SELECT category_id, category_name, status FROM catalog_products')
    .all<{ category_id: string | null; category_name: string; status: string }>();

  for (const r of rows.results || []) {
    const keys = new Set<string>();
    if (r.category_id) keys.add(`id:${r.category_id}`);
    if (r.category_name) keys.add(`name:${r.category_name.trim().toLowerCase()}`);
    for (const k of keys) {
      const cur = map.get(k) || { published: 0, total: 0 };
      cur.total += 1;
      if (r.status === 'published') cur.published += 1;
      map.set(k, cur);
    }
  }
  return map;
}

function mapCategoryRowToAdmin(
  row: Record<string, unknown>,
  counts: Map<string, { published: number; total: number }>
): AdminCategoryView {
  const id = String(row.id);
  const name = String(row.name || '');
  const slug = String(row.slug || '');
  const rawDbStatus = String(row.status || 'active') === 'archived' ? 'archived' : 'active';
  const isVisible =
    row.is_visible === undefined || row.is_visible === null ? true : Number(row.is_visible) !== 0;

  const status: 'draft' | 'published' | 'archived' =
    rawDbStatus === 'archived' ? 'archived' : isVisible ? 'published' : 'draft';

  const byId = counts.get(`id:${id}`) || { published: 0, total: 0 };
  const byName =
    byId.total === 0 ? counts.get(`name:${name.trim().toLowerCase()}`) || { published: 0, total: 0 } : { published: 0, total: 0 };

  const publishedProductCount = byId.published + byName.published;
  const totalProductCount = byId.total + byName.total;
  const themePreset = (
    row.theme_preset && (String(row.theme_preset) === 'custom' || String(row.theme_preset) in CATEGORY_THEME_PRESETS)
      ? String(row.theme_preset)
      : 'gold'
  ) as CategoryThemePreset;

  return {
    id,
    name,
    slug,
    description: String(row.description || ''),
    image: String(row.image || ''),
    imageAlt: String(row.image_alt || name).trim(),
    iconName: row.icon_name ? String(row.icon_name) : undefined,
    themePreset,
    bgColor: row.bg_color ? String(row.bg_color) : null,
    fgColor: row.fg_color ? String(row.fg_color) : null,
    sortOrder: Number(row.sort_order || 0),
    publishedProductCount,
    totalProductCount,
    status,
    rawDbStatus,
    isVisible: status === 'published',
    cleanupReason: getCategoryCleanupReason({ name, slug }),
    updatedBy: row.updated_by ? String(row.updated_by) : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

// ============================================================================
// PUBLIC READ-ONLY ENDPOINTS
// ============================================================================

export async function listPublicHomepageBanners(
  db: D1LikeDatabase
): Promise<PublicBannerView[] | null> {
  if (!(await hasCatalogMigration(db)) || !(await hasHomepageBannersTable(db))) {
    return null;
  }
  const res = await db
    .prepare(
      `SELECT * FROM homepage_banners
       WHERE status = 'published' AND is_enabled = 1
       ORDER BY sort_order ASC, created_at ASC`
    )
    .all<Record<string, unknown>>();

  const out: PublicBannerView[] = [];
  for (const row of res.results || []) {
    const targetType = String(row.target_type || 'shop') as 'product' | 'bundle' | 'category' | 'shop';
    const targetRef = String(row.target_ref || '');
    const route = buildSafeInternalRoute(targetType, targetRef);
    if (!route) continue;
    const resolved = await resolveBannerTarget(db, targetType, targetRef);
    // Hide banners pointing to deleted/draft/archived products or categories
    if (!resolved.targetExists || !resolved.targetPublished) continue;
    const view = buildBannerView(row, resolved);
    if (!view.heading.trim()) continue;
    if (view.renderMode === 'full_image' && (!view.imageUrl || view.imageAlt.length < 3)) {
      continue;
    }
    out.push(stripBannerToPublic(view));
  }
  return out;
}

export async function listPublicHomepageCategories(
  db: D1LikeDatabase
): Promise<PublicCategoryView[] | null> {
  if (!(await hasCatalogMigration(db))) return null;
  const cols = await getTableColumns(db, 'categories');
  const hasVisibleCol = cols.has('is_visible');
  const query = hasVisibleCol
    ? "SELECT * FROM categories WHERE status = 'active' AND COALESCE(is_visible, 1) = 1 ORDER BY sort_order ASC, name ASC"
    : "SELECT * FROM categories WHERE status = 'active' ORDER BY sort_order ASC, name ASC";

  const [res, counts] = await Promise.all([
    db.prepare(query).all<Record<string, unknown>>(),
    computeCategoryProductCounts(db),
  ]);

  const out: PublicCategoryView[] = [];
  for (const row of res.results || []) {
    const adminView = mapCategoryRowToAdmin(row, counts);
    // Public storefront strictly hides invalid/placeholder/test and zero-published categories
    if (adminView.status !== 'published') continue;
    if (adminView.cleanupReason !== null) continue;
    if (adminView.publishedProductCount <= 0) continue;
    out.push({
      id: adminView.id,
      name: adminView.name,
      slug: adminView.slug,
      description: adminView.description,
      image: adminView.image,
      imageAlt: adminView.imageAlt || adminView.name,
      iconName: adminView.iconName,
      themePreset: adminView.themePreset,
      bgColor: adminView.bgColor,
      fgColor: adminView.fgColor,
      sortOrder: adminView.sortOrder,
      publishedProductCount: adminView.publishedProductCount,
      createdAt: adminView.createdAt,
      updatedAt: adminView.updatedAt,
    });
  }
  return out;
}

// ============================================================================
// PROTECTED OVERALL_ADMIN ROUTES: BANNERS & EXTENDED CATEGORIES
// ============================================================================

export async function handleAdminHomepageBannersRoute(
  db: D1LikeDatabase,
  actor: CatalogStaffActor,
  method: string,
  path: string,
  body: Record<string, unknown> | null
): Promise<ApiResult | null> {
  if (!path.startsWith('/api/admin/banners')) return null;

  if (actor.role !== 'overall_admin') {
    return {
      status: 403,
      body: { error: 'Only overall_admin may manage homepage banners.', code: 'FORBIDDEN' },
    };
  }
  if (!(await hasCatalogMigration(db)) || !(await hasHomepageBannersTable(db))) {
    return {
      status: 503,
      body: {
        error: 'Homepage banners D1 table is not migrated yet. Apply migrations/0003_homepage_banners_and_categories.sql first.',
        code: 'MIGRATION_REQUIRED',
      },
    };
  }

  const now = new Date().toISOString();

  // LIST
  if (method === 'GET' && path === '/api/admin/banners') {
    const res = await db
      .prepare('SELECT * FROM homepage_banners ORDER BY sort_order ASC, updated_at DESC')
      .all<Record<string, unknown>>();
    const banners: AdminBannerView[] = [];
    for (const row of res.results || []) {
      const targetType = String(row.target_type || 'shop') as 'product' | 'bundle' | 'category' | 'shop';
      const resolved = await resolveBannerTarget(db, targetType, String(row.target_ref || ''));
      banners.push(buildBannerView(row, resolved));
    }
    return { status: 200, body: { banners } };
  }

  // REORDER
  if (method === 'POST' && path === '/api/admin/banners/reorder') {
    const orderedIds = Array.isArray(body?.orderedIds)
      ? body!.orderedIds.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    if (orderedIds.length === 0) {
      return { status: 400, body: { error: 'orderedIds array is required.', code: 'INVALID_ORDER' } };
    }
    const stmts: D1LikePreparedStatement[] = orderedIds.map((id, idx) =>
      db
        .prepare('UPDATE homepage_banners SET sort_order = ?, updated_by = ?, updated_at = ? WHERE id = ?')
        .bind(idx + 1, actor.email, now, id)
    );
    stmts.push(
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'banners_reordered', ?, ?, ?, 'homepage_banners', 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, `${orderedIds.length} banners`)
    );
    await db.batch(stmts);
    return { status: 200, body: { ok: true, orderedIds } };
  }

  // CREATE (ALWAYS DRAFT FIRST)
  if (method === 'POST' && path === '/api/admin/banners') {
    if (!body) return { status: 400, body: { error: 'Invalid JSON body.', code: 'INVALID_BODY' } };
    if (body.status === 'published') {
      return {
        status: 400,
        body: {
          error: 'New banners must be saved as draft first. Use POST /api/admin/banners/:id/publish to publish explicitly.',
          code: 'EXPLICIT_PUBLISH_REQUIRED',
        },
      };
    }

    const bannerCols = await getTableColumns(db, 'homepage_banners');
    const hasRenderModeCols = bannerCols.has('render_mode') && bannerCols.has('mobile_image_url');
    const renderMode =
      body.renderMode === 'composed' ? 'composed' : 'full_image';

    const heading = String(body.heading || '').trim();
    const subheading = String(body.subheading || '').trim();
    const eyebrow = String(body.eyebrow || '').trim();
    const ctaLabel = String(body.ctaLabel || 'View Details').trim() || 'View Details';
    if (heading.length < 3 || heading.length > 90) {
      return { status: 400, body: { error: 'Banner heading/title must be 3–90 characters.', code: 'INVALID_HEADING' } };
    }
    if (subheading.length > 180) {
      return { status: 400, body: { error: 'Subheading must be 180 characters or fewer.', code: 'INVALID_SUBHEADING' } };
    }
    if (ctaLabel.length > 32) {
      return { status: 400, body: { error: 'CTA label must be 32 characters or fewer.', code: 'INVALID_CTA' } };
    }
    const copyErr = validateBannerCopy([heading, subheading, eyebrow, ctaLabel]);
    if (copyErr) {
      return { status: 400, body: { error: copyErr, code: 'UNVERIFIED_DISCOUNT_CLAIM' } };
    }

    const imageUrl = String(body.imageUrl || '').trim();
    const mobileImageUrl = String(body.mobileImageUrl || '').trim();
    const imageAlt = String(body.imageAlt || '').trim();
    if (imageUrl && !isSafeHomepageImageUrl(imageUrl)) {
      return {
        status: 400,
        body: {
          error: 'Desktop banner image must be an uploaded staging media asset (/api/media/...), local /assets/ image, or trusted Boricart HTTPS URL.',
          code: 'INVALID_IMAGE_URL',
        },
      };
    }
    if (mobileImageUrl && !isSafeHomepageImageUrl(mobileImageUrl)) {
      return {
        status: 400,
        body: {
          error: 'Mobile banner image must be an uploaded staging media asset (/api/media/...) or trusted Boricart HTTPS URL.',
          code: 'INVALID_IMAGE_URL',
        },
      };
    }

    const colorCheck = validateBannerColors(
      body.themePreset,
      body.bgColor,
      body.fgColor,
      body.accentColor,
      body.btnBgColor,
      body.btnFgColor
    );
    if (colorCheck.error) return colorCheck.error;

    const targetType = String(body.targetType || '').trim() as 'product' | 'bundle' | 'category' | 'shop';
    if (!['product', 'bundle', 'category', 'shop'].includes(targetType)) {
      return { status: 400, body: { error: 'targetType must be product, bundle, category, or shop.', code: 'INVALID_TARGET_TYPE' } };
    }
    const targetRef = String(body.targetRef || '').trim();
    const safeRoute = buildSafeInternalRoute(targetType, targetRef);
    if (!safeRoute) {
      return {
        status: 400,
        body: { error: 'Target route must be a valid internal Boricart product, bundle, category, or shop reference.', code: 'INVALID_TARGET_ROUTE' },
      };
    }

    const resolved = await resolveBannerTarget(db, targetType, targetRef);
    if (targetType !== 'shop' && !resolved.targetExists) {
      return {
        status: 400,
        body: { error: `Linked ${targetType} "${targetRef}" does not exist.`, code: 'TARGET_NOT_FOUND' },
      };
    }

    const id = body.id ? String(body.id).trim() : genId('bnr');
    const sortOrder = Math.max(0, Math.floor(Number(body.sortOrder ?? 0)));
    const isEnabled = body.isEnabled === false ? 0 : 1;

    try {
      const insertStmt = hasRenderModeCols
        ? db
            .prepare(
              `INSERT INTO homepage_banners (
                id, render_mode, heading, subheading, eyebrow, cta_label, image_url, mobile_image_url, image_alt,
                theme_preset, bg_color, fg_color, accent_color, btn_bg_color, btn_fg_color,
                target_type, target_ref, is_enabled, status, sort_order,
                published_at, published_by, created_by, updated_by, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, NULL, NULL, ?, ?, ?, ?)`
            )
            .bind(
              id,
              renderMode,
              heading,
              subheading,
              eyebrow,
              ctaLabel,
              imageUrl,
              mobileImageUrl,
              imageAlt,
              colorCheck.themePreset,
              colorCheck.bgColor,
              colorCheck.fgColor,
              colorCheck.accentColor,
              colorCheck.btnBgColor,
              colorCheck.btnFgColor,
              targetType,
              targetRef,
              isEnabled,
              sortOrder,
              actor.email,
              actor.email,
              now,
              now
            )
        : db
            .prepare(
              `INSERT INTO homepage_banners (
                id, heading, subheading, eyebrow, cta_label, image_url, image_alt,
                theme_preset, bg_color, fg_color, accent_color, btn_bg_color, btn_fg_color,
                target_type, target_ref, is_enabled, status, sort_order,
                published_at, published_by, created_by, updated_by, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, NULL, NULL, ?, ?, ?, ?)`
            )
            .bind(
              id,
              heading,
              subheading,
              eyebrow,
              ctaLabel,
              imageUrl,
              imageAlt,
              colorCheck.themePreset,
              colorCheck.bgColor,
              colorCheck.fgColor,
              colorCheck.accentColor,
              colorCheck.btnBgColor,
              colorCheck.btnFgColor,
              targetType,
              targetRef,
              isEnabled,
              sortOrder,
              actor.email,
              actor.email,
              now,
              now
            );

      await db.batch([
        insertStmt,
        db
          .prepare(
            `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
             VALUES (?, ?, 'banner_created_draft', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
          )
          .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, `${renderMode}:${targetType}:${targetRef}`),
      ]);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return { status: 409, body: { error: 'Banner ID already exists.', code: 'DUPLICATE_ID' } };
      }
      throw err;
    }

    const row = await db.prepare('SELECT * FROM homepage_banners WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return { status: 201, body: { banner: buildBannerView(row!, resolved) } };
  }

  // UPDATE
  const patchMatch = path.match(/^\/api\/admin\/banners\/([^/]+)$/);
  if (method === 'PATCH' && patchMatch) {
    const id = decodeURIComponent(patchMatch[1]);
    if (!body) return { status: 400, body: { error: 'Invalid JSON body.', code: 'INVALID_BODY' } };
    const existing = await db
      .prepare('SELECT * FROM homepage_banners WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();
    if (!existing) return { status: 404, body: { error: 'Banner not found.', code: 'NOT_FOUND' } };
    if (body.status === 'published' && existing.status !== 'published') {
      return {
        status: 400,
        body: { error: 'Use POST /api/admin/banners/:id/publish to publish explicitly.', code: 'EXPLICIT_PUBLISH_REQUIRED' },
      };
    }

    const bannerCols = await getTableColumns(db, 'homepage_banners');
    const hasRenderModeCols = bannerCols.has('render_mode') && bannerCols.has('mobile_image_url');
    const renderMode =
      body.renderMode !== undefined
        ? body.renderMode === 'composed'
          ? 'composed'
          : 'full_image'
        : String(existing.render_mode || 'full_image') === 'composed'
        ? 'composed'
        : 'full_image';

    const heading = body.heading !== undefined ? String(body.heading).trim() : String(existing.heading);
    const subheading = body.subheading !== undefined ? String(body.subheading).trim() : String(existing.subheading || '');
    const eyebrow = body.eyebrow !== undefined ? String(body.eyebrow).trim() : String(existing.eyebrow || '');
    const ctaLabel = body.ctaLabel !== undefined ? String(body.ctaLabel).trim() || 'View Details' : String(existing.cta_label || 'View Details');

    if (heading.length < 3 || heading.length > 90) {
      return { status: 400, body: { error: 'Banner heading/title must be 3–90 characters.', code: 'INVALID_HEADING' } };
    }
    const copyErr = validateBannerCopy([heading, subheading, eyebrow, ctaLabel]);
    if (copyErr) {
      return { status: 400, body: { error: copyErr, code: 'UNVERIFIED_DISCOUNT_CLAIM' } };
    }

    const imageUrl = body.imageUrl !== undefined ? String(body.imageUrl).trim() : String(existing.image_url || '');
    const mobileImageUrl =
      body.mobileImageUrl !== undefined
        ? String(body.mobileImageUrl).trim()
        : String(existing.mobile_image_url || '');
    const imageAlt = body.imageAlt !== undefined ? String(body.imageAlt).trim() : String(existing.image_alt || '');
    if (imageUrl && !isSafeHomepageImageUrl(imageUrl)) {
      return { status: 400, body: { error: 'Invalid or untrusted desktop banner image URL.', code: 'INVALID_IMAGE_URL' } };
    }
    if (mobileImageUrl && !isSafeHomepageImageUrl(mobileImageUrl)) {
      return { status: 400, body: { error: 'Invalid or untrusted mobile banner image URL.', code: 'INVALID_IMAGE_URL' } };
    }

    const colorCheck = validateBannerColors(
      body.themePreset !== undefined ? body.themePreset : existing.theme_preset,
      body.bgColor !== undefined ? body.bgColor : existing.bg_color,
      body.fgColor !== undefined ? body.fgColor : existing.fg_color,
      body.accentColor !== undefined ? body.accentColor : existing.accent_color,
      body.btnBgColor !== undefined ? body.btnBgColor : existing.btn_bg_color,
      body.btnFgColor !== undefined ? body.btnFgColor : existing.btn_fg_color
    );
    if (colorCheck.error) return colorCheck.error;

    const targetType = (body.targetType !== undefined ? String(body.targetType) : String(existing.target_type)) as
      | 'product'
      | 'bundle'
      | 'category'
      | 'shop';
    if (!['product', 'bundle', 'category', 'shop'].includes(targetType)) {
      return { status: 400, body: { error: 'Invalid targetType.', code: 'INVALID_TARGET_TYPE' } };
    }
    const targetRef = body.targetRef !== undefined ? String(body.targetRef).trim() : String(existing.target_ref || '');
    const safeRoute = buildSafeInternalRoute(targetType, targetRef);
    if (!safeRoute) {
      return { status: 400, body: { error: 'Invalid internal target route.', code: 'INVALID_TARGET_ROUTE' } };
    }
    const resolved = await resolveBannerTarget(db, targetType, targetRef);
    if (targetType !== 'shop' && !resolved.targetExists) {
      return { status: 400, body: { error: `Linked ${targetType} "${targetRef}" does not exist.`, code: 'TARGET_NOT_FOUND' } };
    }

    const sortOrder =
      body.sortOrder !== undefined ? Math.max(0, Math.floor(Number(body.sortOrder))) : Number(existing.sort_order || 0);
    const isEnabled =
      body.isEnabled !== undefined ? (body.isEnabled ? 1 : 0) : Number(existing.is_enabled ?? 1);

    const updateStmt = hasRenderModeCols
      ? db
          .prepare(
            `UPDATE homepage_banners SET
              render_mode = ?, heading = ?, subheading = ?, eyebrow = ?, cta_label = ?,
              image_url = ?, mobile_image_url = ?, image_alt = ?,
              theme_preset = ?, bg_color = ?, fg_color = ?, accent_color = ?, btn_bg_color = ?, btn_fg_color = ?,
              target_type = ?, target_ref = ?, is_enabled = ?, sort_order = ?,
              updated_by = ?, updated_at = ?
             WHERE id = ?`
          )
          .bind(
            renderMode,
            heading,
            subheading,
            eyebrow,
            ctaLabel,
            imageUrl,
            mobileImageUrl,
            imageAlt,
            colorCheck.themePreset,
            colorCheck.bgColor,
            colorCheck.fgColor,
            colorCheck.accentColor,
            colorCheck.btnBgColor,
            colorCheck.btnFgColor,
            targetType,
            targetRef,
            isEnabled,
            sortOrder,
            actor.email,
            now,
            id
          )
      : db
          .prepare(
            `UPDATE homepage_banners SET
              heading = ?, subheading = ?, eyebrow = ?, cta_label = ?,
              image_url = ?, image_alt = ?,
              theme_preset = ?, bg_color = ?, fg_color = ?, accent_color = ?, btn_bg_color = ?, btn_fg_color = ?,
              target_type = ?, target_ref = ?, is_enabled = ?, sort_order = ?,
              updated_by = ?, updated_at = ?
             WHERE id = ?`
          )
          .bind(
            heading,
            subheading,
            eyebrow,
            ctaLabel,
            imageUrl,
            imageAlt,
            colorCheck.themePreset,
            colorCheck.bgColor,
            colorCheck.fgColor,
            colorCheck.accentColor,
            colorCheck.btnBgColor,
            colorCheck.btnFgColor,
            targetType,
            targetRef,
            isEnabled,
            sortOrder,
            actor.email,
            now,
            id
          );

    await db.batch([
      updateStmt,
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'banner_updated', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, `${renderMode}:${targetType}:${targetRef}`),
    ]);

    const updated = await db.prepare('SELECT * FROM homepage_banners WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return { status: 200, body: { banner: buildBannerView(updated!, resolved) } };
  }

  // PUBLISH
  const pubMatch = path.match(/^\/api\/admin\/banners\/([^/]+)\/publish$/);
  if (method === 'POST' && pubMatch) {
    const id = decodeURIComponent(pubMatch[1]);
    const row = await db.prepare('SELECT * FROM homepage_banners WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!row) return { status: 404, body: { error: 'Banner not found.', code: 'NOT_FOUND' } };

    const targetType = String(row.target_type || 'shop') as 'product' | 'bundle' | 'category' | 'shop';
    const targetRef = String(row.target_ref || '');
    const resolved = await resolveBannerTarget(db, targetType, targetRef);
    if (!resolved.targetExists || !resolved.targetPublished) {
      return {
        status: 400,
        body: { error: 'Cannot publish a banner linked to an unpublished or missing product/category.', code: 'TARGET_UNPUBLISHED' },
      };
    }

    const renderMode =
      String(row.render_mode || 'full_image') === 'composed' ? 'composed' : 'full_image';
    const explicitImage = String(row.image_url || '').trim();
    const finalImage =
      renderMode === 'full_image'
        ? explicitImage
        : explicitImage || resolved.fallbackImage || '';
    if (!finalImage || !isSafeHomepageImageUrl(finalImage)) {
      return {
        status: 400,
        body: {
          error:
            renderMode === 'full_image'
              ? 'Upload or select a desktop banner image (~1400x400 / 3.5:1) before publishing.'
              : 'Select or upload a valid catalog image before publishing this banner.',
          code: 'MISSING_IMAGE',
        },
      };
    }
    const mobileImage = String(row.mobile_image_url || '').trim();
    if (mobileImage && !isSafeHomepageImageUrl(mobileImage)) {
      return {
        status: 400,
        body: { error: 'Mobile banner image URL is invalid or untrusted.', code: 'INVALID_IMAGE_URL' },
      };
    }
    const altText = String(row.image_alt || '').trim();
    if (altText.length < 3) {
      return {
        status: 400,
        body: { error: 'Meaningful accessible alt text (3+ characters) is required before publishing a banner.', code: 'MISSING_ALT_TEXT' },
      };
    }

    await db.batch([
      db
        .prepare(
          "UPDATE homepage_banners SET status = 'published', is_enabled = 1, published_at = ?, published_by = ?, updated_by = ?, updated_at = ? WHERE id = ?"
        )
        .bind(now, actor.email, actor.email, now, id),
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'banner_published', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, String(row.heading)),
    ]);

    const published = await db.prepare('SELECT * FROM homepage_banners WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return { status: 200, body: { banner: buildBannerView(published!, resolved) } };
  }

  // UNPUBLISH -> DRAFT
  const unpubMatch = path.match(/^\/api\/admin\/banners\/([^/]+)\/unpublish$/);
  if (method === 'POST' && unpubMatch) {
    const id = decodeURIComponent(unpubMatch[1]);
    const row = await db.prepare('SELECT id, heading FROM homepage_banners WHERE id = ?').bind(id).first<{ id: string; heading: string }>();
    if (!row) return { status: 404, body: { error: 'Banner not found.', code: 'NOT_FOUND' } };
    await db.batch([
      db
        .prepare("UPDATE homepage_banners SET status = 'draft', updated_by = ?, updated_at = ? WHERE id = ?")
        .bind(actor.email, now, id),
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'banner_unpublished', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, row.heading),
    ]);
    return { status: 200, body: { ok: true, id, status: 'draft' } };
  }

  // ARCHIVE
  const archMatch = path.match(/^\/api\/admin\/banners\/([^/]+)\/archive$/);
  if (method === 'POST' && archMatch) {
    const id = decodeURIComponent(archMatch[1]);
    const row = await db.prepare('SELECT id, heading FROM homepage_banners WHERE id = ?').bind(id).first<{ id: string; heading: string }>();
    if (!row) return { status: 404, body: { error: 'Banner not found.', code: 'NOT_FOUND' } };
    await db.batch([
      db
        .prepare("UPDATE homepage_banners SET status = 'archived', is_enabled = 0, updated_by = ?, updated_at = ? WHERE id = ?")
        .bind(actor.email, now, id),
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'banner_archived', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, row.heading),
    ]);
    return { status: 200, body: { ok: true, id, status: 'archived' } };
  }

  // DELETE (DRAFT ONLY)
  const delMatch = path.match(/^\/api\/admin\/banners\/([^/]+)$/);
  if (method === 'DELETE' && delMatch) {
    const id = decodeURIComponent(delMatch[1]);
    const row = await db.prepare('SELECT id, heading, status FROM homepage_banners WHERE id = ?').bind(id).first<{ id: string; heading: string; status: string }>();
    if (!row) return { status: 404, body: { error: 'Banner not found.', code: 'NOT_FOUND' } };
    if (row.status !== 'draft') {
      return {
        status: 409,
        body: { error: 'Only draft banners can be deleted. Unpublish or archive published banners instead.', code: 'DELETE_DRAFT_ONLY' },
      };
    }
    await db.batch([
      db.prepare('DELETE FROM homepage_banners WHERE id = ?').bind(id),
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'banner_deleted', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, row.heading),
    ]);
    return { status: 200, body: { ok: true, id, deleted: true } };
  }

  return { status: 404, body: { error: 'Admin banner route not found.', code: 'NOT_FOUND' } };
}

export async function handleExtendedAdminCategoriesRoute(
  db: D1LikeDatabase,
  actor: CatalogStaffActor,
  method: string,
  path: string,
  body: Record<string, unknown> | null
): Promise<ApiResult | null> {
  if (!path.startsWith('/api/admin/categories')) return null;

  if (actor.role !== 'overall_admin') {
    return {
      status: 403,
      body: { error: 'Only overall_admin may manage categories.', code: 'FORBIDDEN' },
    };
  }
  if (!(await hasCatalogMigration(db))) {
    return {
      status: 503,
      body: {
        error: 'Catalog D1 tables are not migrated yet. Apply migrations/0002_catalog_and_bundles.sql first.',
        code: 'CATALOG_MIGRATION_REQUIRED',
      },
    };
  }

  const cols = await getTableColumns(db, 'categories');
  const hasExtendedCols = cols.has('is_visible') && cols.has('theme_preset');
  const now = new Date().toISOString();

  // LIST WITH ACCURATE PUBLISHED + TOTAL PRODUCT COUNTS
  if (method === 'GET' && path === '/api/admin/categories') {
    const [res, counts] = await Promise.all([
      db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, name ASC').all<Record<string, unknown>>(),
      computeCategoryProductCounts(db),
    ]);
    const categories = (res.results || []).map((r) => mapCategoryRowToAdmin(r, counts));
    return { status: 200, body: { categories } };
  }

  // REORDER
  if (method === 'POST' && path === '/api/admin/categories/reorder') {
    const orderedIds = Array.isArray(body?.orderedIds)
      ? body!.orderedIds.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    if (orderedIds.length === 0) {
      return { status: 400, body: { error: 'orderedIds array is required.', code: 'INVALID_ORDER' } };
    }
    const stmts: D1LikePreparedStatement[] = orderedIds.map((id, idx) =>
      hasExtendedCols
        ? db
            .prepare('UPDATE categories SET sort_order = ?, updated_by = ?, updated_at = ? WHERE id = ?')
            .bind(idx + 1, actor.email, now, id)
        : db.prepare('UPDATE categories SET sort_order = ?, updated_at = ? WHERE id = ?').bind(idx + 1, now, id)
    );
    stmts.push(
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'categories_reordered', ?, ?, ?, 'categories', 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, `${orderedIds.length} categories`)
    );
    await db.batch(stmts);
    return { status: 200, body: { ok: true, orderedIds } };
  }

  // CREATE (supports draft/published/archived mapped safely to 0002 schema)
  if (method === 'POST' && path === '/api/admin/categories') {
    if (!body) return { status: 400, body: { error: 'Invalid JSON body.', code: 'INVALID_BODY' } };
    const name = String(body.name || '').trim();
    const slug = normalizeSlug(body.slug || name);
    if (name.length < 2) {
      return { status: 400, body: { error: 'Category name must be at least 2 characters.', code: 'INVALID_NAME' } };
    }
    if (!slug) {
      return { status: 400, body: { error: 'Invalid or reserved category slug.', code: 'INVALID_SLUG' } };
    }
    const image = String(body.image || '').trim();
    if (image && !isSafeHomepageImageUrl(image)) {
      return { status: 400, body: { error: 'Invalid category image URL.', code: 'INVALID_IMAGE_URL' } };
    }
    const colorCheck = validateCategoryColors(body.themePreset, body.bgColor, body.fgColor);
    if (colorCheck.error) return colorCheck.error;

    const requestedStatus = String(body.status || 'draft').toLowerCase();
    if (!['draft', 'published', 'active', 'archived'].includes(requestedStatus)) {
      return { status: 400, body: { error: 'Invalid category status.', code: 'INVALID_STATUS' } };
    }
    const cleanupReason = getCategoryCleanupReason({ name, slug });
    if ((requestedStatus === 'published' || requestedStatus === 'active') && cleanupReason) {
      return {
        status: 400,
        body: { error: `Cannot publish invalid/placeholder category: ${cleanupReason}`, code: 'INVALID_PUBLIC_CATEGORY' },
      };
    }

    const dbStatus = requestedStatus === 'archived' ? 'archived' : 'active';
    const isVisible =
      requestedStatus === 'archived' || requestedStatus === 'draft' || body.isVisible === false ? 0 : 1;
    const id = body.id ? String(body.id).trim() : genId('cat');
    const sortOrder = Math.max(0, Math.floor(Number(body.sortOrder ?? 0)));
    const imageAlt = String(body.imageAlt || name).trim();

    try {
      const insertStmt = hasExtendedCols
        ? db
            .prepare(
              `INSERT INTO categories (id, name, slug, description, image, icon_name, sort_order, status, theme_preset, bg_color, fg_color, image_alt, is_visible, updated_by, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              id,
              name,
              slug,
              String(body.description || '').trim(),
              image,
              body.iconName ? String(body.iconName).trim() : null,
              sortOrder,
              dbStatus,
              colorCheck.themePreset,
              colorCheck.bgColor,
              colorCheck.fgColor,
              imageAlt,
              isVisible,
              actor.email,
              now,
              now
            )
        : db
            .prepare(
              `INSERT INTO categories (id, name, slug, description, image, icon_name, sort_order, status, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              id,
              name,
              slug,
              String(body.description || '').trim(),
              image,
              body.iconName ? String(body.iconName).trim() : null,
              sortOrder,
              dbStatus,
              now,
              now
            );

      await db.batch([
        insertStmt,
        db
          .prepare(
            `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
             VALUES (?, ?, 'category_created', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
          )
          .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, `${slug}:${requestedStatus}`),
      ]);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return { status: 409, body: { error: 'Category slug or ID already exists.', code: 'DUPLICATE_SLUG' } };
      }
      throw err;
    }

    const [saved, counts] = await Promise.all([
      db.prepare('SELECT * FROM categories WHERE id = ?').bind(id).first<Record<string, unknown>>(),
      computeCategoryProductCounts(db),
    ]);
    return { status: 201, body: { category: mapCategoryRowToAdmin(saved!, counts) } };
  }

  // UPDATE
  const patchMatch = path.match(/^\/api\/admin\/categories\/([^/]+)$/);
  if (method === 'PATCH' && patchMatch) {
    const id = decodeURIComponent(patchMatch[1]);
    if (!body) return { status: 400, body: { error: 'Invalid JSON body.', code: 'INVALID_BODY' } };
    const existing = await db.prepare('SELECT * FROM categories WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!existing) return { status: 404, body: { error: 'Category not found.', code: 'NOT_FOUND' } };

    const nextName = body.name !== undefined ? String(body.name).trim() : String(existing.name);
    const nextSlug = body.slug !== undefined ? normalizeSlug(body.slug) : String(existing.slug);
    if (nextName.length < 2) return { status: 400, body: { error: 'Category name must be at least 2 characters.', code: 'INVALID_NAME' } };
    if (!nextSlug) return { status: 400, body: { error: 'Invalid or reserved category slug.', code: 'INVALID_SLUG' } };

    const nextImage = body.image !== undefined ? String(body.image).trim() : String(existing.image || '');
    if (nextImage && !isSafeHomepageImageUrl(nextImage)) {
      return { status: 400, body: { error: 'Invalid category image URL.', code: 'INVALID_IMAGE_URL' } };
    }
    const colorCheck = validateCategoryColors(
      body.themePreset !== undefined ? body.themePreset : existing.theme_preset,
      body.bgColor !== undefined ? body.bgColor : existing.bg_color,
      body.fgColor !== undefined ? body.fgColor : existing.fg_color
    );
    if (colorCheck.error) return colorCheck.error;

    const currentLogicalStatus =
      existing.status === 'archived'
        ? 'archived'
        : Number(existing.is_visible ?? 1) !== 0
        ? 'published'
        : 'draft';
    const nextLogical = body.status !== undefined ? String(body.status).toLowerCase() : currentLogicalStatus;
    if (!['draft', 'published', 'active', 'archived'].includes(nextLogical)) {
      return { status: 400, body: { error: 'Invalid category status.', code: 'INVALID_STATUS' } };
    }
    const cleanupReason = getCategoryCleanupReason({ name: nextName, slug: nextSlug });
    if ((nextLogical === 'published' || nextLogical === 'active') && cleanupReason) {
      return {
        status: 400,
        body: { error: `Cannot publish invalid/placeholder category: ${cleanupReason}`, code: 'INVALID_PUBLIC_CATEGORY' },
      };
    }

    const dbStatus = nextLogical === 'archived' ? 'archived' : 'active';
    const isVisible =
      nextLogical === 'archived' || nextLogical === 'draft' || body.isVisible === false
        ? 0
        : body.isVisible === true
        ? 1
        : nextLogical === 'published' || nextLogical === 'active'
        ? 1
        : 0;
    const sortOrder =
      body.sortOrder !== undefined ? Math.max(0, Math.floor(Number(body.sortOrder))) : Number(existing.sort_order || 0);
    const imageAlt =
      body.imageAlt !== undefined ? String(body.imageAlt).trim() : String(existing.image_alt || nextName).trim();
    const nextIconName =
      body.iconName !== undefined
        ? body.iconName
          ? String(body.iconName).trim().slice(0, 48)
          : null
        : existing.icon_name
        ? String(existing.icon_name)
        : null;

    try {
      const updateStmt = hasExtendedCols
        ? db
            .prepare(
              `UPDATE categories SET
                name = ?, slug = ?, description = ?, image = ?, icon_name = ?, sort_order = ?, status = ?,
                theme_preset = ?, bg_color = ?, fg_color = ?, image_alt = ?, is_visible = ?, updated_by = ?, updated_at = ?
               WHERE id = ?`
            )
            .bind(
              nextName,
              nextSlug,
              body.description !== undefined ? String(body.description).trim() : String(existing.description || ''),
              nextImage,
              nextIconName,
              sortOrder,
              dbStatus,
              colorCheck.themePreset,
              colorCheck.bgColor,
              colorCheck.fgColor,
              imageAlt,
              isVisible,
              actor.email,
              now,
              id
            )
        : db
            .prepare(
              'UPDATE categories SET name = ?, slug = ?, description = ?, image = ?, icon_name = ?, sort_order = ?, status = ?, updated_at = ? WHERE id = ?'
            )
            .bind(
              nextName,
              nextSlug,
              body.description !== undefined ? String(body.description).trim() : String(existing.description || ''),
              nextImage,
              nextIconName,
              sortOrder,
              dbStatus,
              now,
              id
            );
      await db.batch([
        updateStmt,
        db
          .prepare(
            `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
             VALUES (?, ?, 'category_updated', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
          )
          .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, `${nextSlug}:${nextLogical}`),
      ]);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return { status: 409, body: { error: 'Duplicate category slug.', code: 'DUPLICATE_SLUG' } };
      }
      throw err;
    }

    const [updated, counts] = await Promise.all([
      db.prepare('SELECT * FROM categories WHERE id = ?').bind(id).first<Record<string, unknown>>(),
      computeCategoryProductCounts(db),
    ]);
    return { status: 200, body: { category: mapCategoryRowToAdmin(updated!, counts) } };
  }

  // PUBLISH
  const pubMatch = path.match(/^\/api\/admin\/categories\/([^/]+)\/publish$/);
  if (method === 'POST' && pubMatch) {
    const id = decodeURIComponent(pubMatch[1]);
    const row = await db.prepare('SELECT * FROM categories WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!row) return { status: 404, body: { error: 'Category not found.', code: 'NOT_FOUND' } };
    const cleanupReason = getCategoryCleanupReason({ name: String(row.name), slug: String(row.slug) });
    if (cleanupReason) {
      return {
        status: 400,
        body: { error: `Cannot publish invalid/placeholder category: ${cleanupReason}`, code: 'INVALID_PUBLIC_CATEGORY' },
      };
    }
    const stmt = hasExtendedCols
      ? db
          .prepare("UPDATE categories SET status = 'active', is_visible = 1, updated_by = ?, updated_at = ? WHERE id = ?")
          .bind(actor.email, now, id)
      : db.prepare("UPDATE categories SET status = 'active', updated_at = ? WHERE id = ?").bind(now, id);
    await db.batch([
      stmt,
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'category_published', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, String(row.slug)),
    ]);
    const [updated, counts] = await Promise.all([
      db.prepare('SELECT * FROM categories WHERE id = ?').bind(id).first<Record<string, unknown>>(),
      computeCategoryProductCounts(db),
    ]);
    return { status: 200, body: { category: mapCategoryRowToAdmin(updated!, counts) } };
  }

  // UNPUBLISH (TO DRAFT)
  const unpubMatch = path.match(/^\/api\/admin\/categories\/([^/]+)\/unpublish$/);
  if (method === 'POST' && unpubMatch) {
    const id = decodeURIComponent(unpubMatch[1]);
    const row = await db.prepare('SELECT id, slug FROM categories WHERE id = ?').bind(id).first<{ id: string; slug: string }>();
    if (!row) return { status: 404, body: { error: 'Category not found.', code: 'NOT_FOUND' } };
    const stmt = hasExtendedCols
      ? db
          .prepare("UPDATE categories SET status = 'active', is_visible = 0, updated_by = ?, updated_at = ? WHERE id = ?")
          .bind(actor.email, now, id)
      : db.prepare("UPDATE categories SET status = 'archived', updated_at = ? WHERE id = ?").bind(now, id);
    await db.batch([
      stmt,
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'category_unpublished', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, row.slug),
    ]);
    return { status: 200, body: { ok: true, id, status: 'draft' } };
  }

  // ARCHIVE
  const archMatch = path.match(/^\/api\/admin\/categories\/([^/]+)\/archive$/);
  if (method === 'POST' && archMatch) {
    const id = decodeURIComponent(archMatch[1]);
    const row = await db.prepare('SELECT id, slug FROM categories WHERE id = ?').bind(id).first<{ id: string; slug: string }>();
    if (!row) return { status: 404, body: { error: 'Category not found.', code: 'NOT_FOUND' } };
    const stmt = hasExtendedCols
      ? db
          .prepare("UPDATE categories SET status = 'archived', is_visible = 0, updated_by = ?, updated_at = ? WHERE id = ?")
          .bind(actor.email, now, id)
      : db.prepare("UPDATE categories SET status = 'archived', updated_at = ? WHERE id = ?").bind(now, id);
    await db.batch([
      stmt,
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'category_archived', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, row.slug),
    ]);
    return { status: 200, body: { ok: true, id, status: 'archived' } };
  }

  // DELETE (RESTRICTED — NEVER SILENTLY ORPHAN PRODUCTS)
  const delMatch = path.match(/^\/api\/admin\/categories\/([^/]+)$/);
  if (method === 'DELETE' && delMatch) {
    const id = decodeURIComponent(delMatch[1]);
    const row = await db.prepare('SELECT id, name, slug FROM categories WHERE id = ?').bind(id).first<{ id: string; name: string; slug: string }>();
    if (!row) return { status: 404, body: { error: 'Category not found.', code: 'NOT_FOUND' } };

    const refRow = await db
      .prepare(
        'SELECT COUNT(*) AS cnt FROM catalog_products WHERE category_id = ? OR LOWER(category_name) = LOWER(?)'
      )
      .bind(id, row.name)
      .first<{ cnt: number }>();
    const refCount = Number(refRow?.cnt || 0);
    if (refCount > 0) {
      return {
        status: 409,
        body: {
          error: `Cannot delete "${row.name}" because ${refCount} product${refCount === 1 ? '' : 's'} reference it. Reassign those products or archive the category instead.`,
          code: 'CATEGORY_IN_USE',
          referencedProductsCount: refCount,
        },
      };
    }

    await db.batch([
      db.prepare('DELETE FROM categories WHERE id = ?').bind(id),
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'category_deleted', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, row.slug),
    ]);
    return { status: 200, body: { ok: true, id, deleted: true } };
  }

  return null;
}

// ============================================================================
// BOUNDED STAGING MEDIA ASSET STORE (PUBLIC READ + OVERALL_ADMIN UPLOAD/DELETE)
// ============================================================================

const MEDIA_PURPOSES = new Set(['banner_desktop', 'banner_mobile', 'category', 'catalog']);

function mapMediaRowToView(row: Record<string, unknown>): StagingMediaAssetView {
  const id = String(row.id || '');
  return {
    id,
    url: `/api/media/${id}`,
    mimeType: String(row.mime_type || 'image/png') as StagingMediaAssetView['mimeType'],
    byteSize: Number(row.byte_size || 0),
    sha256: String(row.sha256 || ''),
    purpose: String(row.purpose || 'banner_desktop') as StagingMediaAssetView['purpose'],
    originalFilename: String(row.original_filename || ''),
    altHint: String(row.alt_hint || ''),
    createdBy: String(row.created_by || ''),
    createdAt: String(row.created_at || ''),
  };
}

export async function handlePublicMediaAssetRequest(
  db: D1LikeDatabase,
  mediaId: string
): Promise<{ bytes: Uint8Array; mimeType: string; sha256: string } | null> {
  const cleanId = String(mediaId || '').trim();
  if (!/^med_[a-zA-Z0-9_-]{6,64}$/.test(cleanId)) return null;
  if (!(await hasStagingMediaTable(db))) return null;

  const row = await db
    .prepare('SELECT mime_type, sha256, data_base64 FROM staging_media_assets WHERE id = ?')
    .bind(cleanId)
    .first<{ mime_type: string; sha256: string; data_base64: string }>();

  if (!row || !row.data_base64) return null;
  if (!ALLOWED_IMAGE_MIME_TYPES.has(row.mime_type)) return null;

  try {
    const bytes = base64ToUint8(row.data_base64);
    return {
      bytes,
      mimeType: row.mime_type,
      sha256: row.sha256,
    };
  } catch {
    return null;
  }
}

export async function handleAdminMediaRoute(
  db: D1LikeDatabase,
  actor: CatalogStaffActor,
  method: string,
  path: string,
  request: Request
): Promise<ApiResult | null> {
  if (!path.startsWith('/api/admin/media')) return null;

  if (actor.role !== 'overall_admin') {
    return {
      status: 403,
      body: { error: 'Only overall_admin may manage staging media assets.', code: 'FORBIDDEN' },
    };
  }
  if (!(await hasStagingMediaTable(db))) {
    return {
      status: 503,
      body: {
        error: 'Staging media table is not migrated yet. Apply migrations/0004_banner_image_mode_and_media.sql first.',
        code: 'MIGRATION_REQUIRED',
      },
    };
  }

  const now = new Date().toISOString();

  // LIST UPLOADED STAGING MEDIA ASSETS
  if (method === 'GET' && path === '/api/admin/media') {
    const purposeFilter = (() => {
      try {
        const u = new URL(request.url);
        const p = u.searchParams.get('purpose');
        return p && MEDIA_PURPOSES.has(p) ? p : null;
      } catch {
        return null;
      }
    })();

    const [rowsRes, usageRow] = await Promise.all([
      purposeFilter
        ? db
            .prepare(
              `SELECT id, mime_type, byte_size, sha256, purpose, original_filename, alt_hint, created_by, created_at
               FROM staging_media_assets WHERE purpose = ? ORDER BY created_at DESC LIMIT ?`
            )
            .bind(purposeFilter, MAX_MEDIA_ASSET_COUNT)
            .all<Record<string, unknown>>()
        : db
            .prepare(
              `SELECT id, mime_type, byte_size, sha256, purpose, original_filename, alt_hint, created_by, created_at
               FROM staging_media_assets ORDER BY created_at DESC LIMIT ?`
            )
            .bind(MAX_MEDIA_ASSET_COUNT)
            .all<Record<string, unknown>>(),
      db
        .prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(byte_size), 0) AS total_bytes FROM staging_media_assets')
        .first<{ cnt: number; total_bytes: number }>(),
    ]);

    return {
      status: 200,
      body: {
        assets: (rowsRes.results || []).map(mapMediaRowToView),
        count: Number(usageRow?.cnt || 0),
        totalBytes: Number(usageRow?.total_bytes || 0),
        maxCount: MAX_MEDIA_ASSET_COUNT,
        maxTotalBytes: MAX_MEDIA_TOTAL_BYTES,
        maxFileBytes: MAX_MEDIA_RAW_BYTES,
      },
    };
  }

  // UPLOAD IMAGE ASSET (multipart/form-data or JSON base64)
  if (method === 'POST' && path === '/api/admin/media') {
    let declaredMime = '';
    let filename = '';
    let purpose = 'banner_desktop';
    let altHint = '';
    let bytes: Uint8Array | null = null;

    const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
    if (contentType.includes('multipart/form-data')) {
      let formData: FormData;
      try {
        formData = await request.formData();
      } catch {
        return { status: 400, body: { error: 'Malformed multipart form upload.', code: 'INVALID_UPLOAD' } };
      }
      const fileEntry = formData.get('file');
      if (!fileEntry || typeof (fileEntry as Blob).arrayBuffer !== 'function') {
        return { status: 400, body: { error: 'Missing image file field in upload.', code: 'MISSING_FILE' } };
      }
      const blob = fileEntry as File;
      if (blob.size <= 0) {
        return { status: 400, body: { error: 'Uploaded file is empty.', code: 'EMPTY_FILE' } };
      }
      if (blob.size > MAX_MEDIA_RAW_BYTES) {
        return {
          status: 413,
          body: {
            error: `Image exceeds the 750 KB staging upload limit (${Math.round(blob.size / 1024)} KB). Optimize or compress before uploading.`,
            code: 'FILE_TOO_LARGE',
          },
        };
      }
      declaredMime = String(blob.type || '').trim().toLowerCase();
      filename = String(blob.name || '').trim().slice(0, 120);
      purpose = String(formData.get('purpose') || 'banner_desktop').trim();
      altHint = String(formData.get('altHint') || '').trim().slice(0, 160);
      bytes = new Uint8Array(await blob.arrayBuffer());
    } else {
      let body: Record<string, unknown> | null = null;
      try {
        const parsed = await request.json();
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          body = parsed as Record<string, unknown>;
        }
      } catch {
        body = null;
      }
      if (!body) {
        return { status: 400, body: { error: 'Invalid upload request body.', code: 'INVALID_BODY' } };
      }
      filename = String(body.filename || '').trim().slice(0, 120);
      purpose = String(body.purpose || 'banner_desktop').trim();
      altHint = String(body.altHint || '').trim().slice(0, 160);

      let b64 = String(body.dataBase64 || '').trim();
      const rawDataUrl = String(body.dataUrl || '').trim();
      if (!b64 && rawDataUrl) {
        const match = rawDataUrl.match(/^data:([^;]+);base64,(.+)$/i);
        if (!match) {
          return { status: 400, body: { error: 'Invalid base64 image payload.', code: 'INVALID_UPLOAD' } };
        }
        declaredMime = match[1].trim().toLowerCase();
        b64 = match[2].trim();
      } else {
        declaredMime = String(body.mimeType || '').trim().toLowerCase();
      }
      if (!b64) {
        return { status: 400, body: { error: 'Missing image binary payload.', code: 'MISSING_FILE' } };
      }
      if (b64.length > Math.ceil(MAX_MEDIA_RAW_BYTES * 1.4) + 64) {
        return {
          status: 413,
          body: { error: 'Image exceeds the 750 KB staging upload limit.', code: 'FILE_TOO_LARGE' },
        };
      }
      try {
        bytes = base64ToUint8(b64);
      } catch {
        return { status: 400, body: { error: 'Malformed base64 image data.', code: 'INVALID_UPLOAD' } };
      }
    }

    if (!bytes || bytes.byteLength <= 0) {
      return { status: 400, body: { error: 'Uploaded image is empty.', code: 'EMPTY_FILE' } };
    }
    if (bytes.byteLength > MAX_MEDIA_RAW_BYTES) {
      return {
        status: 413,
        body: {
          error: `Image exceeds the 750 KB staging upload limit (${Math.round(bytes.byteLength / 1024)} KB).`,
          code: 'FILE_TOO_LARGE',
        },
      };
    }

    if (!ALLOWED_IMAGE_MIME_TYPES.has(declaredMime)) {
      return {
        status: 400,
        body: {
          error: 'Only PNG, JPEG, and WebP images are permitted (SVG and executable formats are blocked).',
          code: 'UNSUPPORTED_MEDIA_TYPE',
        },
      };
    }

    const sniffedMime = detectImageMimeFromMagicBytes(bytes);
    if (!sniffedMime) {
      return {
        status: 400,
        body: {
          error: 'File content does not match a valid PNG, JPEG, or WebP signature.',
          code: 'INVALID_IMAGE_MAGIC_BYTES',
        },
      };
    }
    if (sniffedMime !== declaredMime) {
      return {
        status: 400,
        body: {
          error: `Image MIME type mismatch (declared ${declaredMime}, detected ${sniffedMime}).`,
          code: 'MIME_MISMATCH',
        },
      };
    }

    if (!MEDIA_PURPOSES.has(purpose)) {
      purpose = 'banner_desktop';
    }

    const usageRow = await db
      .prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(byte_size), 0) AS total_bytes FROM staging_media_assets')
      .first<{ cnt: number; total_bytes: number }>();
    const curCount = Number(usageRow?.cnt || 0);
    const curBytes = Number(usageRow?.total_bytes || 0);
    if (curCount >= MAX_MEDIA_ASSET_COUNT || curBytes + bytes.byteLength > MAX_MEDIA_TOTAL_BYTES) {
      return {
        status: 409,
        body: {
          error: 'Staging media store quota reached (max 120 images / 45 MB). Delete unused media assets before uploading more.',
          code: 'MEDIA_QUOTA_EXCEEDED',
        },
      };
    }

    const sha256 = await computeSha256Hex(bytes);
    const dataBase64 = uint8ToBase64(bytes);
    const id = genId('med');

    await db.batch([
      db
        .prepare(
          `INSERT INTO staging_media_assets (
            id, mime_type, byte_size, sha256, purpose, original_filename, alt_hint, data_base64, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(id, sniffedMime, bytes.byteLength, sha256, purpose, filename, altHint, dataBase64, actor.email, now),
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'media_uploaded', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, `${purpose}:${sniffedMime}:${bytes.byteLength}`),
    ]);

    const saved = await db
      .prepare(
        'SELECT id, mime_type, byte_size, sha256, purpose, original_filename, alt_hint, created_by, created_at FROM staging_media_assets WHERE id = ?'
      )
      .bind(id)
      .first<Record<string, unknown>>();

    return {
      status: 201,
      body: { asset: mapMediaRowToView(saved!) },
    };
  }

  // DELETE UNREFERENCED STAGING MEDIA ASSET
  const delMatch = path.match(/^\/api\/admin\/media\/([^/]+)$/);
  if (method === 'DELETE' && delMatch) {
    const id = decodeURIComponent(delMatch[1]).trim();
    const row = await db
      .prepare('SELECT id, purpose, original_filename FROM staging_media_assets WHERE id = ?')
      .bind(id)
      .first<{ id: string; purpose: string; original_filename: string }>();
    if (!row) {
      return { status: 404, body: { error: 'Media asset not found.', code: 'NOT_FOUND' } };
    }

    const mediaPath = `/api/media/${id}`;
    const [bannerRef, catRef, prodRef] = await Promise.all([
      db
        .prepare('SELECT COUNT(*) AS cnt FROM homepage_banners WHERE image_url = ? OR mobile_image_url = ?')
        .bind(mediaPath, mediaPath)
        .first<{ cnt: number }>(),
      db
        .prepare('SELECT COUNT(*) AS cnt FROM categories WHERE image = ?')
        .bind(mediaPath)
        .first<{ cnt: number }>(),
      db
        .prepare('SELECT COUNT(*) AS cnt FROM catalog_products WHERE main_image = ? OR images_json LIKE ?')
        .bind(mediaPath, `%${mediaPath}%`)
        .first<{ cnt: number }>(),
    ]);

    const totalRefs =
      Number(bannerRef?.cnt || 0) + Number(catRef?.cnt || 0) + Number(prodRef?.cnt || 0);
    if (totalRefs > 0) {
      return {
        status: 409,
        body: {
          error: 'This uploaded image is still used by a banner, category, or product. Remove its references before deleting.',
          code: 'MEDIA_IN_USE',
        },
      };
    }

    await db.batch([
      db.prepare('DELETE FROM staging_media_assets WHERE id = ?').bind(id),
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'media_deleted', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, row.original_filename || row.purpose),
    ]);

    return { status: 200, body: { ok: true, id, deleted: true } };
  }

  return { status: 404, body: { error: 'Admin media route not found.', code: 'NOT_FOUND' } };
}

