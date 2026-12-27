import type { D1LikeDatabase, D1LikePreparedStatement } from './d1-sqlite-adapter';

/**
 * Cloudflare D1 Authenticated Catalog, Category, Product & Bundle CRUD Module
 *
 * - Strictly additive over the existing 8 tables (requires migration 0002_catalog_and_bundles.sql).
 * - All admin mutations require verified overall_admin role (checked by caller).
 * - Draft-first creation; explicit publish action required (never silent auto-publish).
 * - Public reads return ONLY published/active records and strip all private costs,
 *   margins, internal author emails, and unverified/seeded reviews.
 * - Linked bundle components reference real non-bundle SKU rows (zero double-counting,
 *   zero self-reference, zero circular bundles).
 */

export interface CatalogStaffActor {
  uid: string;
  email: string;
  role: 'overall_admin' | 'store_keeper' | 'order_dispatcher';
  displayName: string;
}

export interface BundleComponentInput {
  componentProductId: string;
  quantity: number;
}

export interface PackageTierInput {
  packageId: string;
  title: string;
  units: number;
  priceNgn: number;
  isFreeDelivery?: boolean;
  sortOrder?: number;
}

export interface PublicBundleComponentView {
  productId: string;
  slug: string;
  name: string;
  sku: string;
  image: string;
  quantity: number;
  availableStock: number;
}

export interface PublicPackageTierView {
  packageId: string;
  title: string;
  units: number;
  priceNgn: number;
  isFreeDelivery: boolean;
  sortOrder: number;
}

export interface PublicCatalogProductView {
  id: string;
  slug: string;
  sku: string;
  name: string;
  offerType: 'single' | 'bundle' | 'tiered';
  productType: 'physical' | 'bundle' | 'digital';
  categoryId: string | null;
  categoryName: string;
  shortDescription: string;
  description: string;
  specifications: string;
  usageInstructions: string;
  headline: string | null;
  problem: string | null;
  solution: string | null;
  benefits: string[];
  faqs: Array<{ id?: string; question: string; answer: string }>;
  guaranteeText: string | null;
  mainImage: string;
  images: string[];
  videoUrl: string | null;
  regularPrice: number;
  promotionalPrice?: number;
  stockQuantity: number;
  effectiveAvailableStock: number;
  stockUnit: 'unit' | 'pack' | 'tube';
  stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock';
  isFreeDelivery: boolean;
  deliveryDiscountPercent: number;
  reviewsList: Array<{
    id?: string;
    author: string;
    location?: string;
    rating?: number;
    comment: string;
    date?: string;
    verifiedBuyer: boolean;
  }>;
  bundleComponents: PublicBundleComponentView[];
  packageOffers: PublicPackageTierView[];
  salesPageConfig: Record<string, unknown>;
  isFeatured: boolean;
  status: 'published';
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminCatalogProductView extends Omit<PublicCatalogProductView, 'status'> {
  status: 'draft' | 'published' | 'archived';
  costPrice: number;
  adSpend: number;
  offlinePrice: number | null;
  crmSourceTag: string;
  publishedBy: string | null;
  createdBy: string;
  updatedBy: string;
}

export interface OrderCatalogLookupResult {
  id: string;
  slug: string;
  name: string;
  sku: string;
  offerType: 'single' | 'bundle' | 'tiered';
  regularPrice: number;
  promotionalPrice?: number;
  isFreeDelivery: boolean;
  stockQuantity: number;
  stockStatus: string;
  bundleComponents: Array<{
    componentProductId: string;
    componentSku: string;
    quantity: number;
    stockQuantity: number;
  }>;
  packageTiers: PublicPackageTierView[];
}

export interface ApiResult {
  status: number;
  body: Record<string, unknown>;
}

const RESERVED_SLUGS = new Set([
  'admin',
  'api',
  'shop',
  'cart',
  'checkout',
  'track-order',
  'offers',
  'product',
  'products',
  'category',
  'categories',
  'about',
  'contact',
  'privacy',
  'terms',
  'delivery-policy',
  'wishlist',
]);

const FALSE_SAVINGS_PATTERNS = [
  /\b\d+\s*%\s*off\b/i,
  /\bsave\s*(?:₦|ngn\s*)\s*[\d,]+/i,
  /\bbuy\s+\d+\s+get\s+\d+/i,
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

export function normalizeSlug(raw: unknown): string | null {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (cleaned.length < 2 || cleaned.length > 96) return null;
  if (!/^[a-z0-9-]+$/.test(cleaned)) return null;
  if (RESERVED_SLUGS.has(cleaned)) return null;
  return cleaned;
}

export function isSafeMediaUrl(url: unknown): boolean {
  const clean = String(url || '').trim();
  if (!clean) return false;
  if (clean.startsWith('/')) {
    return !clean.startsWith('//') && !clean.includes('\\');
  }
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function checkFalseSavingsCopy(
  offerType: 'single' | 'bundle' | 'tiered',
  fields: Array<unknown>,
  hasVerifiedPromoDiscount: boolean
): string | null {
  // Never allow unverified discount/savings claims on bundles or singles without verified promo discount
  if (offerType === 'single' && hasVerifiedPromoDiscount) {
    return null;
  }
  for (const field of fields) {
    const text = String(field || '');
    if (!text) continue;
    for (const pat of FALSE_SAVINGS_PATTERNS) {
      if (pat.test(text)) {
        return 'Unverified discount, "% off", "buy X get Y", or "save ₦" claims are rejected unless backed by a verified lower promotional price.';
      }
    }
  }
  return null;
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = String((err as Error)?.message || err || '').toLowerCase();
  return msg.includes('unique constraint') || msg.includes('constraint failed');
}

function isMissingTableError(err: unknown): boolean {
  const msg = String((err as Error)?.message || err || '').toLowerCase();
  return msg.includes('no such table');
}

export async function hasCatalogMigration(db: D1LikeDatabase): Promise<boolean> {
  try {
    const row = await db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'catalog_products'"
      )
      .first<{ name: string }>();
    return Boolean(row?.name);
  } catch {
    return false;
  }
}

function sanitizeVerifiedReviews(rawReviews: unknown): PublicCatalogProductView['reviewsList'] {
  if (!Array.isArray(rawReviews)) return [];
  return rawReviews.filter(
    (r) =>
      Boolean(r) &&
      typeof r === 'object' &&
      (r as Record<string, unknown>).verifiedBuyer === true &&
      typeof (r as Record<string, unknown>).author === 'string' &&
      String((r as Record<string, unknown>).author).trim().length > 0 &&
      typeof (r as Record<string, unknown>).comment === 'string' &&
      String((r as Record<string, unknown>).comment).trim().length > 0 &&
      !String((r as Record<string, unknown>).id || '').startsWith('rev-')
  ) as PublicCatalogProductView['reviewsList'];
}

function computeEffectiveStock(
  rowStock: number,
  components: PublicBundleComponentView[]
): number {
  if (components.length === 0) return Math.max(0, rowStock);
  let minSets = Infinity;
  for (const c of components) {
    if (c.quantity <= 0) return 0;
    const sets = Math.floor(Math.max(0, c.availableStock) / c.quantity);
    if (sets < minSets) minSets = sets;
  }
  return Number.isFinite(minSets) ? minSets : 0;
}

async function loadComponentsForBundles(
  db: D1LikeDatabase,
  bundleIds: string[]
): Promise<Map<string, PublicBundleComponentView[]>> {
  const map = new Map<string, PublicBundleComponentView[]>();
  if (bundleIds.length === 0) return map;
  const placeholders = bundleIds.map(() => '?').join(', ');
  const res = await db
    .prepare(
      `SELECT bc.bundle_product_id, bc.component_product_id, bc.component_sku, bc.quantity,
              p.slug, p.name, p.main_image, p.stock_quantity, p.status
       FROM bundle_components bc
       INNER JOIN catalog_products p ON p.id = bc.component_product_id
       WHERE bc.bundle_product_id IN (${placeholders})
       ORDER BY p.name ASC`
    )
    .bind(...bundleIds)
    .all<{
      bundle_product_id: string;
      component_product_id: string;
      component_sku: string;
      quantity: number;
      slug: string;
      name: string;
      main_image: string;
      stock_quantity: number;
      status: string;
    }>();
  for (const r of res.results) {
    const arr = map.get(r.bundle_product_id) || [];
    arr.push({
      productId: r.component_product_id,
      slug: r.slug,
      name: r.name,
      sku: r.component_sku,
      image: r.main_image,
      quantity: Number(r.quantity),
      availableStock: r.status === 'archived' ? 0 : Math.max(0, Number(r.stock_quantity || 0)),
    });
    map.set(r.bundle_product_id, arr);
  }
  return map;
}

async function loadTiersForProducts(
  db: D1LikeDatabase,
  productIds: string[]
): Promise<Map<string, PublicPackageTierView[]>> {
  const map = new Map<string, PublicPackageTierView[]>();
  if (productIds.length === 0) return map;
  const placeholders = productIds.map(() => '?').join(', ');
  const res = await db
    .prepare(
      `SELECT bundle_product_id, package_id, title, units, price_ngn, is_free_delivery, sort_order
       FROM bundle_package_tiers
       WHERE bundle_product_id IN (${placeholders})
       ORDER BY sort_order ASC, price_ngn DESC`
    )
    .bind(...productIds)
    .all<{
      bundle_product_id: string;
      package_id: string;
      title: string;
      units: number;
      price_ngn: number;
      is_free_delivery: number;
      sort_order: number;
    }>();
  for (const r of res.results) {
    const arr = map.get(r.bundle_product_id) || [];
    arr.push({
      packageId: r.package_id,
      title: r.title,
      units: Number(r.units),
      priceNgn: Number(r.price_ngn),
      isFreeDelivery: Boolean(r.is_free_delivery),
      sortOrder: Number(r.sort_order || 0),
    });
    map.set(r.bundle_product_id, arr);
  }
  return map;
}

function rowToPublicView(
  row: Record<string, unknown>,
  components: PublicBundleComponentView[],
  tiers: PublicPackageTierView[]
): PublicCatalogProductView {
  const stockQuantity = Math.max(0, Number(row.stock_quantity || 0));
  const effectiveAvailableStock = computeEffectiveStock(stockQuantity, components);
  const derivedStatus: 'in_stock' | 'low_stock' | 'out_of_stock' =
    effectiveAvailableStock <= 0
      ? 'out_of_stock'
      : effectiveAvailableStock <= 5
      ? 'low_stock'
      : (row.stock_status as 'in_stock' | 'low_stock' | 'out_of_stock') || 'in_stock';

  const offerType = String(row.offer_type || 'single') as 'single' | 'bundle' | 'tiered';
  const promoVal =
    row.promotional_price !== null && row.promotional_price !== undefined
      ? Number(row.promotional_price)
      : undefined;

  return {
    id: String(row.id),
    slug: String(row.slug),
    sku: String(row.sku),
    name: String(row.name),
    offerType,
    productType: String(row.product_type || 'physical') as 'physical' | 'bundle' | 'digital',
    categoryId: row.category_id ? String(row.category_id) : null,
    categoryName: String(row.category_name || ''),
    shortDescription: String(row.short_description || ''),
    description: String(row.description || ''),
    specifications: String(row.specifications || ''),
    usageInstructions: String(row.usage_instructions || ''),
    headline: row.headline ? String(row.headline) : null,
    problem: row.problem ? String(row.problem) : null,
    solution: row.solution ? String(row.solution) : null,
    benefits: parseJsonSafe<string[]>(row.benefits_json, []),
    faqs: parseJsonSafe<Array<{ id?: string; question: string; answer: string }>>(row.faqs_json, []),
    guaranteeText: row.guarantee_text ? String(row.guarantee_text) : null,
    mainImage: String(row.main_image || ''),
    images: parseJsonSafe<string[]>(row.images_json, []),
    videoUrl: row.video_url ? String(row.video_url) : null,
    regularPrice: Number(row.regular_price || 0),
    promotionalPrice: promoVal,
    stockQuantity,
    effectiveAvailableStock,
    stockUnit: String(row.stock_unit || 'unit') as 'unit' | 'pack' | 'tube',
    stockStatus: derivedStatus,
    isFreeDelivery: offerType === 'bundle' ? true : Boolean(row.is_free_delivery),
    deliveryDiscountPercent: offerType === 'bundle' ? 100 : Number(row.delivery_discount_percent || 0),
    reviewsList: sanitizeVerifiedReviews(parseJsonSafe(row.reviews_json, [])),
    bundleComponents: components,
    packageOffers: tiers,
    salesPageConfig: parseJsonSafe<Record<string, unknown>>(row.sales_page_config_json, {}),
    isFeatured: Boolean(row.is_featured),
    status: 'published',
    publishedAt: row.published_at ? String(row.published_at) : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function rowToAdminView(
  row: Record<string, unknown>,
  components: PublicBundleComponentView[],
  tiers: PublicPackageTierView[]
): AdminCatalogProductView {
  const pub = rowToPublicView(row, components, tiers);
  return {
    ...pub,
    status: String(row.status || 'draft') as 'draft' | 'published' | 'archived',
    costPrice: Number(row.cost_price || 0),
    adSpend: Number(row.ad_spend || 0),
    offlinePrice:
      row.offline_price !== null && row.offline_price !== undefined
        ? Number(row.offline_price)
        : null,
    crmSourceTag: String(row.crm_source_tag || 'storefront_catalog'),
    publishedBy: row.published_by ? String(row.published_by) : null,
    createdBy: String(row.created_by || ''),
    updatedBy: String(row.updated_by || ''),
  };
}

// ============================================================================
// PUBLIC READ-ONLY D1 CATALOG HELPERS
// ============================================================================

export async function listPublicD1Categories(db: D1LikeDatabase) {
  if (!(await hasCatalogMigration(db))) return null;
  const res = await db
    .prepare(
      "SELECT id, name, slug, description, image, icon_name, sort_order, created_at, updated_at FROM categories WHERE status = 'active' ORDER BY sort_order ASC, name ASC"
    )
    .all<Record<string, unknown>>();
  return res.results.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    slug: String(r.slug),
    description: String(r.description || ''),
    image: String(r.image || ''),
    iconName: r.icon_name ? String(r.icon_name) : undefined,
    sortOrder: Number(r.sort_order || 0),
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
  }));
}

export async function listPublicD1Catalog(
  db: D1LikeDatabase,
  filterType?: string | null
): Promise<PublicCatalogProductView[] | null> {
  if (!(await hasCatalogMigration(db))) return null;
  const cleanType = (filterType || '').trim().toLowerCase();
  const res =
    cleanType === 'single'
      ? await db
          .prepare(
            "SELECT * FROM catalog_products WHERE status = 'published' AND offer_type IN ('single', 'tiered') ORDER BY is_featured DESC, created_at DESC"
          )
          .all<Record<string, unknown>>()
      : cleanType === 'bundle'
      ? await db
          .prepare(
            "SELECT * FROM catalog_products WHERE status = 'published' AND offer_type = 'bundle' ORDER BY is_featured DESC, created_at DESC"
          )
          .all<Record<string, unknown>>()
      : await db
          .prepare(
            "SELECT * FROM catalog_products WHERE status = 'published' ORDER BY is_featured DESC, created_at DESC"
          )
          .all<Record<string, unknown>>();
  const ids = res.results.map((r) => String(r.id));
  const [compMap, tierMap] = await Promise.all([
    loadComponentsForBundles(db, ids),
    loadTiersForProducts(db, ids),
  ]);
  return res.results.map((row) =>
    rowToPublicView(row, compMap.get(String(row.id)) || [], tierMap.get(String(row.id)) || [])
  );
}

export async function getPublicD1ProductBySlug(
  db: D1LikeDatabase,
  slug: string
): Promise<PublicCatalogProductView | null> {
  if (!(await hasCatalogMigration(db))) return null;
  const clean = String(slug || '').trim().toLowerCase();
  if (!clean) return null;
  const row = await db
    .prepare("SELECT * FROM catalog_products WHERE LOWER(slug) = ? AND status = 'published'")
    .bind(clean)
    .first<Record<string, unknown>>();
  if (!row) return null;
  const id = String(row.id);
  const [compMap, tierMap] = await Promise.all([
    loadComponentsForBundles(db, [id]),
    loadTiersForProducts(db, [id]),
  ]);
  return rowToPublicView(row, compMap.get(id) || [], tierMap.get(id) || []);
}

export async function getD1CatalogProductForOrder(
  db: D1LikeDatabase,
  productId: string
): Promise<OrderCatalogLookupResult | null> {
  if (!(await hasCatalogMigration(db))) return null;
  const row = await db
    .prepare("SELECT * FROM catalog_products WHERE id = ? AND status = 'published'")
    .bind(productId)
    .first<Record<string, unknown>>();
  if (!row) return null;
  const id = String(row.id);
  const [compMap, tierMap] = await Promise.all([
    loadComponentsForBundles(db, [id]),
    loadTiersForProducts(db, [id]),
  ]);
  const comps = compMap.get(id) || [];
  return {
    id,
    slug: String(row.slug),
    name: String(row.name),
    sku: String(row.sku),
    offerType: String(row.offer_type) as 'single' | 'bundle' | 'tiered',
    regularPrice: Number(row.regular_price || 0),
    promotionalPrice:
      row.promotional_price !== null && row.promotional_price !== undefined
        ? Number(row.promotional_price)
        : undefined,
    isFreeDelivery: row.offer_type === 'bundle' ? true : Boolean(row.is_free_delivery),
    stockQuantity: Math.max(0, Number(row.stock_quantity || 0)),
    stockStatus: String(row.stock_status || 'in_stock'),
    bundleComponents: comps.map((c) => ({
      componentProductId: c.productId,
      componentSku: c.sku,
      quantity: c.quantity,
      stockQuantity: c.availableStock,
    })),
    packageTiers: tierMap.get(id) || [],
  };
}

// ============================================================================
// VALIDATION HELPERS
// ============================================================================

async function validateAndResolveComponents(
  db: D1LikeDatabase,
  selfId: string | null,
  rawComponents: unknown
): Promise<{
  error?: ApiResult;
  components: Array<{ componentProductId: string; componentSku: string; quantity: number; stockQuantity: number }>;
}> {
  if (rawComponents === undefined || rawComponents === null) {
    return { components: [] };
  }
  if (!Array.isArray(rawComponents)) {
    return {
      error: { status: 400, body: { error: 'bundleComponents must be an array.', code: 'INVALID_COMPONENTS' } },
      components: [],
    };
  }
  if (rawComponents.length > 20) {
    return {
      error: { status: 400, body: { error: 'A bundle may contain at most 20 component SKUs.', code: 'INVALID_COMPONENTS' } },
      components: [],
    };
  }

  const seen = new Set<string>();
  const resolved: Array<{
    componentProductId: string;
    componentSku: string;
    quantity: number;
    stockQuantity: number;
  }> = [];

  for (const item of rawComponents) {
    if (!item || typeof item !== 'object') {
      return {
        error: { status: 400, body: { error: 'Malformed bundle component entry.', code: 'INVALID_COMPONENTS' } },
        components: [],
      };
    }
    const rec = item as Record<string, unknown>;
    const compId = String(rec.componentProductId || rec.productId || '').trim();
    const qty = Number(rec.quantity);
    if (!compId || !Number.isInteger(qty) || qty < 1 || qty > 100) {
      return {
        error: {
          status: 400,
          body: { error: 'Each bundle component requires a valid productId and positive integer quantity (1–100).', code: 'INVALID_COMPONENT_QTY' },
        },
        components: [],
      };
    }
    if (selfId && compId === selfId) {
      return {
        error: {
          status: 400,
          body: { error: 'A bundle cannot include itself as a component.', code: 'CIRCULAR_BUNDLE' },
        },
        components: [],
      };
    }
    if (seen.has(compId)) {
      return {
        error: {
          status: 400,
          body: { error: `Duplicate bundle component productId: ${compId}`, code: 'DUPLICATE_COMPONENT' },
        },
        components: [],
      };
    }
    seen.add(compId);

    const compRow = await db
      .prepare('SELECT id, sku, offer_type, status, stock_quantity FROM catalog_products WHERE id = ?')
      .bind(compId)
      .first<{ id: string; sku: string; offer_type: string; status: string; stock_quantity: number }>();
    if (!compRow) {
      return {
        error: {
          status: 400,
          body: { error: `Linked component product does not exist: ${compId}`, code: 'MISSING_COMPONENT' },
        },
        components: [],
      };
    }
    if (compRow.offer_type === 'bundle') {
      return {
        error: {
          status: 400,
          body: { error: 'Nested bundles are disallowed to prevent double-counting and circular stock loops.', code: 'NESTED_BUNDLE_FORBIDDEN' },
        },
        components: [],
      };
    }
    if (compRow.status === 'archived') {
      return {
        error: {
          status: 400,
          body: { error: `Archived product cannot be linked into a bundle: ${compId}`, code: 'COMPONENT_ARCHIVED' },
        },
        components: [],
      };
    }
    resolved.push({
      componentProductId: compRow.id,
      componentSku: compRow.sku,
      quantity: qty,
      stockQuantity: Math.max(0, Number(compRow.stock_quantity || 0)),
    });
  }

  return { components: resolved };
}

function validatePackageTiers(rawTiers: unknown): {
  error?: ApiResult;
  tiers: Array<{
    packageId: string;
    title: string;
    units: number;
    priceNgn: number;
    isFreeDelivery: boolean;
    sortOrder: number;
  }>;
} {
  if (rawTiers === undefined || rawTiers === null) {
    return { tiers: [] };
  }
  if (!Array.isArray(rawTiers)) {
    return {
      error: { status: 400, body: { error: 'packageOffers must be an array.', code: 'INVALID_TIERS' } },
      tiers: [],
    };
  }
  const seen = new Set<string>();
  const out = [];
  for (let i = 0; i < rawTiers.length; i++) {
    const rec = rawTiers[i] as Record<string, unknown>;
    if (!rec || typeof rec !== 'object') {
      return {
        error: { status: 400, body: { error: 'Malformed package tier.', code: 'INVALID_TIERS' } },
        tiers: [],
      };
    }
    const packageId = String(rec.packageId || rec.id || '').trim();
    const title = String(rec.title || '').trim();
    const units = Number(rec.units);
    const priceNgn = Number(rec.priceNgn ?? rec.price);
    if (!packageId || !title) {
      return {
        error: { status: 400, body: { error: 'Each package tier requires packageId and title.', code: 'INVALID_TIERS' } },
        tiers: [],
      };
    }
    if (seen.has(packageId)) {
      return {
        error: { status: 400, body: { error: `Duplicate packageId in tiers: ${packageId}`, code: 'DUPLICATE_TIER' } },
        tiers: [],
      };
    }
    seen.add(packageId);
    if (!Number.isInteger(units) || units < 1 || units > 1000) {
      return {
        error: { status: 400, body: { error: 'Package tier units must be a positive integer.', code: 'INVALID_TIER_UNITS' } },
        tiers: [],
      };
    }
    if (!Number.isInteger(priceNgn) || priceNgn <= 0) {
      return {
        error: { status: 400, body: { error: 'Package tier price must be a positive integer (NGN).', code: 'INVALID_PRICE' } },
        tiers: [],
      };
    }
    out.push({
      packageId,
      title,
      units,
      priceNgn,
      isFreeDelivery: rec.isFreeDelivery === undefined ? true : Boolean(rec.isFreeDelivery),
      sortOrder: Number.isInteger(Number(rec.sortOrder)) ? Number(rec.sortOrder) : i,
    });
  }
  return { tiers: out };
}

function validateImages(mainImageRaw: unknown, imagesRaw: unknown): {
  error?: ApiResult;
  mainImage: string;
  images: string[];
} {
  const mainImage = String(mainImageRaw || '').trim();
  if (mainImage && !isSafeMediaUrl(mainImage)) {
    return {
      error: { status: 400, body: { error: 'Invalid mainImage URL scheme.', code: 'INVALID_IMAGE_URL' } },
      mainImage: '',
      images: [],
    };
  }
  const images: string[] = [];
  if (imagesRaw !== undefined && imagesRaw !== null) {
    if (!Array.isArray(imagesRaw)) {
      return {
        error: { status: 400, body: { error: 'images must be an array of URLs.', code: 'INVALID_IMAGE_URL' } },
        mainImage: '',
        images: [],
      };
    }
    for (const u of imagesRaw) {
      const clean = String(u || '').trim();
      if (!clean) continue;
      if (!isSafeMediaUrl(clean)) {
        return {
          error: { status: 400, body: { error: 'Invalid image URL scheme in gallery.', code: 'INVALID_IMAGE_URL' } },
          mainImage: '',
          images: [],
        };
      }
      if (!images.includes(clean)) images.push(clean);
    }
  }
  const finalMain = mainImage || images[0] || '';
  if (finalMain && !images.includes(finalMain)) {
    images.unshift(finalMain);
  }
  return { mainImage: finalMain, images };
}

// ============================================================================
// ADMIN CRUD HANDLERS (CALLER ALREADY VERIFIED overall_admin)
// ============================================================================

export async function handleAdminCatalogRoute(
  db: D1LikeDatabase,
  actor: CatalogStaffActor,
  method: string,
  path: string,
  body: Record<string, unknown> | null
): Promise<ApiResult | null> {
  if (
    !path.startsWith('/api/admin/categories') &&
    !path.startsWith('/api/admin/products') &&
    !path.startsWith('/api/admin/catalog')
  ) {
    return null;
  }

  // Strictly overall_admin for ALL catalog/category/bundle admin endpoints
  if (actor.role !== 'overall_admin') {
    return {
      status: 403,
      body: {
        error: 'Only overall_admin may manage catalog products, categories, and bundles.',
        code: 'FORBIDDEN',
      },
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

  const now = new Date().toISOString();

  // ---- CATEGORIES ----
  if (method === 'GET' && path === '/api/admin/categories') {
    const res = await db
      .prepare('SELECT * FROM categories ORDER BY sort_order ASC, name ASC')
      .all<Record<string, unknown>>();
    return { status: 200, body: { categories: res.results } };
  }

  if (method === 'POST' && path === '/api/admin/categories') {
    if (!body) return { status: 400, body: { error: 'Invalid JSON body.', code: 'INVALID_BODY' } };
    const name = String(body.name || '').trim();
    const slug = normalizeSlug(body.slug || name);
    if (name.length < 2) {
      return { status: 400, body: { error: 'Category name is required.', code: 'INVALID_NAME' } };
    }
    if (!slug) {
      return { status: 400, body: { error: 'Invalid or reserved category slug.', code: 'INVALID_SLUG' } };
    }
    const image = String(body.image || '').trim();
    if (image && !isSafeMediaUrl(image)) {
      return { status: 400, body: { error: 'Invalid category image URL.', code: 'INVALID_IMAGE_URL' } };
    }
    const id = body.id ? String(body.id).trim() : genId('cat');
    try {
      await db.batch([
        db
          .prepare(
            `INSERT INTO categories (id, name, slug, description, image, icon_name, sort_order, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
          )
          .bind(
            id,
            name,
            slug,
            String(body.description || '').trim(),
            image,
            body.iconName ? String(body.iconName).trim() : null,
            Math.max(0, Math.floor(Number(body.sortOrder || 0))),
            now,
            now
          ),
        db
          .prepare(
            `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
             VALUES (?, ?, 'category_created', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
          )
          .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, slug),
      ]);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return { status: 409, body: { error: 'Category slug or ID already exists.', code: 'DUPLICATE_SLUG' } };
      }
      throw err;
    }
    const saved = await db.prepare('SELECT * FROM categories WHERE id = ?').bind(id).first();
    return { status: 201, body: { category: saved } };
  }

  const catPatch = path.match(/^\/api\/admin\/categories\/([^/]+)$/);
  if (method === 'PATCH' && catPatch) {
    const id = decodeURIComponent(catPatch[1]);
    if (!body) return { status: 400, body: { error: 'Invalid JSON body.', code: 'INVALID_BODY' } };
    const existing = await db
      .prepare('SELECT * FROM categories WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();
    if (!existing) return { status: 404, body: { error: 'Category not found.', code: 'NOT_FOUND' } };
    const nextName = body.name !== undefined ? String(body.name).trim() : String(existing.name);
    const nextSlug = body.slug !== undefined ? normalizeSlug(body.slug) : String(existing.slug);
    if (nextName.length < 2) return { status: 400, body: { error: 'Invalid category name.', code: 'INVALID_NAME' } };
    if (!nextSlug) return { status: 400, body: { error: 'Invalid or reserved slug.', code: 'INVALID_SLUG' } };
    const nextStatus =
      body.status !== undefined ? String(body.status) : String(existing.status || 'active');
    if (nextStatus !== 'active' && nextStatus !== 'archived') {
      return { status: 400, body: { error: 'Invalid category status.', code: 'INVALID_STATUS' } };
    }
    const nextImage = body.image !== undefined ? String(body.image).trim() : String(existing.image || '');
    if (nextImage && !isSafeMediaUrl(nextImage)) {
      return { status: 400, body: { error: 'Invalid image URL.', code: 'INVALID_IMAGE_URL' } };
    }
    try {
      await db
        .prepare(
          'UPDATE categories SET name = ?, slug = ?, description = ?, image = ?, sort_order = ?, status = ?, updated_at = ? WHERE id = ?'
        )
        .bind(
          nextName,
          nextSlug,
          body.description !== undefined ? String(body.description).trim() : String(existing.description || ''),
          nextImage,
          body.sortOrder !== undefined ? Math.max(0, Math.floor(Number(body.sortOrder))) : Number(existing.sort_order || 0),
          nextStatus,
          now,
          id
        )
        .run();
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return { status: 409, body: { error: 'Duplicate category slug.', code: 'DUPLICATE_SLUG' } };
      }
      throw err;
    }
    const updated = await db.prepare('SELECT * FROM categories WHERE id = ?').bind(id).first();
    return { status: 200, body: { category: updated } };
  }

  // ---- PRODUCTS (LIST / GET) ----
  if (method === 'GET' && path === '/api/admin/products') {
    const res = await db
      .prepare('SELECT * FROM catalog_products ORDER BY updated_at DESC, created_at DESC')
      .all<Record<string, unknown>>();
    const ids = res.results.map((r) => String(r.id));
    const [compMap, tierMap] = await Promise.all([
      loadComponentsForBundles(db, ids),
      loadTiersForProducts(db, ids),
    ]);
    return {
      status: 200,
      body: {
        products: res.results.map((r) =>
          rowToAdminView(r, compMap.get(String(r.id)) || [], tierMap.get(String(r.id)) || [])
        ),
      },
    };
  }

  const prodGet = path.match(/^\/api\/admin\/products\/([^/]+)$/);
  if (method === 'GET' && prodGet) {
    const id = decodeURIComponent(prodGet[1]);
    const row = await db
      .prepare('SELECT * FROM catalog_products WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();
    if (!row) return { status: 404, body: { error: 'Product not found.', code: 'NOT_FOUND' } };
    const [compMap, tierMap] = await Promise.all([
      loadComponentsForBundles(db, [id]),
      loadTiersForProducts(db, [id]),
    ]);
    return {
      status: 200,
      body: { product: rowToAdminView(row, compMap.get(id) || [], tierMap.get(id) || []) },
    };
  }

  // ---- PRODUCTS (CREATE — ALWAYS DRAFT FIRST) ----
  if (method === 'POST' && path === '/api/admin/products') {
    if (!body) return { status: 400, body: { error: 'Invalid JSON body.', code: 'INVALID_BODY' } };
    if (body.status === 'published') {
      return {
        status: 400,
        body: {
          error: 'New products must be created as draft first. Use POST /api/admin/products/:id/publish to publish explicitly.',
          code: 'EXPLICIT_PUBLISH_REQUIRED',
        },
      };
    }

    const name = String(body.name || '').trim();
    if (name.length < 2) {
      return { status: 400, body: { error: 'Product name must be at least 2 characters.', code: 'INVALID_NAME' } };
    }
    const slug = normalizeSlug(body.slug || name);
    if (!slug) {
      return { status: 400, body: { error: 'Invalid or reserved product slug.', code: 'INVALID_SLUG' } };
    }
    const sku = String(body.sku || `BC-${slug.slice(0, 12).toUpperCase()}-${genId('S').slice(-4).toUpperCase()}`).trim();
    if (sku.length < 2 || sku.length > 64) {
      return { status: 400, body: { error: 'Invalid SKU.', code: 'INVALID_SKU' } };
    }

    const offerType = String(body.offerType || 'single') as 'single' | 'bundle' | 'tiered';
    if (offerType !== 'single' && offerType !== 'bundle' && offerType !== 'tiered') {
      return { status: 400, body: { error: 'offerType must be single, bundle, or tiered.', code: 'INVALID_OFFER_TYPE' } };
    }
    const productType =
      offerType === 'bundle'
        ? 'bundle'
        : String(body.productType || 'physical') === 'digital'
        ? 'digital'
        : 'physical';

    const regularPrice = Number(body.regularPrice);
    if (!Number.isInteger(regularPrice) || regularPrice <= 0) {
      return { status: 400, body: { error: 'regularPrice must be a positive integer (NGN).', code: 'INVALID_PRICE' } };
    }
    let promoPrice: number | null = null;
    if (body.promotionalPrice !== undefined && body.promotionalPrice !== null && body.promotionalPrice !== '') {
      promoPrice = Number(body.promotionalPrice);
      if (!Number.isInteger(promoPrice) || promoPrice <= 0 || promoPrice >= regularPrice) {
        return {
          status: 400,
          body: {
            error: 'promotionalPrice must be a positive integer strictly less than regularPrice.',
            code: 'INVALID_DISCOUNT',
          },
        };
      }
    }

    const costPrice = body.costPrice !== undefined ? Number(body.costPrice) : 0;
    const adSpend = body.adSpend !== undefined ? Number(body.adSpend) : 0;
    if (!Number.isInteger(costPrice) || costPrice < 0 || !Number.isInteger(adSpend) || adSpend < 0) {
      return { status: 400, body: { error: 'costPrice and adSpend must be non-negative integers.', code: 'INVALID_COST' } };
    }

    const copyErr = checkFalseSavingsCopy(
      offerType,
      [body.name, body.headline, body.shortDescription, body.description],
      promoPrice !== null
    );
    if (copyErr) {
      return { status: 400, body: { error: copyErr, code: 'UNVERIFIED_DISCOUNT_CLAIM' } };
    }

    const imgCheck = validateImages(body.mainImage, body.images);
    if (imgCheck.error) return imgCheck.error;

    const videoUrl = body.videoUrl ? String(body.videoUrl).trim() : null;
    if (videoUrl && !isSafeMediaUrl(videoUrl)) {
      return { status: 400, body: { error: 'Invalid videoUrl scheme.', code: 'INVALID_VIDEO_URL' } };
    }

    const categoryId = body.categoryId ? String(body.categoryId).trim() : null;
    let categoryName = String(body.categoryName || '').trim();
    if (categoryId) {
      const cat = await db
        .prepare('SELECT id, name FROM categories WHERE id = ?')
        .bind(categoryId)
        .first<{ id: string; name: string }>();
      if (!cat) {
        return { status: 400, body: { error: `Unknown categoryId: ${categoryId}`, code: 'INVALID_CATEGORY' } };
      }
      if (!categoryName) categoryName = cat.name;
    }

    const id = body.id ? String(body.id).trim() : genId(offerType === 'bundle' ? 'bnd' : 'prd');
    const stockUnit =
      body.stockUnit === 'pack' || body.stockUnit === 'tube' ? body.stockUnit : 'unit';

    const compCheck = await validateAndResolveComponents(
      db,
      id,
      offerType === 'bundle' ? body.bundleComponents : []
    );
    if (compCheck.error) return compCheck.error;

    const tierCheck = validatePackageTiers(body.packageOffers);
    if (tierCheck.error) return tierCheck.error;

    const rawStockQty = body.stockQuantity !== undefined ? Number(body.stockQuantity) : 0;
    if (!Number.isInteger(rawStockQty) || rawStockQty < 0) {
      return { status: 400, body: { error: 'stockQuantity must be a non-negative integer.', code: 'INVALID_STOCK' } };
    }

    // Bundle with linked components derives stock dynamically — store 0 on bundle row to prevent double-counting
    const storedStockQty = offerType === 'bundle' && compCheck.components.length > 0 ? 0 : rawStockQty;
    const effectiveStock =
      offerType === 'bundle' && compCheck.components.length > 0
        ? Math.min(...compCheck.components.map((c) => Math.floor(c.stockQuantity / c.quantity)))
        : storedStockQty;
    const stockStatus =
      effectiveStock <= 0 ? 'out_of_stock' : effectiveStock <= 5 ? 'low_stock' : 'in_stock';

    const isFreeDelivery = offerType === 'bundle' ? 1 : body.isFreeDelivery ? 1 : 0;
    const deliveryDiscountPercent = offerType === 'bundle' ? 100 : Math.min(100, Math.max(0, Math.floor(Number(body.deliveryDiscountPercent || 0))));

    const stmts: D1LikePreparedStatement[] = [
      db
        .prepare(
          `INSERT INTO catalog_products (
            id, slug, sku, name, offer_type, product_type, category_id, category_name,
            short_description, description, specifications, usage_instructions,
            headline, problem, solution, benefits_json, faqs_json, guarantee_text,
            main_image, images_json, video_url, regular_price, promotional_price,
            cost_price, ad_spend, offline_price, stock_quantity, stock_unit, stock_status,
            is_free_delivery, delivery_discount_percent, reviews_json, sales_page_config_json,
            crm_source_tag, is_featured, status, published_at, published_by,
            created_by, updated_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, 'draft', NULL, NULL, ?, ?, ?, ?)`
        )
        .bind(
          id,
          slug,
          sku,
          name,
          offerType,
          productType,
          categoryId,
          categoryName,
          String(body.shortDescription || '').trim(),
          String(body.description || '').trim(),
          String(body.specifications || '').trim(),
          String(body.usageInstructions || '').trim(),
          body.headline ? String(body.headline).trim() : null,
          body.problem ? String(body.problem).trim() : null,
          body.solution ? String(body.solution).trim() : null,
          JSON.stringify(Array.isArray(body.benefits) ? body.benefits.map(String) : []),
          JSON.stringify(Array.isArray(body.faqs) ? body.faqs : []),
          body.guaranteeText ? String(body.guaranteeText).trim() : null,
          imgCheck.mainImage,
          JSON.stringify(imgCheck.images),
          videoUrl,
          regularPrice,
          promoPrice,
          costPrice,
          adSpend,
          body.offlinePrice !== undefined && body.offlinePrice !== null ? Number(body.offlinePrice) : null,
          storedStockQty,
          stockUnit,
          stockStatus,
          isFreeDelivery,
          deliveryDiscountPercent,
          JSON.stringify(body.salesPageConfig && typeof body.salesPageConfig === 'object' ? body.salesPageConfig : {}),
          String(body.crmSourceTag || (offerType === 'bundle' ? 'storefront_bundle' : 'storefront_single')).trim(),
          body.isFeatured ? 1 : 0,
          actor.email,
          actor.email,
          now,
          now
        ),
    ];

    for (const c of compCheck.components) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO bundle_components (id, bundle_product_id, component_product_id, component_sku, quantity, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .bind(genId('bc'), id, c.componentProductId, c.componentSku, c.quantity, now)
      );
    }

    for (const t of tierCheck.tiers) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO bundle_package_tiers (id, bundle_product_id, package_id, title, units, price_ngn, is_free_delivery, sort_order, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(genId('tier'), id, t.packageId, t.title, t.units, t.priceNgn, t.isFreeDelivery ? 1 : 0, t.sortOrder, now)
      );
    }

    stmts.push(
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'product_created_draft', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, `${offerType}:${slug}`)
    );

    try {
      await db.batch(stmts);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return {
          status: 409,
          body: { error: 'Product slug, SKU, or ID already exists.', code: 'DUPLICATE_SLUG_OR_SKU' },
        };
      }
      throw err;
    }

    const row = await db.prepare('SELECT * FROM catalog_products WHERE id = ?').bind(id).first<Record<string, unknown>>();
    const [compMap, tierMap] = await Promise.all([
      loadComponentsForBundles(db, [id]),
      loadTiersForProducts(db, [id]),
    ]);
    return {
      status: 201,
      body: { product: rowToAdminView(row!, compMap.get(id) || [], tierMap.get(id) || []) },
    };
  }

  // ---- PRODUCTS (UPDATE / EDIT) ----
  const prodPatch = path.match(/^\/api\/admin\/products\/([^/]+)$/);
  if (method === 'PATCH' && prodPatch) {
    const id = decodeURIComponent(prodPatch[1]);
    if (!body) return { status: 400, body: { error: 'Invalid JSON body.', code: 'INVALID_BODY' } };
    const existing = await db
      .prepare('SELECT * FROM catalog_products WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();
    if (!existing) return { status: 404, body: { error: 'Product not found.', code: 'NOT_FOUND' } };

    if (body.status === 'published' && existing.status !== 'published') {
      return {
        status: 400,
        body: {
          error: 'Use POST /api/admin/products/:id/publish to publish a draft or archived product explicitly.',
          code: 'EXPLICIT_PUBLISH_REQUIRED',
        },
      };
    }

    const nextName = body.name !== undefined ? String(body.name).trim() : String(existing.name);
    if (nextName.length < 2) {
      return { status: 400, body: { error: 'Product name must be at least 2 characters.', code: 'INVALID_NAME' } };
    }
    const nextSlug = body.slug !== undefined ? normalizeSlug(body.slug) : String(existing.slug);
    if (!nextSlug) {
      return { status: 400, body: { error: 'Invalid or reserved slug.', code: 'INVALID_SLUG' } };
    }
    const nextSku = body.sku !== undefined ? String(body.sku).trim() : String(existing.sku);
    if (nextSku.length < 2) {
      return { status: 400, body: { error: 'Invalid SKU.', code: 'INVALID_SKU' } };
    }
    const nextOfferType = String(existing.offer_type) as 'single' | 'bundle' | 'tiered';
    const nextRegularPrice =
      body.regularPrice !== undefined ? Number(body.regularPrice) : Number(existing.regular_price);
    if (!Number.isInteger(nextRegularPrice) || nextRegularPrice <= 0) {
      return { status: 400, body: { error: 'regularPrice must be a positive integer.', code: 'INVALID_PRICE' } };
    }
    let nextPromoPrice: number | null =
      existing.promotional_price !== null && existing.promotional_price !== undefined
        ? Number(existing.promotional_price)
        : null;
    if (body.promotionalPrice !== undefined) {
      if (body.promotionalPrice === null || body.promotionalPrice === '') {
        nextPromoPrice = null;
      } else {
        const p = Number(body.promotionalPrice);
        if (!Number.isInteger(p) || p <= 0 || p >= nextRegularPrice) {
          return {
            status: 400,
            body: { error: 'promotionalPrice must be strictly less than regularPrice.', code: 'INVALID_DISCOUNT' },
          };
        }
        nextPromoPrice = p;
      }
    } else if (nextPromoPrice !== null && nextPromoPrice >= nextRegularPrice) {
      return {
        status: 400,
        body: { error: 'Existing promotionalPrice is no longer less than new regularPrice.', code: 'INVALID_DISCOUNT' },
      };
    }

    const copyErr = checkFalseSavingsCopy(
      nextOfferType,
      [
        nextName,
        body.headline !== undefined ? body.headline : existing.headline,
        body.shortDescription !== undefined ? body.shortDescription : existing.short_description,
        body.description !== undefined ? body.description : existing.description,
      ],
      nextPromoPrice !== null
    );
    if (copyErr) {
      return { status: 400, body: { error: copyErr, code: 'UNVERIFIED_DISCOUNT_CLAIM' } };
    }

    const imgCheck = validateImages(
      body.mainImage !== undefined ? body.mainImage : existing.main_image,
      body.images !== undefined ? body.images : parseJsonSafe<string[]>(existing.images_json, [])
    );
    if (imgCheck.error) return imgCheck.error;

    const nextVideo =
      body.videoUrl !== undefined
        ? body.videoUrl
          ? String(body.videoUrl).trim()
          : null
        : existing.video_url
        ? String(existing.video_url)
        : null;
    if (nextVideo && !isSafeMediaUrl(nextVideo)) {
      return { status: 400, body: { error: 'Invalid videoUrl scheme.', code: 'INVALID_VIDEO_URL' } };
    }

    const nextCost = body.costPrice !== undefined ? Number(body.costPrice) : Number(existing.cost_price || 0);
    const nextAdSpend = body.adSpend !== undefined ? Number(body.adSpend) : Number(existing.ad_spend || 0);
    if (!Number.isInteger(nextCost) || nextCost < 0 || !Number.isInteger(nextAdSpend) || nextAdSpend < 0) {
      return { status: 400, body: { error: 'costPrice and adSpend must be non-negative integers.', code: 'INVALID_COST' } };
    }

    const replacingComponents = nextOfferType === 'bundle' && body.bundleComponents !== undefined;
    const compCheck = replacingComponents
      ? await validateAndResolveComponents(db, id, body.bundleComponents)
      : { components: [] };
    if (compCheck.error) return compCheck.error;

    const replacingTiers = body.packageOffers !== undefined;
    const tierCheck = replacingTiers ? validatePackageTiers(body.packageOffers) : { tiers: [] };
    if (tierCheck.error) return tierCheck.error;

    const currentComps = replacingComponents
      ? compCheck.components
      : ((await loadComponentsForBundles(db, [id])).get(id) || []).map((c) => ({
          componentProductId: c.productId,
          componentSku: c.sku,
          quantity: c.quantity,
          stockQuantity: c.availableStock,
        }));

    const nextStockRaw =
      body.stockQuantity !== undefined ? Number(body.stockQuantity) : Number(existing.stock_quantity || 0);
    if (!Number.isInteger(nextStockRaw) || nextStockRaw < 0) {
      return { status: 400, body: { error: 'stockQuantity must be a non-negative integer.', code: 'INVALID_STOCK' } };
    }
    const storedStockQty = nextOfferType === 'bundle' && currentComps.length > 0 ? 0 : nextStockRaw;
    const effectiveStock =
      nextOfferType === 'bundle' && currentComps.length > 0
        ? Math.min(...currentComps.map((c) => Math.floor(c.stockQuantity / c.quantity)))
        : storedStockQty;
    const nextStockStatus =
      effectiveStock <= 0 ? 'out_of_stock' : effectiveStock <= 5 ? 'low_stock' : 'in_stock';

    const stmts: D1LikePreparedStatement[] = [
      db
        .prepare(
          `UPDATE catalog_products SET
            slug = ?, sku = ?, name = ?, short_description = ?, description = ?,
            specifications = ?, usage_instructions = ?, headline = ?, problem = ?, solution = ?,
            benefits_json = ?, faqs_json = ?, guarantee_text = ?,
            main_image = ?, images_json = ?, video_url = ?,
            regular_price = ?, promotional_price = ?, cost_price = ?, ad_spend = ?,
            stock_quantity = ?, stock_status = ?, is_featured = ?, updated_by = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(
          nextSlug,
          nextSku,
          nextName,
          body.shortDescription !== undefined ? String(body.shortDescription).trim() : String(existing.short_description || ''),
          body.description !== undefined ? String(body.description).trim() : String(existing.description || ''),
          body.specifications !== undefined ? String(body.specifications).trim() : String(existing.specifications || ''),
          body.usageInstructions !== undefined ? String(body.usageInstructions).trim() : String(existing.usage_instructions || ''),
          body.headline !== undefined ? (body.headline ? String(body.headline).trim() : null) : existing.headline,
          body.problem !== undefined ? (body.problem ? String(body.problem).trim() : null) : existing.problem,
          body.solution !== undefined ? (body.solution ? String(body.solution).trim() : null) : existing.solution,
          body.benefits !== undefined ? JSON.stringify(Array.isArray(body.benefits) ? body.benefits.map(String) : []) : String(existing.benefits_json || '[]'),
          body.faqs !== undefined ? JSON.stringify(Array.isArray(body.faqs) ? body.faqs : []) : String(existing.faqs_json || '[]'),
          body.guaranteeText !== undefined ? (body.guaranteeText ? String(body.guaranteeText).trim() : null) : existing.guarantee_text,
          imgCheck.mainImage,
          JSON.stringify(imgCheck.images),
          nextVideo,
          nextRegularPrice,
          nextPromoPrice,
          nextCost,
          nextAdSpend,
          storedStockQty,
          nextStockStatus,
          body.isFeatured !== undefined ? (body.isFeatured ? 1 : 0) : Number(existing.is_featured || 0),
          actor.email,
          now,
          id
        ),
    ];

    if (replacingComponents) {
      stmts.push(db.prepare('DELETE FROM bundle_components WHERE bundle_product_id = ?').bind(id));
      for (const c of compCheck.components) {
        stmts.push(
          db
            .prepare(
              `INSERT INTO bundle_components (id, bundle_product_id, component_product_id, component_sku, quantity, created_at)
               VALUES (?, ?, ?, ?, ?, ?)`
            )
            .bind(genId('bc'), id, c.componentProductId, c.componentSku, c.quantity, now)
        );
      }
    }

    if (replacingTiers) {
      stmts.push(db.prepare('DELETE FROM bundle_package_tiers WHERE bundle_product_id = ?').bind(id));
      for (const t of tierCheck.tiers) {
        stmts.push(
          db
            .prepare(
              `INSERT INTO bundle_package_tiers (id, bundle_product_id, package_id, title, units, price_ngn, is_free_delivery, sort_order, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(genId('tier'), id, t.packageId, t.title, t.units, t.priceNgn, t.isFreeDelivery ? 1 : 0, t.sortOrder, now)
        );
      }
    }

    stmts.push(
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'product_updated', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, nextSlug)
    );

    try {
      await db.batch(stmts);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return { status: 409, body: { error: 'Duplicate slug or SKU.', code: 'DUPLICATE_SLUG_OR_SKU' } };
      }
      throw err;
    }

    const updated = await db.prepare('SELECT * FROM catalog_products WHERE id = ?').bind(id).first<Record<string, unknown>>();
    const [compMap, tierMap] = await Promise.all([
      loadComponentsForBundles(db, [id]),
      loadTiersForProducts(db, [id]),
    ]);
    return {
      status: 200,
      body: { product: rowToAdminView(updated!, compMap.get(id) || [], tierMap.get(id) || []) },
    };
  }

  // ---- EXPLICIT PUBLISH ----
  const pubMatch = path.match(/^\/api\/admin\/products\/([^/]+)\/publish$/);
  if (method === 'POST' && pubMatch) {
    const id = decodeURIComponent(pubMatch[1]);
    const row = await db
      .prepare('SELECT * FROM catalog_products WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();
    if (!row) return { status: 404, body: { error: 'Product not found.', code: 'NOT_FOUND' } };

    const [compMap, tierMap] = await Promise.all([
      loadComponentsForBundles(db, [id]),
      loadTiersForProducts(db, [id]),
    ]);
    const comps = compMap.get(id) || [];
    const tiers = tierMap.get(id) || [];
    const offerType = String(row.offer_type) as 'single' | 'bundle' | 'tiered';

    if (!String(row.main_image || '').trim() || !isSafeMediaUrl(row.main_image)) {
      return {
        status: 400,
        body: { error: 'Cannot publish without a valid verified product image URL.', code: 'MISSING_IMAGE' },
      };
    }

    const rowImages = [String(row.main_image || ''), ...parseJsonSafe<string[]>(row.images_json, [])];
    if (rowImages.some((u) => u.toLowerCase().includes('/assets/concept/'))) {
      return {
        status: 400,
        body: {
          error:
            'Concept illustrations (/assets/concept/...) cannot be published live. Upload genuine owner product photos first.',
          code: 'CONCEPT_IMAGE_NOT_VERIFIED_PHOTO',
        },
      };
    }

    const effectiveStock = computeEffectiveStock(Number(row.stock_quantity || 0), comps);
    if (effectiveStock <= 0) {
      return {
        status: 400,
        body: {
          error:
            offerType === 'bundle' && comps.length > 0
              ? 'Cannot publish bundle with zero available stock across linked components.'
              : 'Cannot publish product with zero stock.',
          code: 'MISSING_STOCK',
        },
      };
    }

    if (offerType === 'tiered' && tiers.length === 0) {
      return {
        status: 400,
        body: { error: 'Tiered offer requires at least one valid package tier before publishing.', code: 'MISSING_TIERS' },
      };
    }

    const copyErr = checkFalseSavingsCopy(
      offerType,
      [row.name, row.headline, row.short_description, row.description],
      row.promotional_price !== null && row.promotional_price !== undefined
    );
    if (copyErr) {
      return { status: 400, body: { error: copyErr, code: 'UNVERIFIED_DISCOUNT_CLAIM' } };
    }

    await db.batch([
      db
        .prepare(
          "UPDATE catalog_products SET status = 'published', published_at = ?, published_by = ?, updated_by = ?, updated_at = ? WHERE id = ?"
        )
        .bind(now, actor.email, actor.email, now, id),
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'product_published', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, String(row.slug)),
    ]);

    const published = await db.prepare('SELECT * FROM catalog_products WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return {
      status: 200,
      body: { product: rowToAdminView(published!, comps, tiers) },
    };
  }

  // ---- UNPUBLISH (BACK TO DRAFT) ----
  const unpubMatch = path.match(/^\/api\/admin\/products\/([^/]+)\/unpublish$/);
  if (method === 'POST' && unpubMatch) {
    const id = decodeURIComponent(unpubMatch[1]);
    const row = await db.prepare('SELECT id, slug FROM catalog_products WHERE id = ?').bind(id).first<{ id: string; slug: string }>();
    if (!row) return { status: 404, body: { error: 'Product not found.', code: 'NOT_FOUND' } };
    await db.batch([
      db
        .prepare("UPDATE catalog_products SET status = 'draft', updated_by = ?, updated_at = ? WHERE id = ?")
        .bind(actor.email, now, id),
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'product_unpublished', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, row.slug),
    ]);
    return { status: 200, body: { ok: true, id, status: 'draft' } };
  }

  // ---- ARCHIVE ----
  const archMatch = path.match(/^\/api\/admin\/products\/([^/]+)\/archive$/);
  if (method === 'POST' && archMatch) {
    const id = decodeURIComponent(archMatch[1]);
    const row = await db.prepare('SELECT id, slug FROM catalog_products WHERE id = ?').bind(id).first<{ id: string; slug: string }>();
    if (!row) return { status: 404, body: { error: 'Product not found.', code: 'NOT_FOUND' } };
    const refBundle = await db
      .prepare('SELECT bundle_product_id FROM bundle_components WHERE component_product_id = ? LIMIT 1')
      .bind(id)
      .first();
    if (refBundle) {
      return {
        status: 409,
        body: {
          error: 'Cannot archive a product currently linked inside a bundle. Remove it from the bundle first.',
          code: 'COMPONENT_IN_USE',
        },
      };
    }
    await db.batch([
      db
        .prepare("UPDATE catalog_products SET status = 'archived', updated_by = ?, updated_at = ? WHERE id = ?")
        .bind(actor.email, now, id),
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'product_archived', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, row.slug),
    ]);
    return { status: 200, body: { ok: true, id, status: 'archived' } };
  }

  // ---- DELETE (DRAFT ONLY & UNUSED) ----
  const delMatch = path.match(/^\/api\/admin\/products\/([^/]+)$/);
  if (method === 'DELETE' && delMatch) {
    const id = decodeURIComponent(delMatch[1]);
    const row = await db.prepare('SELECT id, slug, status FROM catalog_products WHERE id = ?').bind(id).first<{ id: string; slug: string; status: string }>();
    if (!row) return { status: 404, body: { error: 'Product not found.', code: 'NOT_FOUND' } };
    if (row.status !== 'draft') {
      return {
        status: 409,
        body: { error: 'Only draft products can be deleted. Unpublish or archive live products instead.', code: 'DELETE_DRAFT_ONLY' },
      };
    }
    const refBundle = await db
      .prepare('SELECT bundle_product_id FROM bundle_components WHERE component_product_id = ? LIMIT 1')
      .bind(id)
      .first();
    if (refBundle) {
      return {
        status: 409,
        body: { error: 'Cannot delete a product linked inside a bundle.', code: 'PRODUCT_IN_USE' },
      };
    }
    await db.batch([
      db.prepare('DELETE FROM catalog_products WHERE id = ?').bind(id),
      db
        .prepare(
          `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
           VALUES (?, ?, 'product_deleted', ?, ?, ?, ?, 'boricart.com.ng', 'ok', ?)`
        )
        .bind(genId('aud'), now, actor.uid, actor.email, actor.role, id, row.slug),
    ]);
    return { status: 200, body: { ok: true, id, deleted: true } };
  }

  // ---- EXPLICIT STAGING DRAFT SEED (2-in-1 Learning Kit + 2 Draft Component SKUs) ----
  if (method === 'POST' && path === '/api/admin/catalog/seed-learning-kit-draft') {
    const result = await seedDraftLearningKitInStagingDb(db, actor.email);
    await db
      .prepare(
        `INSERT INTO audit_logs (id, at, action, actor_uid, actor_email, actor_role, target_id, source_domain, outcome, detail)
         VALUES (?, ?, 'learning_kit_draft_seeded', ?, ?, ?, 'draft-learning-kit', 'boricart.com.ng', 'ok', 'learning-kit')`
      )
      .bind(genId('aud'), now, actor.uid, actor.email, actor.role)
      .run();
    return {
      status: 200,
      body: {
        ok: true,
        ...result,
      },
    };
  }

  return { status: 404, body: { error: 'Admin catalog route not found.', code: 'NOT_FOUND' } };
}

/**
 * Idempotently creates the isolated DRAFT 2-in-1 Learning Kit bundle + its 2 draft
 * component SKUs (stock = 0, pending owner photos & hardware verification) in D1 staging.
 * Strictly status = 'draft' (hidden from all public storefront routes).
 */
export async function seedDraftLearningKitInStagingDb(
  db: D1LikeDatabase,
  actorEmail = 'boricartmarketplace@gmail.com'
): Promise<{
  bundle: AdminCatalogProductView;
  components: AdminCatalogProductView[];
}> {
  const now = new Date().toISOString();
  const catId = 'cat-kids-learning';
  const flashcardId = 'draft-lk-flashcard-reader';
  const tabletId = 'draft-lk-lcd-tablet';
  const bundleId = 'draft-learning-kit';

  const catExisting = await db
    .prepare('SELECT id FROM categories WHERE id = ?')
    .bind(catId)
    .first<{ id: string }>();
  if (!catExisting) {
    await db
      .prepare(
        `INSERT INTO categories (id, name, slug, description, image, icon_name, sort_order, status, created_at, updated_at)
         VALUES (?, 'Kids & Home Learning', 'kids-home-learning', 'Parent-guided kids learning tools (Draft category until items are published).', '', 'BookOpen', 99, 'archived', ?, ?)`
      )
      .bind(catId, now, now)
      .run();
  }

  const componentSpecs = [
    {
      id: flashcardId,
      slug: 'lk-flashcard-reader-component-draft',
      sku: 'LK-COMP-READER-DRAFT',
      name: 'Talking Flashcard Reader + Word Cards (Pending Model & Stock)',
      shortDesc:
        'Draft component SKU for the 2-in-1 Learning Kit. Exact model, flashcard count, and stock pending owner confirmation.',
      desc: 'Component 1 of 2 for the 2-in-1 Learning Kit draft. Talking flashcard reader and word cards only.',
      specs:
        'Model: Pending owner verification | Word card count: Pending owner verification | Adult supervision for charging/battery.',
      usage: 'Insert card into reader slot to listen and repeat words together.',
      image: '/assets/concept/learning-kit-flashcard-reader.jpg',
      price: 15000,
    },
    {
      id: tabletId,
      slug: 'lk-lcd-writing-tablet-component-draft',
      sku: 'LK-COMP-TABLET-DRAFT',
      name: 'LCD Writing Tablet + Stylus (Pending Screen Size & Stock)',
      shortDesc:
        'Draft component SKU for the 2-in-1 Learning Kit. Exact screen size and stock pending owner confirmation.',
      desc: 'Component 2 of 2 for the 2-in-1 Learning Kit draft. Reusable LCD writing tablet with stylus (no magic copybook included).',
      specs:
        'LCD screen size: Pending owner verification | Coin-cell battery compartment requires adult supervision.',
      usage: 'Write or doodle with stylus; press clear button to erase.',
      image: '/assets/concept/learning-kit-lcd-tablet.jpg',
      price: 10000,
    },
  ];

  for (const c of componentSpecs) {
    const exists = await db
      .prepare('SELECT id FROM catalog_products WHERE id = ?')
      .bind(c.id)
      .first<{ id: string }>();
    if (!exists) {
      await db
        .prepare(
          `INSERT INTO catalog_products (
            id, slug, sku, name, offer_type, product_type, category_id, category_name,
            short_description, description, specifications, usage_instructions,
            headline, problem, solution, benefits_json, faqs_json, guarantee_text,
            main_image, images_json, video_url, regular_price, promotional_price,
            cost_price, ad_spend, offline_price, stock_quantity, stock_unit, stock_status,
            is_free_delivery, delivery_discount_percent, reviews_json, sales_page_config_json,
            crm_source_tag, is_featured, status, published_at, published_by,
            created_by, updated_by, created_at, updated_at
          ) VALUES (
            ?, ?, ?, ?, 'single', 'physical', ?, 'Kids & Home Learning',
            ?, ?, ?, ?, NULL, NULL, NULL, '[]', '[]', NULL,
            ?, ?, NULL, ?, NULL, 0, 0, NULL, 0, 'unit', 'out_of_stock',
            0, 0, '[]', '{}', 'native_learning_kit_draft', 0, 'draft', NULL, NULL,
            ?, ?, ?, ?
          )`
        )
        .bind(
          c.id,
          c.slug,
          c.sku,
          c.name,
          catId,
          c.shortDesc,
          c.desc,
          c.specs,
          c.usage,
          c.image,
          JSON.stringify([c.image]),
          c.price,
          actorEmail,
          actorEmail,
          now,
          now
        )
        .run();
    }
  }

  const bundleExisting = await db
    .prepare('SELECT id FROM catalog_products WHERE id = ?')
    .bind(bundleId)
    .first<{ id: string }>();
  if (!bundleExisting) {
    const benefits = [
      'Talking Flashcard Reader + Word Cards included',
      'Reusable LCD Writing Tablet + Stylus included (no magic copybook)',
      '₦25,000 per kit with free nationwide delivery',
      'Payment on Delivery after support confirms address and stock availability',
    ];
    const faqs = [
      {
        id: 'lk-faq-1',
        question: 'What exact items come inside the 2-in-1 Learning Kit?',
        answer:
          'Only the Talking Flashcard Reader + Word Cards and the LCD Writing Tablet with stylus. No magic copybook is included.',
      },
      {
        id: 'lk-faq-2',
        question: 'How much is 1, 2, or 3 kits?',
        answer:
          'Strictly ₦25,000 per kit (1 = ₦25,000, 2 = ₦50,000, 3 = ₦75,000) with free nationwide delivery included.',
      },
    ];
    const images = [
      '/assets/concept/learning-kit-flashcard-reader.jpg',
      '/assets/concept/learning-kit-lcd-tablet.jpg',
    ];
    await db.batch([
      db
        .prepare(
          `INSERT INTO catalog_products (
            id, slug, sku, name, offer_type, product_type, category_id, category_name,
            short_description, description, specifications, usage_instructions,
            headline, problem, solution, benefits_json, faqs_json, guarantee_text,
            main_image, images_json, video_url, regular_price, promotional_price,
            cost_price, ad_spend, offline_price, stock_quantity, stock_unit, stock_status,
            is_free_delivery, delivery_discount_percent, reviews_json, sales_page_config_json,
            crm_source_tag, is_featured, status, published_at, published_by,
            created_by, updated_by, created_at, updated_at
          ) VALUES (
            ?, 'learning-kit', 'LK-2IN1-DRAFT', '2-in-1 Learning Kit', 'bundle', 'bundle', ?, 'Kids & Home Learning',
            'Draft 2-in-1 bundle pairing Talking Flashcard Reader + Word Cards and LCD Writing Tablet (no magic book). ₦25,000 per kit, free nationwide delivery.',
            'Make learning at home more fun. Parent-guided home practice pairing Talking Flashcard Reader + Cards (Listen) and LCD Writing Tablet (Draw). Model, stock, screen size, and card count pending owner verification.',
            'Included: Talking Flashcard Reader + Cards & LCD Writing Tablet (NO magic book). Model, stock count, LCD screen size & card count pending verification.',
            'Use under adult supervision. Keep small cards and battery compartments out of reach of children under 3.',
            'Make learning at home more fun',
            'Keeping home practice simple without clutter or passive video feeds.',
            'Two ways to make practice enjoyable: Listen (insert card, hear and repeat words) and Draw (write, doodle, erase).',
            ?, ?, 'Payment on Delivery across Nigeria. Address and availability confirmed by support before dispatch.',
            ?, ?, NULL, 25000, NULL,
            0, 0, NULL, 0, 'unit', 'out_of_stock',
            1, 100, '[]', '{}',
            'native_learning_kit_draft', 0, 'draft', NULL, NULL,
            ?, ?, ?, ?
          )`
        )
        .bind(
          bundleId,
          catId,
          JSON.stringify(benefits),
          JSON.stringify(faqs),
          images[0],
          JSON.stringify(images),
          actorEmail,
          actorEmail,
          now,
          now
        ),
      db
        .prepare(
          `INSERT OR IGNORE INTO bundle_components (id, bundle_product_id, component_product_id, component_sku, quantity, created_at)
           VALUES ('bc_lk_reader', ?, ?, 'LK-COMP-READER-DRAFT', 1, ?)`
        )
        .bind(bundleId, flashcardId, now),
      db
        .prepare(
          `INSERT OR IGNORE INTO bundle_components (id, bundle_product_id, component_product_id, component_sku, quantity, created_at)
           VALUES ('bc_lk_tablet', ?, ?, 'LK-COMP-TABLET-DRAFT', 1, ?)`
        )
        .bind(bundleId, tabletId, now),
      db
        .prepare(
          `INSERT OR IGNORE INTO bundle_package_tiers (id, bundle_product_id, package_id, title, units, price_ngn, is_free_delivery, sort_order, created_at)
           VALUES ('tier_lk_1', ?, 'lk-1-kit', '1 × 2-in-1 Learning Kit', 1, 25000, 1, 0, ?)`
        )
        .bind(bundleId, now),
      db
        .prepare(
          `INSERT OR IGNORE INTO bundle_package_tiers (id, bundle_product_id, package_id, title, units, price_ngn, is_free_delivery, sort_order, created_at)
           VALUES ('tier_lk_2', ?, 'lk-2-kits', '2 × 2-in-1 Learning Kits', 2, 50000, 1, 1, ?)`
        )
        .bind(bundleId, now),
      db
        .prepare(
          `INSERT OR IGNORE INTO bundle_package_tiers (id, bundle_product_id, package_id, title, units, price_ngn, is_free_delivery, sort_order, created_at)
           VALUES ('tier_lk_3', ?, 'lk-3-kits', '3 × 2-in-1 Learning Kits', 3, 75000, 1, 2, ?)`
        )
        .bind(bundleId, now),
    ]);
  }

  const [bRow, fRow, tRow] = await Promise.all([
    db.prepare('SELECT * FROM catalog_products WHERE id = ?').bind(bundleId).first<Record<string, unknown>>(),
    db.prepare('SELECT * FROM catalog_products WHERE id = ?').bind(flashcardId).first<Record<string, unknown>>(),
    db.prepare('SELECT * FROM catalog_products WHERE id = ?').bind(tabletId).first<Record<string, unknown>>(),
  ]);
  const [compMap, tierMap] = await Promise.all([
    loadComponentsForBundles(db, [bundleId]),
    loadTiersForProducts(db, [bundleId]),
  ]);

  return {
    bundle: rowToAdminView(bRow!, compMap.get(bundleId) || [], tierMap.get(bundleId) || []),
    components: [
      rowToAdminView(fRow!, [], []),
      rowToAdminView(tRow!, [], []),
    ],
  };
}
