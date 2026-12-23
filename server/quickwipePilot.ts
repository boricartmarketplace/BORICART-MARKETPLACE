import type { Product } from '../src/types';
import type { ProductSourceMappingRule } from './productMapping';

/**
 * QuickWipe CRM Pilot Configuration (ISOLATED DEVELOPMENT/TEST FIXTURE ONLY)
 *
 * - NOT added to custom_products_cache.json or the public wholesale catalog.
 * - Confirmed landing-page offers (exact prices in NGN):
 *     * 5 packs  -> ₦22,000 (free nationwide delivery)
 *     * 10 packs -> ₦32,000 (free nationwide delivery)
 *     * 20 packs -> ₦42,000 (free nationwide delivery)
 * - Payment terms:
 *     * Lagos, FCT - Abuja, Rivers (Port Harcourt) -> Payment on Delivery (cod_full)
 *     * All other Nigerian states -> Deposit required (amount MUST NOT be invented or auto-charged)
 * - Inventory unit contract:
 *     * Tracked explicitly in PACKS (stockUnit: 'pack').
 *     * Never assume unit vs bundle stock; fail closed if inventory schema is ambiguous.
 */

export const QUICKWIPE_PILOT_PRODUCT_ID = 'pilot-quickwipe';
export const QUICKWIPE_PILOT_SLUG = 'quickwipe-pilot-packs';
export const QUICKWIPE_EXTERNAL_OFFER_KEY = 'quickwipe-premium-packs';
export const QUICKWIPE_CURRENCY = 'NGN' as const;

export const QUICKWIPE_COD_ELIGIBLE_STATES = new Set<string>([
  'Lagos',
  'FCT - Abuja',
  'Rivers', // Covers Port Harcourt
]);

export type QuickWipePaymentTerm = 'cod_full' | 'deposit_required';

export interface QuickWipeOfferSpec {
  packageId: string;
  title: string;
  packs: number;
  priceNgn: number;
  isFreeDelivery: true;
}

export const QUICKWIPE_CONFIRMED_OFFERS: QuickWipeOfferSpec[] = [
  {
    packageId: 'qw-5-packs',
    title: 'QuickWipe 5 Packs',
    packs: 5,
    priceNgn: 22000,
    isFreeDelivery: true,
  },
  {
    packageId: 'qw-10-packs',
    title: 'QuickWipe 10 Packs',
    packs: 10,
    priceNgn: 32000,
    isFreeDelivery: true,
  },
  {
    packageId: 'qw-20-packs',
    title: 'QuickWipe 20 Packs',
    packs: 20,
    priceNgn: 42000,
    isFreeDelivery: true,
  },
];

export const QUICKWIPE_PACKS_PER_OFFER: Record<string, number> = Object.fromEntries(
  QUICKWIPE_CONFIRMED_OFFERS.map((o) => [o.packageId, o.packs])
);

export const QUICKWIPE_PILOT_PRODUCT: Product = {
  id: QUICKWIPE_PILOT_PRODUCT_ID,
  name: 'QuickWipe [PILOT TEST FIXTURE]',
  slug: QUICKWIPE_PILOT_SLUG,
  sku: 'QW-PILOT-PACK',
  shortDescription: 'Isolated QuickWipe pilot offer fixture (TEST DO NOT FULFIL).',
  description:
    'Development-only QuickWipe pilot catalog fixture matching confirmed landing-page pack offers. Not published in production wholesale catalog.',
  regularPrice: 22000,
  categoryId: 'cat-cleaning',
  categoryName: 'Cleaning',
  tags: ['pilot', 'quickwipe', 'test-fixture'],
  mainImage: '',
  images: [],
  stockQuantity: 100, // Represents PACKS inside isolated pilot fixture only
  stockStatus: 'in_stock',
  specifications: 'Stock Unit: Pack | Offers: 5 packs, 10 packs, 20 packs',
  usageInstructions: 'Pilot test fixture only — TEST DO NOT FULFIL.',
  productType: 'bundle',
  offerMode: 'tiered',
  costPrice: 0,
  adSpend: 0,
  status: 'published',
  isFeatured: false,
  isBestSeller: false,
  isFreeDelivery: true,
  deliveryDiscountPercent: 100,
  packageOffers: QUICKWIPE_CONFIRMED_OFFERS.map((offer) => ({
    id: offer.packageId,
    title: offer.title,
    subtext: 'Free nationwide doorstep delivery',
    units: offer.packs,
    price: offer.priceNgn,
    isFreeDelivery: true,
    isPopular: offer.packs === 10,
  })),
  createdAt: '2026-12-22T00:00:00.000Z',
  updatedAt: '2026-12-22T00:00:00.000Z',
};

export const QUICKWIPE_SOURCE_MAPPING: ProductSourceMappingRule = {
  externalKey: QUICKWIPE_EXTERNAL_OFFER_KEY,
  productId: QUICKWIPE_PILOT_PRODUCT_ID,
  allowedSources: ['shopatboricart.com.ng'],
  offerType: 'premium_bundle',
  allowedPackageIds: QUICKWIPE_CONFIRMED_OFFERS.map((o) => o.packageId),
  requirePackageOffer: true,
  rejectClientPriceMismatch: true,
  packInventoryRequired: true,
  expectedCurrency: QUICKWIPE_CURRENCY,
  paymentTermPolicy: 'quickwipe_cod_or_deposit',
  label: 'QuickWipe — Confirmed Pack Offers (Pilot)',
};

export interface QuickWipePaymentTermResolution {
  paymentTerm: QuickWipePaymentTerm;
  depositRequired: boolean;
  depositStatus: 'not_required' | 'pending';
  /** ALWAYS null when deposit is required — amount must NOT be invented or auto-charged. */
  depositAmount: null;
  note: string;
}

export const QUICKWIPE_COD_FULL_STATES = new Set<string>([
  'Lagos',
  'FCT - Abuja',
]);

/**
 * Matches Port Harcourt specifically within Rivers state.
 * Towns elsewhere in Rivers (e.g. Bonny, Bori, Ahoada, Omoku) fail closed to deposit_required.
 */
export function isPortHarcourtCity(city?: string): boolean {
  const clean = String(city || '').trim().toLowerCase();
  if (!clean) return false;
  return /^(port[\s-]*harcourt(\s+city)?|ph|phc)$/.test(clean) || /\bport[\s-]*harcourt\b/.test(clean);
}

export function isQuickWipeFullPodEligible(state: string, city?: string): boolean {
  const cleanState = (state || '').trim();
  if (QUICKWIPE_COD_FULL_STATES.has(cleanState)) {
    return true;
  }
  if (cleanState === 'Rivers' && isPortHarcourtCity(city)) {
    return true;
  }
  return false;
}

export function resolveQuickWipePaymentTerm(
  state: string,
  city?: string
): QuickWipePaymentTermResolution {
  if (isQuickWipeFullPodEligible(state, city)) {
    return {
      paymentTerm: 'cod_full',
      depositRequired: false,
      depositStatus: 'not_required',
      depositAmount: null,
      note: 'Full Pay on Delivery eligible (Lagos / FCT - Abuja / Port Harcourt only).',
    };
  }
  return {
    paymentTerm: 'deposit_required',
    depositRequired: true,
    depositStatus: 'pending',
    depositAmount: null,
    note: 'Deposit required outside Lagos, FCT - Abuja, and Port Harcourt. Amount unknown — do not invent or auto-charge; confirm manually before dispatch.',
  };
}
