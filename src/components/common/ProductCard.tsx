import React from 'react';
import { ArrowRight, Star, Heart } from 'lucide-react';
import { Product } from '../../types';
import { formatNaira, PRODUCT_IMAGE_FALLBACK } from '../../firebase/services';
import { useWishlist } from '../../context/WishlistContext';
import {
  getPublicCategoryLabel,
  getVerifiedPublicReviews,
  hasVerifiedCompareAtPrice,
} from '../../utils/publicCatalogSanitizer';

interface ProductCardProps {
  product: Product;
  onNavigate: (page: string, params?: Record<string, any>) => void;
  whatsappNumber?: string;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  onNavigate,
}) => {
  const { isInWishlist, toggleWishlist } = useWishlist();

  const isWishlisted = isInWishlist(product.id);

  const hasPromo = hasVerifiedCompareAtPrice(product);
  const currentPrice =
    typeof product.promotionalPrice === 'number' && product.promotionalPrice > 0
      ? product.promotionalPrice
      : product.regularPrice;

  const isOutOfStock = product.stockStatus === 'out_of_stock' || product.stockQuantity === 0;
  const isBundle =
    product.offerMode === 'bundle' ||
    product.productType === 'bundle' ||
    Boolean(product.bundleItems && product.bundleItems.length > 0);
  const verifiedReviewCount = getVerifiedPublicReviews(product.reviewsList).length;
  const displayCategoryLabel = getPublicCategoryLabel(product.categoryName, 'Single Offer');

  const openProductDetails = () => {
    onNavigate('product', { slug: product.slug, id: product.id });
  };

  return (
    <article className="group bg-white rounded-2xl border border-[#EAE1D7] hover:border-[#F5A623] shadow-sm hover:shadow-lg hover:-translate-y-1 motion-reduce:transform-none transition-all duration-200 flex flex-col overflow-hidden relative">
      {/* Wishlist Button */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          toggleWishlist(product);
        }}
        className="absolute top-2 right-2 z-10 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/95 hover:bg-white text-neutral-700 hover:text-[#F5A623] border border-neutral-200/80 flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
        aria-pressed={isWishlisted}
        aria-label={isWishlisted ? "Remove from Wishlist" : "Save to Wishlist"}
      >
        <Heart
          className={`w-3.5 h-3.5 sm:w-4 sm:h-4 transition-colors ${
            isWishlisted ? 'fill-[#F5A623] text-[#F5A623]' : 'text-neutral-500'
          }`}
        />
      </button>

      {/* Product Image Area */}
      <div
        onClick={openProductDetails}
        className="w-full aspect-square sm:aspect-[4/5] bg-[#F5F3EE] overflow-hidden cursor-pointer relative"
      >
        <img
          src={product.mainImage || PRODUCT_IMAGE_FALLBACK}
          alt={product.name}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src = PRODUCT_IMAGE_FALLBACK;
          }}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />
        {isOutOfStock && (
          <span className="absolute bottom-2 left-2 sm:bottom-3 sm:left-3 px-2 py-0.5 rounded-full bg-neutral-900/85 text-white text-[10px] font-semibold">
            Sold out
          </span>
        )}
      </div>

      {/* Product Details */}
      <div className="p-2.5 sm:p-4 flex-1 flex flex-col justify-between gap-2">
        <div>
          <p className="inline-block max-w-full rounded-full px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold text-[#6B4200] bg-[#FFF1D4] mb-1 truncate">
            {isBundle ? 'Bundle · Free Delivery' : displayCategoryLabel}
          </p>

          <h3
            onClick={openProductDetails}
            className="font-semibold text-[#111111] text-xs sm:text-sm line-clamp-2 hover:text-[#D98200] cursor-pointer transition-colors leading-snug min-h-[2rem] sm:min-h-[2.5rem]"
            title={product.name}
          >
            {product.name}
          </h3>

          {isBundle && product.bundleItems && product.bundleItems.length > 0 && (
            <p className="text-[10px] sm:text-[11px] text-neutral-600 line-clamp-1 mt-1">
              Includes{' '}
              {product.bundleItems
                .slice(0, 2)
                .map((b) => b.productName)
                .join(', ')}
              {product.bundleItems.length > 2 ? ` +${product.bundleItems.length - 2} more` : ''}
            </p>
          )}
        </div>

        <div className="space-y-2 sm:space-y-2.5 pt-0.5">
          <div className="flex items-baseline justify-between gap-1.5 tabular-nums flex-wrap">
            <div className="flex items-baseline gap-1.5">
              <span className="text-sm sm:text-[17px] font-bold text-[#111111]">
                {formatNaira(currentPrice)}
              </span>
              {hasPromo && (
                <span className="text-[10px] sm:text-xs text-neutral-400 line-through">
                  {formatNaira(product.regularPrice)}
                </span>
              )}
            </div>

            {verifiedReviewCount > 0 && (
              <div className="flex items-center gap-0.5 text-[10px] sm:text-[11px] text-neutral-500 tabular-nums shrink-0">
                <Star className="w-3 h-3 fill-[#F5A623] text-[#F5A623]" />
                <span>({verifiedReviewCount})</span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={openProductDetails}
            className="w-full h-9 sm:h-10 flex items-center justify-center gap-1.5 font-semibold text-[11px] sm:text-xs rounded-full transition-colors cursor-pointer whitespace-nowrap bg-[#F5A623] hover:bg-[#E28B00] text-[#111111]"
          >
            <span>View Details</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      </div>
    </article>
  );
};
