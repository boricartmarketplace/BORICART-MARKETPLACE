import type { Product } from '../src/types';
import {
  QUICKWIPE_CONFIRMED_OFFERS,
  QUICKWIPE_CURRENCY,
  QUICKWIPE_PILOT_PRODUCT_ID,
  QUICKWIPE_PILOT_SLUG,
  isQuickWipeFullPodEligible,
  resolveQuickWipePaymentTerm,
} from './quickwipePilot';

/**
 * Server-authoritative Native Premium Bundle Registry (boricart.com.ng/offers/:slug)
 *
 * - Strictly separate from `custom_products_cache.json`, regular Single Offers,
 *   and existing shopatboricart.com.ng WordPress / Sniper CRM campaigns.
 * - Production is FAIL-CLOSED by default:
 *     * ENABLE_NATIVE_BUNDLES === 'true'
 *     * NATIVE_BUNDLES_FIRESTORE_STAGING_VERIFIED === 'true'
 *   Offers marked `devPreviewOnly: true` (such as SP-6 preview draft) ALSO require
 *   explicit per-offer approval flags (`ENABLE_NATIVE_BUNDLE_<SLUG>=true` and
 *   `NATIVE_BUNDLE_<SLUG>_STAGING_VERIFIED=true`) before production can serve them.
 * - Never silently creates or seeds inventory records.
 */

export interface NativeBundlePackageServerSpec {
  packageId: string;
  title: string;
  units: number;
  priceNgn: number;
  isFreeDelivery: true;
}

export interface NativeBundlePaymentTermResolution {
  paymentTerm: 'cod_full' | 'deposit_required';
  depositRequired: boolean;
  depositStatus: 'not_required' | 'pending';
  /** ALWAYS null unless explicitly entered later in CRM; never invented or auto-charged. */
  depositAmount: null;
  dispatchConfirmationRequired: boolean;
  dispatchFeasibilityNote?: string;
  note: string;
}

export interface NativeBundleServerSpec {
  slug: string;
  productId: string;
  productSlug: string;
  name: string;
  sku: string;
  categoryName: string;
  stockUnit: 'pack' | 'tube';
  crmSourceTag: string;
  orderNumberPrefix: string;
  currency: 'NGN';
  freeDelivery: true;
  packages: NativeBundlePackageServerSpec[];
  paymentTermPolicy:
    | 'quickwipe_cod_or_deposit'
    | 'sp6_nationwide_pod_confirm_outside_preferred';
  pilotOnly: boolean;
  /** When true, offer is a development preview draft and stays locked in production even if ENABLE_NATIVE_BUNDLES=true. */
  devPreviewOnly: boolean;
}

export const SP6_NATIVE_PRODUCT_ID = 'preview-sp6-toothpaste';
export const SP6_NATIVE_SLUG = 'sp6';
export const SP6_NATIVE_PRODUCT_SLUG = 'sp6-probiotic-toothpaste-bundle';
export const SP6_NATIVE_SKU = 'SP6-NATIVE-DRAFT';
export const SP6_CRM_SOURCE_TAG = 'native_sp6_preview';

export const SP6_CONFIRMED_OFFERS: NativeBundlePackageServerSpec[] = [
  {
    packageId: 'sp6-10-tubes',
    title: 'SP-6 10 Tubes Bundle',
    units: 10,
    priceNgn: 44000,
    isFreeDelivery: true,
  },
  {
    packageId: 'sp6-6-tubes',
    title: 'SP-6 6 Tubes Bundle',
    units: 6,
    priceNgn: 34000,
    isFreeDelivery: true,
  },
  {
    packageId: 'sp6-3-tubes',
    title: 'SP-6 3 Tubes Bundle',
    units: 3,
    priceNgn: 23000,
    isFreeDelivery: true,
  },
];

export const NATIVE_BUNDLE_REGISTRY: Record<string, NativeBundleServerSpec> = {
  quickwipe: {
    slug: 'quickwipe',
    productId: QUICKWIPE_PILOT_PRODUCT_ID,
    productSlug: QUICKWIPE_PILOT_SLUG,
    name: 'QuickWipe Shoe Cleaning Wipes (Bundle Offer)',
    sku: 'QW-NATIVE-BUNDLE',
    categoryName: 'Cleaning',
    stockUnit: 'pack',
    crmSourceTag: 'native_quickwipe_pilot',
    orderNumberPrefix: 'BN',
    currency: QUICKWIPE_CURRENCY,
    freeDelivery: true,
    packages: QUICKWIPE_CONFIRMED_OFFERS.map((o) => ({
      packageId: o.packageId,
      title: o.title,
      units: o.packs,
      priceNgn: o.priceNgn,
      isFreeDelivery: true,
    })),
    paymentTermPolicy: 'quickwipe_cod_or_deposit',
    pilotOnly: true,
    devPreviewOnly: false,
  },
  sp6: {
    slug: SP6_NATIVE_SLUG,
    productId: SP6_NATIVE_PRODUCT_ID,
    productSlug: SP6_NATIVE_PRODUCT_SLUG,
    name: 'SP-6 Probiotic Toothpaste (Bundle Preview Draft)',
    sku: SP6_NATIVE_SKU,
    categoryName: 'Beauty & Personal Care',
    stockUnit: 'tube',
    crmSourceTag: SP6_CRM_SOURCE_TAG,
    orderNumberPrefix: 'SP6N',
    currency: 'NGN',
    freeDelivery: true,
    packages: SP6_CONFIRMED_OFFERS,
    paymentTermPolicy: 'sp6_nationwide_pod_confirm_outside_preferred',
    pilotOnly: true,
    devPreviewOnly: true,
  },
};

export function resolveNativeBundleSpec(slug: string): NativeBundleServerSpec | null {
  const clean = String(slug || '').trim().toLowerCase();
  return NATIVE_BUNDLE_REGISTRY[clean] || null;
}

export function isNativeBundlesEnabledServer(
  env: NodeJS.ProcessEnv = process.env,
  spec?: NativeBundleServerSpec
): boolean {
  const isProd = env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production';
  if (isProd) {
    if (env.ENABLE_NATIVE_BUNDLES !== 'true') return false;
    if (spec?.devPreviewOnly) {
      const slugKey = spec.slug.toUpperCase().replace(/[^A-Z0-9]/g, '_');
      return env[`ENABLE_NATIVE_BUNDLE_${slugKey}`] === 'true';
    }
    return true;
  }
  if (env.ENABLE_NATIVE_BUNDLES === 'false') {
    return false;
  }
  if (spec) {
    const slugKey = spec.slug.toUpperCase().replace(/[^A-Z0-9]/g, '_');
    if (env[`ENABLE_NATIVE_BUNDLE_${slugKey}`] === 'false') {
      return false;
    }
  }
  return true;
}

export function isNativeBundlesStagingVerifiedServer(
  env: NodeJS.ProcessEnv = process.env,
  spec?: NativeBundleServerSpec
): boolean {
  const isProd = env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production';
  if (!isProd) return false;
  if (env.NATIVE_BUNDLES_FIRESTORE_STAGING_VERIFIED !== 'true') return false;
  if (spec?.devPreviewOnly) {
    const slugKey = spec.slug.toUpperCase().replace(/[^A-Z0-9]/g, '_');
    return env[`NATIVE_BUNDLE_${slugKey}_STAGING_VERIFIED`] === 'true';
  }
  return true;
}

export function isNativeBundlesTestMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return !(env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production');
}

export function resolveSp6PaymentTerm(
  state: string,
  city?: string
): NativeBundlePaymentTermResolution {
  const isPreferred = isQuickWipeFullPodEligible(state, city);
  if (isPreferred) {
    return {
      paymentTerm: 'cod_full',
      depositRequired: false,
      depositStatus: 'not_required',
      depositAmount: null,
      dispatchConfirmationRequired: false,
      dispatchFeasibilityNote:
        'Preferred dispatch hub (Lagos, FCT - Abuja, or Port Harcourt). Confirm delivery window by phone before rider dispatch.',
      note: 'Nationwide Payment on Delivery (preferred dispatch hub). No deposit policy; agent calls to confirm dispatch.',
    };
  }
  return {
    paymentTerm: 'cod_full',
    depositRequired: false,
    depositStatus: 'not_required',
    depositAmount: null,
    dispatchConfirmationRequired: true,
    dispatchFeasibilityNote:
      'Outside preferred dispatch states — agent must contact customer to confirm delivery feasibility before dispatch.',
    note: 'Nationwide Payment on Delivery (no deposit policy). Customer is outside preferred dispatch states and must be contacted to confirm feasibility before dispatch.',
  };
}

export function resolveNativeBundlePaymentTerms(
  spec: NativeBundleServerSpec,
  state: string,
  city?: string
): NativeBundlePaymentTermResolution {
  if (spec.paymentTermPolicy === 'quickwipe_cod_or_deposit') {
    const qw = resolveQuickWipePaymentTerm(state, city);
    return {
      ...qw,
      dispatchConfirmationRequired: false,
    };
  }
  if (spec.paymentTermPolicy === 'sp6_nationwide_pod_confirm_outside_preferred') {
    return resolveSp6PaymentTerm(state, city);
  }
  return {
    paymentTerm: 'cod_full',
    depositRequired: false,
    depositStatus: 'not_required',
    depositAmount: null,
    dispatchConfirmationRequired: false,
    note: 'Standard offer payment terms.',
  };
}

export function buildIsolatedBundleCatalogProduct(spec: NativeBundleServerSpec): Product {
  return {
    id: spec.productId,
    name: spec.name,
    slug: spec.productSlug,
    sku: spec.sku,
    shortDescription:
      'Isolated native bundle offer — separate from regular Single Offers and external WordPress/Sniper campaigns.',
    description: 'Authoritative server definition for dedicated /offers/:slug bundle checkout.',
    regularPrice: spec.packages[0]?.priceNgn || 0,
    categoryId:
      spec.categoryName === 'Beauty & Personal Care'
        ? 'cat-beauty-personal-care'
        : 'cat-cleaning',
    categoryName: spec.categoryName,
    tags: ['premium-bundle', 'native-offer', spec.slug],
    mainImage: '',
    images: [],
    stockQuantity: 0, // Never silently seed inventory
    stockStatus: 'in_stock',
    specifications: `Units: ${spec.packages.map((p) => p.units).join('/')} ${spec.stockUnit}s`,
    usageInstructions: 'Dedicated native bundle offer checkout only.',
    productType: 'bundle',
    offerMode: 'tiered',
    costPrice: 0,
    adSpend: 0,
    status: spec.devPreviewOnly ? 'draft' : 'published',
    isFeatured: false,
    isBestSeller: false,
    isFreeDelivery: true,
    deliveryDiscountPercent: 100,
    packageOffers: spec.packages.map((p) => ({
      id: p.packageId,
      title: p.title,
      subtext: 'Approved bundle delivery included (₦0)',
      units: p.units,
      price: p.priceNgn,
      isFreeDelivery: true,
    })),
    createdAt: '2026-12-22T00:00:00.000Z',
    updatedAt: '2026-12-23T00:00:00.000Z',
  };
}
