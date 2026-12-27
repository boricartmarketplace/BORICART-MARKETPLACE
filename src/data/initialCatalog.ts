import type {
  Category,
  CollectionItem,
  Product,
  SitePagesContent,
  StoreSettings,
} from '../types';
import {
  DEFAULT_STATE_DELIVERY_FEES,
  FREE_DELIVERY_THRESHOLD,
  NIGERIAN_STATES,
  STANDARD_SINGLE_DELIVERY_FEE,
} from '../constants/deliveryConstants';
import {
  SUPPORT_EMAIL,
  SUPPORT_PHONE_DISPLAY,
  SUPPORT_WHATSAPP_NUMBER,
} from '../constants/supportConfig';

export { NIGERIAN_STATES, DEFAULT_STATE_DELIVERY_FEES };

export const BORICART_COLLECTIONS: CollectionItem[] = [
  {
    id: 'cleaning-solutions',
    name: 'Cleaning Solutions',
    slug: 'cleaning-solutions',
    description: 'Practical home and bathroom cleaning essentials.',
    image:
      'https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?auto=format&fit=crop&w=600&q=80',
    productThumbnails: [],
  },
  {
    id: 'home-improvement',
    name: 'Home Improvement',
    slug: 'home-improvement',
    description: 'Everyday repair and wall-mounting tools for Nigerian homes.',
    image:
      'https://images.unsplash.com/photo-1581783898377-1c85bf937427?auto=format&fit=crop&w=600&q=80',
    productThumbnails: [],
  },
  {
    id: 'smart-gadgets',
    name: 'Smart Gadgets',
    slug: 'smart-gadgets',
    description: 'Rechargeable lighting and power accessories.',
    image:
      'https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?auto=format&fit=crop&w=600&q=80',
    productThumbnails: [],
  },
  {
    id: 'everyday-essentials',
    name: 'Everyday Essentials',
    slug: 'everyday-essentials',
    description: 'Functional household items designed for daily convenience.',
    image:
      'https://images.unsplash.com/photo-1527515637462-cff94eecc1ac?auto=format&fit=crop&w=600&q=80',
    productThumbnails: [],
  },
];

export const INITIAL_CATEGORIES: Category[] = [
  {
    id: 'cat-cleaning',
    name: 'Cleaning',
    slug: 'cleaning',
    description: 'Home, bathroom, and kitchen cleaning essentials.',
    image:
      'https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?auto=format&fit=crop&w=600&q=80',
    productCount: 4,
    sortOrder: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat-home-living',
    name: 'Home & Living',
    slug: 'home-living',
    description: 'Practical household organization and maintenance products.',
    image:
      'https://images.unsplash.com/photo-1527515637462-cff94eecc1ac?auto=format&fit=crop&w=600&q=80',
    productCount: 2,
    sortOrder: 2,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat-gadgets',
    name: 'Gadgets',
    slug: 'gadgets',
    description: 'Compact lighting and rechargeable everyday gadgets.',
    image:
      'https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?auto=format&fit=crop&w=600&q=80',
    productCount: 2,
    sortOrder: 3,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat-electronics',
    name: 'Electronics',
    slug: 'electronics',
    description: 'Lighting and home electronics essentials.',
    image:
      'https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?auto=format&fit=crop&w=600&q=80',
    productCount: 0,
    sortOrder: 4,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat-beauty-personal-care',
    name: 'Beauty & Personal Care',
    slug: 'beauty-personal-care',
    description: 'Daily personal care items.',
    image:
      'https://images.unsplash.com/photo-1585421514284-efb74c2b69ba?auto=format&fit=crop&w=600&q=80',
    productCount: 0,
    sortOrder: 5,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

/**
 * Clean baseline single-product catalog matching existing Boricart single-offer
 * IDs, slugs, SKUs, and prices. Intentionally excludes fabricated reviews,
 * invented customer stories, urgency timers, and private supplier cost fields.
 * Never mutates custom_products_cache.json and never includes native bundle offers.
 */
export const INITIAL_PRODUCTS: Product[] = [
  {
    id: 'bori-mold-remover-gel',
    name: 'Mold Remover Gel',
    slug: 'mold-remover-gel',
    sku: 'BC-CLN-MOLD',
    shortDescription:
      'Thick cleaning gel formulated for dark stains on bathroom tiles, kitchen sinks, and rubber seals.',
    description:
      'Thick cling gel designed for vertical bathroom tiles, shower corners, kitchen sink edges, and washing machine seals.',
    regularPrice: 5600,
    promotionalPrice: 4500,
    productType: 'physical',
    offerMode: 'single',
    categoryId: 'cat-cleaning',
    categoryName: 'Cleaning',
    collectionId: 'cleaning-solutions',
    tags: ['Mold', 'Bathroom', 'Kitchen'],
    mainImage:
      'https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1585421514284-efb74c2b69ba?auto=format&fit=crop&w=600&q=80',
    ],
    stockQuantity: 65,
    stockStatus: 'in_stock',
    specifications: 'Net Weight: 120g | Form: Cling Gel | Includes pointed nozzle',
    usageInstructions:
      'Dry the surface, apply gel directly onto stained lines, allow time to act, then wipe or rinse clean.',
    reviewsList: [],
    reviewCount: 0,
    faqsList: [
      {
        id: 'faq-mold-delivery',
        question: 'How much is delivery?',
        answer: `Single Offers delivery is a flat ₦${STANDARD_SINGLE_DELIVERY_FEE.toLocaleString('en-NG')} nationwide below ₦${FREE_DELIVERY_THRESHOLD.toLocaleString('en-NG')}. Orders of ₦${FREE_DELIVERY_THRESHOLD.toLocaleString('en-NG')} or more qualify for free delivery.`,
      },
    ],
    status: 'published',
    isFeatured: true,
    isBestSeller: false,
    isFreeDelivery: false,
    deliveryDiscountPercent: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'bori-drain-blockage-remover',
    name: 'Drain Blockage Remover',
    slug: 'drain-blockage-remover',
    sku: 'BC-CLN-DRAIN',
    shortDescription:
      'Fast-acting drain cleaner for kitchen sinks, shower drains, and household pipes.',
    description:
      'Designed to help clear common grease, soap, and hair buildup in household kitchen and bathroom drains.',
    regularPrice: 4500,
    promotionalPrice: 3800,
    productType: 'physical',
    offerMode: 'single',
    categoryId: 'cat-cleaning',
    categoryName: 'Cleaning',
    collectionId: 'cleaning-solutions',
    tags: ['Drain Opener', 'Kitchen Sink', 'Bathroom'],
    mainImage:
      'https://images.unsplash.com/photo-1585421514284-efb74c2b69ba?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1585421514284-efb74c2b69ba?auto=format&fit=crop&w=600&q=80',
    ],
    stockQuantity: 50,
    stockStatus: 'in_stock',
    specifications: 'Household drain maintenance cleaner',
    usageInstructions: 'Follow bottle instructions and keep out of reach of children.',
    reviewsList: [],
    reviewCount: 0,
    status: 'published',
    isFeatured: true,
    isBestSeller: false,
    isFreeDelivery: false,
    deliveryDiscountPercent: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'bori-nail-free-glue',
    name: 'Nail-Free Glue',
    slug: 'nail-free-glue',
    sku: 'BC-HME-GLUE',
    shortDescription:
      'Strong mounting adhesive for lightweight shelves, hooks, and bathroom fittings without drilling.',
    description:
      'No-drill adhesive suited for tiles, glass, metal, and smooth wall surfaces for everyday home mounting.',
    regularPrice: 3050,
    promotionalPrice: 2500,
    productType: 'physical',
    offerMode: 'single',
    categoryId: 'cat-home-living',
    categoryName: 'Home & Living',
    collectionId: 'home-improvement',
    tags: ['Adhesive', 'No Drilling', 'Wall Mount'],
    mainImage:
      'https://images.unsplash.com/photo-1527515637462-cff94eecc1ac?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1527515637462-cff94eecc1ac?auto=format&fit=crop&w=600&q=80',
    ],
    stockQuantity: 90,
    stockStatus: 'in_stock',
    specifications: 'No-drill mounting adhesive',
    usageInstructions: 'Clean and dry both surfaces, apply evenly, and allow curing time before loading.',
    reviewsList: [],
    reviewCount: 0,
    status: 'published',
    isFeatured: true,
    isBestSeller: false,
    isFreeDelivery: false,
    deliveryDiscountPercent: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'bori-motion-sensor-light',
    name: 'Motion Sensor Light',
    slug: 'motion-sensor-light',
    sku: 'BC-GAD-LIGHT',
    shortDescription:
      'Compact rechargeable motion-activated light for hallways, wardrobes, and staircases.',
    description:
      'Automatic indoor sensor lighting that mounts easily in dark corners, closets, and stairs.',
    regularPrice: 6000,
    promotionalPrice: 5000,
    productType: 'physical',
    offerMode: 'single',
    categoryId: 'cat-gadgets',
    categoryName: 'Gadgets',
    collectionId: 'smart-gadgets',
    tags: ['Sensor Light', 'Rechargeable', 'Wardrobe'],
    mainImage:
      'https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?auto=format&fit=crop&w=600&q=80',
    ],
    stockQuantity: 80,
    stockStatus: 'in_stock',
    specifications: 'Rechargeable indoor LED motion sensor light',
    usageInstructions: 'Charge fully before mounting using included magnetic or adhesive strip.',
    reviewsList: [],
    reviewCount: 0,
    status: 'published',
    isFeatured: true,
    isBestSeller: false,
    isFreeDelivery: false,
    deliveryDiscountPercent: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'bori-spin-scrubber',
    name: 'Boricart Cordless Electric Spin Scrubber Pro',
    slug: 'boricart-cordless-electric-spin-scrubber-pro',
    sku: 'BC-CLN-001',
    shortDescription:
      'Cordless rotating brush designed for bathroom tiles, tubs, floors, and kitchen surfaces.',
    description:
      'Rechargeable cordless spin scrubber with interchangeable brush heads for everyday bathroom and floor cleaning.',
    regularPrice: 38000,
    promotionalPrice: 29500,
    productType: 'physical',
    offerMode: 'single',
    categoryId: 'cat-cleaning',
    categoryName: 'Cleaning',
    collectionId: 'cleaning-solutions',
    tags: ['Bathroom', 'Kitchen', 'Cordless'],
    mainImage:
      'https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?auto=format&fit=crop&w=600&q=80',
    ],
    stockQuantity: 42,
    stockStatus: 'in_stock',
    specifications: 'Cordless rechargeable spin scrubber',
    usageInstructions: 'Attach suitable brush head, charge before use, and rinse heads after cleaning.',
    reviewsList: [],
    reviewCount: 0,
    status: 'published',
    isFeatured: true,
    isBestSeller: false,
    isFreeDelivery: false,
    deliveryDiscountPercent: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'bori-spray-mop',
    name: 'Boricart 3-in-1 Ultra-Microfiber Spray Mop',
    slug: 'boricart-3-in-1-ultra-microfiber-spray-mop',
    sku: 'BC-CLN-002',
    shortDescription:
      'Lightweight spray mop with refillable tank and washable microfiber cleaning pad.',
    description:
      'Convenient everyday floor mop with trigger spray bottle for tile, marble, and laminate floors.',
    regularPrice: 22000,
    promotionalPrice: 17500,
    productType: 'physical',
    offerMode: 'single',
    categoryId: 'cat-cleaning',
    categoryName: 'Cleaning',
    collectionId: 'cleaning-solutions',
    tags: ['Floor Care', 'Microfiber', 'Lightweight'],
    mainImage:
      'https://images.unsplash.com/photo-1527515637462-cff94eecc1ac?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1527515637462-cff94eecc1ac?auto=format&fit=crop&w=600&q=80',
    ],
    stockQuantity: 28,
    stockStatus: 'in_stock',
    specifications: 'Refillable spray bottle | Washable microfiber pad',
    usageInstructions: 'Fill reservoir with water or mild floor solution and squeeze trigger to mist.',
    reviewsList: [],
    reviewCount: 0,
    status: 'published',
    isFeatured: false,
    isBestSeller: false,
    isFreeDelivery: false,
    deliveryDiscountPercent: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'bori-powerbank-20k',
    name: 'Boricart UltraPower 20,000mAh 65W Fast Charge Power Bank',
    slug: 'boricart-ultrapower-20000mah-65w-fast-charge-power-bank',
    sku: 'BC-GAD-001',
    shortDescription:
      'High-capacity 20,000mAh portable charger for phones, tablets, and compatible laptops.',
    description:
      'Portable fast-charging battery pack built for travel, daily work, and backup power.',
    regularPrice: 42000,
    promotionalPrice: 34500,
    productType: 'physical',
    offerMode: 'single',
    categoryId: 'cat-gadgets',
    categoryName: 'Gadgets',
    collectionId: 'smart-gadgets',
    tags: ['Power Bank', 'Fast Charge', '65W PD'],
    mainImage:
      'https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?auto=format&fit=crop&w=600&q=80',
    ],
    stockQuantity: 35,
    stockStatus: 'in_stock',
    specifications: 'Capacity: 20,000mAh | Output: up to 65W PD',
    usageInstructions: 'Charge with a compatible USB-C cable and store away from excessive heat.',
    reviewsList: [],
    reviewCount: 0,
    status: 'published',
    isFeatured: false,
    isBestSeller: false,
    isFreeDelivery: false,
    deliveryDiscountPercent: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'bori-smart-sensor-bin',
    name: 'Boricart Touchless Motion Sensor Smart Trash Bin (15L)',
    slug: 'boricart-touchless-motion-sensor-smart-trash-bin-15l',
    sku: 'BC-HME-001',
    shortDescription:
      '15-litre covered waste bin with touchless motion-sensor lid for kitchen or bathroom use.',
    description:
      'Slim-profile covered bin that opens automatically with motion detection for cleaner daily disposal.',
    regularPrice: 28000,
    promotionalPrice: 22900,
    productType: 'physical',
    offerMode: 'single',
    categoryId: 'cat-home-living',
    categoryName: 'Home & Living',
    collectionId: 'everyday-essentials',
    tags: ['Smart Home', 'Touchless', 'Kitchen'],
    mainImage:
      'https://images.unsplash.com/photo-1527515637462-cff94eecc1ac?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1527515637462-cff94eecc1ac?auto=format&fit=crop&w=600&q=80',
    ],
    stockQuantity: 18,
    stockStatus: 'in_stock',
    specifications: 'Capacity: 15L | Lid: Motion Sensor',
    usageInstructions: 'Install batteries, fit standard liner bag, and keep lid sensor clean and dry.',
    reviewsList: [],
    reviewCount: 0,
    status: 'published',
    isFeatured: false,
    isBestSeller: false,
    isFreeDelivery: false,
    deliveryDiscountPercent: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export const DEFAULT_PAGES_CONTENT: SitePagesContent = {
  aboutTitle: 'Everyday essentials. Better value.',
  aboutSubtitle:
    'Boricart provides practical home, cleaning, and everyday lifestyle essentials delivered across Nigeria.',
  aboutStory:
    'Boricart operates two straightforward shopping options: Single Offers for individual items at clear nationwide pricing, and dedicated Bundle Offers with delivery already included in the package price.',
  aboutMission:
    'To keep online shopping honest, simple, and transparent with clear prices and reliable customer support.',
  aboutPromise:
    'Single Offers carry a flat ₦5,000 nationwide delivery fee below ₦25,000 and free delivery at ₦25,000 or above. Approved Bundle Offers always include free delivery.',
  aboutValues: [
    'Transparent pricing with no hidden checkout fees',
    'Flat ₦5,000 nationwide Single Offers delivery below ₦25,000',
    'Free delivery on Single Offers from ₦25,000 and approved Bundle Offers',
    `Direct customer support on ${SUPPORT_PHONE_DISPLAY}`,
  ],
  contactHeading: 'Contact Boricart',
  contactSubheading:
    'Reach our support team on WhatsApp, phone, or email for order updates and product questions.',
  officeAddress: 'Lagos, Nigeria (Nationwide Dispatch)',
  businessHours: 'Monday – Saturday, 8:00 AM – 6:00 PM WAT',
  deliveryHeadline: 'Nationwide Delivery Policy',
  deliveryHubsTitle: 'Simple flat-rate delivery across all 36 states & FCT - Abuja',
  deliveryLagosInfo: 'Lagos delivery: 1–2 business days.',
  deliveryNationwideTitle: 'Nationwide Delivery',
  deliveryNationwideInfo:
    'All other Nigerian states & FCT - Abuja: 2–5 business days. Single Offers carry a flat ₦5,000 fee below ₦25,000 and free delivery at ₦25,000 or above.',
  returnsPolicyText:
    'Contact support within 48 hours of delivery if an item arrives damaged or incomplete so we can assist promptly.',
  privacyPolicyText:
    'Boricart collects only the information needed to confirm and deliver your order. Abandoned-cart follow-up messages are sent strictly when you opt in, and you can opt out at any time.',
  termsConditionsText:
    'All Single Offer and Bundle Offer prices are shown in Nigerian Naira (₦). Orders are verified server-side prior to confirmation.',
  warrantyText:
    'Contact support within 48 hours of delivery if an item arrives damaged or incomplete so we can assist promptly.',
  contactFaqs: [
    {
      id: 'faq-delivery-policy',
      question: 'How much is delivery?',
      answer:
        'Single Offers carry a flat ₦5,000 delivery fee across all 36 states and FCT - Abuja when your subtotal is below ₦25,000. Single Offer orders of ₦25,000 or more qualify for free delivery. Approved Bundle Offers include free delivery (₦0).',
    },
    {
      id: 'faq-support',
      question: 'How do I reach customer support?',
      answer: `Call or message us on WhatsApp at ${SUPPORT_PHONE_DISPLAY}, or email ${SUPPORT_EMAIL}.`,
    },
  ],
};

export const DEFAULT_SETTINGS: StoreSettings = {
  whatsappNumber: SUPPORT_WHATSAPP_NUMBER,
  storeName: 'BORICART',
  supportEmail: SUPPORT_EMAIL,
  supportPhone: SUPPORT_PHONE_DISPLAY,
  officeAddress: 'Lagos, Nigeria (Nationwide Dispatch)',
  deliveryFee: STANDARD_SINGLE_DELIVERY_FEE,
  freeDeliveryThreshold: FREE_DELIVERY_THRESHOLD,
  deliveryDiscountPercent: 0,
  lagosDeliveryFee: STANDARD_SINGLE_DELIVERY_FEE,
  nationwideDeliveryFee: STANDARD_SINGLE_DELIVERY_FEE,
  stateDeliveryFees: { ...DEFAULT_STATE_DELIVERY_FEES },
  deliveryEstimatedDays: '1–5 business days nationwide',
  announcementMessages: [
    'Free delivery on Single Offers from ₦25,000 · Flat ₦5,000 nationwide below ₦25,000',
    'Approved Bundle Offers include free delivery',
  ],
  heroTagline: 'Boricart Nigeria',
  heroHeadline: 'Everyday essentials.',
  heroSubhead: 'Better value.',
  heroDescription:
    'Shop Single Offers at clear prices with flat ₦5,000 delivery below ₦25,000, or explore dedicated Bundle Offers with delivery included.',
  heroButtonText: 'Shop Single Offers',
  pagesContent: DEFAULT_PAGES_CONTENT,
  customDomain: 'https://www.boricart.com.ng',
  updatedAt: '2026-12-23T00:00:00.000Z',
};
