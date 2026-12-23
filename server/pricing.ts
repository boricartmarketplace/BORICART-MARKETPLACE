import { DEFAULT_SETTINGS } from '../src/data/initialCatalog';
import {
  FREE_DELIVERY_THRESHOLD,
  STANDARD_SINGLE_DELIVERY_FEE,
  NIGERIAN_STATES,
} from '../src/constants/deliveryConstants';
import { isApprovedBundleProduct } from '../src/constants/deliveryPolicy';
import type { OrderItem, Product, StoreSettings } from '../src/types';

export { FREE_DELIVERY_THRESHOLD, STANDARD_SINGLE_DELIVERY_FEE };

const VALID_NIGERIAN_STATES = new Set<string>(NIGERIAN_STATES);

const PRIVATE_PRODUCT_FIELDS = [
  'costPrice',
  'sourcingType',
  'importedCostPrice',
  'localCostPrice',
  'adSpend',
  'offlinePrice',
  'offlineSoldCount',
] as const;

/**
 * Strips private cost, margin, sourcing, and offline sales fields from a product
 * before returning it to public clients or storing it in public metadata caches.
 */
export function sanitizePublicProduct<T extends Record<string, any>>(product: T): Partial<T> {
  if (!product || typeof product !== 'object') return product;
  const copy: Record<string, any> = { ...product };
  for (const field of PRIVATE_PRODUCT_FIELDS) {
    delete copy[field];
  }
  return copy as Partial<T>;
}

export function isValidNigerianState(state: string): boolean {
  const clean = (state || '').trim();
  return VALID_NIGERIAN_STATES.has(clean);
}

export interface ServerDeliveryPolicyResult {
  threshold: number;
  deliveryMode: 'free_delivery' | 'self_arranged';
  deliveryFee: number;
  deliveryDiscountPercent: number;
  shortLabel: string;
}

export function resolveLocationDeliveryFee(
  _state: string,
  _settings?: Partial<StoreSettings> | null,
  product?: Partial<Product> | null
): number {
  if (
    typeof product?.deliveryFeeOverride === 'number' &&
    Number.isFinite(product.deliveryFeeOverride) &&
    product.deliveryFeeOverride >= 0
  ) {
    return Math.round(product.deliveryFeeOverride);
  }

  return STANDARD_SINGLE_DELIVERY_FEE;
}

export function evaluateServerDeliveryPolicy(
  subtotal: number,
  settings: Partial<StoreSettings> | null | undefined,
  product: Partial<Product> | null | undefined,
  state: string
): ServerDeliveryPolicyResult {
  const effectiveSettings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const threshold =
    effectiveSettings.freeDeliveryThreshold &&
    effectiveSettings.freeDeliveryThreshold > 0 &&
    effectiveSettings.freeDeliveryThreshold !== 15000
      ? effectiveSettings.freeDeliveryThreshold
      : FREE_DELIVERY_THRESHOLD;

  const isBundleFree = isApprovedBundleProduct(product);

  const hasCustomProductFee =
    typeof product?.deliveryFeeOverride === 'number' &&
    Number.isFinite(product.deliveryFeeOverride) &&
    product.deliveryFeeOverride >= 0 &&
    !isBundleFree;

  const rawDiscountPct = isBundleFree
    ? 100
    : typeof product?.deliveryDiscountPercent === 'number' &&
      Number.isFinite(product.deliveryDiscountPercent)
    ? product.deliveryDiscountPercent
    : !hasCustomProductFee &&
      typeof effectiveSettings.deliveryDiscountPercent === 'number' &&
      Number.isFinite(effectiveSettings.deliveryDiscountPercent)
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
    isBundleFree ||
    discountPct >= 100 ||
    (!hasCustomProductFee && subtotal >= threshold);

  if (qualifiesForFreeDelivery) {
    return {
      threshold,
      deliveryMode: 'free_delivery',
      deliveryFee: 0,
      deliveryDiscountPercent: 100,
      shortLabel: '100% FREE Nationwide Doorstep Delivery',
    };
  }

  const discountTag =
    discountPct === 90
      ? 'Pay Only 10% of Delivery Fee (90% Free)'
      : discountPct > 0
      ? `${discountPct}% Free Delivery`
      : '';

  return {
    threshold,
    deliveryMode: 'self_arranged',
    deliveryFee: adjustedFee,
    deliveryDiscountPercent: discountPct,
    shortLabel:
      adjustedFee > 0
        ? discountTag
          ? `Nationwide Doorstep Delivery — ${discountTag} (₦${adjustedFee.toLocaleString('en-NG')})`
          : `Flat Nationwide Doorstep Delivery (₦${adjustedFee.toLocaleString('en-NG')})`
        : 'Flat Nationwide Doorstep Delivery',
  };
}

export function evaluateServerCartDeliveryPolicy(
  products: Product[],
  subtotal: number,
  settings: Partial<StoreSettings> | null | undefined,
  state: string
): ServerDeliveryPolicyResult {
  if (!products.length) {
    return evaluateServerDeliveryPolicy(subtotal, settings, null, state);
  }
  let best: ServerDeliveryPolicyResult | null = null;
  for (const product of products) {
    const candidate = evaluateServerDeliveryPolicy(subtotal, settings, product, state);
    if (!best || candidate.deliveryFee < best.deliveryFee) {
      best = candidate;
    }
  }
  return best || evaluateServerDeliveryPolicy(subtotal, settings, null, state);
}

export interface RawCheckoutItem {
  productId: string;
  quantity: number;
  packageId?: string;
  packageTitle?: string;
}

export interface PricedPublicOrderResult {
  items: OrderItem[];
  subtotal: number;
  deliveryFee: number;
  deliveryMode: 'free_delivery' | 'self_arranged';
  deliveryShortLabel: string;
  totalAmount: number;
  costAmount: number;
  adSpendAmount: number;
  netProfit: number;
}

export function resolveUnitCost(product: Product): number {
  if (typeof product.costPrice === 'number' && Number.isFinite(product.costPrice) && product.costPrice > 0) {
    return product.costPrice;
  }
  if (product.sourcingType === 'locally_sourced' && typeof product.localCostPrice === 'number' && product.localCostPrice > 0) {
    return product.localCostPrice;
  }
  if (typeof product.importedCostPrice === 'number' && product.importedCostPrice > 0) {
    return product.importedCostPrice;
  }
  if (typeof product.localCostPrice === 'number' && product.localCostPrice > 0) {
    return product.localCostPrice;
  }
  return 0;
}

/**
 * Authoritatively prices a public checkout order against the server catalog.
 * Ignores any client-supplied prices, subtotals, delivery fees, cost, profit, or gifts.
 */
export function pricePublicOrder(
  rawItems: unknown,
  findProduct: (idOrSlug: string) => Product | null,
  state: string,
  settings?: Partial<StoreSettings> | null
): { ok: true; data: PricedPublicOrderResult } | { ok: false; error: string } {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, error: 'Order must include at least one valid product.' };
  }
  if (rawItems.length > 25) {
    return { ok: false, error: 'Too many line items in a single order.' };
  }

  const pricedItems: OrderItem[] = [];
  const matchedProducts: Product[] = [];
  let subtotal = 0;
  let costAmount = 0;
  let adSpendAmount = 0;
  let packageGrantsFreeDelivery = false;

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') {
      return { ok: false, error: 'Invalid order item format.' };
    }
    const item = raw as Record<string, any>;
    const productId = typeof item.productId === 'string' ? item.productId.trim() : '';
    const quantity = Number(item.quantity);

    if (!productId || productId.length > 128) {
      return { ok: false, error: 'Invalid product identifier.' };
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      return { ok: false, error: 'Item quantity must be a whole number between 1 and 50.' };
    }

    const product = findProduct(productId);
    if (!product || product.status === 'draft') {
      return { ok: false, error: `Selected product is unavailable (${productId}).` };
    }

    const baseUnitPrice =
      typeof product.promotionalPrice === 'number' && product.promotionalPrice > 0
        ? product.promotionalPrice
        : Number(product.regularPrice) || 0;

    if (!Number.isFinite(baseUnitPrice) || baseUnitPrice <= 0) {
      return { ok: false, error: `Product pricing is unavailable (${product.name}).` };
    }

    let unitPrice = baseUnitPrice;
    let packageTitle: string | undefined;
    let gift: string | undefined;
    let lineTotal: number;

    const requestedPackageId = typeof item.packageId === 'string' ? item.packageId.trim() : '';
    const requestedPackageTitle =
      typeof item.packageTitle === 'string' ? item.packageTitle.trim().slice(0, 120) : '';

    // Check authoritative package offer if product uses tiered offers
    const offers = Array.isArray(product.packageOffers) ? product.packageOffers : [];
    const matchedOffer =
      product.offerMode !== 'single' && offers.length > 0
        ? offers.find(
            (o) =>
              (requestedPackageId && o.id === requestedPackageId) ||
              (!requestedPackageId &&
                requestedPackageTitle &&
                o.title &&
                o.title.toLowerCase() === requestedPackageTitle.toLowerCase() &&
                o.units === quantity)
          )
        : undefined;

    if (matchedOffer && Number.isFinite(matchedOffer.price) && matchedOffer.price > 0 && matchedOffer.units > 0) {
      const units = matchedOffer.units;
      unitPrice = Math.round(matchedOffer.price / units);
      lineTotal = Math.round(matchedOffer.price);
      packageTitle = matchedOffer.title;
      gift = matchedOffer.gift || undefined;
      if (matchedOffer.isFreeDelivery) {
        packageGrantsFreeDelivery = true;
      }
      const effectiveQty = units;
      costAmount += resolveUnitCost(product) * effectiveQty;
      adSpendAmount += (Number(product.adSpend) || 0) * effectiveQty;

      pricedItems.push({
        productId: product.id,
        productName: `${product.name} (${matchedOffer.title})`.slice(0, 220),
        productImage: product.mainImage || '',
        price: unitPrice,
        quantity: effectiveQty,
        sku: product.sku,
        ...(packageTitle ? { packageTitle } : {}),
        ...(gift ? { gift } : {}),
      });
    } else {
      lineTotal = Math.round(unitPrice * quantity);
      const isBundle = product.productType === 'bundle' || product.offerMode === 'bundle';
      costAmount += resolveUnitCost(product) * quantity;
      adSpendAmount += (Number(product.adSpend) || 0) * quantity;

      pricedItems.push({
        productId: product.id,
        productName: `${product.name}${isBundle ? ' (Bundle Pack)' : ''}`.slice(0, 220),
        productImage: product.mainImage || '',
        price: Math.round(unitPrice),
        quantity,
        sku: product.sku,
        packageTitle: isBundle ? 'Bundle Offer' : 'Single Offer',
      });
    }

    subtotal += lineTotal;
    matchedProducts.push(product);
  }

  let policy = evaluateServerCartDeliveryPolicy(matchedProducts, subtotal, settings, state);
  if (packageGrantsFreeDelivery) {
    policy = {
      ...policy,
      deliveryMode: 'free_delivery',
      deliveryFee: 0,
      deliveryDiscountPercent: 100,
      shortLabel: '100% FREE Nationwide Doorstep Delivery',
    };
  }

  const totalAmount = Math.round(subtotal + policy.deliveryFee);
  const netProfit = Math.round(subtotal - costAmount - adSpendAmount);

  return {
    ok: true,
    data: {
      items: pricedItems,
      subtotal: Math.round(subtotal),
      deliveryFee: Math.round(policy.deliveryFee),
      deliveryMode: policy.deliveryMode,
      deliveryShortLabel: policy.shortLabel,
      totalAmount,
      costAmount: Math.round(costAmount),
      adSpendAmount: Math.round(adSpendAmount),
      netProfit,
    },
  };
}

/**
 * Authoritatively computes totals and profit for staff-submitted offline POS sales.
 * Staff may supply a custom walk-in selling price per item (finite, >= 0), while COGS,
 * ad spend, subtotal, totalAmount, and netProfit are always computed server-side.
 */
export function priceOfflinePosOrder(
  rawItems: unknown,
  findProduct: (idOrSlug: string) => Product | null
):
  | {
      ok: true;
      data: {
        items: OrderItem[];
        subtotal: number;
        totalAmount: number;
        costAmount: number;
        adSpendAmount: number;
        netProfit: number;
      };
    }
  | { ok: false; error: string } {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, error: 'Offline sale must include at least one item.' };
  }
  if (rawItems.length > 50) {
    return { ok: false, error: 'Too many line items in a single offline sale.' };
  }

  const pricedItems: OrderItem[] = [];
  let subtotal = 0;
  let costAmount = 0;
  let adSpendAmount = 0;

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') {
      return { ok: false, error: 'Invalid POS item format.' };
    }
    const item = raw as Record<string, any>;
    const productId = typeof item.productId === 'string' ? item.productId.trim() : '';
    const quantity = Number(item.quantity);
    if (!productId || productId.length > 128) {
      return { ok: false, error: 'Invalid product identifier in POS sale.' };
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 500) {
      return { ok: false, error: 'POS quantity must be a whole number between 1 and 500.' };
    }

    const product = findProduct(productId);
    if (!product) {
      return { ok: false, error: `Unknown product in POS sale (${productId}).` };
    }

    const defaultPrice =
      (typeof product.offlinePrice === 'number' && product.offlinePrice > 0
        ? product.offlinePrice
        : product.promotionalPrice || product.regularPrice) || 0;
    const requestedPrice =
      item.price !== undefined && item.price !== null ? Number(item.price) : defaultPrice;

    if (!Number.isFinite(requestedPrice) || requestedPrice < 0 || requestedPrice > 50_000_000) {
      return { ok: false, error: `Invalid unit selling price for ${product.name}.` };
    }

    const unitPrice = Math.round(requestedPrice);
    const unitCost = resolveUnitCost(product);
    const unitAdSpend = Number(product.adSpend) || 0;

    subtotal += unitPrice * quantity;
    costAmount += unitCost * quantity;
    adSpendAmount += unitAdSpend * quantity;

    pricedItems.push({
      productId: product.id,
      productName: product.name.slice(0, 220),
      productImage: product.mainImage || '',
      price: unitPrice,
      costPrice: unitCost,
      adSpend: unitAdSpend,
      quantity,
      sku: product.sku,
    });
  }

  return {
    ok: true,
    data: {
      items: pricedItems,
      subtotal: Math.round(subtotal),
      totalAmount: Math.round(subtotal),
      costAmount: Math.round(costAmount),
      adSpendAmount: Math.round(adSpendAmount),
      netProfit: Math.round(subtotal - costAmount - adSpendAmount),
    },
  };
}
