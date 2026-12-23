import React from 'react';
import { ShoppingBag, Star, Heart } from 'lucide-react';
import { Product } from '../../types';
import { formatNaira, PRODUCT_IMAGE_FALLBACK } from '../../firebase/services';
import { useCart } from '../../context/CartContext';
import { useWishlist } from '../../context/WishlistContext';

interface ProductCardProps {
  product: Product;
  onNavigate: (page: string, params?: Record<string, any>) => void;
  whatsappNumber?: string;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  onNavigate,
}) => {
  const { addToCart } = useCart();
  const { isInWishlist, toggleWishlist } = useWishlist();

  const isWishlisted = isInWishlist(product.id);

  const hasPromo =
    typeof product.promotionalPrice === 'number' &&
    product.promotionalPrice > 0 &&
    product.promotionalPrice < product.regularPrice;
  const currentPrice =
    typeof product.promotionalPrice === 'number' && product.promotionalPrice > 0
      ? product.promotionalPrice
      : product.regularPrice;

  const isOutOfStock = product.stockStatus === 'out_of_stock' || product.stockQuantity === 0;
  const isBundle =
    product.offerMode === 'bundle' ||
    product.productType === 'bundle' ||
    Boolean(product.bundleItems && product.bundleItems.length > 0);
  const reviewCount = typeof product.reviewCount === 'number' ? product.reviewCount : 0;

  return (
    <article className="group bg-white rounded-2xl border border-neutral-200/90 hover:border-neutral-300 shadow-2xs hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 flex flex-col overflow-hidden relative">
      {/* Wishlist Button */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          toggleWishlist(product);
        }}
        className="absolute top-2.5 right-2.5 z-10 w-10 h-10 rounded-full bg-white/95 hover:bg-white text-neutral-700 hover:text-[#F5A623] border border-neutral-200/80 flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
        aria-label="Save to Wishlist"
      >
        <Heart
          className={`w-4 h-4 transition-colors ${
            isWishlisted ? 'fill-[#F5A623] text-[#F5A623]' : 'text-neutral-500'
          }`}
        />
      </button>

      {/* Product Image Area */}
      <div
        onClick={() => onNavigate('product', { slug: product.slug, id: product.id })}
        className="w-full aspect-[4/5] bg-[#F7F6F3] flex items-center justify-center p-4 overflow-hidden cursor-pointer relative"
      >
        <img
          src={product.mainImage || PRODUCT_IMAGE_FALLBACK}
          alt={product.name}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src = PRODUCT_IMAGE_FALLBACK;
          }}
          className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
        />
      </div>

      {/* Product Details */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between">
        <div>
          <p className="text-[11px] font-medium text-neutral-500 mb-1 truncate">
            {isBundle ? 'Bundle Offer · Free Delivery' : product.categoryName || 'Single Offer'}
          </p>

          <h3
            onClick={() => onNavigate('product', { slug: product.slug, id: product.id })}
            className="font-semibold text-[#111111] text-sm line-clamp-2 hover:text-[#D98200] cursor-pointer transition-colors leading-snug min-h-[2.5rem] mb-2"
            title={product.name}
          >
            {product.name}
          </h3>

          {isBundle && product.bundleItems && product.bundleItems.length > 0 && (
            <p className="text-[11px] text-neutral-600 line-clamp-1 mb-2">
              Includes{' '}
              {product.bundleItems
                .slice(0, 2)
                .map((b) => b.productName)
                .join(', ')}
              {product.bundleItems.length > 2 ? ` +${product.bundleItems.length - 2} more` : ''}
            </p>
          )}
        </div>

        <div className="space-y-3 pt-1">
          <div className="flex items-baseline justify-between gap-2 tabular-nums">
            <div className="flex items-baseline gap-2">
              <span className="text-base sm:text-[17px] font-bold text-[#111111]">
                {formatNaira(currentPrice)}
              </span>
              {hasPromo && (
                <span className="text-xs text-neutral-400 line-through">
                  {formatNaira(product.regularPrice)}
                </span>
              )}
            </div>

            {reviewCount > 0 && (
              <div className="flex items-center gap-1 text-[11px] text-neutral-500 tabular-nums shrink-0">
                <Star className="w-3 h-3 fill-[#F5A623] text-[#F5A623]" />
                <span>({reviewCount})</span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => addToCart(product, 1)}
            disabled={isOutOfStock}
            className={`w-full h-11 flex items-center justify-center gap-2 font-semibold text-xs rounded-full transition-colors cursor-pointer whitespace-nowrap ${
              isOutOfStock
                ? 'bg-neutral-100 text-neutral-400 cursor-not-allowed'
                : 'bg-[#111111] hover:bg-[#F5A623] text-white hover:text-[#111111]'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
            <span>{isOutOfStock ? 'Sold Out' : 'Add to Cart'}</span>
          </button>
        </div>
      </div>
    </article>
  );
};
