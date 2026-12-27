import type { Product } from '../types';

/**
 * Clean passthrough module replacing legacy pre-written copy overrides.
 * Boricart never injects synthetic marketing copy, invented testimonials,
 * or unverified claims over real catalog entries.
 */
export const PRE_WRITTEN_PRODUCT_ID_SET: Set<string> = new Set<string>();

/**
 * Returns the product record unchanged (no invented copy/reviews injected).
 */
export function upgradeUnmodifiedGenericProduct(product: Product): Product {
  return product;
}
