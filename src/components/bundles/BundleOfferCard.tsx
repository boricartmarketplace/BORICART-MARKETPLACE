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
    <article className="bg-[#111111] text-white rounded-2xl overflow-hidden border border-neutral-800 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
      <div className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-400">
          <span>Bundle Offer</span>
          {isDevPreview && offer.status === 'pilot_dev_only' && (
            <span className="text-[#F5A623] font-medium">Dev preview</span>
          )}
        </div>

        <div className="aspect-[4/3] w-full rounded-xl bg-[#1A1A1A] border border-neutral-800 overflow-hidden flex items-center justify-center">
          {media.hasPhotography ? (
            <img
              src={media.images[0].src}
              alt={media.images[0].alt || offer.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full px-5 py-4 flex flex-col items-center justify-center text-center gap-2 bg-[#161616]">
              <div className="w-9 h-9 rounded-full bg-[#242424] border border-neutral-700 flex items-center justify-center text-[#F5A623]">
                <Package className="w-4 h-4" />
              </div>
              <p className="font-display text-base font-bold text-white leading-snug">
                {offer.name}
              </p>
              <p className="text-[11px] text-neutral-400 tabular-nums">
                {offer.packages.map((p) => p.unitsCount).join(' / ')} full {(offer.unitNoun || 'Packs').toLowerCase()}
              </p>
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <h3 className="font-display text-base sm:text-lg font-bold leading-snug">
            {offer.name}
          </h3>
          <p className="text-xs text-neutral-300 leading-relaxed">
            {offer.shortCardDescription}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-400 pt-1">
          <span className="text-white font-bold tabular-nums">
            From ₦{lowestPrice.toLocaleString('en-NG')}
          </span>
          <span aria-hidden="true">·</span>
          <span>Free delivery</span>
        </div>
      </div>

      <div className="px-5 pb-5 sm:px-6 sm:pb-6">
        <button
          type="button"
          onClick={() => onOpenOffer(offer.slug)}
          className="w-full h-11 rounded-full bg-[#F5A623] hover:bg-[#D98200] text-[#111111] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#F5A623]"
        >
          <span>View Bundle Offer</span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </button>
      </div>
    </article>
  );
};
