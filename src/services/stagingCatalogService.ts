import { auth } from '../firebase/config';
import type { Category, HomepageBanner, Product } from '../types';

/**
 * Authenticated API client for the $0 Cloudflare D1 staging catalog backend.
 *
 * - Activated ONLY when VITE_STAGING_API_URL is explicitly configured.
 * - Never fakes successful writes or falls back silently to in-memory storage.
 * - Sends the real Firebase ID token as Bearer auth for overall_admin mutations.
 * - Draft creation is strictly separated from explicit publish/unpublish/archive.
 */

const CATALOG_RELEASE = import.meta.env.VITE_CATALOG_RELEASE === 'true';
const STAGING_API_BASE = CATALOG_RELEASE && typeof window !== 'undefined' ? window.location.origin : String(
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_STAGING_API_URL || ''
)
  .trim()
  .replace(/\/+$/, '');

export function isStagingCatalogApiEnabled(): boolean {
  return Boolean(STAGING_API_BASE);
}

export function getStagingCatalogApiBase(): string {
  return STAGING_API_BASE;
}

export function resolveStagingMediaUrl(url: string | undefined | null): string {
  const clean = String(url || '').trim();
  if (!clean) return '';
  if (clean.startsWith('/api/media/') && STAGING_API_BASE) {
    return `${STAGING_API_BASE}${clean}`;
  }
  return clean;
}

export function toStoredMediaPath(url: string | undefined | null): string {
  const clean = String(url || '').trim();
  if (!clean) return '';
  if (STAGING_API_BASE && clean.startsWith(`${STAGING_API_BASE}/api/media/`)) {
    return clean.slice(STAGING_API_BASE.length);
  }
  return clean;
}

export class StagingCatalogApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'StagingCatalogApiError';
    this.status = status;
    this.code = code;
  }
}

async function getBearerToken(): Promise<string> {
  const user = auth?.currentUser;
  if (!user) {
    throw new StagingCatalogApiError(
      'You must be signed in as Overall Admin to modify the staging D1 catalog.',
      401,
      'UNAUTHENTICATED'
    );
  }
  return user.getIdToken();
}

async function requestJson<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: Record<string, unknown>;
    requireAuth?: boolean;
  } = {}
): Promise<T> {
  if (!STAGING_API_BASE) {
    throw new StagingCatalogApiError(
      'Staging API URL (VITE_STAGING_API_URL) is not configured.',
      503,
      'STORAGE_NOT_CONFIGURED'
    );
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.requireAuth) {
    headers.Authorization = `Bearer ${await getBearerToken()}`;
  }

  const res = await fetch(`${STAGING_API_BASE}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new StagingCatalogApiError(
      String(payload.error || `Staging API request failed (${res.status}).`),
      res.status,
      String(payload.code || 'API_ERROR')
    );
  }
  return payload as T;
}

function mapProductToStagingPayload(
  productData: Partial<Product> & { name: string }
): Record<string, unknown> {
  const offerType =
    productData.offerMode ||
    (productData.productType === 'bundle' ? 'bundle' : 'single');

  return {
    id: productData.id,
    name: productData.name,
    slug: productData.slug,
    sku: productData.sku,
    offerType,
    productType: offerType === 'bundle' ? 'bundle' : productData.productType || 'physical',
    categoryId: productData.categoryId || null,
    categoryName: productData.categoryName || '',
    shortDescription: productData.shortDescription || '',
    description: productData.description || '',
    specifications: productData.specifications || '',
    usageInstructions: productData.usageInstructions || '',
    headline: productData.headline || null,
    problem: productData.problem || null,
    solution: productData.solution || null,
    benefits: Array.isArray(productData.benefits) ? productData.benefits : [],
    faqs: Array.isArray(productData.faqsList) ? productData.faqsList : [],
    guaranteeText: productData.guaranteeText || null,
    mainImage: toStoredMediaPath(productData.mainImage),
    images: Array.isArray(productData.images) ? productData.images.map(toStoredMediaPath) : [],
    videoUrl: productData.videoUrl || null,
    regularPrice: Math.round(Number(productData.regularPrice || 0)),
    promotionalPrice:
      productData.promotionalPrice !== undefined && productData.promotionalPrice !== null
        ? Math.round(Number(productData.promotionalPrice))
        : null,
    costPrice: Math.round(Number(productData.costPrice || 0)),
    adSpend: Math.round(Number(productData.adSpend || 0)),
    offlinePrice:
      productData.offlinePrice !== undefined && productData.offlinePrice !== null
        ? Math.round(Number(productData.offlinePrice))
        : null,
    stockQuantity: Math.max(0, Math.floor(Number(productData.stockQuantity || 0))),
    isFreeDelivery: offerType === 'bundle' ? true : Boolean(productData.isFreeDelivery),
    deliveryDiscountPercent:
      offerType === 'bundle'
        ? 100
        : Math.min(100, Math.max(0, Math.floor(Number(productData.deliveryDiscountPercent || 0)))),
    bundleComponents:
      offerType === 'bundle' && Array.isArray(productData.bundleItems)
        ? productData.bundleItems.map((item) => ({
            componentProductId: item.productId,
            quantity: Math.max(1, Math.floor(Number(item.quantity || 1))),
          }))
        : [],
    packageOffers: Array.isArray(productData.packageOffers)
      ? productData.packageOffers.map((tier, idx) => ({
          packageId: tier.id,
          title: tier.title,
          units: Math.max(1, Math.floor(Number(tier.units || 1))),
          priceNgn: Math.round(Number(tier.price || 0)),
          isFreeDelivery: offerType === 'bundle' ? true : Boolean(tier.isFreeDelivery),
          sortOrder: idx,
        }))
      : [],
    salesPageConfig: productData.salesPageConfig || {},
    isFeatured: Boolean(productData.isFeatured),
  };
}

function mapStagingRecordToProduct(row: Record<string, unknown>): Product {
  const bundleComponents = Array.isArray(row.bundleComponents)
    ? (row.bundleComponents as Array<Record<string, unknown>>).map((c) => ({
        productId: String(c.productId || ''),
        productName: String(c.name || ''),
        productImage: String(c.image || ''),
        regularPrice: 0,
        quantity: Number(c.quantity || 1),
      }))
    : undefined;

  const packageOffers = Array.isArray(row.packageOffers)
    ? (row.packageOffers as Array<Record<string, unknown>>).map((t) => ({
        id: String(t.packageId || ''),
        title: String(t.title || ''),
        units: Number(t.units || 1),
        price: Number(t.priceNgn || 0),
        isFreeDelivery: Boolean(t.isFreeDelivery),
      }))
    : [];

  const effectiveStock =
    typeof row.effectiveAvailableStock === 'number'
      ? row.effectiveAvailableStock
      : Number(row.stockQuantity || 0);

  return {
    id: String(row.id || ''),
    name: String(row.name || ''),
    slug: String(row.slug || ''),
    sku: String(row.sku || ''),
    categoryId: String(row.categoryId || ''),
    categoryName: String(row.categoryName || ''),
    regularPrice: Number(row.regularPrice || 0),
    promotionalPrice:
      typeof row.promotionalPrice === 'number' ? row.promotionalPrice : undefined,
    stockQuantity: effectiveStock,
    stockStatus: (row.stockStatus as Product['stockStatus']) || 'in_stock',
    shortDescription: String(row.shortDescription || ''),
    description: String(row.description || ''),
    specifications: String(row.specifications || ''),
    usageInstructions: String(row.usageInstructions || ''),
    tags: [],
    mainImage: resolveStagingMediaUrl(String(row.mainImage || '')),
    images: Array.isArray(row.images) ? row.images.map((u) => resolveStagingMediaUrl(String(u))) : [],
    videoUrl: row.videoUrl ? String(row.videoUrl) : undefined,
    productType: (row.productType as Product['productType']) || 'physical',
    offerMode: (row.offerType as Product['offerMode']) || 'single',
    bundleItems: bundleComponents && bundleComponents.length > 0 ? bundleComponents : undefined,
    packageOffers,
    costPrice: typeof row.costPrice === 'number' ? row.costPrice : undefined,
    adSpend: typeof row.adSpend === 'number' ? row.adSpend : undefined,
    offlinePrice: typeof row.offlinePrice === 'number' ? row.offlinePrice : undefined,
    isFreeDelivery: Boolean(row.isFreeDelivery),
    deliveryDiscountPercent: Number(row.deliveryDiscountPercent || 0),
    headline: row.headline ? String(row.headline) : undefined,
    problem: row.problem ? String(row.problem) : undefined,
    solution: row.solution ? String(row.solution) : undefined,
    benefits: Array.isArray(row.benefits) ? row.benefits.map(String) : [],
    faqsList: Array.isArray(row.faqs) ? (row.faqs as Product['faqsList']) : [],
    guaranteeText: row.guaranteeText ? String(row.guaranteeText) : undefined,
    salesPageConfig: (row.salesPageConfig as Product['salesPageConfig']) || undefined,
    status: (row.status as Product['status']) || 'draft',
    isFeatured: Boolean(row.isFeatured),
    isBestSeller: false,
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

export function mapStagingRecordToCategory(c: Record<string, unknown>): Category {
  const statusRaw = String(c.status || 'published').toLowerCase();
  const status: Category['status'] =
    statusRaw === 'archived'
      ? 'archived'
      : statusRaw === 'draft'
      ? 'draft'
      : c.isVisible === false || c.is_visible === 0
      ? 'draft'
      : 'published';
  const pubCount =
    typeof c.publishedProductCount === 'number'
      ? c.publishedProductCount
      : Number(c.product_count || 0);
  const totCount =
    typeof c.totalProductCount === 'number' ? c.totalProductCount : pubCount;

  return {
    id: String(c.id || ''),
    name: String(c.name || ''),
    slug: String(c.slug || ''),
    description: String(c.description || ''),
    image: resolveStagingMediaUrl(String(c.image || '')),
    imageAlt: String(c.imageAlt || c.image_alt || c.name || ''),
    iconName: c.iconName ? String(c.iconName) : c.icon_name ? String(c.icon_name) : undefined,
    sortOrder: Number(c.sortOrder ?? c.sort_order ?? 0),
    productCount: totCount,
    publishedProductCount: pubCount,
    totalProductCount: totCount,
    status,
    isVisible: status === 'published',
    themePreset: (c.themePreset || c.theme_preset || 'gold') as Category['themePreset'],
    bgColor: c.bgColor !== undefined ? (c.bgColor as string | null) : (c.bg_color as string | null) ?? null,
    fgColor: c.fgColor !== undefined ? (c.fgColor as string | null) : (c.fg_color as string | null) ?? null,
    cleanupReason: (c.cleanupReason as string | null) ?? null,
    updatedBy: (c.updatedBy as string | null) ?? (c.updated_by as string | null) ?? null,
    createdAt: String(c.createdAt || c.created_at || ''),
    updatedAt: String(c.updatedAt || c.updated_at || ''),
  };
}

export function mapStagingRecordToBanner(b: Record<string, unknown>): HomepageBanner {
  return {
    id: String(b.id || ''),
    renderMode: b.renderMode === 'composed' ? 'composed' : 'full_image',
    heading: String(b.heading || ''),
    subheading: String(b.subheading || ''),
    eyebrow: String(b.eyebrow || ''),
    ctaLabel: String(b.ctaLabel || 'View Details'),
    imageUrl: resolveStagingMediaUrl(String(b.imageUrl || '')),
    mobileImageUrl: b.mobileImageUrl ? resolveStagingMediaUrl(String(b.mobileImageUrl)) : '',
    imageAlt: String(b.imageAlt || ''),
    themePreset: (b.themePreset || 'gold') as HomepageBanner['themePreset'],
    bgColor: (b.bgColor as string | null) ?? null,
    fgColor: (b.fgColor as string | null) ?? null,
    accentColor: (b.accentColor as string | null) ?? null,
    btnBgColor: (b.btnBgColor as string | null) ?? null,
    btnFgColor: (b.btnFgColor as string | null) ?? null,
    targetType: (b.targetType || 'shop') as HomepageBanner['targetType'],
    targetRef: String(b.targetRef || ''),
    targetHref: b.targetHref ? String(b.targetHref) : undefined,
    status: (b.status || 'published') as HomepageBanner['status'],
    isEnabled: b.isEnabled !== undefined ? Boolean(b.isEnabled) : true,
    sortOrder: Number(b.sortOrder || 0),
    linkedProductId: (b.linkedProductId as string | null) ?? null,
    derivedPriceNgn: typeof b.derivedPriceNgn === 'number' ? b.derivedPriceNgn : null,
    derivedPriceLabel: (b.derivedPriceLabel as string | null) ?? null,
    derivedDeliveryText: b.derivedDeliveryText ? String(b.derivedDeliveryText) : undefined,
    isFreeDelivery: Boolean(b.isFreeDelivery),
    targetExists: b.targetExists !== undefined ? Boolean(b.targetExists) : undefined,
    targetPublished: b.targetPublished !== undefined ? Boolean(b.targetPublished) : undefined,
    publishedAt: (b.publishedAt as string | null) ?? null,
    publishedBy: (b.publishedBy as string | null) ?? null,
    createdBy: b.createdBy ? String(b.createdBy) : undefined,
    updatedBy: b.updatedBy ? String(b.updatedBy) : undefined,
    createdAt: b.createdAt ? String(b.createdAt) : undefined,
    updatedAt: b.updatedAt ? String(b.updatedAt) : undefined,
  };
}

export async function fetchPublicStagingHomepage(): Promise<{
  banners: HomepageBanner[];
  categories: Category[];
  bannersMigrated: boolean;
  categoriesMigrated: boolean;
  source: string;
}> {
  const data = await requestJson<{
    banners: Array<Record<string, unknown>>;
    categories: Array<Record<string, unknown>>;
    bannersMigrated: boolean;
    categoriesMigrated: boolean;
    source: string;
  }>('/api/public/homepage');
  return {
    banners: (data.banners || []).map(mapStagingRecordToBanner),
    categories: (data.categories || []).map(mapStagingRecordToCategory),
    bannersMigrated: Boolean(data.bannersMigrated),
    categoriesMigrated: Boolean(data.categoriesMigrated),
    source: String(data.source || 'd1_homepage'),
  };
}

export async function listStagingAdminCategories(): Promise<Category[]> {
  const data = await requestJson<{ categories: Array<Record<string, unknown>> }>(
    '/api/admin/categories',
    { requireAuth: true }
  );
  return (data.categories || []).map(mapStagingRecordToCategory);
}

export async function createStagingCategory(
  catData: Partial<Category> & { name: string }
): Promise<Category> {
  const data = await requestJson<{ category: Record<string, unknown> }>(
    '/api/admin/categories',
    {
      method: 'POST',
      requireAuth: true,
      body: {
        name: catData.name,
        slug: catData.slug,
        description: catData.description || '',
        image: toStoredMediaPath(catData.image),
        imageAlt: catData.imageAlt || catData.name,
        iconName: catData.iconName || null,
        themePreset: catData.themePreset || 'gold',
        bgColor: catData.bgColor ?? null,
        fgColor: catData.fgColor ?? null,
        sortOrder: catData.sortOrder ?? 0,
        status: catData.status || 'draft',
        isVisible: catData.status === 'published',
      },
    }
  );
  return mapStagingRecordToCategory(data.category);
}

export async function updateStagingCategory(
  categoryId: string,
  catData: Partial<Category>
): Promise<Category> {
  const data = await requestJson<{ category: Record<string, unknown> }>(
    `/api/admin/categories/${encodeURIComponent(categoryId)}`,
    {
      method: 'PATCH',
      requireAuth: true,
      body: {
        ...(catData.name !== undefined ? { name: catData.name } : {}),
        ...(catData.slug !== undefined ? { slug: catData.slug } : {}),
        ...(catData.description !== undefined ? { description: catData.description } : {}),
        ...(catData.image !== undefined ? { image: toStoredMediaPath(catData.image) } : {}),
        ...(catData.imageAlt !== undefined ? { imageAlt: catData.imageAlt } : {}),
        ...(catData.iconName !== undefined ? { iconName: catData.iconName } : {}),
        ...(catData.themePreset !== undefined ? { themePreset: catData.themePreset } : {}),
        ...(catData.bgColor !== undefined ? { bgColor: catData.bgColor } : {}),
        ...(catData.fgColor !== undefined ? { fgColor: catData.fgColor } : {}),
        ...(catData.sortOrder !== undefined ? { sortOrder: catData.sortOrder } : {}),
        ...(catData.status !== undefined ? { status: catData.status } : {}),
        ...(catData.isVisible !== undefined ? { isVisible: catData.isVisible } : {}),
      },
    }
  );
  return mapStagingRecordToCategory(data.category);
}

export async function publishStagingCategory(categoryId: string): Promise<Category> {
  const data = await requestJson<{ category: Record<string, unknown> }>(
    `/api/admin/categories/${encodeURIComponent(categoryId)}/publish`,
    { method: 'POST', body: {}, requireAuth: true }
  );
  return mapStagingRecordToCategory(data.category);
}

export async function unpublishStagingCategory(categoryId: string): Promise<void> {
  await requestJson(`/api/admin/categories/${encodeURIComponent(categoryId)}/unpublish`, {
    method: 'POST',
    body: {},
    requireAuth: true,
  });
}

export async function archiveStagingCategory(categoryId: string): Promise<void> {
  await requestJson(`/api/admin/categories/${encodeURIComponent(categoryId)}/archive`, {
    method: 'POST',
    body: {},
    requireAuth: true,
  });
}

export async function reorderStagingCategories(orderedIds: string[]): Promise<void> {
  await requestJson('/api/admin/categories/reorder', {
    method: 'POST',
    body: { orderedIds },
    requireAuth: true,
  });
}

export async function deleteStagingCategory(categoryId: string): Promise<void> {
  await requestJson(`/api/admin/categories/${encodeURIComponent(categoryId)}`, {
    method: 'DELETE',
    requireAuth: true,
  });
}

export async function listStagingAdminBanners(): Promise<HomepageBanner[]> {
  const data = await requestJson<{ banners: Array<Record<string, unknown>> }>(
    '/api/admin/banners',
    { requireAuth: true }
  );
  return (data.banners || []).map(mapStagingRecordToBanner);
}

export async function createStagingBannerDraft(
  banner: Partial<HomepageBanner> & { heading: string; targetType: HomepageBanner['targetType']; targetRef: string }
): Promise<HomepageBanner> {
  const data = await requestJson<{ banner: Record<string, unknown> }>(
    '/api/admin/banners',
    {
      method: 'POST',
      requireAuth: true,
      body: {
        renderMode: banner.renderMode || 'full_image',
        heading: banner.heading,
        subheading: banner.subheading || '',
        eyebrow: banner.eyebrow || '',
        ctaLabel: banner.ctaLabel || 'View Details',
        imageUrl: toStoredMediaPath(banner.imageUrl),
        mobileImageUrl: toStoredMediaPath(banner.mobileImageUrl),
        imageAlt: banner.imageAlt || '',
        themePreset: banner.themePreset || 'gold',
        bgColor: banner.bgColor ?? null,
        fgColor: banner.fgColor ?? null,
        accentColor: banner.accentColor ?? null,
        btnBgColor: banner.btnBgColor ?? null,
        btnFgColor: banner.btnFgColor ?? null,
        targetType: banner.targetType,
        targetRef: banner.targetRef,
        isEnabled: banner.isEnabled !== false,
        sortOrder: banner.sortOrder ?? 0,
        status: 'draft',
      },
    }
  );
  return mapStagingRecordToBanner(data.banner);
}

export async function updateStagingBanner(
  bannerId: string,
  banner: Partial<HomepageBanner>
): Promise<HomepageBanner> {
  const payload: Record<string, unknown> = { ...banner };
  if (banner.imageUrl !== undefined) {
    payload.imageUrl = toStoredMediaPath(banner.imageUrl);
  }
  if (banner.mobileImageUrl !== undefined) {
    payload.mobileImageUrl = toStoredMediaPath(banner.mobileImageUrl);
  }
  delete payload.id;
  delete payload.status;
  delete payload.derivedPriceNgn;
  delete payload.derivedPriceLabel;
  delete payload.derivedDeliveryText;
  const data = await requestJson<{ banner: Record<string, unknown> }>(
    `/api/admin/banners/${encodeURIComponent(bannerId)}`,
    { method: 'PATCH', body: payload, requireAuth: true }
  );
  return mapStagingRecordToBanner(data.banner);
}

export type StagingMediaPurpose = 'banner_desktop' | 'banner_mobile' | 'category' | 'catalog';

export interface StagingMediaAsset {
  id: string;
  url: string;
  resolvedUrl: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  byteSize: number;
  sha256: string;
  purpose: StagingMediaPurpose;
  originalFilename: string;
  altHint: string;
  createdBy: string;
  createdAt: string;
}

export const MAX_STAGING_MEDIA_BYTES = 750 * 1024;

function mapMediaAsset(row: Record<string, unknown>): StagingMediaAsset {
  const rawUrl = String(row.url || `/api/media/${String(row.id || '')}`);
  return {
    id: String(row.id || ''),
    url: rawUrl,
    resolvedUrl: resolveStagingMediaUrl(rawUrl),
    mimeType: String(row.mimeType || 'image/png') as StagingMediaAsset['mimeType'],
    byteSize: Number(row.byteSize || 0),
    sha256: String(row.sha256 || ''),
    purpose: String(row.purpose || 'banner_desktop') as StagingMediaPurpose,
    originalFilename: String(row.originalFilename || ''),
    altHint: String(row.altHint || ''),
    createdBy: String(row.createdBy || ''),
    createdAt: String(row.createdAt || ''),
  };
}

export async function listStagingMediaAssets(purpose?: StagingMediaPurpose): Promise<{
  assets: StagingMediaAsset[];
  count: number;
  totalBytes: number;
  maxCount: number;
  maxTotalBytes: number;
}> {
  const qs = purpose ? `?purpose=${encodeURIComponent(purpose)}` : '';
  const data = await requestJson<{
    assets: Array<Record<string, unknown>>;
    count: number;
    totalBytes: number;
    maxCount: number;
    maxTotalBytes: number;
  }>(`/api/admin/media${qs}`, { requireAuth: true });
  return {
    assets: (data.assets || []).map(mapMediaAsset),
    count: Number(data.count || 0),
    totalBytes: Number(data.totalBytes || 0),
    maxCount: Number(data.maxCount || 120),
    maxTotalBytes: Number(data.maxTotalBytes || 45 * 1024 * 1024),
  };
}

export async function uploadStagingMediaAsset(
  file: File,
  purpose: StagingMediaPurpose,
  altHint = ''
): Promise<StagingMediaAsset> {
  if (!STAGING_API_BASE) {
    throw new StagingCatalogApiError(
      'Staging API URL (VITE_STAGING_API_URL) is not configured.',
      503,
      'STORAGE_NOT_CONFIGURED'
    );
  }
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new StagingCatalogApiError(
      'Only PNG, JPEG, and WebP images are allowed.',
      400,
      'UNSUPPORTED_MEDIA_TYPE'
    );
  }
  if (file.size <= 0 || file.size > MAX_STAGING_MEDIA_BYTES) {
    throw new StagingCatalogApiError(
      `Image must be between 1 byte and 750 KB (selected ${Math.round(file.size / 1024)} KB).`,
      413,
      'FILE_TOO_LARGE'
    );
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('purpose', purpose);
  formData.append('altHint', altHint);

  const token = await getBearerToken();
  const res = await fetch(`${STAGING_API_BASE}/api/admin/media`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
    body: formData,
  });

  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || !payload.asset) {
    throw new StagingCatalogApiError(
      String(payload.error || `Upload failed (${res.status}).`),
      res.status,
      String(payload.code || 'UPLOAD_ERROR')
    );
  }
  return mapMediaAsset(payload.asset as Record<string, unknown>);
}

export async function deleteStagingMediaAsset(mediaId: string): Promise<void> {
  await requestJson(`/api/admin/media/${encodeURIComponent(mediaId)}`, {
    method: 'DELETE',
    requireAuth: true,
  });
}

export async function publishStagingBanner(bannerId: string): Promise<HomepageBanner> {
  const data = await requestJson<{ banner: Record<string, unknown> }>(
    `/api/admin/banners/${encodeURIComponent(bannerId)}/publish`,
    { method: 'POST', body: {}, requireAuth: true }
  );
  return mapStagingRecordToBanner(data.banner);
}

export async function unpublishStagingBanner(bannerId: string): Promise<void> {
  await requestJson(`/api/admin/banners/${encodeURIComponent(bannerId)}/unpublish`, {
    method: 'POST',
    body: {},
    requireAuth: true,
  });
}

export async function archiveStagingBanner(bannerId: string): Promise<void> {
  await requestJson(`/api/admin/banners/${encodeURIComponent(bannerId)}/archive`, {
    method: 'POST',
    body: {},
    requireAuth: true,
  });
}

export async function reorderStagingBanners(orderedIds: string[]): Promise<void> {
  await requestJson('/api/admin/banners/reorder', {
    method: 'POST',
    body: { orderedIds },
    requireAuth: true,
  });
}

export async function deleteStagingDraftBanner(bannerId: string): Promise<void> {
  await requestJson(`/api/admin/banners/${encodeURIComponent(bannerId)}`, {
    method: 'DELETE',
    requireAuth: true,
  });
}

export async function listStagingAdminProducts(): Promise<Product[]> {
  const data = await requestJson<{ products: Array<Record<string, unknown>> }>(
    '/api/admin/products',
    { requireAuth: true }
  );
  return (data.products || []).map(mapStagingRecordToProduct);
}

export async function createStagingProductDraft(
  productData: Partial<Product> & { name: string }
): Promise<Product> {
  const payload = mapProductToStagingPayload(productData);
  // Explicitly enforce draft-first creation on the staging D1 API.
  payload.status = 'draft';
  const data = await requestJson<{ product: Record<string, unknown> }>(
    '/api/admin/products',
    { method: 'POST', body: payload, requireAuth: true }
  );
  return mapStagingRecordToProduct(data.product);
}

export async function updateStagingProduct(
  productId: string,
  productData: Partial<Product> & { name: string }
): Promise<Product> {
  const payload = mapProductToStagingPayload(productData);
  delete payload.id;
  delete payload.status;
  const data = await requestJson<{ product: Record<string, unknown> }>(
    `/api/admin/products/${encodeURIComponent(productId)}`,
    { method: 'PATCH', body: payload, requireAuth: true }
  );
  return mapStagingRecordToProduct(data.product);
}

export async function publishStagingProduct(productId: string): Promise<Product> {
  const data = await requestJson<{ product: Record<string, unknown> }>(
    `/api/admin/products/${encodeURIComponent(productId)}/publish`,
    { method: 'POST', body: {}, requireAuth: true }
  );
  return mapStagingRecordToProduct(data.product);
}

export async function unpublishStagingProduct(productId: string): Promise<Product> {
  const data = await requestJson<{ product: Record<string, unknown> }>(
    `/api/admin/products/${encodeURIComponent(productId)}/unpublish`,
    { method: 'POST', body: {}, requireAuth: true }
  );
  return mapStagingRecordToProduct(data.product);
}

export async function archiveStagingProduct(productId: string): Promise<Product> {
  const data = await requestJson<{ product: Record<string, unknown> }>(
    `/api/admin/products/${encodeURIComponent(productId)}/archive`,
    { method: 'POST', body: {}, requireAuth: true }
  );
  return mapStagingRecordToProduct(data.product);
}

export async function deleteStagingDraftProduct(productId: string): Promise<void> {
  await requestJson<{ ok: boolean }>(
    `/api/admin/products/${encodeURIComponent(productId)}`,
    { method: 'DELETE', requireAuth: true }
  );
}

export async function seedStagingLearningKitDraft(): Promise<{
  bundle: Product;
  components: Product[];
}> {
  const data = await requestJson<{
    ok: boolean;
    bundle: Record<string, unknown>;
    components: Array<Record<string, unknown>>;
  }>('/api/admin/catalog/seed-learning-kit-draft', {
    method: 'POST',
    body: {},
    requireAuth: true,
  });
  return {
    bundle: mapStagingRecordToProduct(data.bundle),
    components: (data.components || []).map(mapStagingRecordToProduct),
  };
}

export async function fetchPublishedReleaseCatalog(): Promise<Product[]> {
  const data = await requestJson<{products: Array<Record<string, unknown>>;source:string}>('/api/catalog/public');
  if (data.source !== 'd1_catalog') throw new Error('The live catalogue is unavailable. Please try again later.');
  return (data.products || []).map(mapStagingRecordToProduct).filter(p => p.status === 'published');
}
