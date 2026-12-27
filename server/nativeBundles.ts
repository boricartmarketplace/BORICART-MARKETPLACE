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
  stockUnit: 'pack' | 'tube' | 'kit';
  crmSourceTag: string;
  orderNumberPrefix: string;
  currency: 'NGN';
  freeDelivery: true;
  packages: NativeBundlePackageServerSpec[];
  paymentTermPolicy:
    | 'quickwipe_cod_or_deposit'
    | 'sp6_nationwide_pod_confirm_outside_preferred'
    | 'learning_kit_pod_confirm_all';
  pilotOnly: boolean;
  /** When true, offer is a development preview draft and stays locked in production even if ENABLE_NATIVE_BUNDLES=true. */
  devPreviewOnly: boolean;
}

export const SP6_NATIVE_PRODUCT_ID = 'preview-sp6-toothpaste';
export const SP6_NATIVE_SLUG = 'sp6';
export const SP6_NATIVE_PRODUCT_SLUG = 'sp6-probiotic-toothpaste-bundle';
export const SP6_NATIVE_SKU = 'SP6-NATIVE-DRAFT';
export const SP6_CRM_SOURCE_TAG = 'native_sp6_preview';

export const LEARNING_KIT_NATIVE_PRODUCT_ID = 'draft-learning-kit';
export const LEARNING_KIT_NATIVE_SLUG = 'learning-kit';
export const LEARNING_KIT_NATIVE_PRODUCT_SLUG = 'learning-kit';
export const LEARNING_KIT_NATIVE_SKU = 'LK-2IN1-DRAFT';
export const LEARNING_KIT_CRM_SOURCE_TAG = 'native_learning_kit_draft';
export const LEARNING_KIT_UNIT_PRICE_NGN = 25000;
export const LEARNING_KIT_COMPONENT_FLASHCARD_ID = 'draft-lk-flashcard-reader';
export const LEARNING_KIT_COMPONENT_TABLET_ID = 'draft-lk-lcd-tablet';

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

// Strictly ₦25,000 × quantity (no multi-pack discounts)
export const LEARNING_KIT_CONFIRMED_OFFERS: NativeBundlePackageServerSpec[] = [
  {
    packageId: 'lk-1-kit',
    title: '1 × 2-in-1 Learning Kit',
    units: 1,
    priceNgn: 25000,
    isFreeDelivery: true,
  },
  {
    packageId: 'lk-2-kits',
    title: '2 × 2-in-1 Learning Kits',
    units: 2,
    priceNgn: 50000,
    isFreeDelivery: true,
  },
  {
    packageId: 'lk-3-kits',
    title: '3 × 2-in-1 Learning Kits',
    units: 3,
    priceNgn: 75000,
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
  [LEARNING_KIT_NATIVE_SLUG]: {
    slug: LEARNING_KIT_NATIVE_SLUG,
    productId: LEARNING_KIT_NATIVE_PRODUCT_ID,
    productSlug: LEARNING_KIT_NATIVE_PRODUCT_SLUG,
    name: '2-in-1 Learning Kit (Draft Bundle)',
    sku: LEARNING_KIT_NATIVE_SKU,
    categoryName: 'Kids & Home Learning',
    stockUnit: 'kit',
    crmSourceTag: LEARNING_KIT_CRM_SOURCE_TAG,
    orderNumberPrefix: 'LKN',
    currency: 'NGN',
    freeDelivery: true,
    packages: LEARNING_KIT_CONFIRMED_OFFERS,
    paymentTermPolicy: 'learning_kit_pod_confirm_all',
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

export function resolveLearningKitPaymentTerm(): NativeBundlePaymentTermResolution {
  return {
    paymentTerm: 'cod_full',
    depositRequired: false,
    depositStatus: 'not_required',
    depositAmount: null,
    dispatchConfirmationRequired: true,
    dispatchFeasibilityNote:
      'Support confirms stock availability and exact delivery address with the customer before dispatch.',
    note: 'Free nationwide delivery (₦0) and Payment on Delivery. Address and stock availability confirmed by support before dispatch.',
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
  if (spec.paymentTermPolicy === 'learning_kit_pod_confirm_all') {
    return resolveLearningKitPaymentTerm();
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
        : spec.categoryName === 'Kids & Home Learning'
        ? 'cat-kids-learning'
        : 'cat-cleaning',
    categoryName: spec.categoryName,
    tags: ['premium-bundle', 'native-offer', spec.slug],
    mainImage: '',
    images: [],
    stockQuantity: 0, // Never silently seed inventory
    stockStatus: spec.devPreviewOnly ? 'out_of_stock' : 'in_stock',
    specifications: `Units: ${spec.packages.map((p) => p.units).join('/')} ${spec.stockUnit}s`,
    usageInstructions: 'Dedicated native bundle offer checkout only.',
    productType: 'bundle',
    offerMode: spec.slug === LEARNING_KIT_NATIVE_SLUG ? 'bundle' : 'tiered',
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
    updatedAt: '2026-12-24T00:00:00.000Z',
  };
}

/**
 * Isolated Draft Component SKUs & Bundle Record for Admin Sales-Page / Bundle Builder
 * Inspection. Strictly status = 'draft' and stockQuantity = 0 (pending stock & owner assets).
 * NEVER added to custom_products_cache.json or live Firestore.
 */
export const LEARNING_KIT_DRAFT_COMPONENT_SKUS: Product[] = [
  {
    id: LEARNING_KIT_COMPONENT_FLASHCARD_ID,
    name: 'Talking Flashcard Reader + Word Cards (Pending Model & Stock)',
    slug: 'lk-flashcard-reader-component-draft',
    sku: 'LK-COMP-READER-DRAFT',
    shortDescription:
      'Draft component SKU for the 2-in-1 Learning Kit. Exact model, flashcard count, and stock pending owner confirmation.',
    description:
      'Component 1 of 2 for the 2-in-1 Learning Kit draft. Includes card-insertion audio flashcard reader and illustrated word cards only.',
    regularPrice: 15000,
    categoryId: 'cat-kids-learning',
    categoryName: 'Kids & Home Learning',
    tags: ['draft-component', 'learning-kit-component'],
    mainImage: '/assets/concept/learning-kit-flashcard-reader.jpg',
    images: ['/assets/concept/learning-kit-flashcard-reader.jpg'],
    stockQuantity: 0,
    stockStatus: 'out_of_stock',
    specifications:
      'Model: Pending owner verification | Card count: Pending owner verification | Battery/charging note: Adult supervision required.',
    usageInstructions: 'Insert card into top slot to listen and repeat words together.',
    productType: 'physical',
    offerMode: 'single',
    costPrice: 0,
    adSpend: 0,
    status: 'draft',
    isFeatured: false,
    isBestSeller: false,
    isFreeDelivery: false,
    deliveryDiscountPercent: 0,
    createdAt: '2026-12-24T00:00:00.000Z',
    updatedAt: '2026-12-24T00:00:00.000Z',
  },
  {
    id: LEARNING_KIT_COMPONENT_TABLET_ID,
    name: 'LCD Writing Tablet + Stylus (Pending Screen Size & Stock)',
    slug: 'lk-lcd-writing-tablet-component-draft',
    sku: 'LK-COMP-TABLET-DRAFT',
    shortDescription:
      'Draft component SKU for the 2-in-1 Learning Kit. Exact screen size and stock pending owner confirmation.',
    description:
      'Component 2 of 2 for the 2-in-1 Learning Kit draft. Includes reusable LCD doodle & writing tablet with stylus (no magic copybook included).',
    regularPrice: 10000,
    categoryId: 'cat-kids-learning',
    categoryName: 'Kids & Home Learning',
    tags: ['draft-component', 'learning-kit-component'],
    mainImage: '/assets/concept/learning-kit-lcd-tablet.jpg',
    images: ['/assets/concept/learning-kit-lcd-tablet.jpg'],
    stockQuantity: 0,
    stockStatus: 'out_of_stock',
    specifications:
      'LCD screen size: Pending owner verification | Battery cover: Coin-cell screw-fastened adult supervision required.',
    usageInstructions: 'Write or doodle with stylus; press clear button to erase.',
    productType: 'physical',
    offerMode: 'single',
    costPrice: 0,
    adSpend: 0,
    status: 'draft',
    isFeatured: false,
    isBestSeller: false,
    isFreeDelivery: false,
    deliveryDiscountPercent: 0,
    createdAt: '2026-12-24T00:00:00.000Z',
    updatedAt: '2026-12-24T00:00:00.000Z',
  },
];

export const LEARNING_KIT_DRAFT_CATALOG_PRODUCT: Product = {
  id: LEARNING_KIT_NATIVE_PRODUCT_ID,
  name: '2-in-1 Learning Kit',
  slug: LEARNING_KIT_NATIVE_PRODUCT_SLUG,
  sku: LEARNING_KIT_NATIVE_SKU,
  shortDescription:
    'Draft 2-in-1 bundle pairing Talking Flashcard Reader + Word Cards and LCD Writing Tablet (no magic book). ₦25,000 per kit, free nationwide delivery.',
  description:
    'Make learning at home more fun. Parent-guided home practice pairing Talking Flashcard Reader + Cards (Listen) and LCD Writing Tablet (Draw). Model, stock, screen size, and card count pending owner verification.',
  headline: 'Make learning at home more fun',
  problem:
    'Keeping home practice engaging without open video screens or wasted paper worksheets.',
  solution:
    'Two focused activities in one kit: Listen (insert card, hear and repeat words) and Draw (write, doodle, erase).',
  benefits: [
    'Talking Flashcard Reader + Word Cards included',
    'Reusable LCD Writing Tablet + Stylus included (no magic book)',
    '₦25,000 per kit with free nationwide delivery',
    'Payment on Delivery after support confirms address and availability',
  ],
  regularPrice: LEARNING_KIT_UNIT_PRICE_NGN,
  categoryId: 'cat-kids-learning',
  categoryName: 'Kids & Home Learning',
  tags: ['draft', 'learning-kit', 'bundle'],
  mainImage: '/assets/concept/learning-kit-flashcard-reader.jpg',
  images: [
    '/assets/concept/learning-kit-flashcard-reader.jpg',
    '/assets/concept/learning-kit-lcd-tablet.jpg',
  ],
  stockQuantity: 0,
  stockStatus: 'out_of_stock',
  specifications:
    'Included: Talking Flashcard Reader + Cards & LCD Writing Tablet (NO magic book). Model, stock count, LCD screen size & card count pending verification.',
  usageInstructions:
    'Use under adult supervision. Keep small cards and battery compartments out of reach of children under 3.',
  productType: 'bundle',
  offerMode: 'bundle',
  bundleItems: [
    {
      productId: LEARNING_KIT_COMPONENT_FLASHCARD_ID,
      productName: 'Talking Flashcard Reader + Word Cards (Pending Model & Stock)',
      productImage: '/assets/concept/learning-kit-flashcard-reader.jpg',
      regularPrice: 0,
      quantity: 1,
    },
    {
      productId: LEARNING_KIT_COMPONENT_TABLET_ID,
      productName: 'LCD Writing Tablet + Stylus (Pending Screen Size & Stock)',
      productImage: '/assets/concept/learning-kit-lcd-tablet.jpg',
      regularPrice: 0,
      quantity: 1,
    },
  ],
  packageOffers: LEARNING_KIT_CONFIRMED_OFFERS.map((p) => ({
    id: p.packageId,
    title: p.title,
    subtext: '₦25,000 per kit · Free nationwide delivery (₦0)',
    units: p.units,
    price: p.priceNgn,
    isFreeDelivery: true,
    isPopular: p.units === 1,
  })),
  faqsList: [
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
  ],
  guaranteeText:
    'Payment on Delivery across Nigeria. Address and availability confirmed by support before dispatch.',
  costPrice: 0,
  adSpend: 0,
  status: 'draft',
  isFeatured: false,
  isBestSeller: false,
  isFreeDelivery: true,
  deliveryDiscountPercent: 100,
  createdAt: '2026-12-24T00:00:00.000Z',
  updatedAt: '2026-12-24T00:00:00.000Z',
};
