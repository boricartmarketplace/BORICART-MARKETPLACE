export interface ProductReview {
  id: string;
  author: string;
  location?: string;
  rating: number; // 1 to 5
  comment: string;
  date: string;
  verifiedBuyer?: boolean;
}

export interface ProductFaq {
  id: string;
  question: string;
  answer: string;
}

export interface ProductPackageOffer {
  id: string; // e.g. "offer-1", "offer-2", "offer-3"
  title: string; // e.g. "Buy 1 Piece", "Buy 2 Pieces (Most Popular)", "Buy 3 Pieces (Family Pack)"
  subtext?: string; // Editable subtitle displayed below the package title on the sales page
  units: number; // 1, 2, 3
  price: number; // Bundle selling price in NGN
  originalPrice?: number; // Struck-through original price in NGN
  badge?: string; // e.g. "Standard Offer", "🔥 Most Popular", "⚡ Best Value"
  gift?: string; // Column for custom gift e.g. "Free Microfiber Sponge + Extra Brush Head"
  isFreeDelivery?: boolean; // When true, delivery is free for this package
  isPopular?: boolean; // Highlight badge
}

export interface BundleProductItem {
  productId: string;
  productName: string;
  productImage: string;
  regularPrice: number;
  quantity: number;
}

export interface SalesPageCustomColumnItem {
  id: string;
  title: string;
  content: string; // Supports paragraphs or bullet lines
  imageUrl?: string;
  buttonText?: string; // Optional CTA button that scrolls to #checkout
}

export interface SalesPageCustomSection {
  id: string;
  heading: string;
  subheading?: string;
  layout: '1-col' | '2-col' | '3-col';
  style: 'light' | 'amber' | 'dark' | 'emerald';
  placement:
    | 'below_hero'
    | 'below_video'
    | 'below_price'
    | 'below_story'
    | 'above_checkout'
    | 'below_checkout';
  columns: SalesPageCustomColumnItem[];
}

export interface SalesPageHowItWorksStep {
  title: string;
  description: string;
}

export interface SalesPageConfig {
  // Header & Top Bar
  showUrgencyStrip?: boolean;
  headerStoreLabel?: string;
  headerSubLabel?: string;
  headerButtonText?: string;

  // Hero Headline & Social Proof Strip
  heroEyebrow?: string;
  ratingText?: string;
  buyerCountText?: string;
  stockBadgeText?: string;
  heroImageCaption?: string;

  // Quick Jump Promo Banner
  showQuickBanner?: boolean;
  quickBannerTitle?: string;
  quickBannerText?: string;
  quickBannerButtonText?: string;

  // 3 Trust Seals
  showTrustSeals?: boolean;
  trustSeal1?: string;
  trustSeal2?: string;
  trustSeal3?: string;

  // Video & 4-Photo Gallery Section Copy
  videoEyebrow?: string;
  videoHeading?: string;
  videoSubheading?: string;
  videoButtonText?: string;
  showGallery?: boolean;
  galleryHeading?: string;
  gallerySubheading?: string;

  // Countdown Timer & Deal Box
  timerScarcityText?: string;
  dealEyebrow?: string;
  dealButtonText?: string;
  dealSecurityNote?: string;

  // Story, Problem/Solution, Benefits, Description
  storyEyebrow?: string;
  storyCtaText?: string;
  problemHeading?: string;
  solutionHeading?: string;
  benefitsHeading?: string;
  descriptionHeading?: string;
  specificationsHeading?: string;

  // How It Works (3 Editable Steps)
  showHowItWorks?: boolean;
  howItWorksHeading?: string;
  howItWorksSteps?: SalesPageHowItWorksStep[];

  // Reviews, Guarantee, FAQs
  showReviews?: boolean;
  customReviewsManaged?: boolean;
  verifiedCompareAtPrice?: boolean;
  reviewsEyebrow?: string;
  reviewsHeading?: string;
  showGuarantee?: boolean;
  guaranteeHeading?: string;
  showFaqs?: boolean;
  faqsHeading?: string;

  // Checkout Form Section
  checkoutBadge?: string;
  checkoutHeading?: string;
  checkoutSubheading?: string;
  showImportantNotice?: boolean;
  importantNoticeTitle?: string;
  importantNoticeBody?: string;
  step1Heading?: string;
  step2Heading?: string;
  checkoutButtonText?: string;

  // Footer, Sticky Bar & Social Proof Popup
  footerDisclaimer?: string;
  footerWhatsappText?: string;
  stickyButtonText?: string;
  showRecentBuyerPopup?: boolean;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  sku: string;
  shortDescription: string;
  description: string;
  regularPrice: number;
  promotionalPrice?: number;
  categoryId: string;
  categoryName: string;
  collectionId?: string;
  tags: string[];
  mainImage: string;
  images: string[];
  stockQuantity: number;
  stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock';
  specifications: string;
  usageInstructions: string;
  headline?: string;
  problem?: string;
  solution?: string;
  benefits?: string[];
  videoUrl?: string;
  productType?: 'physical' | 'digital' | 'bundle' | 'service';
  offerMode?: 'single' | 'bundle' | 'tiered'; // 'single' = single product & price, 'bundle' = multi-product bundle (3-4+ items), 'tiered' = Buy 1/2/3 quantity tiers
  bundleItems?: BundleProductItem[]; // Existing products combined together when creating a bundle offer
  costPrice?: number; // Cost of Goods Sold (COGS) in NGN
  sourcingType?: 'imported' | 'locally_sourced' | 'both'; // Origin of item (Imported vs Locally Sourced)
  importedCostPrice?: number; // Cost price for imported units in NGN
  localCostPrice?: number; // Cost price for locally sourced units in NGN
  adSpend?: number; // Marketing / Ad cost per unit in NGN
  offlinePrice?: number; // In-store / Walk-in selling price in NGN
  offlineSoldCount?: number; // Units sold offline entered by admin
  status: 'draft' | 'published' | 'archived';
  isFeatured: boolean;
  isBestSeller: boolean;
  showInHeroAds?: boolean; // Display this product in the rotating Hero Ads section
  heroAdBadge?: string; // Optional custom promotional badge (e.g., "HOT DEAL • 25% OFF")
  heroAdHeadline?: string; // Optional custom advertising headline for hero banner
  rating?: number;
  reviewCount?: number;

  // AI-Powered Sales Page & Urgency extensions
  storyHeadline?: string; // e.g., "The Story: How Amaka Saved ₦85,000 in Repairs"
  storyText?: string; // Relatable narrative that connects emotionally with buyers
  urgencyNotice?: string; // Urgency banner e.g., "⚡ Special Flash Sale: 35% OFF Today + Pay on Delivery!"
  enableTimer?: boolean; // Show live countdown urgency timer
  timerHeadline?: string; // e.g., "PROMOTIONAL OFFER EXPIRES IN:"
  timerHours?: number; // Rolling duration in hours (default: 24)
  reviewsList?: ProductReview[]; // Custom reviews editable by admin
  faqsList?: ProductFaq[]; // Product FAQs editable by admin
  guaranteeText?: string; // Warranty/Guaranty copy
  freeDeliveryNote?: string; // Delivery incentive copy
  deliveryFeeOverride?: number; // Optional specific delivery fee in NGN for this product
  deliveryDiscountPercent?: number; // Delivery fee discount % (e.g. 100 = 100% free, 50 = 50% free, 30 = 30% free, 90 = pay 10% of fee)
  isFreeDelivery?: boolean; // When true, free delivery is automatically applied for this product
  packageOffers?: ProductPackageOffer[]; // Configurable Buy 1, Buy 2, Buy 3 bundle packages with gifts
  salesPageConfig?: SalesPageConfig; // Full backend customization for every section & label on the sales page
  customSections?: SalesPageCustomSection[]; // Admin-created custom columns & sections for the sales page
  productPixels?: PagePixelOverride; // Dedicated Meta, Google, TikTok & Pinterest pixels for this specific product page

  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  image: string;
  imageAlt?: string;
  iconName?: string;
  productCount: number;
  publishedProductCount?: number;
  totalProductCount?: number;
  sortOrder: number;
  status?: 'draft' | 'published' | 'archived';
  isVisible?: boolean;
  themePreset?: 'gold' | 'sage' | 'teal' | 'coral' | 'blue' | 'custom';
  bgColor?: string | null;
  fgColor?: string | null;
  cleanupReason?: string | null;
  updatedBy?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export type HomepageBannerTargetType = 'product' | 'bundle' | 'category' | 'shop';

export interface HomepageBanner {
  id: string;
  renderMode?: 'full_image' | 'composed';
  heading: string;
  subheading: string;
  eyebrow: string;
  ctaLabel: string;
  imageUrl: string;
  mobileImageUrl?: string;
  imageAlt: string;
  themePreset: 'gold' | 'teal' | 'coral' | 'sage' | 'charcoal' | 'custom';
  bgColor?: string | null;
  fgColor?: string | null;
  accentColor?: string | null;
  btnBgColor?: string | null;
  btnFgColor?: string | null;
  targetType: HomepageBannerTargetType;
  targetRef: string;
  targetHref?: string;
  status: 'draft' | 'published' | 'archived';
  isEnabled: boolean;
  sortOrder: number;
  // Derived live from authoritative linked product/bundle — never overridden manually
  linkedProductId?: string | null;
  derivedPriceNgn?: number | null;
  derivedPriceLabel?: string | null;
  derivedDeliveryText?: string;
  isFreeDelivery?: boolean;
  targetExists?: boolean;
  targetPublished?: boolean;
  publishedAt?: string | null;
  publishedBy?: string | null;
  createdBy?: string;
  updatedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CollectionItem {
  id: string;
  name: string;
  slug: string;
  description: string;
  image: string;
  productThumbnails: string[];
  badge?: string;
}

export interface OrderItem {
  productId: string;
  productName: string;
  productImage: string;
  price: number;
  costPrice?: number;
  adSpend?: number;
  quantity: number;
  sku?: string;
  packageTitle?: string;
  gift?: string; // Included promotional gift for this package
}

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'
  | 'failed_delivery';

export type PaymentStatus = 'unpaid' | 'paid';

export type OrderSourceDomain =
  | 'boricart.com.ng'
  | 'shopatboricart.com.ng'
  | 'in_store_pos'
  | 'legacy';

export type OrderOfferType =
  | 'single'
  | 'marketplace_bundle'
  | 'premium_bundle'
  | 'pos_sale';

export type FulfillmentStage =
  | 'new'
  | 'awaiting_confirmation'
  | 'confirmed'
  | 'dispatched'
  | 'in_transit'
  | 'delivered'
  | 'returned'
  | 'cancelled';

export type RemittanceStatus =
  | 'not_applicable'
  | 'pending_collection'
  | 'collected_by_agent'
  | 'remitted'
  | 'disputed';

export type AbandonedLeadStatus =
  | 'pending_followup'
  | 'contacted'
  | 'recovered'
  | 'opted_out'
  | 'expired'
  | 'suppressed_converted';

export interface AbandonedLead {
  id: string;
  sourceDomain: OrderSourceDomain;
  formType: 'general_store' | 'premium_sales';
  customerFirstName: string;
  customerName?: string;
  phone?: string;
  whatsappNumber?: string;
  phoneHash: string;
  state?: string;
  productId?: string;
  productSlug?: string;
  offerSlug?: string;
  crmSourceTag?: string;
  productName?: string;
  packageId?: string;
  packageTitle?: string;
  estimatedValue?: number;
  consentGiven: boolean;
  consentVersion: string;
  consentTimestamp: string;
  consentTextHash: string;
  status: AbandonedLeadStatus;
  attemptCount: number;
  followupAttempts: number;
  assignedAgentUid?: string;
  assignedAgentName?: string;
  lastContactedAt?: string;
  lastContactedBy?: string;
  notes?: string;
  convertedOrderNumber?: string;
  convertedAt?: string;
  optedOutAt?: string;
  contactPurgedAt?: string;
  expiresAt: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  fbclid?: string;
  ttclid?: string;
  gclid?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerName: string;
  phone: string;
  whatsappNumber?: string;
  email?: string;
  state: string;
  city: string;
  deliveryAddress: string;
  items: OrderItem[];
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  costAmount?: number; // Total Cost of Goods Sold
  adSpendAmount?: number; // Total Ad Spend allocated
  netProfit?: number; // Revenue - COGS - Ad Spend
  paymentMethod: 'cash_on_delivery' | 'cash' | 'pos_terminal' | 'bank_transfer' | 'split';
  paymentStatus: PaymentStatus;
  status: OrderStatus;
  deliveryMode?: 'free_delivery' | 'self_arranged'; // >= ₦25,000 or approved bundle qualifies for Boricart free delivery; < ₦25,000 single order applies flat ₦5,000 nationwide delivery fee
  channel?: 'online' | 'offline';
  salesChannel?: 'online_store' | 'walk_in' | 'offline_pos' | 'direct_whatsapp' | 'exhibition';
  cashierName?: string;
  notes?: string;

  // Phase 2 Source Separation & Unified CRM
  sourceDomain?: OrderSourceDomain;
  offerType?: OrderOfferType;
  offerSlug?: string;
  crmSourceTag?: string;
  externalOrderId?: string;
  assignedAgentUid?: string;
  assignedAgentName?: string;
  assignedAt?: string;
  fulfillmentStage?: FulfillmentStage;
  remittanceStatus?: RemittanceStatus;
  collectedAmount?: number;
  remittedAmount?: number;
  agentBalanceDue?: number;
  remittanceRef?: string;
  remittedAt?: string;
  crmVersion?: number;

  // QuickWipe / Bundle COD Deposit, Dispatch Feasibility & Delivery Attempt Cost Tracking
  currency?: 'NGN';
  paymentTerm?: 'cod_full' | 'deposit_required';
  depositRequired?: boolean;
  depositStatus?: 'not_required' | 'pending' | 'paid';
  depositAmount?: number | null;
  depositRecordedAt?: string;
  depositRef?: string;
  dispatchConfirmationRequired?: boolean;
  dispatchFeasibilityNote?: string;
  inventoryReservedPacks?: number;
  inventoryStatus?: 'none' | 'reserved' | 'released' | 'deducted';
  deliveryAttempts?: Array<{
    attemptNumber: number;
    outcome: 'failed' | 'rescheduled' | 'delivered';
    cost: number;
    reason?: string;
    at: string;
    riderOrHub?: string;
  }>;
  deliveryAttemptCount?: number;
  totalDeliveryTripCost?: number;
  rescheduledFor?: string;
  recognizedRevenue?: number;

  // Stable conversion tracking event IDs (Lead on COD submit, Purchase ONLY on verified paid)
  trackingLeadEventId?: string;
  trackingLeadFiredAt?: string;
  trackingPurchaseEventId?: string;
  trackingPurchaseFiredAt?: string;

  // Ad Tracking & Attribution (Facebook, TikTok, Google)
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  fbclid?: string;
  ttclid?: string;
  gclid?: string;

  createdAt: string;
  updatedAt: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface CrmAuditEntry {
  at: string;
  action: string;
  actorUid?: string;
  actorEmail?: string;
  actorRole?: string;
  targetType?: string;
  targetId?: string;
  sourceDomain?: string;
  outcome: string;
  detail?: string;
}

export type AdminRole = 'overall_admin' | 'store_keeper' | 'order_dispatcher';

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  status: 'active' | 'suspended';
  phone?: string;
  createdAt: string;
  lastActive?: string;
}

export interface SiteFaq {
  id?: string;
  question?: string;
  answer?: string;
  category?: 'orders' | 'delivery' | 'payments' | 'products' | string;
  q?: string;
  a?: string;
}

export interface SitePagesContent {
  // About Page
  aboutTitle: string;
  aboutSubtitle: string;
  aboutStory: string;
  aboutMission: string;
  aboutPromise: string;
  aboutValues: string[];
  aboutImage?: string;
  aboutHeroEyebrow?: string;
  aboutWhyEyebrow?: string;
  aboutWhyHeading?: string;
  aboutPillarsEyebrow?: string;
  aboutPillarsHeading?: string;
  aboutPillar1Title?: string;
  aboutPillar1Desc?: string;
  aboutPillar2Title?: string;
  aboutPillar2Desc?: string;
  aboutPillar3Title?: string;
  aboutPillar3Desc?: string;
  aboutPillar4Title?: string;
  aboutPillar4Desc?: string;
  aboutCtaHeading?: string;
  aboutCtaSubtitle?: string;
  aboutCtaButtonText?: string;

  // Contact Page
  contactEyebrow?: string;
  contactHeading: string;
  contactSubheading: string;
  officeAddress: string;
  businessHours: string;
  contactWhatsappTitle?: string;
  contactWhatsappDesc?: string;
  contactWhatsappBtn?: string;
  contactHqLabel?: string;
  contactPhoneLabel?: string;
  contactPhoneSubtext?: string;
  contactEmailLabel?: string;
  contactHoursLabel?: string;
  contactFormTitle?: string;
  contactFormSubtitle?: string;
  contactFormButton?: string;
  contactFaqsTitle?: string;
  contactFaqs?: SiteFaq[];
  faqs?: SiteFaq[];

  // Delivery & Returns
  deliveryHeadline?: string;
  deliveryHubsTitle?: string;
  deliveryLagosInfo: string;
  deliveryNationwideTitle?: string;
  deliveryNationwideInfo: string;
  deliveryCodGuarantee?: string;
  returnsPolicyText: string;
  warrantyPeriodDays?: number;
  warrantyText?: string;
  warrantyPolicyText?: string;

  // Legal Policies
  policyLastUpdated?: string;
  termsHeadline?: string;
  termsConditionsText?: string;
  termsContent?: string;
  privacyHeadline?: string;
  privacyPolicyText?: string;
  privacyContent?: string;

  // Home, Header & Footer Content
  headerCodBadge?: string;
  homeDeliveryBannerTitle?: string;
  homeDeliveryBannerSubtitle?: string;
  homePromoTag?: string;
  homePromoTitle?: string;
  homePromoDesc?: string;
  homePromoBtn?: string;
  homeWhy1Title?: string;
  homeWhy1Desc?: string;
  homeWhy2Title?: string;
  homeWhy2Desc?: string;
  homeWhy3Title?: string;
  homeWhy3Desc?: string;
  homeWhy4Title?: string;
  homeWhy4Desc?: string;
  homeVipEyebrow?: string;
  homeVipTitle?: string;
  homeVipDesc?: string;
  homeVipBtn?: string;
  footerBio?: string;
  footerLocationLine?: string;
  footerDispatchHours?: string;
  footerCopyright?: string;
  socialFacebookUrl?: string;
  socialInstagramUrl?: string;
  socialTiktokUrl?: string;
  socialYoutubeUrl?: string;
  socialPinterestUrl?: string;
}

export type StorePagePixelKey =
  | 'home'
  | 'shop'
  | 'category'
  | 'cart'
  | 'checkout'
  | 'order-confirmation'
  | 'about'
  | 'contact'
  | 'delivery-policy'
  | 'terms'
  | 'privacy';

export interface PagePixelOverride {
  facebookPixelId?: string;
  googleTagId?: string;
  tiktokPixelId?: string;
  pinterestTagId?: string;
  enabled?: boolean;
  customEventName?: string; // Optional custom event fired on this page (e.g. "ViewedHomePage")
}

export interface PixelSettings {
  facebookPixelId?: string;
  facebookPixelEnabled?: boolean;
  googleTagId?: string; // e.g. G-XXXXXXX or AW-XXXXXXXX
  googleTagEnabled?: boolean;
  tiktokPixelId?: string;
  tiktokPixelEnabled?: boolean;
  pinterestTagId?: string;
  pinterestTagEnabled?: boolean;
  testMode?: boolean;
  // Dedicated pixel layer that fires on ALL product sales pages
  allProductPagesPixels?: PagePixelOverride;
  // Dedicated per-page pixels for monitoring each individual storefront page
  pagePixels?: Partial<Record<StorePagePixelKey, PagePixelOverride>>;
}

export interface HeroAdSlide {
  id: string;
  productId?: string;
  badge?: string;
  headline: string;
  subhead?: string;
  description: string;
  buttonText?: string;
  image: string;
  price?: number;
  originalPrice?: number;
  discountPercentage?: number;
  backgroundColor?: string;
  isActive: boolean;
  sortOrder?: number;
}

export interface StoreSettings {
  whatsappNumber: string;
  storeName: string;
  supportEmail: string;
  supportPhone: string;
  officeAddress?: string;
  deliveryFee: number;
  freeDeliveryThreshold: number;
  deliveryDiscountPercent?: number; // Optional global adjustable delivery discount % (100 = 100% free, 50 = 50% free, 30 = 30% free, 90 = pay 10% of fee)
  lagosDeliveryFee?: number;
  nationwideDeliveryFee?: number;
  stateDeliveryFees?: Record<string, number>; // Standard delivery fee per Nigerian state (flat ₦5,000 across all 36 states & FCT - Abuja)
  deliveryEstimatedDays?: string;
  announcementMessages?: string[];
  heroImage?: string;
  heroTagline?: string;
  heroHeadline?: string;
  heroSubhead?: string;
  heroDescription?: string;
  heroButtonText?: string;
  heroAdsSlides?: HeroAdSlide[]; // Custom or product promotional ad slides
  heroSelectedProductIds?: string[]; // IDs of products explicitly selected by admin to rotate in Hero Ads
  heroAutoScrollInterval?: number; // Auto-scroll interval in seconds (default: 5)
  pagesContent?: Partial<SitePagesContent>;
  pixels?: PixelSettings;
  customDomain?: string; // e.g. "https://www.boricart.com.ng"
  updatedAt: string;
}

export interface FilterState {
  categoryId?: string;
  minPrice?: number;
  maxPrice?: number;
  inStockOnly?: boolean;
  sortBy?: 'newest' | 'price-asc' | 'price-desc' | 'popular';
  searchQuery?: string;
}

export interface PageVisit {
  id: string;
  dateKey: string; // YYYY-MM-DD in Africa/Lagos timezone
  visitorId: string; // Anonymous persistent visitor identifier
  path: string; // Normalized URL path e.g. "/product/mold-remover-gel", "/", "/shop"
  pageLabel: string; // Human-readable page or product title
  pageType: 'home' | 'product' | 'shop' | 'category' | 'checkout' | 'other';
  productSlug?: string;
  source: string; // Facebook, Instagram, TikTok, Google, WhatsApp, Pinterest, Twitter/X, YouTube, Direct, Referral
  medium?: string;
  campaign?: string;
  referrer?: string;
  deviceType: 'Mobile' | 'Desktop';
  createdAt: string; // ISO timestamp
}


