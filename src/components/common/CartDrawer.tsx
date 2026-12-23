import React, { useState } from 'react';
import { X, ShoppingBag, Plus, Minus, Trash2, ArrowRight, ShieldCheck, Truck } from 'lucide-react';
import { useCart } from '../../context/CartContext';
import {
  formatNaira,
  evaluateCartDeliveryPolicy,
  FREE_DELIVERY_THRESHOLD,
  STANDARD_SINGLE_DELIVERY_FEE,
  PRODUCT_IMAGE_FALLBACK,
} from '../../firebase/services';
import { NIGERIAN_STATES } from '../../data/initialCatalog';
import { WhatsAppButton } from './WhatsAppButton';
import { SUPPORT_WHATSAPP_NUMBER } from '../../constants/supportConfig';

import { StoreSettings } from '../../types';

interface CartDrawerProps {
  onNavigate: (page: string, params?: Record<string, any>) => void;
  whatsappNumber?: string;
  freeDeliveryThreshold?: number;
  settings?: StoreSettings;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  onNavigate,
  whatsappNumber = SUPPORT_WHATSAPP_NUMBER,
  freeDeliveryThreshold = FREE_DELIVERY_THRESHOLD,
  settings,
}) => {
  const { items, isCartOpen, setIsCartOpen, removeFromCart, updateQuantity, subtotal, totalItems } = useCart();
  const [selectedState, setSelectedState] = useState<string>('');

  if (!isCartOpen) return null;

  const policy = evaluateCartDeliveryPolicy(
    items,
    subtotal,
    settings || ({ freeDeliveryThreshold } as any),
    selectedState
  );
  const progressPercent = policy.isEligibleForBoricartDelivery
    ? 100
    : Math.min(100, Math.round((subtotal / Math.max(1, policy.threshold)) * 100));
  const estimatedTotal = subtotal + policy.deliveryFee;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-xs transition-opacity animate-in fade-in"
        onClick={() => setIsCartOpen(false)}
      />

      <div className="fixed inset-y-0 right-0 max-w-full flex pl-10">
        <div className="w-screen max-w-md bg-white shadow-2xl flex flex-col">
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between bg-white">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-5 h-5 text-[#F5A623]" />
              <h2 className="text-lg font-bold text-[#111111]">Your Cart</h2>
              <span className="text-xs text-gray-500 font-medium tabular-nums">
                · {totalItems} {totalItems === 1 ? 'item' : 'items'}
              </span>
            </div>
            <button
              onClick={() => setIsCartOpen(false)}
              className="w-10 h-10 flex items-center justify-center text-neutral-500 hover:text-[#111111] rounded-full hover:bg-neutral-100 transition-colors cursor-pointer"
              aria-label="Close cart"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Free delivery / discounted delivery bar */}
          <div className="bg-amber-50/70 border-b border-amber-100/60 p-3.5 px-5">
            <div className="flex items-start gap-2 text-xs text-[#111111] font-medium mb-1.5">
              <Truck className="w-4 h-4 text-[#F5A623] shrink-0 mt-0.5" />
              {policy.isEligibleForBoricartDelivery ? (
                <span className="text-emerald-700 font-semibold">
                  {policy.badgeLabel}
                </span>
              ) : (policy.deliveryDiscountPercent ?? 0) > 0 ? (
                <span>
                  <strong className="text-emerald-700">
                    {policy.deliveryDiscountPercent === 90
                      ? 'Pay Only 10% of Delivery Fee'
                      : `${policy.deliveryDiscountPercent}% Free Delivery`}
                  </strong>{' '}
                  applied. Add <strong className="text-[#D98200] tabular-nums">{formatNaira(policy.amountNeededForFreeDelivery)}</strong> more (to reach{' '}
                  {formatNaira(policy.threshold)}+) for <strong>FREE Doorstep Delivery</strong>.
                </span>
              ) : (
                <span>
                  Orders at <strong>{formatNaira(policy.threshold)} or above</strong> get <strong>FREE Delivery</strong>. Add{' '}
                  <strong className="text-[#D98200] tabular-nums">{formatNaira(policy.amountNeededForFreeDelivery)}</strong> more to unlock free delivery.
                </span>
              )}
            </div>
            <div className="w-full bg-amber-200/60 rounded-full h-1.5 overflow-hidden">
              <div
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  policy.isEligibleForBoricartDelivery ? 'bg-emerald-600' : 'bg-[#F5A623]'
                }`}
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {/* Cart items list */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 divide-y divide-gray-100">
            {items.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 text-gray-500">
                <div className="w-20 h-20 rounded-full bg-amber-50 flex items-center justify-center mb-4">
                  <ShoppingBag className="w-10 h-10 text-[#F5A623]" />
                </div>
                <h3 className="text-lg font-semibold text-gray-800 mb-1">Your cart is empty</h3>
                <p className="text-sm text-gray-500 max-w-xs mb-6">
                  Browse Single Offers (flat {formatNaira(STANDARD_SINGLE_DELIVERY_FEE)} below {formatNaira(policy.threshold)}, free at {formatNaira(policy.threshold)}+) or Bundle Offers with free nationwide delivery.
                </p>
                <button
                  onClick={() => {
                    setIsCartOpen(false);
                    onNavigate('shop');
                  }}
                  className="bg-[#F5A623] hover:bg-[#D98200] text-[#111111] font-bold px-6 py-2.5 rounded-xl transition-colors shadow-sm cursor-pointer"
                >
                  Explore Products
                </button>
              </div>
            ) : (
              items.map((item) => {
                const price = item.product.promotionalPrice || item.product.regularPrice;
                return (
                  <div key={item.product.id} className="py-4 flex gap-4">
                    <img
                      src={item.product.mainImage || PRODUCT_IMAGE_FALLBACK}
                      alt={item.product.name}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src = PRODUCT_IMAGE_FALLBACK;
                      }}
                      className="w-20 h-20 object-cover rounded-xl border border-gray-100 shrink-0 cursor-pointer"
                      onClick={() => {
                        setIsCartOpen(false);
                        onNavigate('product', { slug: item.product.slug, id: item.product.id });
                      }}
                    />
                    <div className="flex-1 min-w-0">
                      <h4
                        className="text-sm font-semibold text-[#111111] hover:text-[#F5A623] transition-colors truncate cursor-pointer"
                        onClick={() => {
                          setIsCartOpen(false);
                          onNavigate('product', { slug: item.product.slug, id: item.product.id });
                        }}
                      >
                        {item.product.name}
                      </h4>
                      <p className="text-xs text-gray-500 mt-0.5">{item.product.categoryName}</p>
                      <div className="flex items-center gap-2 mt-1.5 tabular-nums">
                        <span className="font-bold text-sm text-[#111111]">{formatNaira(price)}</span>
                        {item.product.promotionalPrice && (
                          <span className="text-xs text-gray-400 line-through">
                            {formatNaira(item.product.regularPrice)}
                          </span>
                        )}
                      </div>

                      {/* Quantity & Delete */}
                      <div className="flex items-center justify-between mt-3">
                        <div className="flex items-center border border-neutral-200 rounded-full px-1">
                          <button
                            onClick={() => updateQuantity(item.product.id, item.quantity - 1)}
                            className="w-8 h-8 flex items-center justify-center text-neutral-600 hover:text-[#111111] transition-colors cursor-pointer"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-7 text-center text-xs font-semibold tabular-nums text-[#111111]">
                            {item.quantity}
                          </span>
                          <button
                            onClick={() => updateQuantity(item.product.id, item.quantity + 1)}
                            className="w-8 h-8 flex items-center justify-center text-neutral-600 hover:text-[#111111] transition-colors cursor-pointer"
                            aria-label="Increase quantity"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <button
                          onClick={() => removeFromCart(item.product.id)}
                          className="w-9 h-9 flex items-center justify-center text-neutral-400 hover:text-red-600 rounded-full hover:bg-red-50 transition-colors cursor-pointer"
                          title="Remove item"
                          aria-label="Remove item"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer */}
          {items.length > 0 && (
            <div className="p-4 sm:p-5 border-t border-gray-100 bg-gray-50/70 space-y-2.5">
              {!policy.isEligibleForBoricartDelivery && (
                <div className="flex items-center justify-between gap-2 pb-1">
                  <label htmlFor="drawer-state" className="text-[11px] font-semibold text-gray-600">
                    Delivery state (address &amp; POD check):
                  </label>
                  <select
                    id="drawer-state"
                    value={selectedState}
                    onChange={(e) => setSelectedState(e.target.value)}
                    className="text-xs font-semibold bg-white border border-gray-200 rounded-lg px-2 py-1 text-gray-800 focus:outline-none focus:border-[#F5A623]"
                  >
                    <option value="">All 36 States &amp; FCT (Flat Rate)</option>
                    {NIGERIAN_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center justify-between text-xs text-gray-600">
                <span>Subtotal</span>
                <span className="font-semibold tabular-nums text-[#111111]">{formatNaira(subtotal)}</span>
              </div>

              <div className="flex items-center justify-between text-xs text-gray-600">
                <span>Delivery ({selectedState ? `${selectedState} · Flat Nationwide` : 'Nationwide Flat Rate'})</span>
                <span className={`font-bold tabular-nums ${policy.isEligibleForBoricartDelivery ? 'text-emerald-700' : 'text-[#111111]'}`}>
                  {policy.isEligibleForBoricartDelivery
                    ? 'FREE (₦0)'
                    : formatNaira(policy.deliveryFee)}
                </span>
              </div>

              <div className="flex items-center justify-between text-sm text-[#111111] pt-1 border-t border-gray-200">
                <span className="font-bold">Estimated Total</span>
                <span className="text-lg font-black tabular-nums">{formatNaira(estimatedTotal)}</span>
              </div>

              <div className="flex items-center gap-1.5 text-[11px] text-gray-500">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Pay on delivery where eligible. Delivery fee shown clearly before checkout.</span>
              </div>

              <div className="grid grid-cols-1 gap-2 pt-1">
                <button
                  onClick={() => {
                    setIsCartOpen(false);
                    onNavigate('checkout');
                  }}
                  className="w-full h-12 bg-[#111111] hover:bg-[#F5A623] text-white hover:text-[#111111] font-semibold text-sm px-5 rounded-full flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                >
                  <span>Checkout</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <WhatsAppButton
                  phone={whatsappNumber}
                  cartItems={items}
                  subtotal={subtotal}
                  variant="outline"
                  label="Inquire via WhatsApp"
                  className="w-full justify-center rounded-full"
                />

                <button
                  onClick={() => {
                    setIsCartOpen(false);
                    onNavigate('cart');
                  }}
                  className="text-xs text-center text-gray-500 hover:text-[#F5A623] transition-colors py-1 cursor-pointer"
                >
                  View Full Cart Details
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
