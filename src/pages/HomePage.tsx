import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Heart,
  Home,
  LayoutGrid,
  Package,
  Shield,
  Sparkles,
  Truck,
  Utensils,
  Zap,
} from 'lucide-react';
import { Category, HomepageBanner, Product, StoreSettings } from '../types';
import { ProductCard } from '../components/common/ProductCard';
import { WhatsAppButton } from '../components/common/WhatsAppButton';
import { BannersSource, PromoShowcaseSlider } from '../components/home/PromoShowcaseSlider';
import {
  formatNaira,
  FREE_DELIVERY_THRESHOLD,
  STANDARD_SINGLE_DELIVERY_FEE,
} from '../firebase/services';
import { BundleOfferCard } from '../components/bundles/BundleOfferCard';
import {
  getVisiblePremiumBundles,
  resolveVerifiedBundleMedia,
} from '../data/premiumBundles';
import { SUPPORT_WHATSAPP_NUMBER } from '../constants/supportConfig';
import { filterPublicCategories } from '../utils/publicCatalogSanitizer';
import { resolveCategoryTheme } from '../utils/themeContrast';

interface HomePageProps {
  products: Product[];
  categories: Category[];
  homepageBanners?: HomepageBanner[];
  homepageCategories?: Category[];
  bannersSource?: BannersSource;
  bannersError?: string | null;
  settings?: StoreSettings;
  releaseMode?: boolean;
  onNavigate: (page: string, params?: Record<string, any>) => void;
  whatsappNumber?: string;
}

function renderCategoryFallbackIcon(iconName: string | undefined, color: string) {
  const cls = 'w-6 h-6';
  const style = { color };
  switch (iconName) {
    case 'Sparkles':
      return <Sparkles className={cls} style={style} />;
    case 'Home':
      return <Home className={cls} style={style} />;
    case 'Utensils':
      return <Utensils className={cls} style={style} />;
    case 'Zap':
      return <Zap className={cls} style={style} />;
    case 'Heart':
      return <Heart className={cls} style={style} />;
    case 'Droplets':
      return <Droplets className={cls} style={style} />;
    case 'Shield':
      return <Shield className={cls} style={style} />;
    case 'Package':
      return <Package className={cls} style={style} />;
    default:
      return <LayoutGrid className={cls} style={style} />;
  }
}

export const HomePage: React.FC<HomePageProps> = ({
  products,
  categories,
  homepageBanners,
  homepageCategories,
  bannersSource = 'dev_preview',
  bannersError = null,
  settings,
  releaseMode = false,
  onNavigate,
  whatsappNumber = SUPPORT_WHATSAPP_NUMBER,
}) => {
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const categoryRowRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [failedCatImages, setFailedCatImages] = useState<Record<string, boolean>>({});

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

  // Authoritative public categories: prefer backend D1 list when available
  const activePublicCategories = useMemo(() => {
    const sourceCats = homepageCategories !== undefined ? homepageCategories : categories;
    const valid = filterPublicCategories(sourceCats).filter((cat) => {
      if (cat.status === 'draft' || cat.status === 'archived' || cat.isVisible === false) {
        return false;
      }
      if (typeof cat.publishedProductCount === 'number' && homepageCategories !== undefined) {
        return cat.publishedProductCount > 0;
      }
      return publishedProducts.some(
        (p) =>
          p.categoryId === cat.id ||
          p.categoryId === cat.slug ||
          (p.categoryName && p.categoryName.toLowerCase() === cat.name.toLowerCase())
      );
    });

    return valid.sort(
      (a, b) =>
        (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0) ||
        a.name.localeCompare(b.name)
    );
  }, [homepageCategories, categories, publishedProducts]);

  // Categories that specifically contain Single Offers (for the Single Offers underline bar)
  const activeSingleCategories = useMemo(() => {
    return activePublicCategories.filter((cat) =>
      singleOffers.some(
        (p) =>
          p.categoryId === cat.id ||
          p.categoryId === cat.slug ||
          (p.categoryName && p.categoryName.toLowerCase() === cat.name.toLowerCase())
      )
    );
  }, [activePublicCategories, singleOffers]);

  const displayedSingles = useMemo(() => {
    if (selectedCategoryId === 'all') return singleOffers;
    const matched = activeSingleCategories.find(
      (c) => c.id === selectedCategoryId || c.slug === selectedCategoryId
    );
    return singleOffers.filter(
      (p) =>
        p.categoryId === selectedCategoryId ||
        (matched &&
          (p.categoryId === matched.id ||
            p.categoryId === matched.slug ||
            (p.categoryName && p.categoryName.toLowerCase() === matched.name.toLowerCase())))
    );
  }, [singleOffers, selectedCategoryId, activeSingleCategories]);

  const thresholdAmount = settings?.freeDeliveryThreshold || FREE_DELIVERY_THRESHOLD;
  const totalBundlesCount = visibleNativeBundles.length + catalogBundleOffers.length;

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Build colourful single-row sliding category tiles (All Offers + Bundles + dynamic backend categories)
  const categoryStripItems = useMemo(() => {
    const items: Array<{
      id: string;
      label: string;
      count: number;
      image?: string;
      imageAlt: string;
      iconName?: string;
      kind: 'all' | 'bundles' | 'category';
      theme: { bg: string; border: string; fg: string; countColor: string; ring: string };
      onClick: () => void;
    }> = [];

    const firstSingleImg = singleOffers.find(
      (p) => typeof p.mainImage === 'string' && p.mainImage.trim().length > 0
    )?.mainImage;

    items.push({
      id: 'all',
      label: 'All Offers',
      count: publishedProducts.length,
      image: firstSingleImg,
      imageAlt: 'All published Boricart offers',
      iconName: 'LayoutGrid',
      kind: 'all',
      theme: resolveCategoryTheme({ themePreset: 'gold' }, 0),
      onClick: () => onNavigate('shop'),
    });

    const leadBundleImg =
      catalogBundleOffers.find((p) => typeof p.mainImage === 'string' && p.mainImage.trim().length > 0)
        ?.mainImage ||
      (visibleNativeBundles[0]
        ? resolveVerifiedBundleMedia(visibleNativeBundles[0], products).images[0]?.src
        : undefined);

    items.push({
      id: 'bundles',
      label: 'Bundles',
      count: totalBundlesCount,
      image: leadBundleImg,
      imageAlt: 'Boricart Bundle Offers',
      iconName: 'Package',
      kind: 'bundles',
      theme: resolveCategoryTheme({ themePreset: 'teal' }, 2),
      onClick: () => {
        const el = document.getElementById('bundle-offers');
        if (el) scrollToSection('bundle-offers');
        else onNavigate('shop', { filter: 'bundle' });
      },
    });

    activePublicCategories.forEach((cat, idx) => {
      const catProducts = publishedProducts.filter(
        (p) =>
          p.categoryId === cat.id ||
          p.categoryId === cat.slug ||
          (p.categoryName && p.categoryName.toLowerCase() === cat.name.toLowerCase())
      );
      const count =
        typeof cat.publishedProductCount === 'number' && homepageCategories !== undefined
          ? cat.publishedProductCount
          : catProducts.length;
      const catImg =
        (typeof cat.image === 'string' && cat.image.trim().length > 0 ? cat.image : undefined) ||
        catProducts.find((p) => typeof p.mainImage === 'string' && p.mainImage.trim().length > 0)
          ?.mainImage;

      items.push({
        id: cat.id,
        label: cat.name,
        count,
        image: catImg,
        imageAlt: cat.imageAlt || cat.name,
        iconName: cat.iconName,
        kind: 'category',
        theme: resolveCategoryTheme(cat, idx + 1),
        onClick: () => onNavigate('category', { categoryId: cat.id, slug: cat.slug }),
      });
    });

    return items;
  }, [
    singleOffers,
    publishedProducts,
    catalogBundleOffers,
    visibleNativeBundles,
    products,
    totalBundlesCount,
    activePublicCategories,
    homepageCategories,
    onNavigate,
  ]);

  const updateCategoryScrollState = useCallback(() => {
    const el = categoryRowRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    updateCategoryScrollState();
    window.addEventListener('resize', updateCategoryScrollState);
    return () => window.removeEventListener('resize', updateCategoryScrollState);
  }, [categoryStripItems.length, updateCategoryScrollState]);

  const scrollCategoryRow = (direction: -1 | 1) => {
    const el = categoryRowRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * 320, behavior: 'smooth' });
  };

  return (
    <div className="boricart-market-home text-[#111111] pb-16 sm:pb-24 overflow-x-clip">
      {/* =========================================================================
          1. INSET ROUNDED COLOURFUL SWIPEABLE PROMOTIONAL BANNER CARD
         ========================================================================= */}
      <PromoShowcaseSlider
        singleOffers={singleOffers}
        catalogBundles={catalogBundleOffers}
        nativeBundles={visibleNativeBundles}
        allProducts={products}
        banners={homepageBanners}
        bannersSource={bannersSource}
        bannersError={bannersError}
        thresholdAmount={thresholdAmount}
        onNavigate={onNavigate}
      />

      {/* =========================================================================
          2. SINGLE-ROW HORIZONTALLY SLIDING COLOURFUL CATEGORY CARDS
         ========================================================================= */}
      <section
        aria-label="Shop by category"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-2"
      >
        <div className="flex items-center justify-between gap-3 mb-2.5 sm:mb-3">
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#111111]">
            Browse by Category
          </h2>

          <div className="flex items-center gap-2 shrink-0">
            {/* Desktop horizontal scroll controls */}
            <div className="hidden md:flex items-center gap-1">
              <button
                type="button"
                onClick={() => scrollCategoryRow(-1)}
                disabled={!canScrollLeft}
                aria-label="Scroll categories left"
                className="w-7 h-7 rounded-full border border-neutral-300 bg-white text-[#111111] hover:bg-neutral-100 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollCategoryRow(1)}
                disabled={!canScrollRight}
                aria-label="Scroll categories right"
                className="w-7 h-7 rounded-full border border-neutral-300 bg-white text-[#111111] hover:bg-neutral-100 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('shop')}
              className="text-xs font-semibold text-[#111111] hover:text-[#D98200] inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>All products</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div
          ref={categoryRowRef}
          onScroll={updateCategoryScrollState}
          role="region"
          aria-label="Category carousel"
          className="flex flex-nowrap gap-2.5 sm:gap-3 overflow-x-auto no-scrollbar snap-x snap-mandatory scroll-smooth pb-1"
        >
          {categoryStripItems.map((item) => {
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                style={{
                  backgroundColor: item.theme.bg,
                  borderColor: item.theme.border,
                }}
                className="boricart-category-card group snap-start shrink-0 w-[118px] sm:w-[144px] lg:w-[160px] rounded-2xl border p-2.5 sm:p-3 text-left transition-all cursor-pointer flex flex-col gap-2 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A623]"
              >
                <div className="w-full aspect-[4/3] rounded-xl bg-white/85 overflow-hidden flex items-center justify-center border border-black/5 p-1">
                  {item.image && !failedCatImages[item.id] ? (
                    <img
                      src={item.image}
                      alt={item.imageAlt}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedCatImages((prev) => ({ ...prev, [item.id]: true }))
                      }
                      className="w-full h-full object-contain transition-transform duration-300 group-hover:scale-105 motion-reduce:transform-none"
                    />
                  ) : (
                    renderCategoryFallbackIcon(
                      item.iconName || (item.kind === 'bundles' ? 'Package' : undefined),
                      item.theme.fg
                    )
                  )}
                </div>

                <div className="min-w-0 px-0.5">
                  <p
                    className="text-xs sm:text-sm font-bold leading-tight line-clamp-2"
                    style={{ color: item.theme.fg }}
                  >
                    {item.label}
                  </p>
                  <p
                    className="text-[10px] font-medium tabular-nums truncate mt-0.5"
                    style={{ color: item.theme.countColor }}
                  >
                    {item.kind === 'bundles'
                      ? item.count > 0
                        ? `${item.count} ${item.count === 1 ? 'bundle' : 'bundles'} · Free`
                        : 'Free delivery'
                      : `${item.count} ${item.count === 1 ? 'item' : 'items'}`}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* =========================================================================
          3. SLIM NATIONWIDE DELIVERY POLICY STRIP
         ========================================================================= */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 sm:pt-4">
        <div className="rounded-2xl bg-[#FFF3CC] border border-[#F0D98C] px-3.5 py-2.5 sm:px-5 sm:py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-4 text-[11px] sm:text-xs shadow-2xs">
          <div className="flex items-center gap-2 text-[#111111] min-w-0">
            <Truck className="w-3.5 h-3.5 text-[#D98200] shrink-0" />
            <span className={releaseMode ? "whitespace-normal leading-relaxed" : "truncate sm:whitespace-normal"}>
              <strong className="font-semibold">Singles:</strong> Flat{' '}
              <span className="tabular-nums font-semibold">
                {formatNaira(STANDARD_SINGLE_DELIVERY_FEE)}
              </span>{' '}
              nationwide below{' '}
              <span className="tabular-nums font-semibold">{formatNaira(thresholdAmount)}</span> ·{' '}
              <strong className="font-semibold text-[#1F5A41]">Free at {formatNaira(thresholdAmount)}+</strong>
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="text-neutral-700 font-medium">
              <strong className="font-semibold text-[#124E57]">Bundles:</strong> Free delivery
            </span>
            <button
              type="button"
              onClick={() => onNavigate('delivery-policy')}
              className="font-semibold text-[#111111] underline underline-offset-2 hover:text-[#D98200] cursor-pointer whitespace-nowrap"
            >
              Details
            </button>
          </div>
        </div>
      </section>

      {/* =========================================================================
          4. SINGLE OFFERS SECTION (2-COL MOBILE / 4-COL DESKTOP)
         ========================================================================= */}
      {(!releaseMode || singleOffers.length > 0) && <section
        id="single-offers"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 sm:pt-12 pb-10 sm:pb-14 space-y-4 sm:space-y-6 scroll-mt-24"
      >
        <div className="boricart-section-heading warm flex flex-wrap items-end justify-between gap-3 rounded-2xl px-4 sm:px-6 py-4 sm:py-5">
          <div className="space-y-0.5 sm:space-y-1">
            <p className="text-[11px] sm:text-xs font-semibold text-[#B45309]">
              Free Delivery at {formatNaira(thresholdAmount)}+
            </p>
            <h2 className="font-display text-xl sm:text-3xl font-bold text-[#111111] tracking-tight">
              Single Offers
            </h2>
            <p className="text-xs sm:text-sm text-neutral-600">
              {releaseMode ? "Individual essentials at clear prices, with delivery confirmed by our team." : "Individual essentials at clear single-unit prices you can combine in one cart."}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('shop', { filter: 'single' })}
            className="text-xs sm:text-sm font-semibold text-[#111111] hover:text-[#D98200] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>View all ({singleOffers.length})</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Clean Underline Category Navigation */}
        {activeSingleCategories.length > 0 && (
          <div className="flex items-center gap-2 sm:gap-3 overflow-x-auto no-scrollbar text-sm font-semibold pb-2">
            <button
              type="button"
              onClick={() => setSelectedCategoryId('all')}
              aria-pressed={selectedCategoryId === 'all'}
              className={`px-4 py-2.5 rounded-full border whitespace-nowrap transition-colors cursor-pointer ${
                selectedCategoryId === 'all'
                  ? 'border-[#D98200] bg-[#F5A623] text-[#111111]'
                  : 'bg-white border-[#E6DDD1] text-neutral-700 hover:border-[#D98200]'
              }`}
            >
              All Singles ({singleOffers.length})
            </button>
            {activeSingleCategories.slice(0, 6).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryId(cat.id)}
                aria-pressed={selectedCategoryId === cat.id}
                className={`px-4 py-2.5 rounded-full border whitespace-nowrap transition-colors cursor-pointer ${
                  selectedCategoryId === cat.id
                    ? 'border-[#D98200] bg-[#F5A623] text-[#111111]'
                    : 'bg-white border-[#E6DDD1] text-neutral-700 hover:border-[#D98200]'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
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
          <div className="pt-2 flex justify-center">
            <button
              type="button"
              onClick={() =>
                selectedCategoryId === 'all'
                  ? onNavigate('shop', { filter: 'single' })
                  : onNavigate('category', { categoryId: selectedCategoryId, slug: selectedCategoryId })
              }
              className="h-10 sm:h-11 px-6 sm:px-7 rounded-full bg-[#111111] hover:bg-neutral-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>View all Single Offers ({displayedSingles.length})</span>
              <ArrowRight className="w-4 h-4 text-[#F5A623]" />
            </button>
          </div>
        )}
      </section>}

      {/* =========================================================================
          5. BUNDLE OFFERS SECTION (SOFT TEAL BAND, 2-COL MOBILE / 4-COL DESKTOP)
         ========================================================================= */}
      {(!releaseMode || totalBundlesCount > 0) && <section
        id="bundle-offers"
        className="boricart-bundle-band border-y border-[#DCE9E9] scroll-mt-24"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-9 sm:py-14 space-y-4 sm:space-y-6">
          <div className="boricart-section-heading cool flex flex-wrap items-end justify-between gap-3 rounded-2xl px-4 sm:px-6 py-4 sm:py-5">
            <div className="space-y-0.5 sm:space-y-1">
              <p className="text-[11px] sm:text-xs font-semibold text-[#124E57]">
                Free Nationwide Delivery Included
              </p>
              <h2 className="font-display text-xl sm:text-3xl font-bold text-[#111111] tracking-tight">
                Bundle Offers
              </h2>
              <p className="text-xs sm:text-sm text-[#355459]">
                Multi-pack packages with dedicated landing pages, priced separately from Single Offers.
              </p>
            </div>

            {totalBundlesCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('shop', { filter: 'bundle' })}
                className="text-xs sm:text-sm font-semibold text-[#124E57] hover:text-[#111111] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>View all ({totalBundlesCount})</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>

          {totalBundlesCount > 0 ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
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
            <div className="bg-white border border-[#DCE9E9] rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#111111]">
                  Bundle packages are currently being prepared
                </p>
                <p className="text-xs text-neutral-600">
                  Shop Single Offers above or message our team on WhatsApp about upcoming multi-pack bundles.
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
        </div>
      </section>}

      {/* =========================================================================
          6. RESTRAINED SUPPORT & DELIVERY BAR
         ========================================================================= */}
      {(!releaseMode || publishedProducts.length > 0) && <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 sm:pt-12">
        <div className="boricart-help-panel text-white rounded-3xl p-6 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-5 border border-neutral-800">
          <div className="space-y-1.5 max-w-xl">
            <h3 className="font-display text-lg sm:text-2xl font-bold text-white">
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
              className="h-10 sm:h-11 px-5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              Delivery Policy
            </button>
            <WhatsAppButton
              phone={whatsappNumber}
              label="Chat on WhatsApp"
              variant="primary"
              className="h-10 sm:h-11 text-xs font-semibold px-6 rounded-full whitespace-nowrap"
            />
          </div>
        </div>
      </section>}
    </div>
  );
};
