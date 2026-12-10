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
import { db, storage } from './config';
import { Product, Category, Order, OrderStatus, PaymentStatus, StoreSettings, AdminUser, AdminRole, PageVisit } from '../types';
import { INITIAL_CATEGORIES, INITIAL_PRODUCTS, DEFAULT_SETTINGS, INITIAL_STAFF, INITIAL_ORDERS, DEFAULT_STATE_DELIVERY_FEES } from '../data/initialCatalog';
import { upgradeUnmodifiedGenericProduct } from '../data/upgradedCatalogCopy';

// Collection references
const PRODUCTS_COLLECTION = 'products';
const CATEGORIES_COLLECTION = 'categories';
const ORDERS_COLLECTION = 'orders';
const SETTINGS_COLLECTION = 'settings';
const ADMINS_COLLECTION = 'admins';
const VISITS_COLLECTION = 'visits';

// Local storage keys for instant, resilient offline/online dual persistence
const STORAGE_KEY_PRODUCTS = 'boricart_catalog_products';
const STORAGE_KEY_CATEGORIES = 'boricart_catalog_categories';
const STORAGE_KEY_SETTINGS = 'boricart_store_settings';
const STORAGE_KEY_STAFF = 'boricart_staff_members';
const STORAGE_KEY_ORDERS = 'boricart_customer_orders';
const STORAGE_KEY_VISITS = 'boricart_page_visits';
const STORAGE_KEY_VISITOR_ID = 'boricart_visitor_id';
const STORAGE_KEY_SEEDED = 'boricart_database_seeded';
const STORAGE_KEY_DELETED_PRODUCT_IDS = 'boricart_deleted_product_ids';
const STORAGE_KEY_DELETED_CATEGORY_IDS = 'boricart_deleted_category_ids';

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

export const FREE_DELIVERY_THRESHOLD = 15000;

export interface DeliveryPolicyResult {
  threshold: number;
  deliveryMode: 'free_delivery' | 'self_arranged';
  isEligibleForBoricartDelivery: boolean;
  deliveryFee: number;
  locationDeliveryFee: number;
  originalLocationDeliveryFee?: number;
  deliveryDiscountPercent?: number;
  amountNeededForFreeDelivery: number;
  shortLabel: string;
  badgeLabel: string;
  explanation: string;
}

/**
 * Resolves the customized delivery fee for a given Nigerian state and/or product override.
 */
export function resolveLocationDeliveryFee(
  state: string = '',
  settings?: StoreSettings | null,
  product?: Product | null
): number {
  if (
    typeof product?.deliveryFeeOverride === 'number' &&
    !Number.isNaN(product.deliveryFeeOverride) &&
    product.deliveryFeeOverride >= 0
  ) {
    return product.deliveryFeeOverride;
  }

  const effectiveSettings = settings || DEFAULT_SETTINGS;
  const normalizedState = (state || '').trim();
  const stateFees = effectiveSettings.stateDeliveryFees || DEFAULT_STATE_DELIVERY_FEES;

  if (
    normalizedState &&
    stateFees &&
    typeof stateFees[normalizedState] === 'number' &&
    !Number.isNaN(stateFees[normalizedState]) &&
    stateFees[normalizedState] >= 0
  ) {
    return stateFees[normalizedState];
  }

  if (normalizedState === 'Lagos') {
    if (typeof effectiveSettings.lagosDeliveryFee === 'number' && effectiveSettings.lagosDeliveryFee >= 0) {
      return effectiveSettings.lagosDeliveryFee;
    }
    return effectiveSettings.deliveryFee ?? DEFAULT_STATE_DELIVERY_FEES['Lagos'] ?? 2000;
  }

  if (normalizedState && typeof DEFAULT_STATE_DELIVERY_FEES[normalizedState] === 'number') {
    return (
      effectiveSettings.nationwideDeliveryFee ??
      DEFAULT_STATE_DELIVERY_FEES[normalizedState] ??
      effectiveSettings.deliveryFee ??
      2500
    );
  }

  if (typeof effectiveSettings.nationwideDeliveryFee === 'number' && effectiveSettings.nationwideDeliveryFee >= 0) {
    return effectiveSettings.nationwideDeliveryFee;
  }

  return effectiveSettings.deliveryFee ?? 2500;
}

/**
 * Evaluates Boricart's nationwide online doorstep delivery arrangement:
 * - Orders strictly above ₦15,000 (or marked 100% Free Delivery) qualify for Free Boricart Nationwide Doorstep Delivery (₦0).
 * - Supports adjustable delivery discounts per product or storewide:
 *   100% free (₦0), 50% free (pay 50%), 30% free (pay 70%), 90% free (pay 10% of delivery fee), or custom %.
 * - Otherwise applies the admin-configured location-based delivery fee for the selected Nigerian state (or product override).
 */
export function evaluateDeliveryPolicy(
  subtotal: number = 0,
  settings?: StoreSettings | null,
  product?: Product | null,
  state: string = ''
): DeliveryPolicyResult {
  const effectiveSettings = settings || DEFAULT_SETTINGS;
  const threshold =
    effectiveSettings.freeDeliveryThreshold && effectiveSettings.freeDeliveryThreshold > 0
      ? effectiveSettings.freeDeliveryThreshold
      : FREE_DELIVERY_THRESHOLD;

  const hasCustomProductFee =
    typeof product?.deliveryFeeOverride === 'number' &&
    !Number.isNaN(product.deliveryFeeOverride) &&
    product.deliveryFeeOverride >= 0 &&
    !product?.isFreeDelivery;

  // Determine effective delivery discount percent (product setting takes priority over storewide adjustment)
  const rawDiscountPct =
    product?.isFreeDelivery
      ? 100
      : typeof product?.deliveryDiscountPercent === 'number' && !Number.isNaN(product.deliveryDiscountPercent)
      ? product.deliveryDiscountPercent
      : !hasCustomProductFee &&
        typeof effectiveSettings.deliveryDiscountPercent === 'number' &&
        !Number.isNaN(effectiveSettings.deliveryDiscountPercent)
      ? effectiveSettings.deliveryDiscountPercent
      : 0;
  const discountPct = Math.max(0, Math.min(100, Math.round(rawDiscountPct)));

  const baseLocationFee = resolveLocationDeliveryFee(state, effectiveSettings, product);
  const adjustedFee =
    discountPct >= 100
      ? 0
      : discountPct > 0
      ? Math.round(baseLocationFee * ((100 - discountPct) / 100))
      : baseLocationFee;

  const qualifiesForFreeDelivery =
    Boolean(product?.isFreeDelivery) ||
    discountPct >= 100 ||
    (!hasCustomProductFee && subtotal > threshold);

  if (qualifiesForFreeDelivery) {
    return {
      threshold,
      deliveryMode: 'free_delivery',
      isEligibleForBoricartDelivery: true,
      deliveryFee: 0,
      locationDeliveryFee: 0,
      originalLocationDeliveryFee: baseLocationFee,
      deliveryDiscountPercent: 100,
      amountNeededForFreeDelivery: 0,
      shortLabel: '100% FREE Nationwide Doorstep Delivery',
      badgeLabel:
        product?.isFreeDelivery || discountPct >= 100
          ? '100% Free Nationwide Doorstep Delivery'
          : `Free Nationwide Delivery Unlocked (Above ₦${threshold.toLocaleString('en-NG')})`,
      explanation:
        product?.isFreeDelivery || discountPct >= 100
          ? 'This product includes 100% FREE Boricart Nationwide Doorstep Delivery anywhere in Nigeria.'
          : `Your order exceeds ₦${threshold.toLocaleString('en-NG')} and qualifies for FREE Boricart Nationwide Doorstep Delivery to your address.`,
    };
  }

  const amountNeeded = Math.max(1, threshold + 1 - Math.max(0, subtotal));
  const deliveryFee = adjustedFee;
  const formattedState = (state || '').trim();
  const locationLabel = formattedState ? `${formattedState} Doorstep` : 'Nationwide Doorstep';
  const discountTag =
    discountPct === 90
      ? 'Pay Only 10% of Delivery Fee (90% Free)'
      : discountPct > 0
      ? `${discountPct}% Free Delivery`
      : '';

  return {
    threshold,
    deliveryMode: 'self_arranged',
    isEligibleForBoricartDelivery: false,
    deliveryFee,
    locationDeliveryFee: adjustedFee,
    originalLocationDeliveryFee: baseLocationFee,
    deliveryDiscountPercent: discountPct,
    amountNeededForFreeDelivery: amountNeeded,
    shortLabel:
      deliveryFee > 0
        ? discountTag
          ? `${locationLabel} Delivery — ${discountTag} (₦${deliveryFee.toLocaleString('en-NG')})`
          : `${locationLabel} Delivery (₦${deliveryFee.toLocaleString('en-NG')})`
        : `${locationLabel} Delivery`,
    badgeLabel:
      deliveryFee > 0
        ? discountTag
          ? `${discountTag} • ${locationLabel}: ₦${deliveryFee.toLocaleString('en-NG')} (was ₦${baseLocationFee.toLocaleString('en-NG')})`
          : `${locationLabel} Delivery: ₦${deliveryFee.toLocaleString('en-NG')} • Free > ₦${threshold.toLocaleString('en-NG')}`
        : `Orders ≤ ₦${threshold.toLocaleString('en-NG')}: ${locationLabel} Delivery`,
    explanation:
      deliveryFee > 0
        ? discountTag
          ? `${discountTag} applied! ${formattedState ? `Doorstep delivery to ${formattedState}` : 'Nationwide doorstep delivery'} is only ₦${deliveryFee.toLocaleString('en-NG')} (instead of ₦${baseLocationFee.toLocaleString('en-NG')}). Add ₦${amountNeeded.toLocaleString('en-NG')} more (above ₦${threshold.toLocaleString('en-NG')}) for 100% FREE delivery!`
          : `${formattedState ? `Doorstep delivery to ${formattedState}` : 'Nationwide doorstep delivery'} is ₦${deliveryFee.toLocaleString('en-NG')} for orders ≤ ₦${threshold.toLocaleString('en-NG')}. Add ₦${amountNeeded.toLocaleString('en-NG')} more (above ₦${threshold.toLocaleString('en-NG')}) to unlock FREE Nationwide Doorstep Delivery!`
        : `We bring your order right to your doorstep nationwide! Add ₦${amountNeeded.toLocaleString('en-NG')} more (above ₦${threshold.toLocaleString('en-NG')}) to enjoy FREE Nationwide Doorstep Delivery.`,
  };
}

/**
 * Evaluates delivery policy for a multi-item cart, picking the most generous
 * delivery rule among the cart items (e.g. if an item offers 100%, 50%, 30%, or 90% free delivery).
 */
export function evaluateCartDeliveryPolicy(
  items: Array<{ product: Product; quantity: number }>,
  subtotal: number = 0,
  settings?: StoreSettings | null,
  state: string = ''
): DeliveryPolicyResult {
  if (!items || items.length === 0) {
    return evaluateDeliveryPolicy(subtotal, settings, null, state);
  }
  let bestPolicy: DeliveryPolicyResult | null = null;
  for (const item of items) {
    const candidate = evaluateDeliveryPolicy(subtotal, settings, item.product, state);
    if (!bestPolicy || candidate.deliveryFee < bestPolicy.deliveryFee) {
      bestPolicy = candidate;
    }
  }
  return bestPolicy || evaluateDeliveryPolicy(subtotal, settings, null, state);
}

// Calculate location-based dynamic delivery fee respecting > ₦15,000 Free Delivery and customized state rates
export function calculateDeliveryFee(
  state: string = '',
  settings?: StoreSettings | null,
  subtotal: number = 0,
  product?: Product | null
): number {
  const policy = evaluateDeliveryPolicy(subtotal, settings, product, state);
  return policy.deliveryFee;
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

// =================== PRODUCTS SERVICES ===================

export async function getProducts(onlyPublished = true): Promise<Product[]> {
  const deletedIds = getDeletedProductIds();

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

    const docRef = doc(db, PRODUCTS_COLLECTION, slugOrId);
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

  // 4. Immediately recalculate and sync category product counts
  await syncCategoryProductCounts();

  // 5. Dispatch event for instant UI sync across all open pages & components
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('boricart:product_saved', { detail: productToSave }));
      // Notify server for instant OpenGraph social media preview cards
      fetch('/api/sync-product-meta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(productToSave),
      }).catch(() => {});
    }
  } catch (e) {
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

export async function getCategories(): Promise<Category[]> {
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

  try {
    await deleteDoc(doc(db, CATEGORIES_COLLECTION, id));
  } catch (error) {
    console.warn('Firestore category delete notice:', error);
  }
}

// =================== ORDERS SERVICES ===================

async function fetchServerBackupOrders(): Promise<Order[]> {
  try {
    const res = await fetch('/api/orders', { cache: 'no-store' });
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

async function writeOrderToFirestoreWithRetry(id: string, cleanPayload: Record<string, any>): Promise<boolean> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await setDoc(doc(db, ORDERS_COLLECTION, id), cleanPayload);
      return true;
    } catch (error) {
      console.warn(`Firestore order write attempt ${attempt} failed:`, error);
      if (attempt === 1) {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
    }
  }
  return false;
}

async function writeOrderToServerBackup(cleanPayload: Record<string, any>): Promise<boolean> {
  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cleanPayload),
    });
    return res.ok;
  } catch (error) {
    console.warn('Server backup order write failed:', error);
    return false;
  }
}

export async function createOrder(
  orderData: Omit<Order, 'id' | 'orderNumber' | 'createdAt' | 'updatedAt' | 'paymentMethod' | 'paymentStatus' | 'status'> & {
    paymentMethod?: Order['paymentMethod'];
    paymentStatus?: PaymentStatus;
    status?: OrderStatus;
  }
): Promise<Order> {
  const id = `order-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const orderNumber = generateOrderNumber();
  const now = new Date().toISOString();

  const order: Order = {
    id,
    orderNumber,
    customerName: orderData.customerName,
    phone: orderData.phone,
    whatsappNumber: orderData.whatsappNumber,
    email: orderData.email || '',
    state: orderData.state,
    city: orderData.city,
    deliveryAddress: orderData.deliveryAddress,
    items: orderData.items,
    subtotal: orderData.subtotal,
    deliveryFee: orderData.deliveryFee,
    totalAmount: orderData.totalAmount,
    paymentMethod: orderData.paymentMethod || 'cash_on_delivery',
    paymentStatus: orderData.paymentStatus || 'unpaid',
    status: orderData.status || 'pending',
    deliveryMode:
      orderData.deliveryMode ||
      (orderData.subtotal > FREE_DELIVERY_THRESHOLD ? 'free_delivery' : 'self_arranged'),
    channel: orderData.channel || 'online',
    salesChannel: orderData.salesChannel || (orderData.channel === 'offline' ? 'offline_pos' : 'online_store'),
    cashierName: orderData.cashierName,
    costAmount: orderData.costAmount,
    adSpendAmount: orderData.adSpendAmount,
    netProfit: orderData.netProfit,
    notes: orderData.notes || '',
    utmSource: orderData.utmSource,
    utmMedium: orderData.utmMedium,
    utmCampaign: orderData.utmCampaign,
    utmContent: orderData.utmContent,
    utmTerm: orderData.utmTerm,
    fbclid: orderData.fbclid,
    ttclid: orderData.ttclid,
    gclid: orderData.gclid,
    createdAt: now,
    updatedAt: now,
  };

  const cleanPayload = stripUndefined(order);

  // 1. Dual-write to BOTH Firestore (with automatic retry) AND Server Backup (/api/orders)
  // This guarantees orders submitted from Facebook/Instagram/TikTok mobile in-app browsers
  // or weak mobile networks are NEVER lost silently.
  const [firestoreOk, serverOk] = await Promise.all([
    writeOrderToFirestoreWithRetry(id, cleanPayload),
    writeOrderToServerBackup(cleanPayload),
  ]);

  // CRITICAL: If BOTH remote stores failed, throw an error so the checkout UI tells the buyer
  // to retry and NEVER fires a phantom Meta Purchase conversion for an unsaved order.
  if (!firestoreOk && !serverOk) {
    throw new Error(
      'Could not save your order to our server. Please check your internet connection and tap Submit again.'
    );
  }

  // 2. Cache locally once remote persistence is confirmed
  const cachedOrders = getLocalCache<Order[]>(STORAGE_KEY_ORDERS) || [...INITIAL_ORDERS];
  cachedOrders.unshift(order);
  setLocalCache(STORAGE_KEY_ORDERS, cachedOrders);

  // 3. Broadcast order creation event across components
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('boricart:order_created', { detail: order }));
    }
  } catch (e) {
    console.warn('Order event dispatch notice:', e);
  }

  // 4. Update product stock counts (and offlineSoldCount for manual offline sales)
  const syncProductInventoryOnSale = async () => {
    const cachedProducts = getLocalCache<Product[]>(STORAGE_KEY_PRODUCTS) || [];
    let cacheChanged = false;

    await Promise.allSettled(
      order.items.map(async (item) => {
        // Update local cache immediately
        const cachedIdx = cachedProducts.findIndex((p) => p.id === item.productId);
        if (cachedIdx >= 0) {
          const curProd = cachedProducts[cachedIdx];
          const nextStock = Math.max(0, (curProd.stockQuantity || 0) - item.quantity);
          const nextStatus: Product['stockStatus'] =
            nextStock === 0 ? 'out_of_stock' : nextStock <= 5 ? 'low_stock' : 'in_stock';
          const nextOfflineSold =
            order.channel === 'offline'
              ? (curProd.offlineSoldCount || 0) + item.quantity
              : curProd.offlineSoldCount;
          cachedProducts[cachedIdx] = {
            ...curProd,
            stockQuantity: nextStock,
            stockStatus: nextStatus,
            ...(nextOfflineSold !== undefined ? { offlineSoldCount: nextOfflineSold } : {}),
            updatedAt: now,
          };
          cacheChanged = true;
        }

        if (!firestoreOk) return;
        try {
          const prodRef = doc(db, PRODUCTS_COLLECTION, item.productId);
          const prodSnap = await getDoc(prodRef);
          if (prodSnap.exists()) {
            const pData = prodSnap.data();
            const currentStock = pData.stockQuantity || 0;
            const newStock = Math.max(0, currentStock - item.quantity);
            const newStatus = newStock === 0 ? 'out_of_stock' : newStock <= 5 ? 'low_stock' : 'in_stock';
            const updateFields: Record<string, any> = {
              stockQuantity: newStock,
              stockStatus: newStatus,
              updatedAt: now,
            };
            if (order.channel === 'offline') {
              updateFields.offlineSoldCount = (pData.offlineSoldCount || 0) + item.quantity;
            }
            await updateDoc(prodRef, updateFields);
          }
        } catch (e) {
          console.warn('Could not update stock for item:', item.productId, e);
        }
      })
    );

    if (cacheChanged) {
      setLocalCache(STORAGE_KEY_PRODUCTS, cachedProducts);
    }
  };

  if (order.channel === 'offline') {
    await syncProductInventoryOnSale();
  } else {
    void syncProductInventoryOnSale();
  }

  return order;
}

export async function getOrders(): Promise<Order[]> {
  const [firestoreResult, serverResult] = await Promise.allSettled([
    getDocs(collection(db, ORDERS_COLLECTION)),
    fetchServerBackupOrders(),
  ]);

  const firestoreOrders: Order[] = [];
  const firestoreIds = new Set<string>();
  if (firestoreResult.status === 'fulfilled') {
    firestoreResult.value.forEach((docSnap) => {
      const ord = { id: docSnap.id, ...(docSnap.data() as Omit<Order, 'id'>) };
      firestoreOrders.push(ord);
      firestoreIds.add(docSnap.id);
    });
  } else {
    console.warn('Error fetching orders from Firestore:', firestoreResult.reason);
  }

  const serverOrders: Order[] = serverResult.status === 'fulfilled' ? serverResult.value : [];

  // Silently backfill any server-backup orders that were blocked from reaching Firestore on the buyer's device
  if (firestoreResult.status === 'fulfilled' && serverOrders.length > 0) {
    for (const sOrder of serverOrders) {
      if (sOrder.id && !firestoreIds.has(sOrder.id)) {
        setDoc(doc(db, ORDERS_COLLECTION, sOrder.id), stripUndefined(sOrder)).catch(() => {
          // Ignore silent backfill failure
        });
      }
    }
  }

  const remoteCount = firestoreOrders.length + serverOrders.length;
  const cached = getLocalCache<Order[]>(STORAGE_KEY_ORDERS) || INITIAL_ORDERS;

  const merged =
    remoteCount > 0
      ? mergeOrderLists([serverOrders, firestoreOrders])
      : mergeOrderLists([cached]);

  setLocalCache(STORAGE_KEY_ORDERS, merged);
  return merged;
}

export function subscribeToOrders(onUpdate: (orders: Order[]) => void): () => void {
  let latestFirestoreOrders: Order[] = [];
  let latestServerOrders: Order[] = [];
  let hasFirestoreSnapshot = false;
  let stopped = false;

  const emitMerged = () => {
    if (stopped) return;
    const merged = mergeOrderLists([latestServerOrders, latestFirestoreOrders]);
    setLocalCache(STORAGE_KEY_ORDERS, merged);
    onUpdate(merged);
  };

  const syncServerOrders = async () => {
    const serverOrders = await fetchServerBackupOrders();
    if (stopped) return;
    latestServerOrders = serverOrders;

    // Backfill any server-only orders into Firestore once snapshot is active
    if (hasFirestoreSnapshot && serverOrders.length > 0) {
      const fsIds = new Set(latestFirestoreOrders.map((o) => o.id));
      for (const sOrder of serverOrders) {
        if (sOrder.id && !fsIds.has(sOrder.id)) {
          setDoc(doc(db, ORDERS_COLLECTION, sOrder.id), stripUndefined(sOrder)).catch(() => {});
        }
      }
    }

    emitMerged();
  };

  // Real-time Firestore listener
  const unsubFirestore = onSnapshot(
    collection(db, ORDERS_COLLECTION),
    (snapshot) => {
      if (stopped) return;
      hasFirestoreSnapshot = true;
      latestFirestoreOrders = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...(docSnap.data() as Omit<Order, 'id'>),
      }));
      emitMerged();
    },
    (err) => {
      console.warn('Firestore orders real-time listener notice:', err);
    }
  );

  // Initial server backup fetch + lightweight 15-second sync for server-only fallback orders
  syncServerOrders();
  const pollTimer = setInterval(syncServerOrders, 15000);

  return () => {
    stopped = true;
    unsubFirestore();
    clearInterval(pollTimer);
  };
}

export async function getOrderById(id: string): Promise<Order | null> {
  try {
    const docRef = doc(db, ORDERS_COLLECTION, id);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      return { id: docSnap.id, ...(docSnap.data() as Omit<Order, 'id'>) };
    }
  } catch (error) {
    console.warn('Error getting order by id from Firestore:', error);
  }

  const serverOrders = await fetchServerBackupOrders();
  const fromServer = serverOrders.find((o) => o.id === id || o.orderNumber === id);
  if (fromServer) return fromServer;

  const cached = getLocalCache<Order[]>(STORAGE_KEY_ORDERS) || INITIAL_ORDERS;
  return cached.find((o) => o.id === id || o.orderNumber === id) || null;
}

export async function updateOrderStatus(
  orderId: string,
  status: OrderStatus,
  paymentStatus?: PaymentStatus
): Promise<void> {
  const now = new Date().toISOString();

  // Update local cache immediately
  const cached = getLocalCache<Order[]>(STORAGE_KEY_ORDERS) || INITIAL_ORDERS;
  const target = cached.find((o) => o.id === orderId);
  if (target) {
    target.status = status;
    if (paymentStatus) {
      target.paymentStatus = paymentStatus;
    }
    target.updatedAt = now;
    setLocalCache(STORAGE_KEY_ORDERS, cached);
  }

  const updatePayload: Record<string, any> = {
    status,
    updatedAt: now,
  };
  if (paymentStatus) {
    updatePayload.paymentStatus = paymentStatus;
  }

  // Update in BOTH Firestore and server backup
  await Promise.allSettled([
    updateDoc(doc(db, ORDERS_COLLECTION, orderId), updatePayload).catch((error) => {
      console.warn('Error updating order status in Firestore:', error);
    }),
    fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, paymentStatus }),
    }).catch((error) => {
      console.warn('Error updating order status in server backup:', error);
    }),
  ]);
}

export async function deleteOrder(orderId: string): Promise<void> {
  // Remove from local cache
  const cached = getLocalCache<Order[]>(STORAGE_KEY_ORDERS) || INITIAL_ORDERS;
  const filtered = cached.filter((o) => o.id !== orderId);
  setLocalCache(STORAGE_KEY_ORDERS, filtered);

  // Delete from BOTH Firestore and server backup
  await Promise.allSettled([
    deleteDoc(doc(db, ORDERS_COLLECTION, orderId)).catch((error) => {
      console.warn('Error deleting order in Firestore:', error);
    }),
    fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
      method: 'DELETE',
    }).catch((error) => {
      console.warn('Error deleting order in server backup:', error);
    }),
  ]);
}

// =================== SETTINGS SERVICES ===================

export async function getStoreSettings(): Promise<StoreSettings> {
  try {
    const docRef = doc(db, SETTINGS_COLLECTION, 'general');
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      const data = docSnap.data() as StoreSettings;
      const merged = { ...DEFAULT_SETTINGS, ...data };
      setLocalCache(STORAGE_KEY_SETTINGS, merged);
      return merged;
    }
    // Check local cache
    const cached = getLocalCache<StoreSettings>(STORAGE_KEY_SETTINGS);
    if (cached) return cached;

    // Save default settings
    await setDoc(docRef, stripUndefined(DEFAULT_SETTINGS));
    setLocalCache(STORAGE_KEY_SETTINGS, DEFAULT_SETTINGS);
    return DEFAULT_SETTINGS;
  } catch (error) {
    console.warn('Error loading store settings from Firestore, using cache:', error);
    return getLocalCache<StoreSettings>(STORAGE_KEY_SETTINGS) || DEFAULT_SETTINGS;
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

  // 2. Fallback to Express server media endpoint (/api/upload-media -> /uploads/...)
  const serverRes = await fetch('/api/upload-media', {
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

    // Cache defaults locally
    setLocalCache(STORAGE_KEY_CATEGORIES, INITIAL_CATEGORIES);
    setLocalCache(STORAGE_KEY_PRODUCTS, prodsToSeed);
    setLocalCache(STORAGE_KEY_SETTINGS, DEFAULT_SETTINGS);
    setLocalCache(STORAGE_KEY_STAFF, INITIAL_STAFF);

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

    // 5. Seed initial staff & roles
    for (const staff of INITIAL_STAFF) {
      await setDoc(doc(db, ADMINS_COLLECTION, staff.id), stripUndefined(staff));
    }

    markDatabaseAsSeeded();
    console.log('Boricart database seeded with initial catalog and staff.');
  } catch (error) {
    console.warn('Database seeding notice (using local defaults):', error);
  } finally {
    isSeedingInProgress = false;
  }
}

// =================== STAFF & ACCESS PRIVILEGES SERVICES ===================

export async function getStaffMembers(): Promise<AdminUser[]> {
  try {
    const snapshot = await getDocs(collection(db, ADMINS_COLLECTION));
    if (snapshot.empty) {
      const cached = getLocalCache<AdminUser[]>(STORAGE_KEY_STAFF);
      if (cached && cached.length > 0) return cached;

      for (const staff of INITIAL_STAFF) {
        await setDoc(doc(db, ADMINS_COLLECTION, staff.id), stripUndefined(staff));
      }
      setLocalCache(STORAGE_KEY_STAFF, INITIAL_STAFF);
      return INITIAL_STAFF;
    }
    const staffList: AdminUser[] = [];
    snapshot.forEach((docSnap) => {
      staffList.push({ id: docSnap.id, ...(docSnap.data() as Omit<AdminUser, 'id'>) });
    });

    setLocalCache(STORAGE_KEY_STAFF, staffList);
    return staffList;
  } catch (error) {
    console.warn('Error loading staff members, using cache:', error);
    return getLocalCache<AdminUser[]>(STORAGE_KEY_STAFF) || INITIAL_STAFF;
  }
}

export async function saveStaffMember(
  memberData: Partial<AdminUser> & { name: string; email: string; role: AdminRole }
): Promise<AdminUser> {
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

  // 1. Update local cache
  const cachedStaff = getLocalCache<AdminUser[]>(STORAGE_KEY_STAFF) || [...INITIAL_STAFF];
  const existingIdx = cachedStaff.findIndex((s) => s.id === id || s.email.toLowerCase() === staffMember.email.toLowerCase());
  if (existingIdx >= 0) {
    cachedStaff[existingIdx] = { ...cachedStaff[existingIdx], ...staffMember };
  } else {
    cachedStaff.push(staffMember);
  }
  setLocalCache(STORAGE_KEY_STAFF, cachedStaff);

  // 2. Persist to Firestore
  try {
    const cleanPayload = stripUndefined(staffMember);
    await setDoc(doc(db, ADMINS_COLLECTION, id), cleanPayload);
  } catch (error) {
    console.warn('Firestore staff write warning:', error);
  }

  return staffMember;
}

export async function deleteStaffMember(id: string): Promise<void> {
  const cachedStaff = getLocalCache<AdminUser[]>(STORAGE_KEY_STAFF) || [...INITIAL_STAFF];
  setLocalCache(STORAGE_KEY_STAFF, cachedStaff.filter((s) => s.id !== id));

  try {
    await deleteDoc(doc(db, ADMINS_COLLECTION, id));
  } catch (error) {
    console.warn('Firestore staff delete warning:', error);
  }
}

export async function updateStaffStatus(id: string, status: 'active' | 'suspended'): Promise<void> {
  const cachedStaff = getLocalCache<AdminUser[]>(STORAGE_KEY_STAFF) || [...INITIAL_STAFF];
  const member = cachedStaff.find((s) => s.id === id);
  if (member) {
    member.status = status;
    setLocalCache(STORAGE_KEY_STAFF, cachedStaff);
  }

  try {
    await updateDoc(doc(db, ADMINS_COLLECTION, id), { status });
  } catch (error) {
    console.warn('Firestore staff status update warning:', error);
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

export async function getPageVisits(maxRecords = 2500): Promise<PageVisit[]> {
  const localVisits = getLocalCache<PageVisit[]>(STORAGE_KEY_VISITS) || [];
  try {
    const q = query(
      collection(db, VISITS_COLLECTION),
      orderBy('createdAt', 'desc'),
      limit(maxRecords)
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

    return remoteVisits;
  } catch (error) {
    console.warn('Error fetching page visits from Firestore, using local cache:', error);
    return localVisits;
  }
}
