import React, { useMemo, useState } from 'react';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { Category, Product, StoreSettings } from '../types';
import { ProductCard } from '../components/common/ProductCard';
import { WhatsAppButton } from '../components/common/WhatsAppButton';
import {
  formatNaira,
  FREE_DELIVERY_THRESHOLD,
  STANDARD_SINGLE_DELIVERY_FEE,
  PRODUCT_IMAGE_FALLBACK,
} from '../firebase/services';
import { BundleOfferCard } from '../components/bundles/BundleOfferCard';
import { getVisiblePremiumBundles } from '../data/premiumBundles';
import { SUPPORT_WHATSAPP_NUMBER } from '../constants/supportConfig';

interface HomePageProps {
  products: Product[];
  categories: Category[];
  settings?: StoreSettings;
  onNavigate: (page: string, params?: Record<string, any>) => void;
  whatsappNumber?: string;
}

export const HomePage: React.FC<HomePageProps> = ({
  products,
  categories,
  settings,
  onNavigate,
  whatsappNumber = SUPPORT_WHATSAPP_NUMBER,
}) => {
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');

  // Preserve live catalog ordering (newest published first) without altering items or prices
  const publishedProducts = useMemo(() => {
    return products
      .filter((p) => p.status === 'published')
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }, [products]);

  // Catalog bundle products
  const catalogBundleOffers = useMemo(() => {
    return publishedProducts.filter(
      (p) =>
        p.offerMode === 'bundle' ||
        p.productType === 'bundle' ||
        Boolean(p.bundleItems && p.bundleItems.length > 0)
    );
  }, [publishedProducts]);

  // Feature-flagged native bundle offers (default OFF in production, visible in DEV preview)
  const visibleNativeBundles = useMemo(() => getVisiblePremiumBundles(), []);

  // Single Offers strictly exclude bundles and keep existing prices/stock unchanged
  const singleOffers = useMemo(() => {
    return publishedProducts.filter(
      (p) =>
        p.offerMode !== 'bundle' &&
        p.productType !== 'bundle' &&
        !(p.bundleItems && p.bundleItems.length > 0)
    );
  }, [publishedProducts]);

  // Authentic catalog imagery for the editorial right-hand hero composition
  const heroShowcaseProducts = useMemo(() => {
    const withPhotos = singleOffers.filter(
      (p) => typeof p.mainImage === 'string' && p.mainImage.trim().length > 0
    );
    // Prioritize distinct categories so the editorial triptych looks varied and balanced
    const picked: Product[] = [];
    const seenCategories = new Set<string>();
    for (const item of withPhotos) {
      if (picked.length >= 3) break;
      const catKey = (item.categoryId || item.categoryName || item.id).toLowerCase();
      if (!seenCategories.has(catKey)) {
        seenCategories.add(catKey);
        picked.push(item);
      }
    }
    for (const item of withPhotos) {
      if (picked.length >= 3) break;
      if (!picked.some((x) => x.id === item.id)) {
        picked.push(item);
      }
    }
    return picked;
  }, [singleOffers]);

  const activeSingleCategories = useMemo(() => {
    const usedIds = new Set(singleOffers.map((p) => p.categoryId).filter(Boolean));
    return categories.filter((c) => usedIds.has(c.id) || usedIds.has(c.slug));
  }, [categories, singleOffers]);

  const displayedSingles = useMemo(() => {
    if (selectedCategoryId === 'all') return singleOffers;
    return singleOffers.filter(
      (p) => p.categoryId === selectedCategoryId || p.categoryName === selectedCategoryId
    );
  }, [singleOffers, selectedCategoryId]);

  const thresholdAmount = settings?.freeDeliveryThreshold || FREE_DELIVERY_THRESHOLD;
  const totalBundlesCount = visibleNativeBundles.length + catalogBundleOffers.length;

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const getProductDisplayPrice = (prod: Product) =>
    typeof prod.promotionalPrice === 'number' && prod.promotionalPrice > 0
      ? prod.promotionalPrice
      : prod.regularPrice;

  return (
    <div className="bg-white text-[#111111] pb-20 sm:pb-24">
      {/* =========================================================================
          1. IMAGE-LED EDITORIAL HERO (RESTRAINED LUXURY BLACK / WHITE / WARM GOLD)
         ========================================================================= */}
      <section className="bg-[#FAF9F6] border-b border-neutral-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Editorial Copy & Dual Pill CTAs */}
            <div className="lg:col-span-6 space-y-6">
              <p className="text-xs font-semibold tracking-wider text-neutral-500">
                Boricart Nigeria · Doorstep Delivery
              </p>

              <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-bold tracking-tight leading-[1.06] text-[#111111] text-balance">
                Everyday essentials.
                <br />
                Better value.
              </h1>

              <p className="text-sm sm:text-base text-neutral-600 leading-relaxed max-w-lg">
                Thoughtfully selected home, cleaning, and smart living items — order individual
                products or save on multi-pack bundles delivered nationwide.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5 pt-1">
                <button
                  type="button"
                  onClick={() => scrollToSection('single-offers')}
                  className="h-12 px-7 rounded-full bg-[#111111] hover:bg-neutral-800 text-white font-semibold text-sm inline-flex items-center justify-center gap-2.5 shadow-sm hover:-translate-y-0.5 transition-all cursor-pointer whitespace-nowrap"
                >
                  <span>Shop Single Offers</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => scrollToSection('bundle-offers')}
                  className="h-12 px-7 rounded-full bg-[#F5A623] hover:bg-[#D98200] text-[#111111] font-semibold text-sm inline-flex items-center justify-center gap-2.5 shadow-sm hover:-translate-y-0.5 transition-all cursor-pointer whitespace-nowrap"
                >
                  <span>Shop Bundle Offers</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </div>

              <div className="pt-5 border-t border-neutral-200/90 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-neutral-600">
                <span className="font-medium text-[#111111]">Free delivery on Bundles</span>
                <span aria-hidden="true" className="text-neutral-300">
                  ·
                </span>
                <span>
                  Free Single delivery at{' '}
                  <strong className="font-semibold text-[#111111] tabular-nums">
                    {formatNaira(thresholdAmount)}+
                  </strong>
                </span>
                <span aria-hidden="true" className="text-neutral-300">
                  ·
                </span>
                <span>Pay on Delivery on eligible locations</span>
              </div>
            </div>

            {/* Right Column: Authentic Catalog Photography Composition */}
            <div className="lg:col-span-6">
              {heroShowcaseProducts.length >= 2 ? (
                <div className="grid grid-cols-12 gap-3.5 sm:gap-4 items-stretch">
                  {/* Lead Studio Frame */}
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate('product', {
                        slug: heroShowcaseProducts[0].slug,
                        id: heroShowcaseProducts[0].id,
                      })
                    }
                    className="col-span-7 group relative aspect-[4/5] rounded-3xl bg-[#EFECE6] border border-neutral-200/80 overflow-hidden text-left cursor-pointer shadow-xs hover:shadow-md transition-all"
                  >
                    <img
                      src={heroShowcaseProducts[0].mainImage || PRODUCT_IMAGE_FALLBACK}
                      alt={heroShowcaseProducts[0].name}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src = PRODUCT_IMAGE_FALLBACK;
                      }}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500"
                    />
                    <div className="absolute inset-x-3 bottom-3 sm:inset-x-4 sm:bottom-4 bg-white/95 backdrop-blur-xs rounded-2xl p-3 sm:p-3.5 border border-neutral-200/70">
                      <p className="text-[11px] text-neutral-500 truncate">
                        {heroShowcaseProducts[0].categoryName || 'Single Offer'}
                      </p>
                      <div className="flex items-baseline justify-between gap-2 mt-0.5">
                        <p className="text-xs sm:text-sm font-semibold text-[#111111] truncate">
                          {heroShowcaseProducts[0].name}
                        </p>
                        <span className="text-xs sm:text-sm font-bold text-[#111111] tabular-nums shrink-0">
                          {formatNaira(getProductDisplayPrice(heroShowcaseProducts[0]))}
                        </span>
                      </div>
                    </div>
                  </button>

                  {/* Right Twin Studio Stack */}
                  <div className="col-span-5 flex flex-col gap-3.5 sm:gap-4">
                    {heroShowcaseProducts.slice(1, 3).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() =>
                          onNavigate('product', { slug: item.slug, id: item.id })
                        }
                        className="group relative flex-1 min-h-[140px] rounded-2xl bg-[#EFECE6] border border-neutral-200/80 overflow-hidden text-left cursor-pointer shadow-xs hover:shadow-md transition-all"
                      >
                        <img
                          src={item.mainImage || PRODUCT_IMAGE_FALLBACK}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).src = PRODUCT_IMAGE_FALLBACK;
                          }}
                          className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-500"
                        />
                        <div className="absolute inset-x-2.5 bottom-2.5 bg-white/95 backdrop-blur-xs rounded-xl px-3 py-2 border border-neutral-200/70">
                          <p className="text-[11px] font-semibold text-[#111111] truncate">
                            {item.name}
                          </p>
                          <p className="text-[11px] font-bold text-[#B45309] tabular-nums">
                            {formatNaira(getProductDisplayPrice(item))}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : heroShowcaseProducts.length === 1 ? (
                <button
                  type="button"
                  onClick={() =>
                    onNavigate('product', {
                      slug: heroShowcaseProducts[0].slug,
                      id: heroShowcaseProducts[0].id,
                    })
                  }
                  className="group relative w-full aspect-[4/3] rounded-3xl bg-[#EFECE6] border border-neutral-200/80 overflow-hidden text-left cursor-pointer shadow-xs hover:shadow-md transition-all"
                >
                  <img
                    src={heroShowcaseProducts[0].mainImage || PRODUCT_IMAGE_FALLBACK}
                    alt={heroShowcaseProducts[0].name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500"
                  />
                  <div className="absolute inset-x-4 bottom-4 bg-white/95 rounded-2xl p-4 border border-neutral-200/70 flex items-baseline justify-between gap-3">
                    <span className="text-sm font-semibold text-[#111111] truncate">
                      {heroShowcaseProducts[0].name}
                    </span>
                    <span className="text-sm font-bold text-[#111111] tabular-nums shrink-0">
                      {formatNaira(getProductDisplayPrice(heroShowcaseProducts[0]))}
                    </span>
                  </div>
                </button>
              ) : (
                /* Refined Brand Graphic Fallback when no catalog photography is present */
                <div className="aspect-[4/3] rounded-3xl bg-[#111111] text-white border border-neutral-800 p-8 sm:p-10 flex flex-col justify-between">
                  <div className="flex items-center justify-between border-b border-neutral-800 pb-4">
                    <img
                      src="/assets/aistudio/boricart_logo_transparent.png"
                      alt="BORICART"
                      className="h-9 w-auto object-contain"
                    />
                    <span className="text-xs font-medium text-[#F5A623]">Nationwide Delivery</span>
                  </div>
                  <div className="space-y-2">
                    <p className="font-display text-2xl sm:text-3xl font-semibold text-white">
                      Single items &amp; curated multi-pack value.
                    </p>
                    <p className="text-xs sm:text-sm text-neutral-400">
                      Flat {formatNaira(STANDARD_SINGLE_DELIVERY_FEE)} nationwide delivery below {formatNaira(thresholdAmount)}, free at {formatNaira(thresholdAmount)}+, and free on approved bundles.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          2. CLEAN DELIVERY POLICY COMPARISON BAND
         ========================================================================= */}
      <section className="border-b border-neutral-200/80 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-10">
            <div className="flex items-start justify-between gap-4 md:pr-6 md:border-r md:border-neutral-200/80">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[#B45309]">Single Offers Delivery</p>
                <p className="text-sm font-semibold text-[#111111]">
                  Free doorstep delivery at{' '}
                  <span className="tabular-nums">{formatNaira(thresholdAmount)}+</span>
                </p>
                <p className="text-xs text-neutral-600 leading-relaxed">
                  Orders below {formatNaira(thresholdAmount)} carry a flat{' '}
                  <strong className="font-semibold text-[#111111] tabular-nums">
                    {formatNaira(STANDARD_SINGLE_DELIVERY_FEE)}
                  </strong>{' '}
                  nationwide delivery fee across all 36 states &amp; FCT Abuja.
                </p>
              </div>
            </div>

            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[#B45309]">Bundle Offers Delivery</p>
                <p className="text-sm font-semibold text-[#111111]">
                  Free nationwide delivery on approved bundles
                </p>
                <p className="text-xs text-neutral-600 leading-relaxed">
                  Full Pay on Delivery applies to Lagos, Abuja &amp; Port Harcourt on pilot bundles; other locations confirm commitment deposit manually before dispatch.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          3. BUNDLE OFFERS SECTION
         ========================================================================= */}
      <section
        id="bundle-offers"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16 pb-6 space-y-6 scroll-mt-24"
      >
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-200/90 pb-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#B45309]">Free Nationwide Delivery</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#111111] tracking-tight">
              Bundle Offers
            </h2>
            <p className="text-xs sm:text-sm text-neutral-600">
              Multi-pack packages with dedicated checkout, priced separately from Single Offers.
            </p>
          </div>

          {totalBundlesCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('shop', { filter: 'bundle' })}
              className="text-xs sm:text-sm font-semibold text-[#111111] hover:text-[#D98200] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>View all ({totalBundlesCount})</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>

        {totalBundlesCount > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6">
            {visibleNativeBundles.slice(0, 4).map((offer) => (
              <BundleOfferCard
                key={offer.id}
                offer={offer}
                catalogProducts={products}
                isDevPreview={Boolean(import.meta.env?.DEV)}
                onOpenOffer={(slug) => onNavigate('offer', { slug })}
              />
            ))}
            {catalogBundleOffers.slice(0, Math.max(0, 4 - visibleNativeBundles.length)).map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                onNavigate={onNavigate}
                whatsappNumber={whatsappNumber}
              />
            ))}
          </div>
        ) : (
          <div className="bg-[#FAF9F6] border border-neutral-200/90 rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#111111]">
                Bundle packages are currently being prepared
              </p>
              <p className="text-xs text-neutral-600">
                Shop Single Offers below or message our team on WhatsApp about upcoming multi-pack bundles.
              </p>
            </div>
            <WhatsAppButton
              phone={whatsappNumber}
              label="Ask on WhatsApp"
              variant="outline"
              className="text-xs font-semibold rounded-full shrink-0"
            />
          </div>
        )}
      </section>

      {/* =========================================================================
          4. SINGLE OFFERS SECTION
         ========================================================================= */}
      <section
        id="single-offers"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 sm:pt-14 pb-10 space-y-6 scroll-mt-24"
      >
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-200/90 pb-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-neutral-500">
              Free Delivery at {formatNaira(thresholdAmount)}+
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#111111] tracking-tight">
              Single Offers
            </h2>
            <p className="text-xs sm:text-sm text-neutral-600">
              Individual essentials at everyday single-unit pricing you can combine in one cart.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('shop', { filter: 'single' })}
            className="text-xs sm:text-sm font-semibold text-[#111111] hover:text-[#D98200] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <span>View all ({singleOffers.length})</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Clean Underline Category Navigation */}
        {activeSingleCategories.length > 0 && (
          <div className="flex items-center gap-5 overflow-x-auto border-b border-neutral-200 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setSelectedCategoryId('all')}
              className={`pb-3 border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                selectedCategoryId === 'all'
                  ? 'border-[#F5A623] text-[#111111]'
                  : 'border-transparent text-neutral-500 hover:text-[#111111]'
              }`}
            >
              All Singles ({singleOffers.length})
            </button>
            {activeSingleCategories.slice(0, 6).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryId(cat.id)}
                className={`pb-3 border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                  selectedCategoryId === cat.id
                    ? 'border-[#F5A623] text-[#111111]'
                    : 'border-transparent text-neutral-500 hover:text-[#111111]'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
          {displayedSingles.slice(0, 8).map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              onNavigate={onNavigate}
              whatsappNumber={whatsappNumber}
            />
          ))}
        </div>

        {displayedSingles.length > 8 && (
          <div className="pt-3 flex justify-center">
            <button
              type="button"
              onClick={() =>
                selectedCategoryId === 'all'
                  ? onNavigate('shop', { filter: 'single' })
                  : onNavigate('category', { categoryId: selectedCategoryId, slug: selectedCategoryId })
              }
              className="h-11 px-7 rounded-full bg-[#111111] hover:bg-neutral-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <span>View all Single Offers ({displayedSingles.length})</span>
              <ArrowRight className="w-4 h-4 text-[#F5A623]" />
            </button>
          </div>
        )}
      </section>

      {/* =========================================================================
          5. RESTRAINED SUPPORT & DELIVERY BAR
         ========================================================================= */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        <div className="bg-[#111111] text-white rounded-3xl p-7 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6 border border-neutral-800">
          <div className="space-y-1.5 max-w-xl">
            <h3 className="font-display text-xl sm:text-2xl font-bold text-white">
              Questions before ordering?
            </h3>
            <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed">
              Reach our support team on WhatsApp or review nationwide delivery terms before checking out.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('delivery-policy')}
              className="h-11 px-5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              Delivery Policy
            </button>
            <WhatsAppButton
              phone={whatsappNumber}
              label="Chat on WhatsApp"
              variant="primary"
              className="h-11 text-xs font-semibold px-6 rounded-full whitespace-nowrap"
            />
          </div>
        </div>
      </section>
    </div>
  );
};
