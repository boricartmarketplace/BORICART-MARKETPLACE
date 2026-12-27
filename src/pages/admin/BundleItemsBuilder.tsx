import React, { useMemo, useState } from 'react';
import {
  Layers,
  Plus,
  Minus,
  Trash2,
  Search,
  Check,
  Image as ImageIcon,
  Tag,
} from 'lucide-react';
import { BundleProductItem, Product } from '../../types';
import { formatNaira, PRODUCT_IMAGE_FALLBACK } from '../../firebase/services';

interface BundleItemsBuilderProps {
  allProducts: Product[];
  excludeProductId?: string;
  bundleItems: BundleProductItem[];
  onChange: (items: BundleProductItem[]) => void;
  onApplyCombinedValue?: (combinedValue: number) => void;
  onImportBundlePhotos?: (imageUrls: string[]) => void;
}

export const BundleItemsBuilder: React.FC<BundleItemsBuilderProps> = ({
  allProducts,
  excludeProductId,
  bundleItems,
  onChange,
  onApplyCombinedValue,
  onImportBundlePhotos,
}) => {
  const [searchTerm, setSearchTerm] = useState('');

  // Candidate real non-bundle SKU products (exclude self, nested bundles, and archived products)
  const candidateProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return allProducts.filter((p) => {
      if (excludeProductId && p.id === excludeProductId) return false;
      if (p.offerMode === 'bundle' || p.productType === 'bundle') return false;
      if (p.status === 'archived') return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.categoryName.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q)
      );
    });
  }, [allProducts, excludeProductId, searchTerm]);

  const productById = useMemo(
    () => new Map(allProducts.map((p) => [p.id, p])),
    [allProducts]
  );

  const combinedValue = useMemo(
    () => bundleItems.reduce((sum, item) => sum + item.regularPrice * item.quantity, 0),
    [bundleItems]
  );

  const totalUnitsCount = useMemo(
    () => bundleItems.reduce((sum, item) => sum + item.quantity, 0),
    [bundleItems]
  );

  // Derived max sellable bundles from linked component SKU stock (zero double-counting)
  const effectiveMaxSets = useMemo(() => {
    if (bundleItems.length === 0) return 0;
    let minSets = Infinity;
    for (const item of bundleItems) {
      const live = productById.get(item.productId);
      const stock = live ? Math.max(0, Number(live.stockQuantity || 0)) : 0;
      const qty = Math.max(1, Number(item.quantity || 1));
      const sets = Math.floor(stock / qty);
      if (sets < minSets) minSets = sets;
    }
    return Number.isFinite(minSets) ? minSets : 0;
  }, [bundleItems, productById]);

  const handleToggleProduct = (prod: Product) => {
    const existing = bundleItems.find((b) => b.productId === prod.id);
    if (existing) {
      onChange(bundleItems.filter((b) => b.productId !== prod.id));
    } else {
      const unitPrice = prod.promotionalPrice || prod.regularPrice || 0;
      const nextItem: BundleProductItem = {
        productId: prod.id,
        productName: prod.name,
        productImage: prod.mainImage,
        regularPrice: unitPrice,
        quantity: 1,
      };
      onChange([...bundleItems, nextItem]);
    }
  };

  const handleUpdateQty = (productId: string, nextQty: number) => {
    if (nextQty <= 0) {
      onChange(bundleItems.filter((b) => b.productId !== productId));
      return;
    }
    onChange(
      bundleItems.map((b) => (b.productId === productId ? { ...b, quantity: nextQty } : b))
    );
  };

  const handlePullPhotos = () => {
    const imgs = Array.from(
      new Set(bundleItems.map((b) => b.productImage).filter(Boolean))
    ).slice(0, 4);
    if (imgs.length > 0 && onImportBundlePhotos) {
      onImportBundlePhotos(imgs);
    }
  };

  return (
    <div className="p-5 bg-gradient-to-br from-purple-50/70 via-white to-amber-50/50 rounded-2xl border-2 border-purple-300 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-purple-200/80">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Layers className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-black text-sm text-gray-900">
                Bundle Product Builder (Combine 3, 4 or More Products)
              </h4>
              <span className="text-[10px] font-black bg-purple-100 text-purple-800 px-2.5 py-0.5 rounded-full uppercase">
                {bundleItems.length} {bundleItems.length === 1 ? 'Product' : 'Products'} ({totalUnitsCount} items)
              </span>
            </div>
            <p className="text-[11px] text-gray-600 mt-0.5">
              Select 3, 4, or more individual products from your store to sell together as one complete Bundle Offer.
            </p>
          </div>
        </div>

        {bundleItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onImportBundlePhotos && (
              <button
                type="button"
                onClick={handlePullPhotos}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-purple-50 text-purple-900 border border-purple-300 rounded-xl text-[11px] font-bold transition-colors cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5 text-purple-600" />
                <span>Import Bundle Photos</span>
              </button>
            )}
            {onApplyCombinedValue && combinedValue > 0 && (
              <button
                type="button"
                onClick={() => onApplyCombinedValue(combinedValue)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-[11px] font-black transition-colors cursor-pointer"
              >
                <Tag className="w-3.5 h-3.5" />
                <span>Use Combined Value ({formatNaira(combinedValue)})</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Selected Products Inside Bundle */}
      {bundleItems.length > 0 ? (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-gray-800">
              Products Included in This Bundle ({bundleItems.length}):
            </span>
            <div className="flex flex-wrap items-center gap-3 tabular-nums">
              <span
                className={`font-bold px-2.5 py-0.5 rounded-full text-[11px] ${
                  effectiveMaxSets <= 0
                    ? 'bg-red-100 text-red-700'
                    : effectiveMaxSets <= 5
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                Max sellable bundles from SKU stock: {effectiveMaxSets}
              </span>
              <span className="font-black text-purple-700">
                Combined Separate Value: {formatNaira(combinedValue)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {bundleItems.map((item) => {
              const live = productById.get(item.productId);
              const liveStock = live ? Math.max(0, Number(live.stockQuantity || 0)) : 0;
              const liveStatus = live?.status || 'draft';
              return (
              <div
                key={item.productId}
                className="flex items-center justify-between gap-2.5 bg-white p-2.5 rounded-xl border border-purple-200 shadow-2xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={item.productImage || PRODUCT_IMAGE_FALLBACK}
                    alt={item.productName}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = PRODUCT_IMAGE_FALLBACK;
                    }}
                    className="w-10 h-10 object-cover rounded-lg border border-gray-100 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-gray-900 truncate">{item.productName}</p>
                    <p className="text-[11px] text-gray-500 tabular-nums">
                      {live?.sku ? `${live.sku} · ` : ''}{formatNaira(item.regularPrice)} each
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px]">
                      <span
                        className={`font-semibold ${
                          liveStock < item.quantity ? 'text-red-600' : 'text-emerald-700'
                        }`}
                      >
                        {liveStock} in stock
                      </span>
                      {liveStatus !== 'published' && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                          {liveStatus}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="flex items-center border border-gray-200 rounded-lg bg-gray-50">
                    <button
                      type="button"
                      onClick={() => handleUpdateQty(item.productId, item.quantity - 1)}
                      className="p-1 text-gray-600 hover:text-black cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-6 text-center text-xs font-black text-gray-900 tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleUpdateQty(item.productId, item.quantity + 1)}
                      className="p-1 text-gray-600 hover:text-black cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleUpdateQty(item.productId, 0)}
                    className="p-1 text-gray-400 hover:text-red-500 rounded-lg cursor-pointer"
                    title="Remove from bundle"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="p-4 bg-white/80 rounded-xl border border-dashed border-purple-300 text-center text-xs text-gray-600">
          Pick 3, 4, or more products below to bundle them into one complete Bundle Offer.
        </div>
      )}

      {/* Catalog Product Picker */}
      <div className="space-y-2.5 pt-2 border-t border-purple-200/60">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span className="text-xs font-bold text-gray-800">
            Select Products From Your Store Catalog:
          </span>
          <div className="relative w-full sm:w-64">
            <input
              type="text"
              placeholder="Search products to bundle..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full text-xs bg-white border border-gray-300 rounded-xl pl-8 pr-3 py-1.5 focus:outline-none focus:border-purple-500"
            />
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2" />
          </div>
        </div>

        <div className="max-h-56 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pr-1">
          {candidateProducts.length === 0 ? (
            <div className="col-span-full py-4 text-center text-xs text-gray-500">
              No matching products found. Create your individual single products first, then bundle 3 or 4 together here!
            </div>
          ) : (
            candidateProducts.map((prod) => {
              const isSelected = bundleItems.some((b) => b.productId === prod.id);
              const displayPrice = prod.promotionalPrice || prod.regularPrice;

              return (
                <button
                  key={prod.id}
                  type="button"
                  onClick={() => handleToggleProduct(prod)}
                  className={`flex items-center gap-2.5 p-2 rounded-xl border text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-purple-100/80 border-purple-500 ring-1 ring-purple-400'
                      : 'bg-white border-gray-200 hover:border-purple-300'
                  }`}
                >
                  <img
                    src={prod.mainImage || PRODUCT_IMAGE_FALLBACK}
                    alt={prod.name}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = PRODUCT_IMAGE_FALLBACK;
                    }}
                    className="w-9 h-9 rounded-lg object-cover border border-gray-100 shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-[11px] font-bold text-gray-900 truncate">{prod.name}</p>
                    <p className="text-[10px] font-bold text-[#D98200] tabular-nums">
                      {formatNaira(displayPrice)} · {prod.stockQuantity} in stock
                    </p>
                  </div>
                  <div
                    className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                      isSelected
                        ? 'bg-purple-600 text-white'
                        : 'bg-gray-100 text-gray-500'
                    }`}
                  >
                    {isSelected ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
