import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Package,
  Pause,
  Play,
} from 'lucide-react';
import type { HomepageBanner, Product } from '../../types';
import type { PremiumBundleOfferSpec } from '../../data/premiumBundles';
import { resolveVerifiedBundleMedia } from '../../data/premiumBundles';
import {
  formatNaira,
  FREE_DELIVERY_THRESHOLD,
  STANDARD_SINGLE_DELIVERY_FEE,
} from '../../firebase/services';
import {
  getPublicCategoryLabel,
  sanitizePublicClaimsText,
} from '../../utils/publicCatalogSanitizer';
import {
  BANNER_THEME_PRESETS,
  buildSafeInternalRoute,
  resolveBannerThemeColors,
} from '../../utils/themeContrast';

export type BannersSource = 'd1' | 'dev_preview' | 'unavailable';

interface PromoSlide {
  id: string;
  renderMode: 'full_image' | 'composed';
  eyebrow: string;
  headline: string;
  subtext: string;
  priceText: string;
  deliveryText: string;
  ctaLabel: string;
  image?: string;
  mobileImage?: string;
  imageAlt: string;
  isLogoContain?: boolean;
  bundleUnitsHint?: string;
  colors: {
    bg: string;
    fg: string;
    muted: string;
    eyebrow: string;
    btnBg: string;
    btnFg: string;
    mediaBg: string;
    border: string;
  };
  onOpen: () => void;
}

interface PromoShowcaseSliderProps {
  singleOffers: Product[];
  catalogBundles: Product[];
  nativeBundles: PremiumBundleOfferSpec[];
  allProducts: Product[];
  banners?: HomepageBanner[];
  bannersSource?: BannersSource;
  bannersError?: string | null;
  thresholdAmount?: number;
  onNavigate: (page: string, params?: Record<string, any>) => void;
}

function getDisplayPrice(product: Product): number {
  return typeof product.promotionalPrice === 'number' &&
    product.promotionalPrice > 0 &&
    product.promotionalPrice < product.regularPrice
    ? product.promotionalPrice
    : product.regularPrice;
}

function getPresetColors(key: keyof typeof BANNER_THEME_PRESETS) {
  const p = BANNER_THEME_PRESETS[key];
  return {
    bg: p.bg,
    fg: p.fg,
    muted: p.muted,
    eyebrow: p.eyebrow,
    btnBg: p.btnBg,
    btnFg: p.btnFg,
    mediaBg: p.mediaBg,
    border: p.border,
  };
}

/**
 * Centered promotional card carousel with visible neighboring cards,
 * responsive rounded corners, previous/next arrows, dots and pause/play.
 *
 * Source behavior:
 * - 'd1': renders strictly published & enabled backend banners (never static fallbacks).
 * - 'unavailable': renders an honest unavailable notice (never masks backend errors).
 * - 'dev_preview': local preview slides derived solely from real catalog items.
 */
export const PromoShowcaseSlider: React.FC<PromoShowcaseSliderProps> = ({
  singleOffers,
  catalogBundles,
  nativeBundles,
  allProducts,
  banners,
  bannersSource = 'dev_preview',
  bannersError = null,
  thresholdAmount = FREE_DELIVERY_THRESHOLD,
  onNavigate,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isHoveredOrFocused, setIsHoveredOrFocused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(mq.matches);
    sync();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    return undefined;
  }, []);

  const slides = useMemo<PromoSlide[]>(() => {
    if (bannersSource === 'unavailable') {
      return [];
    }

    if (bannersSource === 'd1') {
      const activeBanners = (banners || [])
        .filter((b) => b.status === 'published' && b.isEnabled !== false)
        .sort(
          (a, b) =>
            (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0) ||
            a.heading.localeCompare(b.heading)
        );

      return activeBanners
        .map((banner): PromoSlide | null => {
          const safeRoute = buildSafeInternalRoute(banner.targetType, banner.targetRef);
          if (!safeRoute) return null;
          const colors = resolveBannerThemeColors(banner);
          const deliveryText =
            banner.derivedDeliveryText ||
            (banner.isFreeDelivery
              ? 'Free nationwide delivery included'
              : `Free delivery at ${formatNaira(thresholdAmount)}+`);
          return {
            id: banner.id,
            renderMode: banner.renderMode === 'composed' ? 'composed' : 'full_image',
            eyebrow: banner.eyebrow || (banner.targetType === 'bundle' ? 'Bundle Offer' : 'Featured Offer'),
            headline: banner.heading,
            subtext: banner.subheading || '',
            priceText: banner.derivedPriceLabel || '',
            deliveryText,
            ctaLabel: banner.ctaLabel || 'View Details',
            image: banner.imageUrl || undefined,
            mobileImage: banner.mobileImageUrl || undefined,
            imageAlt: banner.imageAlt || banner.heading,
            colors,
            onOpen: () => onNavigate(safeRoute.page, safeRoute.params),
          };
        })
        .filter((item): item is PromoSlide => Boolean(item));
    }

    // DEV preview only: derive up to 4 slides from authentic catalog items (no fictional discounts)
    const built: PromoSlide[] = [];
    const singlesWithImages = singleOffers.filter(
      (p) => typeof p.mainImage === 'string' && p.mainImage.trim().length > 0
    );
    const usedIds = new Set<string>();
    const usedCategories = new Set<string>();

    const pickDistinctSingle = (): Product | undefined => {
      const catPick = singlesWithImages.find((p) => {
        const key = (p.categoryId || p.categoryName || p.id).toLowerCase();
        return !usedIds.has(p.id) && !usedCategories.has(key);
      });
      const fallback = singlesWithImages.find((p) => !usedIds.has(p.id));
      const chosen = catPick || fallback;
      if (chosen) {
        usedIds.add(chosen.id);
        usedCategories.add((chosen.categoryId || chosen.categoryName || chosen.id).toLowerCase());
      }
      return chosen;
    };

    const firstSingle = pickDistinctSingle();
    if (firstSingle) {
      built.push({
        id: `slide-single-${firstSingle.id}`,
        renderMode: 'composed',
        eyebrow: getPublicCategoryLabel(firstSingle.categoryName, 'Single Offer'),
        headline: firstSingle.name,
        subtext:
          sanitizePublicClaimsText(firstSingle.shortDescription) ||
          'Ready to ship across Nigeria with clear single-unit pricing.',
        priceText: formatNaira(getDisplayPrice(firstSingle)),
        deliveryText: `Free delivery at ${formatNaira(thresholdAmount)}+ · Flat ${formatNaira(
          STANDARD_SINGLE_DELIVERY_FEE
        )} below`,
        ctaLabel: 'View Details',
        image: firstSingle.mainImage,
        imageAlt: firstSingle.name,
        colors: getPresetColors('gold'),
        onOpen: () => onNavigate('product', { slug: firstSingle.slug, id: firstSingle.id }),
      });
    }

    const leadCatalogBundle = catalogBundles.find(
      (p) => typeof p.mainImage === 'string' && p.mainImage.trim().length > 0
    );
    if (leadCatalogBundle) {
      built.push({
        id: `slide-bundle-${leadCatalogBundle.id}`,
        renderMode: 'composed',
        eyebrow: 'Bundle Offer · Free Delivery',
        headline: leadCatalogBundle.name,
        subtext:
          sanitizePublicClaimsText(leadCatalogBundle.shortDescription) ||
          'Multi-item value package with nationwide delivery included.',
        priceText: formatNaira(getDisplayPrice(leadCatalogBundle)),
        deliveryText: 'Free nationwide delivery included',
        ctaLabel: 'View Details',
        image: leadCatalogBundle.mainImage,
        imageAlt: leadCatalogBundle.name,
        colors: getPresetColors('teal'),
        onOpen: () =>
          onNavigate('product', { slug: leadCatalogBundle.slug, id: leadCatalogBundle.id }),
      });
    } else if (nativeBundles.length > 0) {
      const leadBundle = nativeBundles[0];
      const lowest = Math.min(...leadBundle.packages.map((p) => p.priceNgn));
      const media = resolveVerifiedBundleMedia(leadBundle, allProducts);
      built.push({
        id: `slide-native-bundle-${leadBundle.id}`,
        renderMode: 'composed',
        eyebrow: leadBundle.categoryLabel || 'Bundle Offer · Free Delivery',
        headline: leadBundle.name,
        subtext: leadBundle.shortCardDescription,
        priceText: `From ${formatNaira(lowest)}`,
        deliveryText: 'Free nationwide delivery included',
        ctaLabel: 'View Details',
        image: media.hasPhotography ? media.images[0].src : undefined,
        imageAlt: media.hasPhotography ? media.images[0].alt || leadBundle.name : leadBundle.name,
        bundleUnitsHint: `${leadBundle.packages.map((p) => p.unitsCount).join(' / ')} ${leadBundle.unitNoun.toLowerCase()}`,
        colors: getPresetColors('teal'),
        onOpen: () => onNavigate('offer', { slug: leadBundle.slug }),
      });
    }

    const secondSingle = pickDistinctSingle();
    if (secondSingle) {
      built.push({
        id: `slide-single-${secondSingle.id}`,
        renderMode: 'composed',
        eyebrow: getPublicCategoryLabel(secondSingle.categoryName, 'Everyday Pick'),
        headline: secondSingle.name,
        subtext:
          sanitizePublicClaimsText(secondSingle.shortDescription) ||
          'Practical household essential available for nationwide delivery.',
        priceText: formatNaira(getDisplayPrice(secondSingle)),
        deliveryText: `Free delivery at ${formatNaira(thresholdAmount)}+`,
        ctaLabel: 'View Details',
        image: secondSingle.mainImage,
        imageAlt: secondSingle.name,
        colors: getPresetColors('coral'),
        onOpen: () => onNavigate('product', { slug: secondSingle.slug, id: secondSingle.id }),
      });
    }

    const thirdSingle = pickDistinctSingle();
    if (thirdSingle) {
      built.push({
        id: `slide-single-${thirdSingle.id}`,
        renderMode: 'composed',
        eyebrow: getPublicCategoryLabel(thirdSingle.categoryName, 'Home Essential'),
        headline: thirdSingle.name,
        subtext:
          sanitizePublicClaimsText(thirdSingle.shortDescription) ||
          'Order individually or combine with other Single Offers in one cart.',
        priceText: formatNaira(getDisplayPrice(thirdSingle)),
        deliveryText: `Flat ${formatNaira(STANDARD_SINGLE_DELIVERY_FEE)} below ${formatNaira(thresholdAmount)}`,
        ctaLabel: 'View Details',
        image: thirdSingle.mainImage,
        imageAlt: thirdSingle.name,
        colors: getPresetColors('sage'),
        onOpen: () => onNavigate('product', { slug: thirdSingle.slug, id: thirdSingle.id }),
      });
    }

    return built.slice(0, 4);
  }, [bannersSource, banners, singleOffers, catalogBundles, nativeBundles, allProducts, thresholdAmount, onNavigate]);

  // Keep activeIndex in range if banner list changes
  useEffect(() => {
    if (activeIndex >= slides.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, slides.length]);

  const goNext = useCallback(() => {
    if (slides.length <= 1) return;
    setActiveIndex((prev) => (prev + 1) % slides.length);
  }, [slides.length]);

  const goPrev = useCallback(() => {
    if (slides.length <= 1) return;
    setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length);
  }, [slides.length]);

  // Auto-advance (disabled when paused, hovered/focused, <=1 slide, or reduced motion)
  useEffect(() => {
    if (slides.length <= 1 || isPaused || isHoveredOrFocused || prefersReducedMotion) {
      return undefined;
    }
    const timer = window.setInterval(goNext, 5500);
    return () => window.clearInterval(timer);
  }, [slides.length, isPaused, isHoveredOrFocused, prefersReducedMotion, goNext]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    const dy = e.changedTouches[0].clientY - touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) goNext();
      else goPrev();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (slides.length <= 1) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      goNext();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goPrev();
    }
  };

  // Honest unavailable state (never silently mask backend/config errors with static slides)
  if (bannersSource === 'unavailable') {
    return (
      <section
        aria-label="Featured offers status"
        className="w-full max-w-7xl mx-auto px-3 pt-3 sm:px-5 sm:pt-4 lg:px-6 lg:pt-5"
      >
        <div className="w-full rounded-[16px] sm:rounded-[22px] lg:rounded-[26px] border border-neutral-200 bg-white px-5 py-6 sm:px-8 sm:py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3 min-w-0">
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <h2 className="font-display text-sm sm:text-base font-bold text-[#111111]">
                Featured banners are temporarily unavailable
              </h2>
              <p className="text-xs text-neutral-600">
                {bannersError || 'Browse all published products and bundles below.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('shop')}
            className="h-9 px-4 rounded-full bg-[#111111] hover:bg-neutral-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
          >
            <span>Browse Catalog</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>
    );
  }

  // Honest empty state when D1 has 0 published banners (or empty dev catalog)
  if (slides.length === 0) {
    return (
      <section
        aria-label="Featured Boricart Offers"
        className="w-full max-w-7xl mx-auto px-3 pt-3 sm:px-5 sm:pt-4 lg:px-6 lg:pt-5"
      >
        <div className="w-full rounded-[16px] sm:rounded-[22px] lg:rounded-[26px] border border-[#EED78E] bg-[#FFF3CC] px-6 py-7 sm:px-10 sm:py-9 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold text-[#7C4D00]">Boricart Nigeria</p>
            <h2 className="font-display text-lg sm:text-2xl font-bold text-[#111111]">
              Everyday essentials, clear pricing.
            </h2>
            <p className="text-xs sm:text-sm text-[#4A3B12]">
              {bannersSource === 'd1'
                ? 'No promotional banners are published right now. Explore live Single and Bundle Offers below.'
                : `Flat ${formatNaira(STANDARD_SINGLE_DELIVERY_FEE)} nationwide delivery below ${formatNaira(
                    thresholdAmount
                  )}, free at ${formatNaira(thresholdAmount)}+.`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('shop')}
            className="h-9 sm:h-10 px-5 rounded-full bg-[#111111] hover:bg-neutral-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
          >
            <span>Browse Catalog</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>
    );
  }

  const activeSlide = slides[activeIndex] || slides[0];
  // Add a non-interactive preview at each end, so the active card is
  // always centered with a real adjacent card visible on either side.
  const hasNeighbors = slides.length > 1;
  const displaySlides = hasNeighbors
    ? [
        { slide: slides[slides.length - 1], idx: slides.length - 1, clone: 'before' },
        ...slides.map((slide, idx) => ({ slide, idx, clone: '' })),
        { slide: slides[0], idx: 0, clone: 'after' },
      ]
    : slides.map((slide, idx) => ({ slide, idx, clone: '' }));

  return (
    <section
      aria-label="Featured Boricart Offers"
      className="w-full pt-3 sm:pt-4 lg:pt-5"
    >
      <div
        role="region"
        aria-roledescription="carousel"
        aria-label={
          bannersSource === 'dev_preview'
            ? 'Featured promotions (local preview)'
            : 'Featured promotions'
        }
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onMouseEnter={() => setIsHoveredOrFocused(true)}
        onMouseLeave={() => setIsHoveredOrFocused(false)}
        onFocus={() => setIsHoveredOrFocused(true)}
        onBlur={() => setIsHoveredOrFocused(false)}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={`boricart-promo-viewport relative w-full overflow-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF6B00] ${hasNeighbors ? "" : "is-single"}`}
      >
        {/* Sliding Track */}
        <div
          className={`boricart-promo-track flex w-full ${
            prefersReducedMotion
              ? ''
              : 'transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]'
          }`}
          style={{ transform: `translateX(calc((100% - var(--promo-width)) / 2 - ${hasNeighbors ? activeIndex + 1 : 0} * (var(--promo-width) + var(--promo-gap))))` }}
        >
          {displaySlides.map(({ slide, idx, clone }) => {
            const imgFailed = Boolean(failedImages[slide.id]);
            const hasImg = Boolean(slide.image && !imgFailed);
            const isCurrent = idx === activeIndex && !clone;

            if (slide.renderMode === 'full_image' && hasImg) {
              return (
                <div
                  key={`${slide.id}-${clone}`}
                  aria-hidden={!isCurrent}
                  inert={!isCurrent}
                  className="boricart-promo-card shrink-0 bg-[#EAEAEA]"
                >
                  <button
                    type="button"
                    tabIndex={isCurrent ? 0 : -1}
                    onClick={slide.onOpen}
                    aria-label={slide.imageAlt || slide.headline}
                    className="block w-full aspect-[16/9] sm:aspect-[2.4/1] lg:aspect-[2.85/1] overflow-hidden cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F5A623]"
                  >
                    <picture className="block w-full h-full">
                      {slide.mobileImage && (
                        <source media="(max-width: 639px)" srcSet={slide.mobileImage} />
                      )}
                      <img
                        src={slide.image}
                        alt={slide.imageAlt}
                        loading={idx === 0 ? 'eager' : 'lazy'}
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [slide.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    </picture>
                  </button>
                </div>
              );
            }

            return (
              <div
                key={`${slide.id}-${clone}`}
                aria-hidden={!isCurrent}
                inert={!isCurrent}
                className="boricart-promo-card shrink-0"
                style={{
                  backgroundColor: slide.colors.bg,
                  color: slide.colors.fg,
                }}
              >
                <div className="w-full aspect-[16/9] sm:aspect-[2.4/1] lg:aspect-[2.85/1] min-h-[190px] sm:min-h-[222px] lg:min-h-[260px] px-5 sm:px-8 lg:px-10 py-4 sm:py-6 flex items-center">
                  <div className="w-full h-full grid grid-cols-12 gap-2.5 sm:gap-6 lg:gap-8 items-center">
                    {/* Left: Bold Concise Copy */}
                    <div className="col-span-7 sm:col-span-7 lg:col-span-6 space-y-1.5 sm:space-y-2.5 lg:space-y-3 min-w-0">
                      <p
                        className="text-[10px] sm:text-xs font-semibold tracking-wide truncate"
                        style={{ color: slide.colors.eyebrow }}
                      >
                        {slide.eyebrow}
                      </p>

                      <h2
                        className="font-display text-sm sm:text-2xl lg:text-[2.15rem] font-bold leading-[1.12] tracking-tight line-clamp-2 text-balance"
                        style={{ color: slide.colors.fg }}
                      >
                        {slide.headline}
                      </h2>

                      {slide.subtext && (
                        <p
                          className="hidden md:block text-xs lg:text-sm leading-snug line-clamp-2 max-w-md"
                          style={{ color: slide.colors.muted }}
                        >
                          {slide.subtext}
                        </p>
                      )}

                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
                        {slide.priceText && (
                          <span
                            className="text-sm sm:text-xl lg:text-2xl font-bold"
                            style={{ color: slide.colors.fg }}
                          >
                            {slide.priceText}
                          </span>
                        )}
                        {slide.deliveryText && (
                          <span
                            className="text-[10px] sm:text-xs truncate"
                            style={{ color: slide.colors.muted }}
                          >
                            {slide.deliveryText}
                          </span>
                        )}
                      </div>

                      <div className="pt-0.5 sm:pt-1">
                        <button
                          type="button"
                          tabIndex={isCurrent ? 0 : -1}
                          onClick={slide.onOpen}
                          style={{
                            backgroundColor: slide.colors.btnBg,
                            color: slide.colors.btnFg,
                          }}
                          className="h-8 sm:h-10 px-3.5 sm:px-5 rounded-full text-[11px] sm:text-xs lg:text-sm font-semibold inline-flex items-center gap-1.5 transition-opacity hover:opacity-90 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#F5A623]"
                        >
                          <span>{slide.ctaLabel}</span>
                          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                        </button>
                      </div>
                    </div>

                    {/* Right: Prominent Sharp Product Photography */}
                    <div className="col-span-5 sm:col-span-5 lg:col-span-6 h-full flex items-center justify-end min-w-0">
                      <button
                        type="button"
                        tabIndex={isCurrent ? 0 : -1}
                        onClick={slide.onOpen}
                        aria-label={`Open ${slide.headline}`}
                        style={{
                          backgroundColor: slide.colors.mediaBg,
                          borderColor: slide.colors.border,
                        }}
                        className="h-full max-h-[145px] sm:max-h-[210px] lg:max-h-[285px] w-full max-w-[145px] sm:max-w-[260px] lg:max-w-[400px] aspect-square sm:aspect-[4/3] lg:aspect-[16/10] rounded-xl sm:rounded-2xl overflow-hidden border shadow-xs cursor-pointer flex items-center justify-center relative group"
                      >
                        {hasImg ? (
                          <img
                            src={slide.image}
                            alt={slide.imageAlt}
                            loading={idx === 0 ? 'eager' : 'lazy'}
                            decoding="async"
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImages((prev) => ({ ...prev, [slide.id]: true }))
                            }
                            className={`w-full h-full ${
                              slide.isLogoContain
                                ? 'object-contain p-4'
                                : 'object-cover group-hover:scale-[1.03]'
                            } ${prefersReducedMotion ? '' : 'transition-transform duration-300'}`}
                          />
                        ) : (
                          <div className="w-full h-full px-3 py-3 flex flex-col items-center justify-center text-center gap-1.5">
                            <div className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center text-[#F5A623]">
                              <Package className="w-4 h-4 sm:w-5 sm:h-5" />
                            </div>
                            <p
                              className="font-display text-[11px] sm:text-sm lg:text-base font-bold line-clamp-2"
                              style={{ color: slide.colors.fg }}
                            >
                              {slide.headline}
                            </p>
                            {slide.bundleUnitsHint && (
                              <p
                                className="text-[10px] sm:text-xs tabular-nums"
                                style={{ color: slide.colors.muted }}
                              >
                                {slide.bundleUnitsHint}
                              </p>
                            )}
                          </div>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Overlaid Translucent Prev / Next Arrows (Vertical Center Left/Right Inside Card) */}
        {slides.length > 1 && (
          <>
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous slide"
              className="absolute left-1.5 sm:left-3 top-1/2 -translate-y-1/2 z-20 w-7 h-7 sm:w-9 sm:h-9 rounded-full bg-black/30 hover:bg-black/50 text-white backdrop-blur-xs flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
            >
              <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Next slide"
              className="absolute right-1.5 sm:right-3 top-1/2 -translate-y-1/2 z-20 w-7 h-7 sm:w-9 sm:h-9 rounded-full bg-black/30 hover:bg-black/50 text-white backdrop-blur-xs flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
            >
              <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </>
        )}

        {/* Subtle Translucent Bottom-Center Pill: Dots + Accessible Pause/Play Inside Banner */}
        {slides.length > 1 && (
          <div className="relative z-20 mx-auto mt-2 mb-1 w-fit flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#1C1D23] shadow-sm">
            <div className="flex items-center gap-1.5" role="tablist" aria-label="Choose offer slide">
              {slides.map((slide, idx) => {
                const selected = idx === activeIndex;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-current={selected ? 'true' : undefined}
                    aria-label={`Slide ${idx + 1}: ${slide.headline}`}
                    onClick={() => setActiveIndex(idx)}
                    className={`h-2 rounded-full transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-white ${
                      selected
                        ? 'w-5 bg-[#FFBF00]'
                        : 'w-2 bg-white/55 hover:bg-white/85'
                    }`}
                  />
                );
              })}
            </div>

            <span aria-hidden="true" className="w-px h-3 bg-white/25 mx-0.5" />

            <button
              type="button"
              onClick={() => setIsPaused((p) => !p)}
              aria-pressed={isPaused}
              aria-label={isPaused ? 'Play slideshow' : 'Pause slideshow'}
              className="w-5 h-5 rounded-full text-white/90 hover:text-white hover:bg-white/15 flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
            >
              {isPaused || prefersReducedMotion ? (
                <Play className="w-3 h-3 fill-current" />
              ) : (
                <Pause className="w-3 h-3 fill-current" />
              )}
            </button>
          </div>
        )}
      </div>

      {/* Screen-reader live announcement for current slide (visually hidden) */}
      <p className="sr-only" aria-live="polite">
        Slide {activeIndex + 1} of {slides.length}: {activeSlide.headline}
      </p>
    </section>
  );
};
