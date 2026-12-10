import React, { useState, useEffect, useMemo } from 'react';
import {
  Star,
  Plus,
  Trash2,
  UserCheck,
  CheckCircle2,
  RotateCcw,
  ExternalLink,
  Search,
  AlertCircle,
} from 'lucide-react';
import { Product, ProductReview } from '../../types';
import {
  NATIONWIDE_VERIFIED_REVIEWS,
  getProductReviewsWithMinimum,
} from '../../data/verifiedReviews';

interface ProductReviewsTabProps {
  products: Product[];
  onSaveProduct: (product: Product) => Promise<void>;
  onOpenLiveProduct: (slug: string) => void;
}

export const ProductReviewsTab: React.FC<ProductReviewsTabProps> = ({
  products,
  onSaveProduct,
  onOpenLiveProduct,
}) => {
  const [selectedProductId, setSelectedProductId] = useState<string>(products[0]?.id || '');
  const [productSearch, setProductSearch] = useState('');

  // New review form fields
  const [author, setAuthor] = useState('');
  const [location, setLocation] = useState('');
  const [rating, setRating] = useState<number>(5);
  const [dateLabel, setDateLabel] = useState('Just now');
  const [comment, setComment] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Keep selectedProductId valid if products array loads/updates
  useEffect(() => {
    if (!selectedProductId && products.length > 0) {
      setSelectedProductId(products[0].id);
    } else if (selectedProductId && !products.some((p) => p.id === selectedProductId) && products.length > 0) {
      setSelectedProductId(products[0].id);
    }
  }, [products, selectedProductId]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.categoryName || '').toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q)
    );
  }, [products, productSearch]);

  const activeProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) || products[0] || null,
    [products, selectedProductId]
  );

  // Exact list of reviews currently shown on the selected product's sales page
  const currentReviews: ProductReview[] = useMemo(() => {
    if (!activeProduct) return [];
    if (activeProduct.salesPageConfig?.customReviewsManaged) {
      return Array.isArray(activeProduct.reviewsList) ? activeProduct.reviewsList : [];
    }
    return getProductReviewsWithMinimum(activeProduct.reviewsList, activeProduct.name, 10);
  }, [activeProduct]);

  const showToast = (type: 'success' | 'error', text: string) => {
    setStatusMessage({ type, text });
    setTimeout(() => {
      setStatusMessage((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  const persistReviewsForActiveProduct = async (
    nextReviews: ProductReview[],
    successText: string,
    customManaged = true
  ) => {
    if (!activeProduct) return;
    setIsSaving(true);
    try {
      const updatedProduct: Product = {
        ...activeProduct,
        reviewsList: nextReviews,
        reviewCount: nextReviews.length,
        salesPageConfig: {
          ...(activeProduct.salesPageConfig || {}),
          customReviewsManaged: customManaged,
        },
        updatedAt: new Date().toISOString(),
      };
      await onSaveProduct(updatedProduct);
      showToast('success', successText);
    } catch (err) {
      console.error('Failed to save product reviews:', err);
      showToast('error', 'Could not save review changes. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProduct) return;

    const cleanAuthor = author.trim();
    const cleanLocation = location.trim();
    const cleanComment = comment.trim();

    if (!cleanAuthor || !cleanComment) {
      showToast('error', 'Please enter both the customer name and review comment.');
      return;
    }

    const newReview: ProductReview = {
      id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      author: cleanAuthor,
      location: cleanLocation || 'Lagos, Nigeria',
      rating: Math.min(5, Math.max(1, Number(rating) || 5)),
      comment: cleanComment,
      date: dateLabel.trim() || 'Just now',
      verifiedBuyer: true,
    };

    const nextReviews = [newReview, ...currentReviews];
    await persistReviewsForActiveProduct(
      nextReviews,
      `Added review by ${cleanAuthor} to "${activeProduct.name}".`
    );

    setAuthor('');
    setLocation('');
    setRating(5);
    setDateLabel('Just now');
    setComment('');
  };

  const handleRemoveReview = async (reviewId: string, reviewAuthor: string) => {
    if (!activeProduct) return;
    const nextReviews = currentReviews.filter((r) => r.id !== reviewId);
    await persistReviewsForActiveProduct(
      nextReviews,
      `Removed review by ${reviewAuthor || 'customer'}.`
    );
  };

  const handleRestoreDefaults = async () => {
    if (!activeProduct) return;
    const restored = NATIONWIDE_VERIFIED_REVIEWS.map((r) => ({ ...r }));
    await persistReviewsForActiveProduct(
      restored,
      `Restored 12 verified nationwide reviews for "${activeProduct.name}".`,
      true
    );
  };

  if (!activeProduct) {
    return (
      <div className="bg-white rounded-3xl border border-gray-200 p-8 text-center text-sm text-gray-500">
        No products found yet. Add a product first to manage its customer reviews.
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="font-black text-2xl text-[#333333] flex items-center gap-2">
            <Star className="w-6 h-6 text-[#F5A623] fill-[#F5A623]" />
            <span>Product Reviews Manager</span>
          </h3>
          <p className="text-xs text-gray-500 mt-1">
            Select any product below to add new customer reviews or remove existing ones. Changes go live immediately.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onOpenLiveProduct(activeProduct.slug)}
          className="inline-flex items-center gap-1.5 text-xs font-bold bg-[#111111] hover:bg-gray-800 text-white px-4 py-2.5 rounded-xl transition-colors cursor-pointer shrink-0"
        >
          <span>View Live Product Page</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Status Toast */}
      {statusMessage && (
        <div
          className={`flex items-center gap-2 px-4 py-3 rounded-2xl text-xs font-bold border ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Product Picker */}
        <div className="lg:col-span-4 bg-white rounded-3xl border border-gray-200 p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-black uppercase tracking-wider text-gray-500">
              Choose Product ({products.length})
            </h4>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search products..."
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl pl-8 pr-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
            />
          </div>

          <div className="space-y-1.5 max-h-[520px] overflow-y-auto pr-1">
            {filteredProducts.map((p) => {
              const isSelected = p.id === activeProduct.id;
              const revCount = p.salesPageConfig?.customReviewsManaged
                ? (p.reviewsList || []).length
                : getProductReviewsWithMinimum(p.reviewsList, p.name, 10).length;

              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedProductId(p.id)}
                  className={`w-full text-left p-2.5 rounded-2xl border transition-all flex items-center gap-3 cursor-pointer ${
                    isSelected
                      ? 'bg-amber-50/80 border-[#F5A623] shadow-2xs'
                      : 'bg-white border-gray-100 hover:bg-gray-50'
                  }`}
                >
                  <img
                    src={p.mainImage}
                    alt={p.name}
                    className="w-11 h-11 rounded-xl object-cover border border-gray-200 shrink-0 bg-gray-100"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-gray-900 truncate">{p.name}</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      {revCount} {revCount === 1 ? 'review' : 'reviews'} live
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Column: Add Review Form + Current Reviews List */}
        <div className="lg:col-span-8 space-y-6">
          {/* Add New Review Form */}
          <form
            onSubmit={handleAddReview}
            className="bg-white rounded-3xl border border-gray-200 p-5 sm:p-6 shadow-xs space-y-4"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-gray-100">
              <div>
                <h4 className="text-sm font-black text-gray-900">
                  Add a New Review for: <span className="text-[#D98200]">{activeProduct.name}</span>
                </h4>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Fill in the details below and click Add Review to publish it on this product page.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Customer Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Chinedu Okafor"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  City &amp; State *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Lekki, Lagos or Gwarinpa, Abuja"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Star Rating
                </label>
                <select
                  value={rating}
                  onChange={(e) => setRating(Number(e.target.value))}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 font-bold focus:bg-white focus:outline-none focus:border-[#F5A623]"
                >
                  <option value={5}>5 Stars (★★★★★)</option>
                  <option value={4}>4 Stars (★★★★☆)</option>
                  <option value={3}>3 Stars (★★★☆☆)</option>
                  <option value={2}>2 Stars (★★☆☆☆)</option>
                  <option value={1}>1 Star (★☆☆☆☆)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Date Label
                </label>
                <input
                  type="text"
                  placeholder="e.g. Yesterday, 2 days ago, 1 week ago"
                  value={dateLabel}
                  onChange={(e) => setDateLabel(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Review Comment *
              </label>
              <textarea
                required
                rows={3}
                placeholder="Write what the customer said about the product and delivery..."
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 bg-[#F5A623] hover:bg-[#D98200] disabled:bg-gray-300 text-black font-black text-xs px-5 py-2.5 rounded-xl transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{isSaving ? 'Saving...' : 'Add Review to Product'}</span>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={handleRestoreDefaults}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-600 hover:text-[#D98200] px-3 py-2 rounded-xl hover:bg-amber-50 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restore 12 Default Nigerian Reviews</span>
              </button>
            </div>
          </form>

          {/* Existing Reviews on this Product */}
          <div className="bg-white rounded-3xl border border-gray-200 p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <h4 className="text-sm font-black text-gray-900">
                Active Reviews on "{activeProduct.name}" ({currentReviews.length})
              </h4>
            </div>

            {currentReviews.length === 0 ? (
              <div className="p-8 text-center bg-gray-50 rounded-2xl border border-dashed border-gray-200 space-y-2">
                <p className="text-xs font-bold text-gray-700">No reviews currently listed for this product.</p>
                <p className="text-[11px] text-gray-500">
                  Use the form above to add a review or click "Restore 12 Default Nigerian Reviews".
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {currentReviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="p-4 bg-gray-50/80 rounded-2xl border border-gray-200 flex items-start justify-between gap-4"
                  >
                    <div className="space-y-2 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-0.5 text-amber-400">
                          {[...Array(rev.rating || 5)].map((_, i) => (
                            <Star key={i} className="w-3.5 h-3.5 fill-current" />
                          ))}
                        </div>
                        <span className="text-xs font-bold text-gray-900">{rev.author}</span>
                        <span className="text-emerald-700 font-bold text-[11px] flex items-center gap-1">
                          <UserCheck className="w-3 h-3 text-emerald-600" />
                          {rev.location || 'Verified Buyer'}
                        </span>
                        <span className="text-[10px] text-gray-400 font-medium">• {rev.date}</span>
                      </div>

                      <p className="text-xs text-gray-700 italic leading-relaxed">
                        "{rev.comment}"
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleRemoveReview(rev.id, rev.author)}
                      title="Remove this review"
                      className="inline-flex items-center gap-1 text-xs font-bold text-red-600 hover:text-white hover:bg-red-600 border border-red-200 bg-white px-2.5 py-1.5 rounded-xl transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
