import type { ProductReview } from '../types';

/**
 * Verified customer reviews registry.
 *
 * Intentionally empty — Boricart never ships invented, placeholder, or seeded
 * customer reviews. Reviews are only rendered when explicitly entered and
 * managed by authorized staff for verified orders.
 */
export const NATIONWIDE_VERIFIED_REVIEWS: ProductReview[] = [];

/**
 * Returns only authentic existing reviews attached to a product.
 * Never pads or fabricates fallback reviews regardless of `minCount`.
 */
export function getProductReviewsWithMinimum(
  existingReviews?: ProductReview[] | null,
  _productName?: string,
  _minCount?: number
): ProductReview[] {
  if (!Array.isArray(existingReviews) || existingReviews.length === 0) {
    return [];
  }
  return existingReviews.filter(
    (review) =>
      Boolean(review) &&
      typeof review.author === 'string' &&
      review.author.trim().length > 0 &&
      typeof review.comment === 'string' &&
      review.comment.trim().length > 0 &&
      review.verifiedBuyer === true
  );
}
