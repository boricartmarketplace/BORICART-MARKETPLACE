import type { Product, ProductReview } from '../types';

export type PremiumBundleStatus = 'active' | 'pilot_dev_only' | 'preview_draft';

export interface PremiumBundlePackageOption {
  id: string;
  unitsCount: number;
  unitsLabel: string;
  label: string;
  priceNgn: number;
  recommended?: boolean;
  badgeText?: string;
  note: string;
}

export interface PremiumBundleBenefit {
  title: string;
  description: string;
}

export interface PremiumBundleStep {
  title: string;
  description: string;
}

export interface PremiumBundleFaq {
  question: string;
  answer: string;
}

export interface PremiumBundleMediaAsset {
  src: string;
  alt: string;
  verifiedSource: 'catalog_match' | 'registry_verified';
}

export interface VerifiedBundleReview {
  author: string;
  location: string;
  comment: string;
}

export interface PremiumBundleConceptIllustration {
  src: string;
  alt: string;
  title: string;
  label: string;
  note: string;
}

export interface PremiumBundleTwoWaysCard {
  tag: string;
  title: string;
  summary: string;
  points: string[];
}

export interface ResolvedVerifiedBundleMedia {
  hasPhotography: boolean;
  images: PremiumBundleMediaAsset[];
  hasVideo: boolean;
  videoUrl: string | null;
  reviews: VerifiedBundleReview[];
}

export interface PremiumBundleOfferSpec {
  id: string;
  slug: string;
  name: string;
  categoryLabel?: string;
  shortCardDescription: string;
  eyebrow: string;
  headline: string;
  subheadline: string;
  heroPriceSummaryLabel?: string;
  unitNoun: string;
  currency: 'NGN';
  status: PremiumBundleStatus;
  sourceDomain: string;
  crmSourceTag: string;
  devRunnerRoute?: string;
  previewNoticeText?: string;
  orderWarningTitle: string;
  orderWarningBody: string;
  topStripPaymentText: string;
  paymentPolicyMode:
    | 'pod_or_deposit'
    | 'sp6_nationwide_pod_confirm'
    | 'nationwide_pod_confirm_outside_preferred'
    | 'nationwide_pod_confirm_all';
  podRuleSummary: string;
  depositRuleSummary: string;
  emptyMediaNotice: string;
  conceptIllustrations?: PremiumBundleConceptIllustration[];
  pendingSpecsDisclosure?: {
    title: string;
    items: string[];
    note: string;
  };
  twoWaysPractice?: {
    heading: string;
    subheading: string;
    cards: PremiumBundleTwoWaysCard[];
  };
  parentGuidedSection?: {
    heading: string;
    intro: string;
    points: string[];
  };
  orderingSectionHeading?: string;
  packageSectionTitle?: string;
  packageSectionSubtitle?: string;
  stickyCtaLabel?: string;
  problemHeading: string;
  problemPoints: string[];
  solutionHeading: string;
  benefits: PremiumBundleBenefit[];
  howToUse: string[];
  howItWorks: PremiumBundleStep[];
  safetyNotes: string[];
  returnProtectionTitle: string;
  returnProtectionText: string;
  packages: PremiumBundlePackageOption[];
  faqs: PremiumBundleFaq[];
  verifiedMatchTerms: string[];
  verifiedImages?: PremiumBundleMediaAsset[];
  verifiedVideoUrl?: string;
  verifiedReviews?: ProductReview[];
}

const PREFERRED_DISPATCH_STATES = new Set<string>([
  'lagos',
  'fct - abuja',
  'abuja',
  'rivers',
]);

const REJECTED_PLACEHOLDER_PATTERNS = [
  'image_11326346.png',
  'placeholder',
  'mock',
  'sample',
  'unsplash.com',
];

function isDevRuntime(): boolean {
  try {
    if (typeof import.meta !== 'undefined' && (import.meta as any).env?.DEV) {
      return true;
    }
  } catch {
    // ignore in Node scripts
  }
  return false;
}

function readEnvFlag(name: string): string | undefined {
  try {
    if (typeof import.meta !== 'undefined' && (import.meta as any).env?.[name] !== undefined) {
      return String((import.meta as any).env[name]);
    }
  } catch {
    // ignore
  }
  if (typeof process !== 'undefined' && process.env?.[name] !== undefined) {
    return process.env[name];
  }
  return undefined;
}

export function isNativeBundlesEnabled(): boolean {
  return readEnvFlag('VITE_ENABLE_NATIVE_BUNDLES') === 'true';
}

export function isNativeOfferAccessibleOnClient(offer?: PremiumBundleOfferSpec | null): boolean {
  if (!offer) return false;
  if (isDevRuntime()) return true;
  if (!isNativeBundlesEnabled()) return false;
  if (offer.status === 'preview_draft') {
    const slugKey = offer.slug.toUpperCase().replace(/[^A-Z0-9]/g, '_');
    return readEnvFlag(`VITE_ENABLE_NATIVE_BUNDLE_${slugKey}`) === 'true';
  }
  return offer.status === 'active' || offer.status === 'pilot_dev_only';
}

export function isBundlePreferredDispatchHub(state: string, city?: string): boolean {
  const s = String(state || '').trim().toLowerCase();
  const c = String(city || '').trim().toLowerCase();
  if (PREFERRED_DISPATCH_STATES.has(s)) return true;
  if (s.includes('rivers') || c.includes('port harcourt') || c === 'ph') return true;
  if (s.includes('abuja') || c.includes('abuja')) return true;
  if (s.includes('lagos') || c.includes('lagos')) return true;
  return false;
}

export function isBundleFullPodEligible(
  offer: PremiumBundleOfferSpec,
  state: string,
  city?: string
): boolean {
  if (
    offer.paymentPolicyMode === 'sp6_nationwide_pod_confirm' ||
    offer.paymentPolicyMode === 'nationwide_pod_confirm_outside_preferred' ||
    offer.paymentPolicyMode === 'nationwide_pod_confirm_all'
  ) {
    return true;
  }
  return isBundlePreferredDispatchHub(state, city);
}

function isAllowedProductImageUrl(url: string): boolean {
  const clean = String(url || '').trim();
  if (!clean) return false;
  const lower = clean.toLowerCase();
  if (REJECTED_PLACEHOLDER_PATTERNS.some((pat) => lower.includes(pat))) {
    return false;
  }
  return clean.startsWith('https://') || clean.startsWith('http://') || clean.startsWith('/');
}

/**
 * Resolves ONLY verified product photography, video, and reviews belonging
 * directly to this bundle offer. Never borrows unrelated catalog images,
 * fallback portraits, stock photos, or unverified reviews.
 */
export function resolveVerifiedBundleMedia(
  offer: PremiumBundleOfferSpec,
  catalogProducts: Product[] = []
): ResolvedVerifiedBundleMedia {
  const images: PremiumBundleMediaAsset[] = [];
  const seen = new Set<string>();

  if (Array.isArray(offer.verifiedImages)) {
    for (const img of offer.verifiedImages) {
      if (isAllowedProductImageUrl(img.src) && !seen.has(img.src)) {
        seen.add(img.src);
        images.push(img);
      }
    }
  }

  let matchedProduct: Product | undefined;
  if (Array.isArray(catalogProducts) && offer.verifiedMatchTerms.length > 0) {
    matchedProduct = catalogProducts.find((prod) => {
      if (!prod || prod.status !== 'published') return false;
      const hay = `${prod.id} ${prod.slug} ${prod.name}`.toLowerCase();
      return offer.verifiedMatchTerms.every((term) => hay.includes(term.toLowerCase()));
    });
  }

  if (matchedProduct) {
    const candidates = [
      matchedProduct.mainImage,
      ...(Array.isArray(matchedProduct.images) ? matchedProduct.images : []),
    ];
    for (const src of candidates) {
      if (isAllowedProductImageUrl(src) && !seen.has(src)) {
        seen.add(src);
        images.push({
          src,
          alt: matchedProduct.name || offer.name,
          verifiedSource: 'catalog_match',
        });
      }
    }
  }

  const videoUrl =
    (offer.verifiedVideoUrl && offer.verifiedVideoUrl.trim()) ||
    (matchedProduct?.videoUrl && matchedProduct.videoUrl.trim()) ||
    null;

  const reviews: VerifiedBundleReview[] = [];
  if (Array.isArray(offer.verifiedReviews)) {
    for (const r of offer.verifiedReviews) {
      if (r && r.verifiedBuyer === true && r.author?.trim() && r.comment?.trim()) {
        reviews.push({
          author: r.author.trim(),
          location: r.location?.trim() || 'Nigeria',
          comment: r.comment.trim(),
        });
      }
    }
  } else if (
    matchedProduct?.salesPageConfig?.customReviewsManaged &&
    Array.isArray(matchedProduct.reviewsList)
  ) {
    for (const r of matchedProduct.reviewsList) {
      if (r && r.verifiedBuyer === true && r.author?.trim() && r.comment?.trim()) {
        reviews.push({
          author: r.author.trim(),
          location: r.location?.trim() || 'Nigeria',
          comment: r.comment.trim(),
        });
      }
    }
  }

  return {
    hasPhotography: images.length > 0,
    images,
    hasVideo: Boolean(videoUrl),
    videoUrl,
    reviews,
  };
}

export const QUICKWIPE_BUNDLE_OFFER: PremiumBundleOfferSpec = {
  id: 'pilot-quickwipe',
  slug: 'quickwipe',
  name: 'QuickWipe Shoe Cleaning Wipes',
  shortCardDescription:
    'Multi-pack shoe care bundles in 5, 10, or 20 full packs with nationwide delivery included.',
  eyebrow: 'Boricart Bundle Offer',
  headline: 'Keep every pair clean on the move.',
  subheadline:
    'Dedicated QuickWipe bundle packages with free nationwide delivery included in the listed package price.',
  unitNoun: 'Packs',
  currency: 'NGN',
  status: 'pilot_dev_only',
  sourceDomain: 'boricart.com.ng',
  crmSourceTag: 'native_quickwipe_pilot',
  devRunnerRoute: 'dev-quickwipe-native',
  previewNoticeText:
    'Development pilot preview — live checkout remains locked until isolated staging verification passes.',
  orderWarningTitle: 'Please order only when ready to receive',
  orderWarningBody:
    'Submit an order only when you are available to pick up our dispatch call and receive your package.',
  topStripPaymentText: 'PAYMENT ON DELIVERY (LAGOS, ABUJA & PH)',
  paymentPolicyMode: 'pod_or_deposit',
  podRuleSummary:
    'Payment on Delivery is available in Lagos, FCT - Abuja, and Port Harcourt (Rivers).',
  depositRuleSummary:
    'Orders outside Lagos, Abuja, and Port Harcourt require a dispatch confirmation deposit arranged directly by our team — never auto-charged.',
  emptyMediaNotice:
    'Verified QuickWipe packaging photos will appear here once uploaded by the owner. No substitute or unrelated images are shown.',
  problemHeading: 'Everyday dust and scuffs add up quickly',
  problemPoints: [
    'Mud, road dust, and light marks build up around midsoles and leather toes during daily commutes.',
    'Full bucket-and-brush washing takes time when you just need a quick wipe before stepping out.',
    'Single packs run out quickly when multiple pairs or household shoes need routine upkeep.',
  ],
  solutionHeading: 'Simple wipe-and-go shoe maintenance',
  benefits: [
    {
      title: 'Convenient multi-pack options',
      description: 'Choose 5, 10, or 20 full packs based on your personal or household need.',
    },
    {
      title: 'Delivery included (₦0)',
      description: 'Approved bundle pricing includes nationwide delivery with no extra checkout fee.',
    },
    {
      title: 'Quick routine care',
      description: 'Keep a pack at home, in your bag, or at the office for fast surface wipe-downs.',
    },
  ],
  howToUse: [
    'Open the resealable flap and pull out one wipe.',
    'Wipe gently across the midsole or upper surface to lift fresh dirt.',
    'Allow the shoe surface to air-dry briefly before stepping out.',
    'Reseal the pack firmly to keep remaining wipes moist.',
  ],
  howItWorks: [
    {
      title: 'Pick your bundle',
      description: 'Choose 20, 10, or 5 full packs directly on this page.',
    },
    {
      title: 'Submit your details',
      description: 'Enter your name, active phone number, state, and delivery address.',
    },
    {
      title: 'Confirm with our team',
      description: 'We call to verify your location, payment term, and delivery timing.',
    },
    {
      title: 'Receive your package',
      description: 'Inspect your order on delivery in eligible locations.',
    },
  ],
  safetyNotes: [
    'Test gently on a small hidden corner before using on suede, nubuck, or delicate dyed fabrics.',
    'For external shoe surfaces only — keep out of reach of children.',
    'Avoid contact with eyes; rinse with clean water if irritation occurs.',
  ],
  returnProtectionTitle: 'Straightforward order support',
  returnProtectionText:
    'If a package arrives damaged or incomplete, contact our official support line within 48 hours of delivery so we can help resolve it.',
  // Sorted strictly highest to lowest
  packages: [
    {
      id: 'qw-20-packs',
      unitsCount: 20,
      unitsLabel: '20 Full Packs',
      label: '20 Full Packs Bundle',
      priceNgn: 42000,
      badgeText: 'Largest Pack',
      note: 'Delivery included (₦0). Best for families or stocking up.',
    },
    {
      id: 'qw-10-packs',
      unitsCount: 10,
      unitsLabel: '10 Full Packs',
      label: '10 Full Packs Bundle',
      priceNgn: 32000,
      recommended: true,
      badgeText: 'Balanced Option',
      note: 'Delivery included (₦0). Practical everyday multi-pack.',
    },
    {
      id: 'qw-5-packs',
      unitsCount: 5,
      unitsLabel: '5 Full Packs',
      label: '5 Full Packs Bundle',
      priceNgn: 22000,
      badgeText: 'Starter Bundle',
      note: 'Delivery included (₦0). Compact starter bundle.',
    },
  ],
  faqs: [
    {
      question: 'Is delivery really free on the 5-pack ₦22,000 bundle?',
      answer:
        'Yes. Approved Bundle Offers include delivery (₦0) in the listed bundle price across Nigeria.',
    },
    {
      question: 'Which states qualify for full Payment on Delivery?',
      answer:
        'Lagos, FCT - Abuja, and Port Harcourt (Rivers). Orders outside these areas are confirmed with our team regarding deposit terms before dispatch.',
    },
    {
      question: 'Does this change prices on regular Single Offers?',
      answer:
        'No. Regular Single Offers remain completely separate with their own prices and flat ₦5,000 delivery below ₦25,000.',
    },
  ],
  verifiedMatchTerms: ['quickwipe', 'shoe'],
};

export const SP6_BUNDLE_OFFER: PremiumBundleOfferSpec = {
  id: 'preview-sp6-toothpaste',
  slug: 'sp6',
  name: 'SP-6 Probiotic Toothpaste',
  shortCardDescription:
    'Isolated preview draft for SP-6 tube bundles (10, 6, or 3 tubes) with delivery included.',
  eyebrow: 'Boricart Bundle Preview Draft',
  headline: 'Daily oral care, bundled simply.',
  subheadline:
    'Preview draft only. Select 10, 6, or 3 tubes with approved bundle delivery included (₦0).',
  unitNoun: 'Tubes',
  currency: 'NGN',
  status: 'preview_draft',
  sourceDomain: 'boricart.com.ng',
  crmSourceTag: 'native_sp6_preview',
  devRunnerRoute: 'dev-sp6-native',
  previewNoticeText:
    'PREVIEW DRAFT ONLY — SP-6 public sales remain disabled. Existing WordPress & Sniper orders are untouched.',
  orderWarningTitle: 'Preview draft — do not place live orders',
  orderWarningBody:
    'This native SP-6 page is isolated for internal review only. Orders submitted here stay locked in staging/production.',
  topStripPaymentText: 'NATIONWIDE PAYMENT ON DELIVERY',
  paymentPolicyMode: 'sp6_nationwide_pod_confirm',
  podRuleSummary:
    'Nationwide Payment on Delivery applies. Preferred dispatch hubs are Lagos, FCT - Abuja, and Port Harcourt (Rivers).',
  depositRuleSummary:
    'No deposit policy is set for SP-6. Customers outside preferred dispatch states will be contacted to confirm delivery feasibility before dispatch.',
  emptyMediaNotice:
    'Owner-approved SP-6 packaging photos have not yet been uploaded. No substitute imagery or unverified claims are displayed.',
  problemHeading: 'Everyday oral freshness routine',
  problemPoints: [
    'Daily coffee, tea, and meals can leave surface dullness over time.',
    'Restocking single tubes frequently is less convenient than keeping spare tubes at home.',
    'Clear ingredient usage and regular brushing habits support everyday oral freshness.',
  ],
  solutionHeading: 'Simple daily brushing in multi-tube bundles',
  benefits: [
    {
      title: 'Everyday freshness',
      description: 'Designed for routine morning and evening brushing as part of normal oral hygiene.',
    },
    {
      title: 'Delivery included (₦0)',
      description: 'Listed bundle prices include delivery with no separate delivery charge added.',
    },
    {
      title: 'Clear multi-tube packages',
      description: 'Choose between 10, 6, or 3 tubes based on household preference.',
    },
  ],
  howToUse: [
    'Apply a pea-sized amount onto a soft toothbrush.',
    'Brush thoroughly for about two minutes morning and evening.',
    'Rinse cleanly with water and replace the cap after use.',
  ],
  howItWorks: [
    {
      title: 'Choose a tube bundle',
      description: 'Select 10, 6, or 3 tubes on this page.',
    },
    {
      title: 'Share delivery details',
      description: 'Enter your name, phone number, state, and street address.',
    },
    {
      title: 'Confirm dispatch feasibility',
      description: 'Our team contacts you to confirm delivery timing before dispatch.',
    },
    {
      title: 'Receive & pay on delivery',
      description: 'Check your sealed package on arrival and complete payment on delivery.',
    },
  ],
  safetyNotes: [
    'Do not swallow toothpaste. Rinse and spit after brushing.',
    'Keep out of reach of young children unless supervised.',
    'Consult a qualified dental professional for persistent sensitivity or oral concerns.',
  ],
  returnProtectionTitle: 'Clear support policy',
  returnProtectionText:
    'Contact our support line within 48 hours of receiving your parcel if any tube arrives damaged or missing.',
  // Sorted strictly highest to lowest — no discounts, no "buy X get Y", no ₦5,000 savings claims
  packages: [
    {
      id: 'sp6-10-tubes',
      unitsCount: 10,
      unitsLabel: '10 Tubes',
      label: '10 Tubes Bundle',
      priceNgn: 44000,
      badgeText: '10 Tubes',
      note: 'Delivery included (₦0).',
    },
    {
      id: 'sp6-6-tubes',
      unitsCount: 6,
      unitsLabel: '6 Tubes',
      label: '6 Tubes Bundle',
      priceNgn: 34000,
      recommended: true,
      badgeText: '6 Tubes',
      note: 'Delivery included (₦0).',
    },
    {
      id: 'sp6-3-tubes',
      unitsCount: 3,
      unitsLabel: '3 Tubes',
      label: '3 Tubes Bundle',
      priceNgn: 23000,
      badgeText: '3 Tubes',
      note: 'Delivery included (₦0).',
    },
  ],
  faqs: [
    {
      question: 'Is delivery included in the listed SP-6 bundle prices?',
      answer: 'Yes. All three SP-6 preview bundle tiers include delivery (₦0).',
    },
    {
      question: 'Is a deposit required for SP-6?',
      answer:
        'No deposit policy is configured for SP-6. Customers outside Lagos, Abuja, and Port Harcourt will be contacted to confirm dispatch feasibility first.',
    },
    {
      question: 'Does this replace the existing live SP-6 campaign?',
      answer:
        'No. This page is an isolated development preview draft and leaves existing live WordPress and Sniper campaigns untouched.',
    },
  ],
  verifiedMatchTerms: ['sp-6', 'probiotic', 'toothpaste'],
};

export const LEARNING_KIT_BUNDLE_OFFER: PremiumBundleOfferSpec = {
  id: 'draft-learning-kit',
  slug: 'learning-kit',
  name: '2-in-1 Learning Kit',
  categoryLabel: 'Kids & Home Learning · Draft',
  shortCardDescription:
    'Draft 2-in-1 set pairing a Talking Flashcard Reader + Words Cards with an LCD Writing Tablet. ₦25,000 per kit with free nationwide delivery.',
  eyebrow: 'Boricart Draft Bundle Offer',
  headline: 'Make learning at home more fun',
  subheadline:
    'A practical 2-in-1 home practice bundle pairing a Talking Flashcard Reader + Cards with a reusable LCD Writing Tablet. Parent-guided, screen-light everyday practice.',
  heroPriceSummaryLabel: '₦25,000 per kit',
  unitNoun: 'Kits',
  currency: 'NGN',
  status: 'preview_draft',
  sourceDomain: 'boricart.com.ng',
  crmSourceTag: 'native_learning_kit_draft',
  devRunnerRoute: 'dev-learning-kit-native',
  previewNoticeText:
    'DRAFT OFFER PREVIEW — Hidden from public storefront. Checkout stays locked until owner uploads final hardware photos and confirms stock, model, screen size, and card count.',
  orderWarningTitle: 'Availability and delivery address confirmed before dispatch',
  orderWarningBody:
    'Submit only when you are available to answer our support call. Support confirms stock availability and your delivery address before dispatching any order.',
  topStripPaymentText: 'FREE NATIONWIDE DELIVERY · PAYMENT ON DELIVERY',
  paymentPolicyMode: 'nationwide_pod_confirm_all',
  podRuleSummary:
    'Payment on Delivery applies nationwide with free doorstep delivery (₦0).',
  depositRuleSummary:
    'Our support team calls to confirm stock availability and your exact delivery address before dispatch — nothing is charged online.',
  emptyMediaNotice:
    'Genuine owner photographs of the actual Learning Kit stock have not yet been uploaded. Only clearly labeled concept illustrations are displayed below.',
  conceptIllustrations: [
    {
      src: '/assets/concept/learning-kit-flashcard-reader.jpg',
      alt: 'Concept illustration of a pocket talking flashcard reader with an illustrated word card (not a final hardware photo)',
      title: 'Talking Flashcard Reader + Word Cards',
      label: 'Concept Illustration · Pending Genuine Owner Photos',
      note: 'Shows card-insertion audio reader concept only. Final housing colour, model, and exact card count pending owner verification.',
    },
    {
      src: '/assets/concept/learning-kit-lcd-tablet.jpg',
      alt: 'Concept illustration of a handheld LCD writing tablet with stylus (not a final hardware photo)',
      title: 'LCD Writing Tablet + Stylus',
      label: 'Concept Illustration · Pending Genuine Owner Photos',
      note: 'Shows erasable LCD doodle & writing pad concept only. Exact screen size and frame colour pending owner verification.',
    },
  ],
  pendingSpecsDisclosure: {
    title: 'Hardware details currently pending owner confirmation',
    items: [
      'Exact device model & supplier batch',
      'Confirmed stock count on hand',
      'LCD tablet screen measurement',
      'Total number of word cards included in the box',
    ],
    note: 'Included items confirmed by owner: Talking Flashcard Reader + Cards AND LCD Writing Tablet only (no magic copybook included).',
  },
  twoWaysPractice: {
    heading: 'Two ways to make practice enjoyable',
    subheading:
      'Designed around simple, repeatable home activities parents and children can share together in short sessions.',
    cards: [
      {
        tag: 'Way 01 · Listen',
        title: 'Listen — insert card, hear and repeat words',
        summary:
          'Slide an illustrated word card into the pocket reader so your child can listen to spoken audio and repeat everyday words aloud at their own pace.',
        points: [
          'Includes Talking Flashcard Reader + Word Cards',
          'Focused audio cue without video feeds or distractions',
          'Simple card-in, play, and volume controls',
        ],
      },
      {
        tag: 'Way 02 · Draw',
        title: 'Draw — write, doodle, erase',
        summary:
          'Use the reusable LCD writing tablet and stylus to trace shapes, copy letters they hear, or sketch quick drawings and clear the screen cleanly in one tap.',
        points: [
          'Includes LCD Writing Tablet with matching stylus',
          'One-tap clear button keeps practice tidy with less paper waste',
          'Lightweight surface for table or lap use under supervision',
        ],
      },
    ],
  },
  parentGuidedSection: {
    heading: 'Parent-guided practice at home',
    intro:
      'This kit is built for calm, shared moments where an adult guides the pace — sitting alongside your child to pick cards, sound out words together, and encourage simple doodles.',
    points: [
      'No unrealistic academic or grade promises — just structured tools for everyday home practice.',
      'Short 10–15 minute parent-led sessions help keep attention relaxed and enjoyable.',
      'Always keep small word cards, stylus tips, and battery compartments out of reach of children under 3.',
    ],
  },
  orderingSectionHeading: 'Order in three steps',
  packageSectionTitle: 'Choose your quantity',
  packageSectionSubtitle:
    'One 2-in-1 Learning Kit is ₦25,000 with free nationwide delivery included. Ordering 2 or 3 kits multiplies cleanly at ₦25,000 per kit with no separate shipping fee.',
  stickyCtaLabel: 'Order Now — ₦25,000',
  problemHeading: 'Keeping home practice simple without clutter',
  problemPoints: [
    'Paper worksheets and markers get used up quickly and scatter around the sitting room.',
    'Handing children open phones or video screens often turns practice time into passive scrolling.',
    'Many sets bundle extra items families do not ask for — this kit focuses strictly on the card reader + cards and the LCD writing tablet.',
  ],
  solutionHeading: 'Only the two tools needed for Listen & Draw home sessions',
  benefits: [
    {
      title: 'Talking Flashcard Reader + Cards',
      description: 'Insert a card to hear spoken words and practise repeating them aloud.',
    },
    {
      title: 'Reusable LCD Writing Tablet',
      description: 'Practise lines, letters, numbers, and doodles with an easy erase button.',
    },
    {
      title: 'Strictly ₦25,000 per kit',
      description: 'Straightforward single-kit pricing with zero hidden delivery charges.',
    },
    {
      title: 'Free nationwide delivery + POD',
      description: 'Delivery across Nigeria is ₦0; support confirms address & stock before dispatch.',
    },
  ],
  howToUse: [
    'Insert one vocabulary card into the reader slot and listen to the word together.',
    'Encourage your child to repeat the word and sketch or trace it on the LCD tablet.',
    'Press the clear button on the tablet when ready for the next word or doodle.',
  ],
  howItWorks: [
    {
      title: 'Choose kit',
      description: 'Pick 1, 2, or 3 2-in-1 Learning Kits at ₦25,000 per kit with ₦0 nationwide delivery.',
    },
    {
      title: 'Confirm delivery',
      description: 'Enter your address and phone number. Support calls to confirm stock availability and delivery details before dispatch.',
    },
    {
      title: 'Inspect & pay on delivery',
      description: 'Check your sealed parcel when the courier arrives and pay cleanly on delivery.',
    },
  ],
  safetyNotes: [
    'Small parts & choking hazard notice: Cards, accessories, and packaging are intended for parent-guided use and are not suitable for unsupervised toddlers under 3 years old.',
    'Battery & button-cell supervision: Keep the LCD tablet battery compartment screw fastened and ensure flashcard reader batteries/charging cables are handled strictly by an adult.',
    'Do not submerge either unit in water, bend the LCD screen sharply, or press sharp objects against the writing surface.',
  ],
  returnProtectionTitle: 'Dispatch confirmation & support',
  returnProtectionText:
    'Every order is confirmed by phone for availability and delivery address before dispatch. Report damaged parcels within 48 hours of arrival via 07073917746.',
  packages: [
    {
      id: 'lk-1-kit',
      unitsCount: 1,
      unitsLabel: '1 Kit',
      label: '1 × 2-in-1 Learning Kit',
      priceNgn: 25000,
      recommended: true,
      badgeText: '1 Kit · Standard Offer',
      note: 'Includes 1 Talking Flashcard Reader + Word Cards and 1 LCD Writing Tablet. Free nationwide delivery (₦0).',
    },
    {
      id: 'lk-2-kits',
      unitsCount: 2,
      unitsLabel: '2 Kits',
      label: '2 × 2-in-1 Learning Kits',
      priceNgn: 50000,
      badgeText: '2 Kits (₦25,000 × 2)',
      note: 'Two full 2-in-1 Learning Kits at ₦25,000 each. Free nationwide delivery (₦0).',
    },
    {
      id: 'lk-3-kits',
      unitsCount: 3,
      unitsLabel: '3 Kits',
      label: '3 × 2-in-1 Learning Kits',
      priceNgn: 75000,
      badgeText: '3 Kits (₦25,000 × 3)',
      note: 'Three full 2-in-1 Learning Kits at ₦25,000 each. Free nationwide delivery (₦0).',
    },
  ],
  faqs: [
    {
      question: 'What exact items come inside the 2-in-1 Learning Kit?',
      answer:
        'Each kit includes two items only: (1) the Talking Flashcard Reader with its accompanying word cards, and (2) the LCD Writing Tablet with stylus. No magic copybook is included in this offer.',
    },
    {
      question: 'Why are the photos labeled as concept illustrations?',
      answer:
        'This offer is currently in Draft status while the owner confirms exact hardware model, stock count, LCD screen size, and flashcard count and uploads genuine photos of the live batch.',
    },
    {
      question: 'Is there any discount for buying 2 or 3 kits?',
      answer:
        'No. The price is strictly ₦25,000 per kit across all quantities (1 kit = ₦25,000, 2 kits = ₦50,000, 3 kits = ₦75,000). Nationwide delivery is free (₦0) on every quantity.',
    },
    {
      question: 'How does Payment on Delivery work for this kit?',
      answer:
        'After you submit your delivery details, our support desk (07073917746) calls to confirm current stock availability and your exact delivery address before dispatch. You pay on delivery after inspecting your parcel.',
    },
    {
      question: 'What age and safety precautions should parents follow?',
      answer:
        'Use under adult supervision. Keep the small word cards, stylus, and battery/coin-cell compartments away from children under 3 years old, and check battery covers regularly.',
    },
  ],
  verifiedMatchTerms: ['learning-kit', '2-in-1'],
};

export const PREMIUM_BUNDLE_OFFERS: PremiumBundleOfferSpec[] = [
  QUICKWIPE_BUNDLE_OFFER,
  SP6_BUNDLE_OFFER,
  LEARNING_KIT_BUNDLE_OFFER,
];

export function getPremiumBundleBySlug(slug: string): PremiumBundleOfferSpec | null {
  const clean = String(slug || '').trim().toLowerCase();
  return PREMIUM_BUNDLE_OFFERS.find((b) => b.slug.toLowerCase() === clean) || null;
}

/**
 * Returns storefront-visible Bundle Offer cards.
 * `preview_draft` offers (such as SP-6) NEVER appear on storefront cards.
 */
export function getVisiblePremiumBundles(): PremiumBundleOfferSpec[] {
  const dev = isDevRuntime();
  const enabled = isNativeBundlesEnabled();
  return PREMIUM_BUNDLE_OFFERS.filter((offer) => {
    if (offer.status === 'preview_draft') return false;
    if (offer.status === 'pilot_dev_only') {
      return dev || enabled;
    }
    return true;
  });
}
