import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  onSnapshot,
  orderBy,
  limit,
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage, auth, handleFirestoreError, OperationType } from './config';
import { Product, Category, Order, OrderStatus, PaymentStatus, StoreSettings, AdminUser, AdminRole, PageVisit } from '../types';
import { INITIAL_CATEGORIES, INITIAL_PRODUCTS, DEFAULT_SETTINGS, DEFAULT_STATE_DELIVERY_FEES } from '../data/initialCatalog';
import { upgradeUnmodifiedGenericProduct } from '../data/upgradedCatalogCopy';
import {
  resolveSupportPhoneDisplay,
  resolveSupportWhatsAppNumber,
} from '../constants/supportConfig';
import {
  FREE_DELIVERY_THRESHOLD,
  STANDARD_SINGLE_DELIVERY_FEE,
  type DeliveryPolicyResult,
  resolveLocationDeliveryFee,
  evaluateDeliveryPolicy,
  evaluateCartDeliveryPolicy,
  calculateDeliveryFee,
} from '../constants/deliveryPolicy';
export {
  FREE_DELIVERY_THRESHOLD,
  STANDARD_SINGLE_DELIVERY_FEE,
  type DeliveryPolicyResult,
  resolveLocationDeliveryFee,
  evaluateDeliveryPolicy,
  evaluateCartDeliveryPolicy,
  calculateDeliveryFee,
};

// Collection references
const PRODUCTS_COLLECTION = 'products';
const CATEGORIES_COLLECTION = 'categories';
const ORDERS_COLLECTION = 'orders';
const SETTINGS_COLLECTION = 'settings';
const ADMINS_COLLECTION = 'admins';
const VISITS_COLLECTION = 'visits';

// Local storage keys for non-sensitive public catalog/UI caches ONLY.
// Customer orders and staff directories are NEVER stored in browser localStorage.
const STORAGE_KEY_PRODUCTS = 'boricart_catalog_products';
const STORAGE_KEY_CATEGORIES = 'boricart_catalog_categories';
const STORAGE_KEY_SETTINGS = 'boricart_store_settings';
const STORAGE_KEY_VISITS = 'boricart_page_visits';
const STORAGE_KEY_VISITOR_ID = 'boricart_visitor_id';
const STORAGE_KEY_SEEDED = 'boricart_database_seeded';
const STORAGE_KEY_DELETED_PRODUCT_IDS = 'boricart_deleted_product_ids';
const STORAGE_KEY_DELETED_CATEGORY_IDS = 'boricart_deleted_category_ids';

const PRIVATE_PRODUCT_FIELDS = [
  'costPrice',
  'sourcingType',
  'importedCostPrice',
  'localCostPrice',
  'adSpend',
  'offlinePrice',
  'offlineSoldCount',
] as const;

export function stripPrivateProductFields(product: Product): Product {
  const copy: Record<string, any> = { ...product };
  for (const field of PRIVATE_PRODUCT_FIELDS) {
    delete copy[field];
  }
  return copy as Product;
}

export async function generateClientRequestId(prefix = 'req'): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}-${crypto.randomUUID()}`;
    }
  } catch {
    // Fallback below
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

async function authFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required. Please sign in as authorized staff.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  return fetch(url, { ...init, headers });
}

// Cache to prevent duplicate auto-seeding
let isSeedingInProgress = false;

// Helpers for persistent deletion tombstones & seeding protection
export function getDeletedProductIds(): Set<string> {
  const ids = getLocalCache<string[]>(STORAGE_KEY_DELETED_PRODUCT_IDS) || [];
  return new Set(ids);
}

export async function recordDeletedProductId(id: string, slug?: string): Promise<void> {
  const current = getLocalCache<string[]>(STORAGE_KEY_DELETED_PRODUCT_IDS) || [];
  const set = new Set(current);
  if (id) set.add(id);
  if (slug) set.add(slug);
  const arr = Array.from(set);
  setLocalCache(STORAGE_KEY_DELETED_PRODUCT_IDS, arr);

  // Sync to Firestore tombstones doc so deletions persist across browsers/sessions
  try {
    await setDoc(doc(db, SETTINGS_COLLECTION, 'tombstones'), {
      deletedProductIds: arr,
      updatedAt: new Date().toISOString(),
    }, { merge: true });
  } catch (e) {
    console.warn('Could not sync deleted tombstone to Firestore:', e);
  }
}

export function isDatabaseAlreadySeeded(): boolean {
  return localStorage.getItem(STORAGE_KEY_SEEDED) === 'true';
}

export function markDatabaseAsSeeded(): void {
  localStorage.setItem(STORAGE_KEY_SEEDED, 'true');
}

export async function checkRemoteSeededStatus(): Promise<boolean> {
  if (isDatabaseAlreadySeeded()) return true;
  try {
    const docSnap = await getDoc(doc(db, SETTINGS_COLLECTION, 'seeding_status'));
    if (docSnap.exists() && docSnap.data()?.seeded) {
      markDatabaseAsSeeded();
      return true;
    }
  } catch (e) {
    // Firestore might be in rules/offline mode
  }
  return false;
}

// Format Nigerian Naira currency
export function formatNaira(amount: number): string {
  return '₦' + Math.round(amount).toLocaleString('en-NG');
}

// Generate unique order number
export function generateOrderNumber(): string {
  const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  return `BC-${dateStr}-${randomSuffix}`;
}

// Generate slug
export function slugify(text: string): string {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w-]+/g, '')
    .replace(/--+/g, '-');
}

// Strip undefined fields recursively to prevent Firestore errors
export function stripUndefined<T>(obj: T): T {
  if (obj === null || obj === undefined || typeof obj !== 'object') {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(stripUndefined) as unknown as T;
  }
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      clean[key] = typeof value === 'object' && value !== null ? stripUndefined(value) : value;
    }
  }
  return clean as T;
}

// Normalize pasted/uploaded image URLs (supports Google Drive links, protocol-less HTTPS domains, data URLs, and relative paths)
export function normalizeMediaUrl(rawUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }

  // Convert Google Drive share URLs into direct embeddable image URLs
  const driveFileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (driveFileMatch?.[1]) {
    return `https://lh3.googleusercontent.com/d/${driveFileMatch[1]}`;
  }
  const driveOpenMatch = trimmed.match(/drive\.google\.com\/(?:open|uc)\?[^#]*\bid=([a-zA-Z0-9_-]+)/);
  if (driveOpenMatch?.[1]) {
    return `https://lh3.googleusercontent.com/d/${driveOpenMatch[1]}`;
  }

  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }

  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    return `https://${trimmed}`;
  }

  return trimmed;
}

export const PRODUCT_IMAGE_FALLBACK =
  "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='400' viewBox='0 0 400 400'%3E%3Crect width='400' height='400' fill='%23FFF8EB'/%3E%3Crect x='130' y='125' width='140' height='120' rx='18' fill='%23F5A623' fill-opacity='0.18' stroke='%23F5A623' stroke-width='4'/%3E%3Ccircle cx='172' cy='168' r='14' fill='%23F5A623'/%3E%3Cpath d='M145 225 L186 184 L216 212 L236 194 L256 225 Z' fill='%23D98200'/%3E%3Ctext x='200' y='282' text-anchor='middle' font-family='sans-serif' font-size='18' font-weight='700' fill='%23B45309'%3EBoricart Product%3C/text%3E%3C/svg%3E";

// LocalStorage helpers
function getLocalCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setLocalCache<T>(key: string, data: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (e) {
    // If localStorage is full, prune oversized secondary base64 images (> 120KB) while keeping mainImage & compact photos intact
    try {
      if (key === STORAGE_KEY_PRODUCTS && Array.isArray(data)) {
        const compact = (data as any[]).map((item) => ({
          ...item,
          images: Array.isArray(item.images)
            ? item.images.map((img: string) =>
                typeof img === 'string' && img.startsWith('data:image/') && img.length > 120000
                  ? ''
                  : img
              ).filter(Boolean)
            : item.images,
        }));
        localStorage.setItem(key, JSON.stringify(compact));
        return;
      }
    } catch {
      // ignore secondary quota errors
    }
    console.warn(`Could not cache to ${key}:`, e);
  }
}

// DEV-only short-lived session read-through cache to prevent quota exhaustion on frequent reloads/HMR.
// Strictly disabled in production builds (import.meta.env.DEV === false) and invalidated immediately on any write.
const DEV_READ_CACHE_TTL_MS = 10 * 60 * 1000;
const DEV_READ_CACHE_SESSION_KEY = 'boricart_dev_read_timestamps';

function readDevCacheTimestamps(): Record<string, number> {
  if (!import.meta.env.DEV || typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(DEV_READ_CACHE_SESSION_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function isDevReadCacheFresh(cacheKey: string): boolean {
  if (!import.meta.env.DEV || typeof window === 'undefined') return false;
  const tsMap = readDevCacheTimestamps();
  const ts = tsMap[cacheKey];
  return typeof ts === 'number' && Date.now() - ts < DEV_READ_CACHE_TTL_MS;
}

function markDevReadCacheFresh(cacheKey: string): void {
  if (!import.meta.env.DEV || typeof window === 'undefined') return;
  try {
    const tsMap = readDevCacheTimestamps();
    tsMap[cacheKey] = Date.now();
    window.sessionStorage.setItem(DEV_READ_CACHE_SESSION_KEY, JSON.stringify(tsMap));
  } catch {
    // ignore storage errors
  }
}

function invalidateDevReadCache(...cacheKeys: string[]): void {
  if (!import.meta.env.DEV || typeof window === 'undefined') return;
  try {
    if (cacheKeys.length === 0) {
      window.sessionStorage.removeItem(DEV_READ_CACHE_SESSION_KEY);
      return;
    }
    const tsMap = readDevCacheTimestamps();
    for (const k of cacheKeys) {
      delete tsMap[k];
    }
    window.sessionStorage.setItem(DEV_READ_CACHE_SESSION_KEY, JSON.stringify(tsMap));
  } catch {
    // ignore storage errors
  }
}

// =================== PRODUCTS SERVICES ===================

export async function getProducts(onlyPublished = true, forceRefresh = false): Promise<Product[]> {
  const deletedIds = getDeletedProductIds();
  const devCacheKey = onlyPublished ? 'products_pub' : 'products_all';

  if (import.meta.env.DEV && !forceRefresh && isDevReadCacheFresh(devCacheKey)) {
    const cached = getLocalCache<Product[]>(STORAGE_KEY_PRODUCTS);
    if (cached && cached.length > 0) {
      const upgraded = cached
        .map(upgradeUnmodifiedGenericProduct)
        .filter((p) => !deletedIds.has(p.id) && (!p.slug || !deletedIds.has(p.slug)));
      return onlyPublished ? upgraded.filter((p) => p.status === 'published') : upgraded;
    }
  }

  // Opportunistically sync remote tombstones
  try {
    const tombstoneDoc = await getDoc(doc(db, SETTINGS_COLLECTION, 'tombstones'));
    if (tombstoneDoc.exists() && tombstoneDoc.data()?.deletedProductIds) {
      const remoteDeleted = tombstoneDoc.data().deletedProductIds as string[];
      remoteDeleted.forEach((id) => deletedIds.add(id));
      setLocalCache(STORAGE_KEY_DELETED_PRODUCT_IDS, Array.from(deletedIds));
    }
  } catch (e) {
    // ignore network errors
  }

  try {
    let q;
    if (onlyPublished) {
      q = query(collection(db, PRODUCTS_COLLECTION), where('status', '==', 'published'));
    } else {
      q = collection(db, PRODUCTS_COLLECTION);
    }

    const snapshot = await getDocs(q);

    if (snapshot.empty) {
      const isSeeded = isDatabaseAlreadySeeded() || (await checkRemoteSeededStatus());
      if (!isSeeded && !isSeedingInProgress) {
        await seedInitialDatabase();
        const initialFiltered = (onlyPublished
          ? INITIAL_PRODUCTS.filter((p) => p.status === 'published')
          : INITIAL_PRODUCTS
        ).filter((p) => !deletedIds.has(p.id) && !deletedIds.has(p.slug));
        return initialFiltered;
      }

      // Database was already initialized; an empty snapshot means products were intentionally deleted.
      // Do NOT re-seed deleted products!
      const cached = (getLocalCache<Product[]>(STORAGE_KEY_PRODUCTS) || []).map(upgradeUnmodifiedGenericProduct);
      const cleanCached = cached.filter((p) => !deletedIds.has(p.id) && !deletedIds.has(p.slug));
      return onlyPublished ? cleanCached.filter((p) => p.status === 'published') : cleanCached;
    }

    const products: Product[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as Omit<Product, 'id'>;
      if (!deletedIds.has(docSnap.id) && (!data.slug || !deletedIds.has(data.slug))) {
        products.push(upgradeUnmodifiedGenericProduct({ id: docSnap.id, ...data }));
      }
    });

    // Merge any locally created uncommitted products from cache so new items appear immediately
    const localCached = (getLocalCache<Product[]>(STORAGE_KEY_PRODUCTS) || []).map(upgradeUnmodifiedGenericProduct);
    localCached.forEach((lp) => {
      if (
        !products.some((p) => p.id === lp.id || (lp.slug && p.slug === lp.slug)) &&
        !deletedIds.has(lp.id) &&
        (!lp.slug || !deletedIds.has(lp.slug))
      ) {
        if (!onlyPublished || lp.status === 'published') {
          products.unshift(lp);
        }
      }
    });

    // Sort with newly created products first so they appear front and center
    products.sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );

    // ALWAYS sync fresh Firestore data back into local cache so direct-to-consumer pages never display stale prices
    if (!onlyPublished) {
      setLocalCache(STORAGE_KEY_PRODUCTS, products);
    } else {
      const existingCache = (getLocalCache<Product[]>(STORAGE_KEY_PRODUCTS) || []).map(upgradeUnmodifiedGenericProduct);
      const mergedCache = [...products];
      existingCache.forEach((cachedItem) => {
        const existsInFresh = mergedCache.some(
          (p) => p.id === cachedItem.id || (cachedItem.slug && p.slug === cachedItem.slug)
        );
        if (
          !existsInFresh &&
          cachedItem.status === 'draft' &&
          !deletedIds.has(cachedItem.id) &&
          (!cachedItem.slug || !deletedIds.has(cachedItem.slug))
        ) {
          mergedCache.push(cachedItem);
        }
      });
      setLocalCache(STORAGE_KEY_PRODUCTS, mergedCache);
    }

    markDevReadCacheFresh(devCacheKey);
    return products;
  } catch (error) {
    console.warn('Network notice when loading products from Firestore, using local cache:', error);
    const cached = getLocalCache<Product[]>(STORAGE_KEY_PRODUCTS);
    const isSeeded = isDatabaseAlreadySeeded();
    const baseList = (cached !== null ? cached : (isSeeded ? [] : INITIAL_PRODUCTS)).map(
      upgradeUnmodifiedGenericProduct
    );
    const cleanList = baseList.filter((p) => !deletedIds.has(p.id) && !deletedIds.has(p.slug));
    return onlyPublished ? cleanList.filter((p) => p.status === 'published') : cleanList;
  }
}

export async function getProductById(id: string): Promise<Product | null> {
  const deletedIds = getDeletedProductIds();
  if (deletedIds.has(id)) return null;

  try {
    const docRef = doc(db, PRODUCTS_COLLECTION, id);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      const data = docSnap.data() as Omit<Product, 'id'>;
      if (deletedIds.has(docSnap.id) || (data.slug && deletedIds.has(data.slug))) {
        return null;
      }
      return upgradeUnmodifiedGenericProduct({ id: docSnap.id, ...data });
    }
    const cached = getLocalCache<Product[]>(STORAGE_KEY_PRODUCTS) || [];
    const found = cached.find((p) => p.id === id || p.slug === id);
    if (found && !deletedIds.has(found.id) && !deletedIds.has(found.slug)) {
      return upgradeUnmodifiedGenericProduct(found);
    }
    return null;
  } catch (error) {
    console.warn('Error fetching product by id, using cache:', error);
    const cached = getLocalCache<Product[]>(STORAGE_KEY_PRODUCTS) || [];
    const found = cached.find((p) => p.id === id || p.slug === id);
    return found && !deletedIds.has(found.id) && !deletedIds.has(found.slug)
      ? upgradeUnmodifiedGenericProduct(found)
      : null;
  }
}

export async function getProductBySlug(slug: string): Promise<Product | null> {
  const deletedIds = getDeletedProductIds();
  if (deletedIds.has(slug)) return null;

  try {
    const q = query(collection(db, PRODUCTS_COLLECTION), where('slug', '==', slug));
    const snapshot = await getDocs(q);
    if (!snapshot.empty) {
      const docSnap = snapshot.docs[0];
      const data = docSnap.data() as Omit<Product, 'id'>;
      if (deletedIds.has(docSnap.id) || deletedIds.has(data.slug)) {
        return null;
      }
      return upgradeUnmodifiedGenericProduct({ id: docSnap.id, ...data });
    }
    const cached = getLocalCache<Product[]>(STORAGE_KEY_PRODUCTS) || [];
    const found = cached.find((p) => p.slug === slug || p.id === slug);
    return found && !deletedIds.has(found.id) && !deletedIds.has(found.slug)
      ? upgradeUnmodifiedGenericProduct(found)
      : null;
  } catch (error) {
    console.warn('Error fetching product by slug, using cache:', error);
    const cached = getLocalCache<Product[]>(STORAGE_KEY_PRODUCTS) || [];
    const found = cached.find((p) => p.slug === slug || p.id === slug);
    return found && !deletedIds.has(found.id) && !deletedIds.has(found.slug)
      ? upgradeUnmodifiedGenericProduct(found)
      : null;
  }
}

/**
 * Real-time Firestore subscription for a single product by slug or ID.
 * Guarantees that when an admin updates a product price or offer in the backend,
 * any open Direct-to-Consumer product page reflects the new price immediately.
 */
export function subscribeToProduct(
  slugOrId: string,
  onUpdate: (product: Product | null) => void
): () => void {
  if (!slugOrId) return () => {};
  const deletedIds = getDeletedProductIds();
  if (deletedIds.has(slugOrId)) return () => {};

  const syncSingleToCache = (fresh: Product) => {
    const cached = getLocalCache<Product[]>(STORAGE_KEY_PRODUCTS) || [];
    const idx = cached.findIndex((p) => p.id === fresh.id || (fresh.slug && p.slug === fresh.slug));
    if (idx >= 0) {
      cached[idx] = fresh;
    } else {
      cached.unshift(fresh);
    }
    setLocalCache(STORAGE_KEY_PRODUCTS, cached);
  };

  const unsubscribes: Array<() => void> = [];

  try {
    // Resolve cached product id first so we only attach ONE Firestore listener instead of two redundant listeners
    const cached = getLocalCache<Product[]>(STORAGE_KEY_PRODUCTS) || [];
    const matchedCached = cached.find(
      (p) => p.id === slugOrId || (p.slug && p.slug === slugOrId)
    );

    if (matchedCached?.id) {
      const docRef = doc(db, PRODUCTS_COLLECTION, matchedCached.id);
      const unsubId = onSnapshot(
        docRef,
        (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data() as Omit<Product, 'id'>;
            if (deletedIds.has(docSnap.id) || (data.slug && deletedIds.has(data.slug))) {
              onUpdate(null);
              return;
            }
            const freshProduct: Product = upgradeUnmodifiedGenericProduct({ id: docSnap.id, ...data });
            syncSingleToCache(freshProduct);
            onUpdate(freshProduct);
          }
        },
        (err) => {
          console.warn('Live product id listener notice:', err);
        }
      );
      unsubscribes.push(unsubId);
    } else {
      const slugQuery = query(collection(db, PRODUCTS_COLLECTION), where('slug', '==', slugOrId));
      const unsubSlug = onSnapshot(
        slugQuery,
        (snapshot) => {
          if (!snapshot.empty) {
            const docSnap = snapshot.docs[0];
            const data = docSnap.data() as Omit<Product, 'id'>;
            if (deletedIds.has(docSnap.id) || (data.slug && deletedIds.has(data.slug))) {
              onUpdate(null);
              return;
            }
            const freshProduct: Product = upgradeUnmodifiedGenericProduct({ id: docSnap.id, ...data });
            syncSingleToCache(freshProduct);
            onUpdate(freshProduct);
          }
        },
        (err) => {
          console.warn('Live product slug listener notice:', err);
        }
      );
      unsubscribes.push(unsubSlug);
    }
  } catch (err) {
    console.warn('Could not attach live product listener:', err);
  }

  return () => {
    unsubscribes.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore
      }
    });
  };
}

export async function saveProduct(productData: Partial<Product> & { name: string }): Promise<Product> {
  const id = productData.id || `bc-${Date.now()}`;
  const slug = productData.slug || slugify(productData.name);
  const now = new Date().toISOString();

  // If this product was previously marked as deleted, resurrect it cleanly
  const currentDeleted = getLocalCache<string[]>(STORAGE_KEY_DELETED_PRODUCT_IDS) || [];
  if (currentDeleted.includes(id) || currentDeleted.includes(slug)) {
    const cleaned = currentDeleted.filter((d) => d !== id && d !== slug);
    setLocalCache(STORAGE_KEY_DELETED_PRODUCT_IDS, cleaned);
    try {
      await setDoc(doc(db, SETTINGS_COLLECTION, 'tombstones'), {
        deletedProductIds: cleaned,
        updatedAt: now,
      }, { merge: true });
    } catch (e) {
      // ignore
    }
  }

  const productToSave: Product = {
    id,
    name: productData.name.trim(),
    slug,
    sku: productData.sku || `BC-SKU-${Math.floor(100 + Math.random() * 900)}`,
    shortDescription: productData.shortDescription || '',
    description: productData.description || '',
    regularPrice: Number(productData.regularPrice) || 0,
    promotionalPrice: productData.promotionalPrice ? Number(productData.promotionalPrice) : undefined,
    costPrice: (() => {
      if (productData.costPrice !== undefined && productData.costPrice !== null && Number(productData.costPrice) > 0) {
        return Number(productData.costPrice);
      }
      if (productData.sourcingType === 'locally_sourced' && productData.localCostPrice) {
        return Number(productData.localCostPrice);
      }
      if (productData.importedCostPrice) {
        return Number(productData.importedCostPrice);
      }
      if (productData.localCostPrice) {
        return Number(productData.localCostPrice);
      }
      return productData.costPrice !== undefined && productData.costPrice !== null ? Number(productData.costPrice) : 0;
    })(),
    sourcingType: productData.sourcingType || undefined,
    importedCostPrice:
      productData.importedCostPrice !== undefined && productData.importedCostPrice !== null
        ? Number(productData.importedCostPrice)
        : undefined,
    localCostPrice:
      productData.localCostPrice !== undefined && productData.localCostPrice !== null
        ? Number(productData.localCostPrice)
        : undefined,
    adSpend: productData.adSpend !== undefined && productData.adSpend !== null ? Number(productData.adSpend) : 0,
    offlinePrice: productData.offlinePrice ? Number(productData.offlinePrice) : undefined,
    offlineSoldCount:
      productData.offlineSoldCount !== undefined && productData.offlineSoldCount !== null
        ? Math.max(0, Number(productData.offlineSoldCount) || 0)
        : 0,
    deliveryFeeOverride: productData.deliveryFeeOverride !== undefined && productData.deliveryFeeOverride !== null ? Number(productData.deliveryFeeOverride) : undefined,
    deliveryDiscountPercent:
      productData.isFreeDelivery
        ? 100
        : productData.deliveryDiscountPercent !== undefined && productData.deliveryDiscountPercent !== null
        ? Math.max(0, Math.min(100, Number(productData.deliveryDiscountPercent)))
        : undefined,
    isFreeDelivery: Boolean(productData.isFreeDelivery) || Number(productData.deliveryDiscountPercent) === 100,
    productType: productData.productType || 'physical',
    offerMode: productData.offerMode,
    bundleItems:
      Array.isArray(productData.bundleItems) && productData.bundleItems.length > 0
        ? productData.bundleItems
        : undefined,
    categoryId: productData.categoryId || 'cat-lifestyle',
    categoryName: productData.categoryName || 'Lifestyle',
    tags: productData.tags || [],
    mainImage:
      normalizeMediaUrl(productData.mainImage) ||
      'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=800&q=80',
    images:
      productData.images && productData.images.length > 0
        ? Array.from(new Set(productData.images.map((u) => normalizeMediaUrl(u)).filter(Boolean)))
        : [
            normalizeMediaUrl(productData.mainImage) ||
              'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=800&q=80',
          ],
    stockQuantity: Number(productData.stockQuantity) || 0,
    stockStatus: productData.stockStatus || (Number(productData.stockQuantity) > 5 ? 'in_stock' : Number(productData.stockQuantity) > 0 ? 'low_stock' : 'out_of_stock'),
    specifications: productData.specifications || '',
    usageInstructions: productData.usageInstructions || '',
    status: productData.status || 'published',
    isFeatured: productData.isFeatured !== undefined ? Boolean(productData.isFeatured) : true,
    isBestSeller: productData.isBestSeller !== undefined ? Boolean(productData.isBestSeller) : true,
    showInHeroAds: Boolean(productData.showInHeroAds),
    collectionId: productData.collectionId || undefined,
    heroAdBadge: productData.heroAdBadge || '',
    heroAdHeadline: productData.heroAdHeadline || '',
    rating: productData.rating || 5.0,
    reviewCount: productData.reviewCount || 1,
    headline: productData.headline,
    storyHeadline: productData.storyHeadline,
    storyText: productData.storyText,
    problem: productData.problem,
    solution: productData.solution,
    benefits: productData.benefits,
    videoUrl: productData.videoUrl?.trim() || undefined,
    urgencyNotice: productData.urgencyNotice,
    enableTimer: productData.enableTimer,
    timerHeadline: productData.timerHeadline,
    timerHours: productData.timerHours,
    guaranteeText: productData.guaranteeText,
    reviewsList: productData.reviewsList,
    faqsList: productData.faqsList,
    packageOffers: productData.packageOffers,
    salesPageConfig: productData.salesPageConfig,
    customSections: productData.customSections,
    productPixels: productData.productPixels,
    createdAt: productData.createdAt || now,
    updatedAt: now,
  };

  // 1. Ensure payload fits safely inside Firestore's 1MB document limit.
  // Any oversized data URL (> 85KB) is transparently hosted in Storage or compressed to <= 75KB inline JPEG so it always renders across all servers/devices.
  const migratedImages: string[] = [];
  const rawImages = productToSave.images || [];
  const dataUrlMap = new Map<string, string>();

  const migrateLegacyDataUrl = async (imgUrl: string): Promise<string> => {
    const cleanUrl = normalizeMediaUrl(imgUrl);
    if (!cleanUrl || !cleanUrl.startsWith('data:image/') || cleanUrl.length < 85000) {
      return cleanUrl;
    }
    if (dataUrlMap.has(cleanUrl)) return dataUrlMap.get(cleanUrl)!;
    try {
      const compact = await compressImageSourceToCompactDataUrl(cleanUrl, 74000);
      dataUrlMap.set(cleanUrl, compact);
      return compact;
    } catch {
      return cleanUrl;
    }
  };

  if (productToSave.mainImage?.startsWith('data:image/') && productToSave.mainImage.length >= 85000) {
    productToSave.mainImage = await migrateLegacyDataUrl(productToSave.mainImage);
  }
  for (const img of rawImages) {
    const normalized = await migrateLegacyDataUrl(img);
    if (normalized) migratedImages.push(normalized);
  }
  productToSave.images = Array.from(new Set([productToSave.mainImage, ...migratedImages].filter(Boolean)));

  if (Array.isArray(productToSave.customSections)) {
    for (const sec of productToSave.customSections) {
      if (Array.isArray(sec.columns)) {
        for (const col of sec.columns) {
          if (col.imageUrl?.startsWith('data:image/') && col.imageUrl.length >= 85000) {
            col.imageUrl = await migrateLegacyDataUrl(col.imageUrl);
          } else if (col.imageUrl) {
            col.imageUrl = normalizeMediaUrl(col.imageUrl);
          }
        }
      }
    }
  }

  const cleanPayload = stripUndefined(productToSave);

  // Check serialized size before sending to Firestore (hard limit is 1,048,576 bytes)
  const payloadBytes = new Blob([JSON.stringify(cleanPayload)]).size;
  if (payloadBytes > 980_000) {
    throw new Error(
      `This product's data (${Math.round(payloadBytes / 1024)}KB) exceeds the cloud database 1MB document limit. Please replace large pasted photos with freshly uploaded photos and try again.`
    );
  }

  // 2. Persist to Firestore FIRST so we guarantee cloud persistence before updating UI/cache
  try {
    await setDoc(doc(db, PRODUCTS_COLLECTION, id), cleanPayload);
  } catch (error: any) {
    console.error('Firestore product save failed:', error);
    const msg = String(error?.message || '');
    if (msg.includes('exceeds the maximum allowed size') || msg.includes('1048576')) {
      throw new Error(
        'One or more photos are too large to save directly. Please re-upload the photos using the Upload Photo button and save again.'
      );
    }
    throw new Error(
      `Could not save changes to the cloud database (${error?.code || 'network error'}). Please check your connection and try again.`
    );
  }

  // 3. Update Local Cache (dedupe by both id and slug so old copies never shadow updates)
  const cachedProducts = getLocalCache<Product[]>(STORAGE_KEY_PRODUCTS) || [];
  const filteredCache = cachedProducts.filter((p) => p.id !== id && p.slug !== slug);
  const existingIdx = cachedProducts.findIndex((p) => p.id === id || p.slug === slug);
  if (existingIdx >= 0) {
    filteredCache.splice(Math.min(existingIdx, filteredCache.length), 0, productToSave);
  } else {
    filteredCache.unshift(productToSave);
  }
  setLocalCache(STORAGE_KEY_PRODUCTS, filteredCache);
  invalidateDevReadCache('products_pub', 'products_all', 'categories');

  // 4. Immediately recalculate and sync category product counts
  await syncCategoryProductCounts();

  // 5. Dispatch event for instant UI sync across all open pages & components
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('boricart:product_saved', { detail: productToSave }));
      // Notify server for instant OpenGraph social media preview cards (authenticated staff only)
      if (auth.currentUser) {
        authFetch('/api/sync-product-meta', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(stripPrivateProductFields(productToSave)),
        }).catch(() => {});
      }
    }
  } catch {
    // ignore
  }

  return productToSave;
}

/**
 * Fast synchronous loader for instantaneous product rendering (0ms load time)
 */
export function getInitialFastProducts(): Product[] {
  if (typeof window === 'undefined') return INITIAL_PRODUCTS;
  try {
    const deletedIds = getDeletedProductIds();
    const cached = getLocalCache<Product[]>(STORAGE_KEY_PRODUCTS);
    if (cached && Array.isArray(cached) && cached.length > 0) {
      return cached.filter((p) => !deletedIds.has(p.id) && !deletedIds.has(p.slug));
    }
    return INITIAL_PRODUCTS.filter((p) => !deletedIds.has(p.id) && !deletedIds.has(p.slug));
  } catch {
    return INITIAL_PRODUCTS;
  }
}

export async function deleteProduct(id: string): Promise<void> {
  const cachedProducts = getLocalCache<Product[]>(STORAGE_KEY_PRODUCTS) || [];
  const found = cachedProducts.find((p) => p.id === id || p.slug === id);
  const slug = found?.slug;

  // 1. Record persistent tombstone so it NEVER resurrects on login or refresh
  await recordDeletedProductId(id, slug);

  // 2. Update local cache immediately
  const updated = cachedProducts.filter((p) => p.id !== id && p.slug !== id && (!slug || p.slug !== slug));
  setLocalCache(STORAGE_KEY_PRODUCTS, updated);
  invalidateDevReadCache('products_pub', 'products_all', 'categories');

  // 3. Delete from Firestore
  try {
    await deleteDoc(doc(db, PRODUCTS_COLLECTION, id));
    if (found && found.id !== id) {
      await deleteDoc(doc(db, PRODUCTS_COLLECTION, found.id));
    }
  } catch (error) {
    console.warn('Firestore delete warning:', error);
  }

  // 4. Sync category counts
  await syncCategoryProductCounts();

  // Dispatch local event for instant UI sync
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('boricart:product_deleted', { detail: { id, slug } }));
    }
  } catch {
    // ignore
  }
}

export async function syncCategoryProductCounts(): Promise<void> {
  try {
    const products = getLocalCache<Product[]>(STORAGE_KEY_PRODUCTS) || [];
    const categories = getLocalCache<Category[]>(STORAGE_KEY_CATEGORIES) || [...INITIAL_CATEGORIES];
    const published = products.filter((p) => p.status === 'published');

    const updatedCategories = categories.map((cat) => {
      const count = published.filter(
        (p) =>
          p.categoryId === cat.id ||
          p.categoryId === cat.slug ||
          (p.categoryName && cat.name && p.categoryName.toLowerCase() === cat.name.toLowerCase())
      ).length;
      return { ...cat, productCount: count };
    });

    setLocalCache(STORAGE_KEY_CATEGORIES, updatedCategories);
    for (const cat of updatedCategories) {
      try {
        await updateDoc(doc(db, CATEGORIES_COLLECTION, cat.id), {
          productCount: cat.productCount,
        });
      } catch (e) {
        // ignore
      }
    }
  } catch (e) {
    // ignore
  }
}

// =================== CATEGORIES SERVICES ===================

export async function getCategories(forceRefresh = false): Promise<Category[]> {
  if (import.meta.env.DEV && !forceRefresh && isDevReadCacheFresh('categories')) {
    const cached = getLocalCache<Category[]>(STORAGE_KEY_CATEGORIES);
    if (cached && cached.length > 0) return cached;
  }

  try {
    const q = collection(db, CATEGORIES_COLLECTION);
    const snapshot = await getDocs(q);

    if (snapshot.empty && !isSeedingInProgress) {
      const cached = getLocalCache<Category[]>(STORAGE_KEY_CATEGORIES);
      if (cached && cached.length > 0) return cached;

      await seedInitialDatabase();
      return INITIAL_CATEGORIES;
    }

    const categories: Category[] = [];
    snapshot.forEach((docSnap) => {
      categories.push({ id: docSnap.id, ...(docSnap.data() as Omit<Category, 'id'>) });
    });

    categories.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
    setLocalCache(STORAGE_KEY_CATEGORIES, categories);
    markDevReadCacheFresh('categories');
    return categories;
  } catch (error) {
    console.warn('Error loading categories from Firestore, using cache:', error);
    return getLocalCache<Category[]>(STORAGE_KEY_CATEGORIES) || INITIAL_CATEGORIES;
  }
}

export async function saveCategory(categoryData: Partial<Category> & { name: string }): Promise<Category> {
  const id = categoryData.id || `cat-${slugify(categoryData.name)}`;
  const slug = categoryData.slug || slugify(categoryData.name);
  const now = new Date().toISOString();

  const categoryToSave: Category = {
    id,
    name: categoryData.name.trim(),
    slug,
    description: categoryData.description || '',
    image: categoryData.image || 'https://images.unsplash.com/photo-1513694203232-719a280e022f?auto=format&fit=crop&w=800&q=80',
    productCount: categoryData.productCount || 0,
    sortOrder: categoryData.sortOrder || 1,
    createdAt: categoryData.createdAt || now,
  };

  // Update local cache
  const cached = getLocalCache<Category[]>(STORAGE_KEY_CATEGORIES) || [...INITIAL_CATEGORIES];
  const existingIdx = cached.findIndex((c) => c.id === id);
  if (existingIdx >= 0) {
    cached[existingIdx] = categoryToSave;
  } else {
    cached.push(categoryToSave);
  }
  setLocalCache(STORAGE_KEY_CATEGORIES, cached);
  invalidateDevReadCache('categories');

  try {
    const cleanPayload = stripUndefined(categoryToSave);
    await setDoc(doc(db, CATEGORIES_COLLECTION, id), cleanPayload);
  } catch (error) {
    console.warn('Firestore category write notice:', error);
  }

  return categoryToSave;
}

export async function deleteCategory(id: string): Promise<void> {
  const cached = getLocalCache<Category[]>(STORAGE_KEY_CATEGORIES) || [...INITIAL_CATEGORIES];
  setLocalCache(STORAGE_KEY_CATEGORIES, cached.filter((c) => c.id !== id && c.slug !== id));
  invalidateDevReadCache('categories');

  try {
    await deleteDoc(doc(db, CATEGORIES_COLLECTION, id));
  } catch (error) {
    console.warn('Firestore category delete notice:', error);
  }
}

// =================== ORDERS SERVICES (SERVER-AUTHORITATIVE, NO LOCALSTORAGE PII) ===================

export interface PublicCheckoutItemInput {
  productId: string;
  quantity: number;
  packageId?: string;
  packageTitle?: string;
}

export interface PublicCheckoutPayload {
  customerName: string;
  phone: string;
  whatsappNumber?: string;
  email?: string;
  state: string;
  city: string;
  deliveryAddress: string;
  items: PublicCheckoutItemInput[];
  notes?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  fbclid?: string;
  ttclid?: string;
  gclid?: string;
}

export interface PublicOrderSubmissionResult {
  order: Order;
  lookupToken?: string;
  duplicate: boolean;
}

export interface PublicOrderLookupSummary {
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: string;
  deliveryMode?: 'free_delivery' | 'self_arranged';
  state: string;
  itemCount: number;
  items: Array<{
    productName: string;
    quantity: number;
    price: number;
    packageTitle?: string;
  }>;
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  createdAt: string;
  updatedAt: string;
}

async function fetchServerOrders(): Promise<Order[]> {
  if (!auth.currentUser) return [];
  try {
    const res = await authFetch('/api/orders', { cache: 'no-store' });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.orders) ? (data.orders as Order[]) : [];
  } catch {
    return [];
  }
}

function mergeOrderLists(lists: Order[][]): Order[] {
  const byId = new Map<string, Order>();
  const seenOrderNumbers = new Map<string, string>();

  for (const list of lists) {
    for (const rawOrder of list) {
      if (!rawOrder || !rawOrder.id) continue;
      const orderNum = rawOrder.orderNumber ? String(rawOrder.orderNumber).trim() : '';
      const existingIdByNum = orderNum ? seenOrderNumbers.get(orderNum) : undefined;
      const targetKey = existingIdByNum || rawOrder.id;
      const existing = byId.get(targetKey);

      if (!existing) {
        byId.set(targetKey, rawOrder);
        if (orderNum) seenOrderNumbers.set(orderNum, targetKey);
      } else {
        const existingUpdated = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
        const incomingUpdated = new Date(rawOrder.updatedAt || rawOrder.createdAt || 0).getTime();
        if (incomingUpdated >= existingUpdated) {
          byId.set(targetKey, { ...existing, ...rawOrder, id: existing.id });
        }
      }
    }
  }

  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  );
}

/**
 * Submits a public storefront Cash-on-Delivery order through the hardened server endpoint.
 * Prices, delivery fees, status ('pending'), and paymentStatus ('unpaid') are computed server-side.
 * Customer PII is NEVER written to localStorage or direct unauthenticated Firestore collections.
 */
export async function createPublicOrder(
  payload: PublicCheckoutPayload,
  idempotencyKey?: string
): Promise<PublicOrderSubmissionResult> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }

  const res = await fetch('/api/orders/public', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...payload,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    }),
  });

  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (!res.ok || !body?.order) {
    throw new Error(
      body?.error || 'Could not submit your order right now. Please check your connection and try again.'
    );
  }

  const normalizedOrder: Order = {
    ...body.order,
    customerName: body.order.customerName || body.order.customerFirstName || 'Customer',
    phone: '',
    deliveryAddress: '',
    items: Array.isArray(body.order.items) ? body.order.items : [],
  };

  return {
    order: normalizedOrder,
    lookupToken: typeof body.lookupToken === 'string' ? body.lookupToken : undefined,
    duplicate: Boolean(body.duplicate),
  };
}

/**
 * Looks up minimal non-PII status details for an order using orderNumber + unguessable lookup token.
 */
export async function lookupPublicOrder(
  orderNumber: string,
  token: string
): Promise<PublicOrderLookupSummary> {
  const params = new URLSearchParams({
    orderNumber: orderNumber.trim(),
    token: token.trim(),
  });
  const res = await fetch(`/api/orders/lookup?${params.toString()}`, { cache: 'no-store' });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok || !body?.order) {
    throw new Error(body?.error || 'Order not found or invalid tracking token.');
  }
  return body.order as PublicOrderLookupSummary;
}

/**
 * Creates a staff-recorded offline POS order via authenticated server endpoint.
 * Cashier identity, COGS, ad spend, and net profit are computed strictly server-side.
 */
export async function createOfflineOrder(
  orderData: {
    customerName?: string;
    phone?: string;
    state?: string;
    city?: string;
    items: Array<{ productId: string; quantity: number; price: number }>;
    paymentMethod?: 'cash' | 'pos_terminal' | 'bank_transfer' | 'split';
    salesChannel?: 'walk_in' | 'offline_pos' | 'direct_whatsapp' | 'exhibition';
    notes?: string;
  },
  idempotencyKey?: string
): Promise<Order> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }

  const res = await authFetch('/api/orders', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...orderData,
      channel: 'offline',
      ...(idempotencyKey ? { idempotencyKey } : {}),
    }),
  });

  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (!res.ok || !body?.order) {
    throw new Error(body?.error || 'Failed to record offline sale. Please verify your staff session.');
  }

  const savedOrder = body.order as Order;

  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('boricart:order_created', { detail: savedOrder }));
    }
  } catch {
    // ignore
  }

  return savedOrder;
}

/**
 * Kept as a fail-closed compatibility wrapper: routes offline POS to authenticated endpoint
 * and rejects legacy unauthenticated direct order writes.
 */
export async function createOrder(
  orderData: Partial<Order> & { items: any[] }
): Promise<Order> {
  if (orderData.channel === 'offline') {
    return createOfflineOrder({
      customerName: orderData.customerName,
      phone: orderData.phone,
      state: orderData.state,
      city: orderData.city,
      items: orderData.items.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        price: i.price,
      })),
      paymentMethod:
        orderData.paymentMethod === 'pos_terminal' ||
        orderData.paymentMethod === 'bank_transfer' ||
        orderData.paymentMethod === 'split'
          ? orderData.paymentMethod
          : 'cash',
      salesChannel:
        orderData.salesChannel === 'offline_pos' ||
        orderData.salesChannel === 'direct_whatsapp' ||
        orderData.salesChannel === 'exhibition'
          ? orderData.salesChannel
          : 'walk_in',
      notes: orderData.notes,
    });
  }
  const result = await createPublicOrder({
    customerName: orderData.customerName || '',
    phone: orderData.phone || '',
    whatsappNumber: orderData.whatsappNumber,
    email: orderData.email,
    state: orderData.state || '',
    city: orderData.city || '',
    deliveryAddress: orderData.deliveryAddress || '',
    items: orderData.items.map((i) => ({
      productId: i.productId,
      quantity: i.quantity,
      packageId: (i as any).packageId,
      packageTitle: i.packageTitle,
    })),
    notes: orderData.notes,
    utmSource: orderData.utmSource,
    utmMedium: orderData.utmMedium,
    utmCampaign: orderData.utmCampaign,
    utmContent: orderData.utmContent,
    utmTerm: orderData.utmTerm,
    fbclid: orderData.fbclid,
    ttclid: orderData.ttclid,
    gclid: orderData.gclid,
  });
  return result.order;
}

export async function getOrders(): Promise<Order[]> {
  if (!auth.currentUser) {
    return [];
  }

  const [firestoreResult, serverResult] = await Promise.allSettled([
    getDocs(collection(db, ORDERS_COLLECTION)),
    fetchServerOrders(),
  ]);

  const firestoreOrders: Order[] = [];
  if (firestoreResult.status === 'fulfilled') {
    firestoreResult.value.forEach((docSnap) => {
      firestoreOrders.push({ id: docSnap.id, ...(docSnap.data() as Omit<Order, 'id'>) });
    });
  }

  const serverOrders: Order[] = serverResult.status === 'fulfilled' ? serverResult.value : [];
  return mergeOrderLists([serverOrders, firestoreOrders]);
}

export function subscribeToOrders(onUpdate: (orders: Order[]) => void): () => void {
  if (!auth.currentUser) {
    onUpdate([]);
    return () => {};
  }

  let latestFirestoreOrders: Order[] = [];
  let latestServerOrders: Order[] = [];
  let stopped = false;

  const emitMerged = () => {
    if (stopped) return;
    onUpdate(mergeOrderLists([latestServerOrders, latestFirestoreOrders]));
  };

  const syncServerOrders = async () => {
    const serverOrders = await fetchServerOrders();
    if (stopped) return;
    latestServerOrders = serverOrders;
    emitMerged();
  };

  const unsubFirestore = onSnapshot(
    collection(db, ORDERS_COLLECTION),
    (snapshot) => {
      if (stopped) return;
      latestFirestoreOrders = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...(docSnap.data() as Omit<Order, 'id'>),
      }));
      emitMerged();
    },
    (err) => {
      console.warn('Firestore orders real-time listener notice:', err?.message || err);
    }
  );

  void syncServerOrders();
  const pollTimer = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    void syncServerOrders();
  }, 15000);

  return () => {
    stopped = true;
    unsubFirestore();
    clearInterval(pollTimer);
  };
}

export async function getOrderById(id: string): Promise<Order | null> {
  if (!auth.currentUser) return null;
  try {
    const docRef = doc(db, ORDERS_COLLECTION, id);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      return { id: docSnap.id, ...(docSnap.data() as Omit<Order, 'id'>) };
    }
  } catch (error) {
    console.warn('Error getting order by id from Firestore:', error);
  }

  const serverOrders = await fetchServerOrders();
  return serverOrders.find((o) => o.id === id || o.orderNumber === id) || null;
}

export async function updateOrderStatus(
  orderId: string,
  status: OrderStatus,
  paymentStatus?: PaymentStatus
): Promise<void> {
  const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, ...(paymentStatus ? { paymentStatus } : {}) }),
  });

  if (!res.ok) {
    let message = `Unable to update order status (${res.status}).`;
    try {
      const errBody = await res.json();
      if (typeof errBody?.error === 'string') message = errBody.error;
    } catch {
      // keep default
    }
    throw new Error(message);
  }

  // Keep Firestore copy in sync if rules permit (non-fatal if order lives only in server store)
  try {
    const updatePayload: Record<string, any> = {
      status,
      updatedAt: new Date().toISOString(),
    };
    if (paymentStatus) updatePayload.paymentStatus = paymentStatus;
    await updateDoc(doc(db, ORDERS_COLLECTION, orderId), updatePayload);
  } catch {
    // Server store is already updated authoritatively
  }
}

export async function deleteOrder(orderId: string): Promise<void> {
  const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}`, {
    method: 'DELETE',
  });

  if (!res.ok) {
    let message = `Unable to delete order (${res.status}).`;
    try {
      const errBody = await res.json();
      if (typeof errBody?.error === 'string') message = errBody.error;
    } catch {
      // keep default
    }
    throw new Error(message);
  }

  try {
    await deleteDoc(doc(db, ORDERS_COLLECTION, orderId));
  } catch {
    // Server store deletion already succeeded
  }
}

// =================== SETTINGS SERVICES ===================

function normalizeStoreSettings(data?: Partial<StoreSettings> | null): StoreSettings {
  const merged = { ...DEFAULT_SETTINGS, ...(data || {}) };
  const legacyFeeSet = new Set([0, 1500, 2000, 2500, 3000, 3500, 4000]);
  const normalizedDeliveryFee =
    !merged.deliveryFee || legacyFeeSet.has(merged.deliveryFee)
      ? STANDARD_SINGLE_DELIVERY_FEE
      : merged.deliveryFee;

  return {
    ...merged,
    whatsappNumber: resolveSupportWhatsAppNumber(merged.whatsappNumber),
    supportPhone: resolveSupportPhoneDisplay(merged.supportPhone),
    deliveryFee: normalizedDeliveryFee,
    lagosDeliveryFee: STANDARD_SINGLE_DELIVERY_FEE,
    nationwideDeliveryFee: STANDARD_SINGLE_DELIVERY_FEE,
    stateDeliveryFees: DEFAULT_STATE_DELIVERY_FEES,
    freeDeliveryThreshold:
      merged.freeDeliveryThreshold === 15000 || !merged.freeDeliveryThreshold || merged.freeDeliveryThreshold <= 0
        ? FREE_DELIVERY_THRESHOLD
        : merged.freeDeliveryThreshold,
  };
}

export async function getStoreSettings(forceRefresh = false): Promise<StoreSettings> {
  if (import.meta.env.DEV && !forceRefresh && isDevReadCacheFresh('settings')) {
    const cached = getLocalCache<StoreSettings>(STORAGE_KEY_SETTINGS);
    if (cached) return normalizeStoreSettings(cached);
  }

  try {
    const docRef = doc(db, SETTINGS_COLLECTION, 'general');
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      const data = docSnap.data() as StoreSettings;
      const merged = normalizeStoreSettings(data);
      setLocalCache(STORAGE_KEY_SETTINGS, merged);
      markDevReadCacheFresh('settings');
      return merged;
    }
    // Check local cache
    const cached = getLocalCache<StoreSettings>(STORAGE_KEY_SETTINGS);
    if (cached) return normalizeStoreSettings(cached);

    // Save default settings
    await setDoc(docRef, stripUndefined(DEFAULT_SETTINGS));
    setLocalCache(STORAGE_KEY_SETTINGS, DEFAULT_SETTINGS);
    markDevReadCacheFresh('settings');
    return DEFAULT_SETTINGS;
  } catch (error) {
    console.warn('Error loading store settings from Firestore, using cache:', error);
    const cached = getLocalCache<StoreSettings>(STORAGE_KEY_SETTINGS);
    return cached ? normalizeStoreSettings(cached) : DEFAULT_SETTINGS;
  }
}

export async function updateStoreSettings(settings: Partial<StoreSettings>): Promise<StoreSettings> {
  const current = getLocalCache<StoreSettings>(STORAGE_KEY_SETTINGS) || DEFAULT_SETTINGS;
  const now = new Date().toISOString();
  const updated: StoreSettings = {
    ...current,
    ...settings,
    updatedAt: now,
  };

  // 1. Update local cache immediately
  setLocalCache(STORAGE_KEY_SETTINGS, updated);
  invalidateDevReadCache('settings');

  // 2. Persist ONLY the patched fields to Firestore using mergeFields so unrelated large fields never block pixel saves
  const docRef = doc(db, SETTINGS_COLLECTION, 'general');
  const cleanPatch = stripUndefined({
    ...settings,
    updatedAt: now,
  });
  const mergeFields = Object.keys(cleanPatch);

  try {
    if (mergeFields.length > 0) {
      await setDoc(docRef, cleanPatch, { mergeFields });
    } else {
      await setDoc(docRef, stripUndefined(updated), { merge: true });
    }
  } catch (error) {
    console.error('Firestore store settings write error:', error);
    throw error;
  }

  return updated;
}

// =================== IMAGE & VIDEO UPLOADER SERVICES ===================

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

let firebaseStorageUnavailableForSession = false;

async function tryUploadImageToFirebaseStorage(blob: Blob): Promise<string | null> {
  if (firebaseStorageUnavailableForSession) return null;
  const fileName = `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  try {
    const storageRef = ref(storage, `products/images/${fileName}`);
    await withTimeout(
      uploadBytes(storageRef, blob, { contentType: 'image/jpeg' }),
      2800,
      'Firebase Storage image upload'
    );
    const downloadUrl = await withTimeout(
      getDownloadURL(storageRef),
      2800,
      'Firebase Storage image URL'
    );
    return downloadUrl || null;
  } catch (storageErr) {
    firebaseStorageUnavailableForSession = true;
    console.warn('Firebase Storage image upload unavailable, using inline compressed JPEG:', storageErr);
    return null;
  }
}

async function uploadBlobToMediaStorage(
  blob: Blob,
  kind: 'image' | 'video',
  mimeType: string
): Promise<string> {
  const extMap: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'video/x-m4v': 'm4v',
  };
  const ext = extMap[mimeType] || (kind === 'video' ? 'mp4' : 'jpg');
  const fileName = `${kind === 'video' ? 'vid' : 'img'}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}.${ext}`;

  // 1. Try Firebase Storage first (permanent global CDN URL)
  try {
    const folder = kind === 'video' ? 'products/videos' : 'products/images';
    const storageRef = ref(storage, `${folder}/${fileName}`);
    const timeoutMs = kind === 'video' ? 25000 : 3500;
    await withTimeout(
      uploadBytes(storageRef, blob, { contentType: mimeType }),
      timeoutMs,
      'Firebase Storage upload'
    );
    const downloadUrl = await withTimeout(
      getDownloadURL(storageRef),
      5000,
      'Firebase Storage URL'
    );
    if (downloadUrl) return downloadUrl;
  } catch (storageErr) {
    console.warn(`Firebase Storage ${kind} upload unavailable, falling back to server upload:`, storageErr);
  }

  // 2. Fallback to authenticated Express server media endpoint (/api/upload-media -> /uploads/...)
  const serverRes = await authFetch('/api/upload-media', {
    method: 'POST',
    headers: { 'Content-Type': mimeType },
    body: blob,
  });

  if (serverRes.ok) {
    const data = await serverRes.json();
    if (data?.url) {
      return data.url as string;
    }
  } else {
    let errText = `Server upload failed (${serverRes.status})`;
    try {
      const errJson = await serverRes.json();
      if (errJson?.error) errText = errJson.error;
    } catch {
      // ignore parse error
    }
    throw new Error(errText);
  }

  throw new Error(`Could not upload ${kind}. Please try again.`);
}

function drawImageSourceToCanvas(
  imgSrc: string,
  maxDim: number,
  quality: number
): Promise<{ blob: Blob; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('The selected file is not a valid image.'));
    img.onload = () => {
      try {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.max(1, Math.round((height * maxDim) / width));
            width = maxDim;
          } else {
            width = Math.max(1, Math.round((width * maxDim) / height));
            height = maxDim;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve({ blob, dataUrl });
            } else {
              reject(new Error('Failed to compress image blob.'));
            }
          },
          'image/jpeg',
          quality
        );
      } catch (err) {
        reject(err);
      }
    };
    img.src = imgSrc;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = (e) => {
      const result = e.target?.result;
      if (typeof result === 'string' && result) {
        resolve(result);
      } else {
        reject(new Error('Empty image data.'));
      }
    };
    reader.readAsDataURL(file);
  });
}

async function compressImageSourceToCompactDataUrl(
  imgSrc: string,
  maxDataUrlLength = 74000
): Promise<string> {
  const attempts: Array<[number, number]> = [
    [760, 0.74],
    [600, 0.64],
    [480, 0.56],
    [360, 0.48],
  ];
  let bestDataUrl = '';
  for (const [dim, quality] of attempts) {
    const { dataUrl } = await drawImageSourceToCanvas(imgSrc, dim, quality);
    bestDataUrl = dataUrl;
    if (dataUrl.length <= maxDataUrlLength) {
      return dataUrl;
    }
  }
  return bestDataUrl;
}

function optimizeImageToCanvas(
  file: File,
  maxDim: number,
  quality: number
): Promise<{ blob: Blob; dataUrl: string }> {
  return readFileAsDataUrl(file).then((rawDataUrl) =>
    drawImageSourceToCanvas(rawDataUrl, maxDim, quality)
  );
}

export async function uploadProductImage(file: File): Promise<string> {
  if (!file) {
    throw new Error('Please choose a valid image file (JPG, PNG, WebP, or GIF).');
  }
  const lowerName = (file.name || '').toLowerCase();
  const hasImageMime = Boolean(file.type && file.type.startsWith('image/'));
  const hasImageExtension = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(lowerName);
  if (!hasImageMime && !hasImageExtension) {
    throw new Error('Please choose a valid image file (JPG, PNG, WebP, or GIF).');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Image is too large. Please select an image under 12MB.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const { blob } = await drawImageSourceToCanvas(rawDataUrl, 900, 0.8);

  // 1. Prefer Firebase Storage HTTPS CDN URL if provisioned
  const cloudUrl = await tryUploadImageToFirebaseStorage(blob);
  if (cloudUrl) {
    return cloudUrl;
  }

  // 2. Otherwise embed a crisp <= 74KB JPEG Data URL stored permanently in Firestore
  // so photos render reliably across dev, shared preview, Vercel, and container restarts.
  return compressImageSourceToCompactDataUrl(rawDataUrl, 74000);
}

export async function uploadProductVideo(file: File): Promise<string> {
  if (!file) {
    throw new Error('Please choose a video file to upload.');
  }

  const lowerName = file.name.toLowerCase();
  let mimeType = (file.type || '').toLowerCase();

  if (!mimeType || mimeType === 'application/octet-stream') {
    if (lowerName.endsWith('.mp4')) mimeType = 'video/mp4';
    else if (lowerName.endsWith('.webm')) mimeType = 'video/webm';
    else if (lowerName.endsWith('.mov')) mimeType = 'video/quicktime';
    else if (lowerName.endsWith('.m4v')) mimeType = 'video/x-m4v';
  }

  const supportedVideoTypes = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'];
  if (!supportedVideoTypes.includes(mimeType)) {
    throw new Error('Unsupported video format. Please upload an MP4, WebM, or MOV video file.');
  }

  const maxBytes = 50 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error('Video file is too large (max 50MB). Compress it or paste a YouTube/Facebook/TikTok link instead.');
  }

  return uploadBlobToMediaStorage(file, 'video', mimeType);
}

// =================== SEED DATABASE ===================

export async function seedInitialDatabase(force = false): Promise<void> {
  if (!force) {
    if (isDatabaseAlreadySeeded()) return;
    const isRemoteSeeded = await checkRemoteSeededStatus();
    if (isRemoteSeeded) return;
  }
  if (isSeedingInProgress) return;
  isSeedingInProgress = true;

  try {
    const deleted = getDeletedProductIds();
    const prodsToSeed = INITIAL_PRODUCTS.filter((p) => !deleted.has(p.id) && !deleted.has(p.slug));

    // Cache defaults locally (non-sensitive public catalog only)
    setLocalCache(STORAGE_KEY_CATEGORIES, INITIAL_CATEGORIES);
    setLocalCache(STORAGE_KEY_PRODUCTS, prodsToSeed.map(stripPrivateProductFields));
    setLocalCache(STORAGE_KEY_SETTINGS, DEFAULT_SETTINGS);

    // 1. Seed categories
    for (const cat of INITIAL_CATEGORIES) {
      await setDoc(doc(db, CATEGORIES_COLLECTION, cat.id), stripUndefined(cat));
    }

    // 2. Seed products (excluding any deleted ones)
    for (const prod of prodsToSeed) {
      await setDoc(doc(db, PRODUCTS_COLLECTION, prod.id), stripUndefined(prod));
    }

    // 3. Seed settings
    await setDoc(doc(db, SETTINGS_COLLECTION, 'general'), stripUndefined(DEFAULT_SETTINGS));

    // 4. Record permanent seeding status
    await setDoc(doc(db, SETTINGS_COLLECTION, 'seeding_status'), {
      seeded: true,
      seededAt: new Date().toISOString(),
    });

    markDatabaseAsSeeded();
    console.log('Boricart database seeded with initial catalog.');
  } catch (error) {
    console.warn('Database seeding notice (using local defaults):', error);
  } finally {
    isSeedingInProgress = false;
  }
}

// =================== STAFF & ACCESS PRIVILEGES SERVICES (NO LOCALSTORAGE, NO PASSWORDS) ===================

export async function getStaffMembers(): Promise<AdminUser[]> {
  if (!auth.currentUser) return [];
  try {
    const snapshot = await getDocs(collection(db, ADMINS_COLLECTION));
    const staffList: AdminUser[] = [];
    snapshot.forEach((docSnap) => {
      staffList.push({ id: docSnap.id, ...(docSnap.data() as Omit<AdminUser, 'id'>) });
    });
    return staffList;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, ADMINS_COLLECTION);
  }
}

export async function saveStaffMember(
  memberData: Partial<AdminUser> & { name: string; email: string; role: AdminRole }
): Promise<AdminUser> {
  if (!auth.currentUser) {
    throw new Error('Authentication required to manage staff records.');
  }
  const id = memberData.id || `staff-${slugify(memberData.name)}-${Date.now().toString().slice(-4)}`;
  const now = new Date().toISOString();
  const staffMember: AdminUser = {
    id,
    name: memberData.name.trim(),
    email: memberData.email.trim().toLowerCase(),
    role: memberData.role,
    status: memberData.status || 'active',
    phone: memberData.phone || '',
    createdAt: memberData.createdAt || now,
    lastActive: memberData.lastActive || now,
  };

  try {
    const cleanPayload = stripUndefined(staffMember);
    await setDoc(doc(db, ADMINS_COLLECTION, id), cleanPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${ADMINS_COLLECTION}/${id}`);
  }

  return staffMember;
}

export async function deleteStaffMember(id: string): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Authentication required to delete staff records.');
  }
  try {
    await deleteDoc(doc(db, ADMINS_COLLECTION, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${ADMINS_COLLECTION}/${id}`);
  }
}

export async function updateStaffStatus(id: string, status: 'active' | 'suspended'): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Authentication required to update staff status.');
  }
  try {
    await updateDoc(doc(db, ADMINS_COLLECTION, id), { status });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${ADMINS_COLLECTION}/${id}`);
  }
}

// =================== SITE TRAFFIC, PER-LINK VISITS & SOURCE ANALYTICS ===================

/**
 * Returns YYYY-MM-DD in Africa/Lagos (WAT) timezone for accurate daily visitor tracking.
 */
export function getLagosDateKey(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback below
  }
  return date.toISOString().slice(0, 10);
}

export function getOrCreateVisitorId(): string {
  if (typeof window === 'undefined') return 'server-visitor';
  try {
    const existing = localStorage.getItem(STORAGE_KEY_VISITOR_ID);
    if (existing && existing.length >= 8) return existing;
    const generated = `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(STORAGE_KEY_VISITOR_ID, generated);
    return generated;
  } catch {
    return `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }
}

export async function recordPageVisit(input: {
  path: string;
  pageLabel: string;
  pageType: PageVisit['pageType'];
  productSlug?: string;
  source: string;
  medium?: string;
  campaign?: string;
  referrer?: string;
}): Promise<PageVisit | null> {
  if (typeof window === 'undefined') return null;

  const now = new Date();
  const isMobile = /android|iphone|ipad|ipod|mobile|blackberry|opera mini|iemobile/i.test(
    navigator.userAgent || ''
  );
  const visitId = `vis-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const visit: PageVisit = {
    id: visitId,
    dateKey: getLagosDateKey(now),
    visitorId: getOrCreateVisitorId(),
    path: (input.path || '/').slice(0, 300),
    pageLabel: (input.pageLabel || 'Store Page').slice(0, 200),
    pageType: input.pageType,
    productSlug: input.productSlug ? input.productSlug.slice(0, 200) : undefined,
    source: (input.source || 'Direct').slice(0, 100),
    medium: input.medium ? input.medium.slice(0, 100) : undefined,
    campaign: input.campaign ? input.campaign.slice(0, 150) : undefined,
    referrer: input.referrer ? input.referrer.slice(0, 500) : undefined,
    deviceType: isMobile ? 'Mobile' : 'Desktop',
    createdAt: now.toISOString(),
  };

  // 1. Update local cache (keep latest 500 locally for instant fallback)
  const localVisits = getLocalCache<PageVisit[]>(STORAGE_KEY_VISITS) || [];
  const nextLocal = [visit, ...localVisits].slice(0, 500);
  setLocalCache(STORAGE_KEY_VISITS, nextLocal);

  // 2. Persist to Firestore so all customer phones/browsers aggregate in Admin Dashboard
  try {
    await setDoc(doc(db, VISITS_COLLECTION, visitId), stripUndefined(visit));
  } catch (error) {
    console.warn('Firestore visit record warning:', error);
  }

  return visit;
}

export async function getPageVisits(maxRecords = 2500, forceRefresh = false): Promise<PageVisit[]> {
  const localVisits = getLocalCache<PageVisit[]>(STORAGE_KEY_VISITS) || [];

  if (import.meta.env.DEV && !forceRefresh && isDevReadCacheFresh('visits') && localVisits.length > 0) {
    return localVisits;
  }

  const effectiveLimit = import.meta.env.DEV && !forceRefresh ? Math.min(maxRecords, 100) : maxRecords;

  try {
    const q = query(
      collection(db, VISITS_COLLECTION),
      orderBy('createdAt', 'desc'),
      limit(effectiveLimit)
    );
    const snapshot = await getDocs(q);
    const remoteVisits: PageVisit[] = [];
    snapshot.forEach((docSnap) => {
      remoteVisits.push({ id: docSnap.id, ...(docSnap.data() as Omit<PageVisit, 'id'>) });
    });

    // Merge any uncommitted local visits
    const seen = new Set(remoteVisits.map((v) => v.id));
    localVisits.forEach((lv) => {
      if (!seen.has(lv.id)) {
        remoteVisits.push(lv);
      }
    });

    remoteVisits.sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );

    if (remoteVisits.length > 0) {
      setLocalCache(STORAGE_KEY_VISITS, remoteVisits.slice(0, 500));
    }
    markDevReadCacheFresh('visits');

    return remoteVisits;
  } catch (error) {
    console.warn('Error fetching page visits from Firestore, using local cache:', error);
    return localVisits;
  }
}

// =================== PHASE 2: ABANDONED RECOVERY, CRM & TRACKING HELPERS ===================

export interface AbandonedLeadConsentPayload {
  consentGiven: true;
  consentVersion: string;
  consentText: string;
  sourceDomain?: 'boricart.com.ng' | 'shopatboricart.com.ng';
  formType: 'general_store' | 'premium_sales';
  customerName?: string;
  phone: string;
  whatsappNumber?: string;
  state?: string;
  productId?: string;
  productSlug?: string;
  productName?: string;
  packageId?: string;
  packageTitle?: string;
  estimatedValue?: number;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  fbclid?: string;
  ttclid?: string;
  gclid?: string;
}

export async function saveAbandonedLeadConsent(
  payload: AbandonedLeadConsentPayload
): Promise<{ leadId: string; optOutToken: string; expiresAt: string; deduplicated: boolean }> {
  const res = await fetch('/api/abandoned-leads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.leadId) {
    throw new Error(body?.error || 'Could not save follow-up permission.');
  }
  return {
    leadId: body.leadId,
    optOutToken: body.optOutToken,
    expiresAt: body.expiresAt,
    deduplicated: Boolean(body.deduplicated),
  };
}

export async function optOutAbandonedLead(leadId: string, optOutToken: string): Promise<void> {
  const res = await fetch('/api/abandoned-leads/opt-out', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ leadId, optOutToken }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(body?.error || 'Failed to opt out.');
  }
}

export async function listAbandonedLeads(params?: {
  status?: string;
  sourceDomain?: string;
  includeSuppressed?: boolean;
}): Promise<import('../types').AbandonedLead[]> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set('status', params.status);
  if (params?.sourceDomain) qs.set('sourceDomain', params.sourceDomain);
  if (params?.includeSuppressed) qs.set('includeSuppressed', 'true');
  const url = `/api/abandoned-leads${qs.toString() ? `?${qs.toString()}` : ''}`;
  const res = await authFetch(url, { method: 'GET' });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(body?.error || 'Failed to load abandoned checkout leads.');
  }
  return Array.isArray(body?.leads) ? body.leads : [];
}

export async function updateAbandonedLead(
  leadId: string,
  patch: { status?: string; notes?: string; markContacted?: boolean }
): Promise<import('../types').AbandonedLead | null> {
  const res = await authFetch(`/api/abandoned-leads/${encodeURIComponent(leadId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(body?.error || 'Failed to update abandoned lead.');
  }
  return body?.lead || null;
}

export async function updateOrderCrm(
  orderId: string,
  patch: {
    assignedAgentUid?: string;
    assignedAgentName?: string;
    expectedAssignedUid?: string;
    expectedVersion?: number;
    forceAssign?: boolean;
    fulfillmentStage?: import('../types').FulfillmentStage;
    remittanceStatus?: import('../types').RemittanceStatus;
    collectedAmount?: number;
    remittedAmount?: number;
    remittanceRef?: string;
    status?: import('../types').OrderStatus;
    paymentStatus?: import('../types').PaymentStatus;
    notes?: string;
  }
): Promise<Order> {
  const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}/crm`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.order) {
    throw new Error(body?.error || 'Failed to update CRM order.');
  }
  return body.order as Order;
}

export interface CrmSummaryResponse {
  storageBackend: string;
  totalOrders: number;
  bySource: Record<string, { count: number; totalAmount: number }>;
  byAttribution: Record<string, { count: number; totalAmount: number }>;
  agentRemittances: Array<{
    agentUid: string;
    agentName: string;
    ordersCount: number;
    collectedAmount: number;
    remittedAmount: number;
    balanceDue: number;
  }>;
  abandonedCounts: Record<string, number>;
  outboxCounts?: Record<string, number>;
  recentAudit: Array<{
    at: string;
    action: string;
    actorEmail?: string;
    actorRole?: string;
    targetId?: string;
    sourceDomain?: string;
    outcome: string;
    detail?: string;
  }>;
}

export async function getCrmSummary(): Promise<CrmSummaryResponse> {
  const res = await authFetch('/api/crm/summary', { method: 'GET' });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(body?.error || 'Failed to load CRM summary.');
  }
  return body as CrmSummaryResponse;
}

export async function markOrderPurchaseTracked(
  orderId: string
): Promise<{ alreadyTracked: boolean; eventId: string; firedAt: string }> {
  const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}/mark-purchase-tracked`, {
    method: 'POST',
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(body?.error || 'Failed to record purchase event state.');
  }
  return body;
}

export async function listTrackingOutbox(limit = 100): Promise<any[]> {
  const res = await authFetch(`/api/tracking/outbox?limit=${encodeURIComponent(String(limit))}`, {
    method: 'GET',
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(body?.error || 'Failed to load tracking outbox.');
  }
  return Array.isArray(body?.events) ? body.events : [];
}

export async function claimPurchaseTrackingOutbox(orderId: string): Promise<{
  status: 'claimed' | 'already_sent';
  alreadyTracked: boolean;
  eventId: string;
  outbox: any;
}> {
  const res = await authFetch(
    `/api/orders/${encodeURIComponent(orderId)}/tracking/purchase/claim`,
    { method: 'POST' }
  );
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(body?.error || 'Could not claim Purchase tracking event.');
  }
  return body;
}

export async function confirmPurchaseTrackingOutbox(
  orderId: string,
  confirmationRef = 'client_confirmed'
): Promise<{ eventId: string; sentAt: string; outbox: any }> {
  const res = await authFetch(
    `/api/orders/${encodeURIComponent(orderId)}/tracking/purchase/confirm`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmationRef }),
    }
  );
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(body?.error || 'Could not confirm Purchase tracking event.');
  }
  return body;
}

export async function failPurchaseTrackingOutbox(
  orderId: string,
  error: string
): Promise<void> {
  await authFetch(`/api/orders/${encodeURIComponent(orderId)}/tracking/purchase/fail`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ error }),
  });
}

export async function runMaintenanceCleanup(hardDeleteAfterDays = 30): Promise<{
  redactedCount: number;
  hardDeletedCount: number;
  noncesPurged: number;
}> {
  const res = await authFetch('/api/admin/maintenance/cleanup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hardDeleteAfterDays }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(body?.error || 'Failed to run retention cleanup.');
  }
  return {
    redactedCount: Number(body.redactedCount) || 0,
    hardDeletedCount: Number(body.hardDeletedCount) || 0,
    noncesPurged: Number(body.noncesPurged) || 0,
  };
}

