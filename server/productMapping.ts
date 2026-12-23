import type { OrderOfferType, OrderSourceDomain, Product } from '../src/types';

export interface ProductSourceMappingRule {
  externalKey: string;
  productId: string;
  allowedSources: OrderSourceDomain[];
  offerType: OrderOfferType;
  allowedPackageIds?: string[];
  requirePackageOffer?: boolean;
  /** When true, signed intake rejects (400 PRICE_MISMATCH) if client sends conflicting unit/subtotal/delivery/total amounts */
  rejectClientPriceMismatch?: boolean;
  /** When true, atomic pack inventory reservation is enforced (fails closed if schema ambiguous or insufficient stock) */
  packInventoryRequired?: boolean;
  /** Optional enforced currency code (e.g. 'NGN') */
  expectedCurrency?: 'NGN';
  /** Optional product-specific payment term policy */
  paymentTermPolicy?: 'quickwipe_cod_or_deposit';
  label: string;
}

/**
 * Explicit source & offer separation table:
 * - boricart.com.ng: public marketplace single items & marketplace bundles
 * - shopatboricart.com.ng: premium sales-page bundle offers (multi-unit / tiered packages)
 *
 * Unknown external mappings are rejected fail-closed so premium bundle prices
 * cannot leak onto marketplace single orders (and vice-versa).
 */
export const DEFAULT_SOURCE_MAPPINGS: ProductSourceMappingRule[] = [
  {
    externalKey: 'mold-remover-gel-premium-bundle',
    productId: 'bori-mold-remover-gel',
    allowedSources: ['shopatboricart.com.ng'],
    offerType: 'premium_bundle',
    requirePackageOffer: true,
    label: 'Mold Remover Gel — Premium Bundle Offer',
  },
  {
    externalKey: 'spin-scrubber-pro-premium-bundle',
    productId: 'bori-spin-scrubber',
    allowedSources: ['shopatboricart.com.ng'],
    offerType: 'premium_bundle',
    requirePackageOffer: false,
    label: 'Spin Scrubber Pro — Premium Bundle Offer',
  },
];

export function resolveMarketplaceOfferType(product: Product, hasMatchedTierPackage: boolean): OrderOfferType {
  if (
    hasMatchedTierPackage ||
    product.productType === 'bundle' ||
    product.offerMode === 'bundle' ||
    (Array.isArray(product.bundleItems) && product.bundleItems.length > 0)
  ) {
    return 'marketplace_bundle';
  }
  return 'single';
}

export function resolveSourceMapping(
  externalKey: string,
  sourceDomain: OrderSourceDomain,
  packageId: string | undefined,
  findProduct: (idOrSlug: string) => Product | null,
  customMappings: ProductSourceMappingRule[] = DEFAULT_SOURCE_MAPPINGS
):
  | { ok: true; product: Product; offerType: OrderOfferType; mapping: ProductSourceMappingRule }
  | { ok: false; error: string } {
  const cleanKey = (externalKey || '').trim().toLowerCase();
  if (!cleanKey) {
    return { ok: false, error: 'Missing externalOfferKey / product mapping key.' };
  }

  const rule = customMappings.find((m) => m.externalKey.toLowerCase() === cleanKey);
  if (!rule) {
    return {
      ok: false,
      error: `Unmapped external offer key "${cleanKey}". Register it in server product mappings first.`,
    };
  }

  if (!rule.allowedSources.includes(sourceDomain)) {
    return {
      ok: false,
      error: `Offer "${cleanKey}" is not authorized for source domain "${sourceDomain}".`,
    };
  }

  const product = findProduct(rule.productId);
  if (!product || product.status === 'draft') {
    return { ok: false, error: `Mapped product "${rule.productId}" is unavailable.` };
  }

  if (rule.requirePackageOffer) {
    const offers = Array.isArray(product.packageOffers) ? product.packageOffers : [];
    const foundPkg = packageId
      ? offers.find((o) => String(o.id) === String(packageId))
      : undefined;
    if (!foundPkg) {
      return {
        ok: false,
        error: `Offer "${cleanKey}" requires a valid server-configured bundle packageId.`,
      };
    }
    if (
      rule.allowedPackageIds &&
      rule.allowedPackageIds.length > 0 &&
      !rule.allowedPackageIds.includes(String(foundPkg.id))
    ) {
      return {
        ok: false,
        error: `Package "${packageId}" is not allowed for "${cleanKey}".`,
      };
    }
  }

  return { ok: true, product, offerType: rule.offerType, mapping: rule };
}
