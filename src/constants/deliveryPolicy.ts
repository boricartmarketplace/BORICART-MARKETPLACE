import { Product, StoreSettings } from '../types';
import {
  FREE_DELIVERY_THRESHOLD,
  STANDARD_SINGLE_DELIVERY_FEE,
} from './deliveryConstants';

export { FREE_DELIVERY_THRESHOLD, STANDARD_SINGLE_DELIVERY_FEE };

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

export function isApprovedBundleProduct(product?: Partial<Product> | null): boolean {
  if (!product) return false;
  return (
    Boolean(product.isFreeDelivery) ||
    product.productType === 'bundle' ||
    product.offerMode === 'bundle' ||
    Boolean(Array.isArray(product.bundleItems) && product.bundleItems.length > 0)
  );
}

/**
 * Resolves the standard flat ₦5,000 delivery fee for Single Offers across all 36 Nigerian states
 * and FCT - Abuja (and when no state is selected), unless a specific per-product override exists.
 */
export function resolveLocationDeliveryFee(
  _state: string = '',
  _settings?: StoreSettings | null,
  product?: Product | null
): number {
  if (
    typeof product?.deliveryFeeOverride === 'number' &&
    !Number.isNaN(product.deliveryFeeOverride) &&
    product.deliveryFeeOverride >= 0
  ) {
    return Math.round(product.deliveryFeeOverride);
  }

  return STANDARD_SINGLE_DELIVERY_FEE;
}

/**
 * Evaluates Boricart's nationwide online doorstep delivery arrangement:
 * - Approved Bundle Offers or Single Offer orders of ₦25,000 or above qualify for FREE Nationwide Delivery (₦0).
 * - Single Offer orders below ₦25,000 pay the flat ₦5,000 nationwide delivery fee across all 36 states & FCT Abuja
 *   (subject to any explicit product-level discount/override).
 */
export function evaluateDeliveryPolicy(
  subtotal: number = 0,
  settings?: StoreSettings | null,
  product?: Product | null,
  state: string = ''
): DeliveryPolicyResult {
  const effectiveSettings = settings || null;
  const threshold =
    effectiveSettings?.freeDeliveryThreshold &&
    effectiveSettings.freeDeliveryThreshold > 0 &&
    effectiveSettings.freeDeliveryThreshold !== 15000
      ? effectiveSettings.freeDeliveryThreshold
      : FREE_DELIVERY_THRESHOLD;

  const isBundleFree = isApprovedBundleProduct(product);

  const hasCustomProductFee =
    typeof product?.deliveryFeeOverride === 'number' &&
    !Number.isNaN(product.deliveryFeeOverride) &&
    product.deliveryFeeOverride >= 0 &&
    !isBundleFree;

  const rawDiscountPct = isBundleFree
    ? 100
    : typeof product?.deliveryDiscountPercent === 'number' &&
      !Number.isNaN(product.deliveryDiscountPercent)
    ? product.deliveryDiscountPercent
    : !hasCustomProductFee &&
      typeof effectiveSettings?.deliveryDiscountPercent === 'number' &&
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
    isBundleFree ||
    discountPct >= 100 ||
    (!hasCustomProductFee && subtotal >= threshold);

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
        isBundleFree || discountPct >= 100
          ? '100% Free Nationwide Doorstep Delivery'
          : `Free Nationwide Delivery Unlocked (₦${threshold.toLocaleString('en-NG')}+)`,
      explanation:
        isBundleFree || discountPct >= 100
          ? 'This offer includes 100% FREE Boricart Nationwide Doorstep Delivery anywhere in Nigeria.'
          : `Your order of ₦${threshold.toLocaleString('en-NG')} or above qualifies for FREE Boricart Nationwide Doorstep Delivery to your address.`,
    };
  }

  const amountNeeded = Math.max(0, threshold - Math.max(0, subtotal));
  const deliveryFee = adjustedFee;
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
          ? `Nationwide Doorstep Delivery — ${discountTag} (₦${deliveryFee.toLocaleString('en-NG')})`
          : `Flat Nationwide Doorstep Delivery (₦${deliveryFee.toLocaleString('en-NG')})`
        : 'Flat Nationwide Doorstep Delivery',
    badgeLabel:
      deliveryFee > 0
        ? discountTag
          ? `${discountTag} • Nationwide Delivery: ₦${deliveryFee.toLocaleString('en-NG')} (was ₦${baseLocationFee.toLocaleString('en-NG')})`
          : `Flat Nationwide Delivery: ₦${deliveryFee.toLocaleString('en-NG')} • Free at ₦${threshold.toLocaleString('en-NG')}+`
        : `Orders below ₦${threshold.toLocaleString('en-NG')}: Nationwide Delivery`,
    explanation:
      deliveryFee > 0
        ? discountTag
          ? `${discountTag} applied! Nationwide doorstep delivery is only ₦${deliveryFee.toLocaleString('en-NG')} (instead of ₦${baseLocationFee.toLocaleString('en-NG')}). Add ₦${amountNeeded.toLocaleString('en-NG')} more (to reach ₦${threshold.toLocaleString('en-NG')}+) for 100% FREE delivery!`
          : `Flat ₦${deliveryFee.toLocaleString('en-NG')} nationwide doorstep delivery applies across all 36 states & FCT Abuja for Single Offers below ₦${threshold.toLocaleString('en-NG')}. Add ₦${amountNeeded.toLocaleString('en-NG')} more (to reach ₦${threshold.toLocaleString('en-NG')}+) to unlock FREE Nationwide Delivery!`
        : `We bring your order right to your doorstep nationwide! Add ₦${amountNeeded.toLocaleString('en-NG')} more (to reach ₦${threshold.toLocaleString('en-NG')}+) to enjoy FREE Nationwide Doorstep Delivery.`,
  };
}

/**
 * Evaluates delivery policy for a multi-item cart, picking the most generous
 * delivery rule among the cart items (e.g. if an approved bundle or 100% free-delivery item is included).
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

// Calculate flat nationwide delivery fee respecting >= ₦25,000 Free Delivery and approved bundles
export function calculateDeliveryFee(
  state: string = '',
  settings?: StoreSettings | null,
  subtotal: number = 0,
  product?: Product | null
): number {
  const policy = evaluateDeliveryPolicy(subtotal, settings, product, state);
  return policy.deliveryFee;
}
