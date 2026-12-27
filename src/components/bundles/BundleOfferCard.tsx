import React, { useMemo } from 'react';
import { ArrowRight, Package } from 'lucide-react';
import type { Product } from '../../types';
import {
  type PremiumBundleOfferSpec,
  resolveVerifiedBundleMedia,
} from '../../data/premiumBundles';

interface BundleOfferCardProps {
  offer: PremiumBundleOfferSpec;
  catalogProducts?: Product[];
  onOpenOffer: (slug: string) => void;
  isDevPreview?: boolean;
}

/**
 * Distinct card for dedicated /offers/:slug premium bundle landing pages.
 * Routes directly to the reusable standalone bundle funnel and never adds
 * bundle packs into the Single Offers cart.
 */
export const BundleOfferCard: React.FC<BundleOfferCardProps> = ({
  offer,
  catalogProducts = [],
  onOpenOffer,
  isDevPreview = false,
}) => {
  const lowestPrice = Math.min(...offer.packages.map((p) => p.priceNgn));
  const media = useMemo(
    () => resolveVerifiedBundleMedia(offer, catalogProducts),
    [offer, catalogProducts]
  );

  return (
    <article className="bg-[#123238] text-white rounded-2xl overflow-hidden border border-[#1E4B53] flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
      <div className="p-3 sm:p-5 space-y-2.5 sm:space-y-3.5">
        <div className="flex items-center justify-between gap-1.5 text-[10px] sm:text-[11px] text-[#B6D4D9]">
          <span className="truncate">Bundle Offer</span>
          {isDevPreview && offer.status === 'pilot_dev_only' && (
            <span className="text-[#F5A623] font-medium shrink-0">Preview</span>
          )}
        </div>

        <div
          onClick={() => onOpenOffer(offer.slug)}
          className="aspect-square sm:aspect-[4/3] w-full rounded-xl bg-[#0C2428] border border-[#1F4E56] overflow-hidden flex items-center justify-center cursor-pointer"
        >
          {media.hasPhotography ? (
            <img
              src={media.images[0].src}
              alt={media.images[0].alt || offer.name}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full px-3 py-3 sm:px-5 sm:py-4 flex flex-col items-center justify-center text-center gap-1.5 sm:gap-2 bg-[#0E282D]">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#194047] border border-[#2B626C] flex items-center justify-center text-[#F5A623]">
                <Package className="w-4 h-4" />
              </div>
              <p className="font-display text-xs sm:text-base font-bold text-white leading-snug line-clamp-2">
                {offer.name}
              </p>
              <p className="text-[10px] sm:text-[11px] text-[#A8C8CE] tabular-nums">
                {offer.packages.map((p) => p.unitsCount).join(' / ')} {(offer.unitNoun || 'Packs').toLowerCase()}
              </p>
            </div>
          )}
        </div>

        <div className="space-y-1">
          <h3
            onClick={() => onOpenOffer(offer.slug)}
            className="font-display text-xs sm:text-base font-bold leading-snug line-clamp-2 cursor-pointer hover:text-[#F5A623] transition-colors"
          >
            {offer.name}
          </h3>
          <p className="hidden sm:block text-xs text-[#C7DFE3] leading-relaxed line-clamp-2">
            {offer.shortCardDescription}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] sm:text-xs text-[#B6D4D9]">
          <span className="text-white font-bold tabular-nums">
            From ₦{lowestPrice.toLocaleString('en-NG')}
          </span>
          <span aria-hidden="true" className="hidden sm:inline">·</span>
          <span className="text-[#F5A623] font-medium">Free delivery</span>
        </div>
      </div>

      <div className="px-3 pb-3 sm:px-5 sm:pb-5">
        <button
          type="button"
          onClick={() => onOpenOffer(offer.slug)}
          className="w-full h-9 sm:h-10 rounded-full bg-[#F5A623] hover:bg-[#D98200] text-[#111111] text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#F5A623]"
        >
          <span>View Details</span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
        </button>
      </div>
    </article>
  );
};
