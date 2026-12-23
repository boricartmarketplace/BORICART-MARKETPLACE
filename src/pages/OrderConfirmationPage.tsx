import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Truck,
  ShieldCheck,
  ArrowRight,
  Printer,
  Gift,
  Search,
  AlertCircle,
  KeyRound,
} from 'lucide-react';
import { Order } from '../types';
import {
  formatNaira,
  FREE_DELIVERY_THRESHOLD,
  PRODUCT_IMAGE_FALLBACK,
  lookupPublicOrder,
  PublicOrderLookupSummary,
} from '../firebase/services';
import { WhatsAppButton } from '../components/common/WhatsAppButton';
import { trackLead } from '../services/pixelService';
import { SUPPORT_WHATSAPP_NUMBER } from '../constants/supportConfig';

interface OrderConfirmationPageProps {
  order: Order | null;
  lookupToken?: string;
  isDuplicate?: boolean;
  onNavigate: (page: string, params?: Record<string, any>) => void;
  whatsappNumber?: string;
}

export const OrderConfirmationPage: React.FC<OrderConfirmationPageProps> = ({
  order,
  lookupToken,
  isDuplicate = false,
  onNavigate,
  whatsappNumber = SUPPORT_WHATSAPP_NUMBER,
}) => {
  const [lookupOrderNumber, setLookupOrderNumber] = useState(order?.orderNumber || '');
  const [lookupCode, setLookupCode] = useState(lookupToken || '');
  const [lookupResult, setLookupResult] = useState<PublicOrderLookupSummary | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (order) {
      trackLead(order, undefined, { isDuplicate });
    }
  }, [order?.id, isDuplicate]);

  const handleLookupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError(null);
    setLookupResult(null);
    if (!lookupOrderNumber.trim() || !lookupCode.trim()) {
      setLookupError('Please enter both your Order Number and your private Tracking Code.');
      return;
    }
    setIsLookingUp(true);
    try {
      const found = await lookupPublicOrder(lookupOrderNumber, lookupCode);
      setLookupResult(found);
    } catch (err: any) {
      setLookupError(err?.message || 'Unable to verify that order number and tracking code.');
    } finally {
      setIsLookingUp(false);
    }
  };

  if (!order) {
    return (
      <div className="max-w-xl mx-auto px-4 py-14 space-y-8">
        <div className="text-center space-y-3">
          <h2 className="text-2xl font-bold text-gray-800">Track Your Boricart Order</h2>
          <p className="text-sm text-gray-500">
            Enter your Order Number and the private Tracking Code given when you placed your order.
          </p>
        </div>

        <form
          onSubmit={handleLookupSubmit}
          className="bg-white rounded-3xl border border-gray-100 p-6 shadow-sm space-y-4"
        >
          {lookupError && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{lookupError}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">Order Number</label>
            <input
              type="text"
              placeholder="e.g. BOR-123456"
              value={lookupOrderNumber}
              onChange={(e) => setLookupOrderNumber(e.target.value)}
              className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">Private Tracking Code</label>
            <input
              type="text"
              placeholder="Paste the tracking code from your receipt"
              value={lookupCode}
              onChange={(e) => setLookupCode(e.target.value)}
              className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 font-mono focus:bg-white focus:outline-none focus:border-[#F5A623]"
            />
          </div>

          <button
            type="submit"
            disabled={isLookingUp}
            className="w-full bg-[#F5A623] hover:bg-[#D98200] text-white font-bold px-5 py-3 rounded-xl text-sm flex items-center justify-center gap-2"
          >
            <Search className="w-4 h-4" />
            <span>{isLookingUp ? 'Checking...' : 'Check Order Status'}</span>
          </button>
        </form>

        {lookupResult && (
          <div className="bg-white rounded-3xl border border-emerald-200 p-6 shadow-sm space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-black text-[#333333]">{lookupResult.orderNumber}</span>
              <span className="bg-amber-100 text-amber-800 text-xs font-bold px-3 py-1 rounded-full capitalize">
                {lookupResult.status.replace(/_/g, ' ')}
              </span>
            </div>
            <p className="text-xs text-gray-500">
              Destination State: <strong>{lookupResult.state}</strong> • Items:{' '}
              <strong>{lookupResult.itemCount}</strong> • Total Payable:{' '}
              <strong>{formatNaira(lookupResult.totalAmount)}</strong>
            </p>
            <div className="divide-y divide-gray-100 text-xs">
              {lookupResult.items.map((item, idx) => (
                <div key={idx} className="py-2 flex justify-between">
                  <span>
                    {item.quantity} × {item.productName}
                  </span>
                  <span className="font-bold">{formatNaira(item.price * item.quantity)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="text-center">
          <button
            onClick={() => onNavigate('shop')}
            className="bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold px-6 py-2.5 rounded-xl text-sm"
          >
            Return to Shop
          </button>
        </div>
      </div>
    );
  }

  const handlePrint = () => {
    window.print();
  };

  const firstName =
    (order as any).customerFirstName || order.customerName.split(' ')[0] || 'Customer';

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-8">
      {/* Success Banner */}
      <div className="text-center space-y-3">
        <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-sm">
          <CheckCircle2 className="w-10 h-10" />
        </div>
        <span className="text-xs uppercase font-extrabold text-[#F5A623] tracking-widest block">
          {isDuplicate ? 'Order Already Confirmed' : 'Order Received Successfully'}
        </span>
        <h1 className="text-3xl sm:text-4xl font-black text-[#333333]">
          Thank You, {firstName}!
        </h1>
        <p className="text-sm text-gray-600 max-w-lg mx-auto">
          Your online Boricart order has been registered.{' '}
          {order.deliveryFee > 0
            ? `Our nationwide dispatch team is preparing your package for doorstep delivery to ${order.state || 'your state'}. You only pay when you receive and inspect your items!`
            : 'Our nationwide dispatch team is preparing your package for FREE doorstep delivery straight to your address. You only pay when you receive and inspect your items!'}
        </p>
      </div>

      {/* Order Info Card */}
      <div className="bg-white rounded-3xl border border-gray-100 p-6 sm:p-8 shadow-sm space-y-6">
        {/* Header with Order ID & Status */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-6 border-b border-gray-100 gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/boricart_logo.png"
              alt="BORICART"
              className="h-10 sm:h-11 w-auto object-contain"
            />
            <div>
              <span className="text-xs text-gray-400 uppercase font-semibold">Order Number</span>
              <div className="text-2xl font-black text-[#333333] tracking-tight">
                {order.orderNumber}
              </div>
              <span className="text-xs text-gray-500">
                Placed on{' '}
                {new Date(order.createdAt).toLocaleDateString('en-GB', { dateStyle: 'long' })}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="bg-amber-100 text-amber-800 text-xs font-bold px-3 py-1.5 rounded-full">
              Status: Pending Dispatch
            </span>
            <span className="bg-emerald-100 text-emerald-800 text-xs font-bold px-3 py-1.5 rounded-full">
              Payment: Cash on Delivery
            </span>
            <button
              onClick={handlePrint}
              className="p-2 text-gray-500 hover:text-black bg-gray-50 hover:bg-gray-100 rounded-xl transition-colors"
              title="Print Order Receipt"
            >
              <Printer className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Private Order Lookup Code (shown once) */}
        {lookupToken && (
          <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-2xl flex items-start gap-3">
            <KeyRound className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
            <div className="text-xs text-blue-950 space-y-1 min-w-0">
              <p className="font-bold">Save your private tracking code</p>
              <p className="font-mono text-[11px] bg-white border border-blue-200 rounded-lg px-2.5 py-1.5 break-all select-all">
                {lookupToken}
              </p>
              <p className="text-[11px] text-blue-800">
                Keep this code private — it protects your order details from unauthorized viewing.
              </p>
            </div>
          </div>
        )}

        {/* Delivery Summary (Minimal, no full PII echoed unnecessarily) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm">
          <div className="space-y-1">
            <h4 className="font-bold text-xs uppercase tracking-wider text-gray-400">
              Delivery Destination
            </h4>
            <p className="font-bold text-[#333333]">
              {order.city ? `${order.city}, ` : ''}
              {order.state} State, Nigeria
            </p>
            <p className="text-xs text-emerald-600 font-semibold mt-2 flex items-center gap-1">
              <Truck className="w-4 h-4" />
              <span>Our rider will call your phone prior to arrival.</span>
            </p>
          </div>

          <div className="space-y-1">
            <h4 className="font-bold text-xs uppercase tracking-wider text-gray-400">
              Privacy &amp; Confirmation
            </h4>
            <p className="text-xs text-gray-600 leading-relaxed">
              For your privacy, full phone and street address details are stored securely for our
              dispatch team only and are not displayed on public links.
            </p>
          </div>
        </div>

        {/* Ordered items breakdown */}
        <div className="pt-6 border-t border-gray-100">
          <h4 className="font-bold text-gray-900 text-sm mb-4">Ordered Items</h4>
          <div className="divide-y divide-gray-100">
            {order.items.map((item, idx) => (
              <div key={idx} className="py-3 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <img
                    src={item.productImage || PRODUCT_IMAGE_FALLBACK}
                    alt={item.productName}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = PRODUCT_IMAGE_FALLBACK;
                    }}
                    className="w-12 h-12 object-cover rounded-xl border border-gray-100 shrink-0"
                  />
                  <div>
                    <p className="font-bold text-sm text-[#333333]">{item.productName}</p>
                    {item.packageTitle && (
                      <p className="text-xs font-semibold text-amber-700">{item.packageTitle}</p>
                    )}
                    {item.gift && (
                      <div className="inline-flex items-center gap-1.5 text-xs font-black text-emerald-800 bg-emerald-100 border border-emerald-300 px-2.5 py-0.5 rounded-lg mt-1">
                        <Gift className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>Free Gift: {item.gift}</span>
                      </div>
                    )}
                    <p className="text-xs text-gray-400 mt-0.5">
                      {item.quantity} × {formatNaira(item.price)}
                    </p>
                  </div>
                </div>
                <span className="font-bold text-sm text-[#333333]">
                  {formatNaira(item.price * item.quantity)}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Pricing Summary */}
        <div className="pt-4 border-t border-gray-100 space-y-2 text-sm text-gray-600">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span className="font-bold text-gray-800">{formatNaira(order.subtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span>Doorstep Delivery ({order.state || 'Nationwide'})</span>
            <span className="font-bold text-gray-800">
              {order.deliveryFee > 0
                ? formatNaira(order.deliveryFee)
                : order.deliveryMode === 'self_arranged' ||
                  (!order.deliveryMode && order.deliveryFee === 0 && order.subtotal < FREE_DELIVERY_THRESHOLD)
                ? 'Nationwide Doorstep Delivery'
                : `FREE Nationwide Doorstep Delivery (${formatNaira(FREE_DELIVERY_THRESHOLD)}+)`}
            </span>
          </div>
          <div className="pt-3 border-t border-gray-100 flex justify-between items-baseline">
            <span className="text-base font-black text-[#333333]">Total Order Amount</span>
            <span className="text-2xl font-black text-[#F5A623]">
              {formatNaira(order.totalAmount)}
            </span>
          </div>
        </div>

        {/* COD Reassurance Box */}
        <div className="p-4 bg-amber-50/70 border border-amber-200/80 rounded-2xl flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-[#D98200] shrink-0 mt-0.5" />
          <div className="text-xs text-gray-700 leading-relaxed">
            <strong>Payment due upon delivery:</strong> Please keep {formatNaira(order.totalAmount)}{' '}
            ready in cash or via mobile transfer / POS when the dispatch rider arrives at your
            doorstep.
          </div>
        </div>
      </div>

      {/* Next Actions & WhatsApp Sync */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4">
        <WhatsAppButton
          phone={whatsappNumber}
          order={order}
          label="Track Order via WhatsApp"
          variant="primary"
          className="w-full sm:w-auto text-sm py-3.5 px-6 font-bold"
        />

        <button
          onClick={() => onNavigate('shop')}
          className="w-full sm:w-auto text-sm font-bold text-gray-700 hover:text-[#F5A623] px-6 py-3 rounded-xl border border-gray-200 hover:border-[#F5A623] transition-all flex items-center justify-center gap-1.5"
        >
          <span>Continue Shopping</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
