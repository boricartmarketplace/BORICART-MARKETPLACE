import React, { useMemo } from 'react';
import { Star, UserCheck } from 'lucide-react';
import { ProductReview } from '../../types';
import { NATIONWIDE_VERIFIED_REVIEWS } from '../../data/verifiedReviews';
import {
  computeVerifiedAverageRating,
  getVerifiedPublicReviews,
} from '../../utils/publicCatalogSanitizer';

interface CustomerReviewsSectionProps {
  reviews?: ProductReview[];
  eyebrow?: string;
  heading?: string;
  subtitle?: string;
  className?: string;
}

export const CustomerReviewsSection: React.FC<CustomerReviewsSectionProps> = ({
  reviews = NATIONWIDE_VERIFIED_REVIEWS,
  eyebrow = 'Verified Customer Reviews',
  heading = 'What Verified Buyers Are Saying',
  subtitle = 'Documented feedback from verified buyers',
  className = '',
}) => {
  const verifiedReviews = useMemo(() => getVerifiedPublicReviews(reviews), [reviews]);
  const ratingSummary = useMemo(
    () => computeVerifiedAverageRating(verifiedReviews),
    [verifiedReviews]
  );

  if (verifiedReviews.length === 0 || !ratingSummary) {
    return null;
  }

  return (
    <section className={`bg-white rounded-3xl p-6 sm:p-8 border border-gray-200 shadow-sm space-y-6 ${className}`}>
      <div className="text-center space-y-2">
        <span className="text-[11px] font-black uppercase text-[#D98200] tracking-widest block">
          {eyebrow}
        </span>
        <h2 className="text-xl sm:text-2xl font-black text-gray-900">
          {heading}
        </h2>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <div className="flex items-center gap-0.5 text-amber-400">
            {[...Array(5)].map((_, i) => (
              <Star
                key={i}
                className={`w-4 h-4 ${
                  i < Math.round(ratingSummary.rating) ? 'fill-current' : 'text-gray-300'
                }`}
              />
            ))}
          </div>
          <span className="text-xs font-bold text-gray-800 tabular-nums">
            {ratingSummary.rating.toFixed(1)} / 5 ({ratingSummary.count})
          </span>
          <span className="text-xs text-gray-500">• {subtitle}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {verifiedReviews.map((rev) => (
          <div
            key={rev.id}
            className="bg-gray-50/80 p-4 sm:p-5 rounded-2xl border border-gray-200 space-y-3 flex flex-col justify-between"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1 text-amber-400">
                  {[...Array(Math.min(5, Math.max(1, Number(rev.rating) || 1)))].map((_, i) => (
                    <Star key={i} className="w-3.5 h-3.5 fill-current" />
                  ))}
                </div>
                <span className="text-[10px] text-gray-400 font-medium">{rev.date}</span>
              </div>

              <p className="text-xs sm:text-sm text-gray-700 italic leading-relaxed">
                "{rev.comment}"
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-200/60 text-xs">
              <span className="font-bold text-gray-900 truncate">{rev.author}</span>
              <span className="text-emerald-700 font-bold text-[11px] flex items-center gap-1 shrink-0">
                <UserCheck className="w-3 h-3 text-emerald-600" />
                {rev.location || 'Verified Buyer'}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
