import React, { useState, useMemo } from 'react';
import {
  Store,
  Globe,
  DollarSign,
  Receipt,
  CheckCircle2,
  AlertCircle,
  Plus,
  Search,
  Package,
  ShoppingBag,
} from 'lucide-react';
import { Product, Order, OrderItem } from '../../types';
import { formatNaira, createOrder, PRODUCT_IMAGE_FALLBACK } from '../../firebase/services';

interface OfflineSalesTabProps {
  products: Product[];
  orders: Order[];
  onRefreshData: () => Promise<void>;
  onOpenPosModal: (product?: Product | null) => void;
  cashierName?: string;
}

export const OfflineSalesTab: React.FC<OfflineSalesTabProps> = ({
  products,
  orders,
  onRefreshData,
  onOpenPosModal,
  cashierName = 'Shopkeeper',
}) => {
  // Quick single-product manual offline sale state
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [quantity, setQuantity] = useState<number>(1);
  const [unitPrice, setUnitPrice] = useState<number | ''>('');
  const [customerName, setCustomerName] = useState<string>('Walk-in Customer');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [salesChannel, setSalesChannel] = useState<'walk_in' | 'offline_pos' | 'direct_whatsapp' | 'exhibition'>('walk_in');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'pos_terminal' | 'bank_transfer' | 'split'>('cash');
  const [notes, setNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [productSearch, setProductSearch] = useState('');

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) || null,
    [products, selectedProductId]
  );

  // Sync default unit price when product changes
  const handleSelectProduct = (prodId: string) => {
    setSelectedProductId(prodId);
    const prod = products.find((p) => p.id === prodId);
    if (prod) {
      setUnitPrice(prod.offlinePrice || prod.promotionalPrice || prod.regularPrice);
      setQuantity(1);
    } else {
      setUnitPrice('');
    }
  };

  // Compute separated Online vs Offline sales
  const salesMetrics = useMemo(() => {
    const valid = orders.filter((o) => o.status !== 'cancelled' && o.status !== 'failed_delivery');
    const online = valid.filter((o) => o.channel !== 'offline');
    const offline = valid.filter((o) => o.channel === 'offline');

    const onlineRevenue = online.reduce((s, o) => s + (o.totalAmount || 0), 0);
    const onlinePaidRevenue = online
      .filter((o) => o.paymentStatus === 'paid')
      .reduce((s, o) => s + (o.totalAmount || 0), 0);
    const onlineUnits = online.reduce(
      (s, o) => s + o.items.reduce((q, i) => q + (i.quantity || 0), 0),
      0
    );

    const offlineOrderRevenue = offline.reduce((s, o) => s + (o.totalAmount || 0), 0);
    const offlineOrderUnits = offline.reduce(
      (s, o) => s + o.items.reduce((q, i) => q + (i.quantity || 0), 0),
      0
    );

    const onlineUnitsByProd = new Map<string, number>();
    const onlineRevByProd = new Map<string, number>();
    online.forEach((ord) => {
      ord.items.forEach((it) => {
        onlineUnitsByProd.set(it.productId, (onlineUnitsByProd.get(it.productId) || 0) + (it.quantity || 0));
        onlineRevByProd.set(
          it.productId,
          (onlineRevByProd.get(it.productId) || 0) + (it.price || 0) * (it.quantity || 0)
        );
      });
    });

    const offlineUnitsByProd = new Map<string, number>();
    const offlineRevByProd = new Map<string, number>();
    offline.forEach((ord) => {
      ord.items.forEach((it) => {
        offlineUnitsByProd.set(it.productId, (offlineUnitsByProd.get(it.productId) || 0) + (it.quantity || 0));
        offlineRevByProd.set(
          it.productId,
          (offlineRevByProd.get(it.productId) || 0) + (it.price || 0) * (it.quantity || 0)
        );
      });
    });

    // Include any manual offlineSoldCount entered directly on products that do not have a matching offline order
    let extraManualOfflineUnits = 0;
    let extraManualOfflineRevenue = 0;
    products.forEach((p) => {
      const orderUnits = offlineUnitsByProd.get(p.id) || 0;
      const storedManual = p.offlineSoldCount || 0;
      if (storedManual > orderUnits) {
        const diff = storedManual - orderUnits;
        extraManualOfflineUnits += diff;
        extraManualOfflineRevenue += diff * (p.offlinePrice || p.promotionalPrice || p.regularPrice || 0);
      }
    });

    const offlineRevenue = offlineOrderRevenue + extraManualOfflineRevenue;
    const offlineUnits = offlineOrderUnits + extraManualOfflineUnits;

    return {
      totalSales: onlineRevenue + offlineRevenue,
      totalCount: online.length + offline.length,
      totalUnits: onlineUnits + offlineUnits,
      onlineRevenue,
      onlinePaidRevenue,
      onlineCount: online.length,
      onlineUnits,
      offlineRevenue,
      offlineCount: offline.length,
      offlineUnits,
      offlineOrders: offline,
      onlineUnitsByProd,
      onlineRevByProd,
      offlineUnitsByProd,
      offlineRevByProd,
    };
  }, [orders, products]);

  const effectivePrice =
    unitPrice !== ''
      ? Number(unitPrice) || 0
      : selectedProduct
      ? selectedProduct.offlinePrice || selectedProduct.promotionalPrice || selectedProduct.regularPrice
      : 0;
  const lineTotal = Math.max(1, quantity) * effectivePrice;

  const handleRecordSingleOfflineSale = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!selectedProduct) {
      setFeedback({ type: 'error', message: 'Please choose a product sold offline.' });
      return;
    }
    const cleanQty = Math.max(1, Math.floor(Number(quantity) || 1));
    const cleanPrice = Math.max(0, Number(effectivePrice) || 0);
    const totalAmount = cleanQty * cleanPrice;
    const unitCost = selectedProduct.costPrice || 0;
    const totalCogs = unitCost * cleanQty;
    const unitAd = selectedProduct.adSpend || 0;
    const totalAds = unitAd * cleanQty;

    try {
      setIsSubmitting(true);
      const item: OrderItem = {
        productId: selectedProduct.id,
        productName: selectedProduct.name,
        productImage: selectedProduct.mainImage,
        price: cleanPrice,
        costPrice: unitCost,
        adSpend: unitAd,
        quantity: cleanQty,
        sku: selectedProduct.sku,
      };

      const saved = await createOrder({
        customerName: customerName.trim() || 'Walk-in Customer',
        phone: customerPhone.trim() || '+234-Walk-In',
        state: 'Lagos',
        city: salesChannel === 'walk_in' ? 'Store Counter' : salesChannel,
        deliveryAddress: 'Offline Counter / Direct Sale',
        items: [item],
        subtotal: totalAmount,
        deliveryFee: 0,
        totalAmount,
        costAmount: totalCogs,
        adSpendAmount: totalAds,
        netProfit: totalAmount - totalCogs - totalAds,
        paymentMethod,
        paymentStatus: 'paid',
        status: 'delivered',
        channel: 'offline',
        salesChannel,
        cashierName,
        notes: notes.trim() || `Manual Offline Sale (${salesChannel.replace('_', ' ')})`,
      });

      await onRefreshData();
      setFeedback({
        type: 'success',
        message: `Offline sale #${saved.orderNumber} recorded: ${cleanQty} × "${selectedProduct.name}" (${formatNaira(totalAmount)}). Stock & offline totals updated!`,
      });
      setQuantity(1);
      setNotes('');
      setCustomerPhone('');
    } catch (err: any) {
      console.error('Failed to record offline sale:', err);
      setFeedback({
        type: 'error',
        message: err?.message || 'Could not record offline sale. Please try again.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredProducts = useMemo(() => {
    if (!productSearch.trim()) return products;
    const q = productSearch.toLowerCase();
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.categoryName.toLowerCase().includes(q)
    );
  }, [products, productSearch]);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="font-black text-2xl text-[#333333]">Offline Sales &amp; Channel Breakdown</h3>
          <p className="text-xs text-gray-500 mt-1">
            Online orders are recorded automatically from your storefront. Record any in-store, walk-in, WhatsApp, or offline sales manually here.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onOpenPosModal(null)}
          className="bg-[#1F1F1F] hover:bg-black text-[#F5A623] font-black px-5 py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 shadow-xs transition-all cursor-pointer shrink-0"
        >
          <Receipt className="w-4 h-4" />
          <span>Multi-Item Counter POS</span>
        </button>
      </div>

      {/* Separated Total Sales Cards: Combined vs Online vs Offline */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
        <div className="bg-white p-5 rounded-3xl border border-gray-100 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
              Total Sales (Online + Offline)
            </span>
            <div className="text-2xl font-black text-[#333333] mt-1 tabular-nums">
              {formatNaira(salesMetrics.totalSales)}
            </div>
            <span className="text-xs text-gray-500 font-semibold block mt-0.5">
              {salesMetrics.totalCount} total sales • {salesMetrics.totalUnits} units sold
            </span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-[#F5A623] flex items-center justify-center shrink-0">
            <DollarSign className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-blue-100 shadow-xs flex items-center justify-between">
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                Online Sales
              </span>
              <span className="text-[9px] font-black bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded uppercase">
                Auto-Recorded
              </span>
            </div>
            <div className="text-2xl font-black text-gray-900 mt-1 tabular-nums">
              {formatNaira(salesMetrics.onlineRevenue)}
            </div>
            <span className="text-xs text-blue-700 font-semibold block mt-0.5">
              {salesMetrics.onlineCount} online orders • {salesMetrics.onlineUnits} units
            </span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Globe className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-emerald-100 shadow-xs flex items-center justify-between">
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                Offline Sales
              </span>
              <span className="text-[9px] font-black bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded uppercase">
                Manual Input
              </span>
            </div>
            <div className="text-2xl font-black text-emerald-700 mt-1 tabular-nums">
              {formatNaira(salesMetrics.offlineRevenue)}
            </div>
            <span className="text-xs text-emerald-700 font-semibold block mt-0.5">
              {salesMetrics.offlineCount} offline sales • {salesMetrics.offlineUnits} units
            </span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <Store className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Quick Manual Offline Sale Entry Card */}
      <div className="bg-white rounded-3xl border border-amber-200/80 p-6 shadow-xs space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-amber-50 text-[#F5A623] flex items-center justify-center">
              <Plus className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-extrabold text-base text-[#333333]">
                Record Offline Sale Manually
              </h4>
              <p className="text-xs text-gray-500">
                Select the product sold offline, enter quantity &amp; selling price, and save immediately.
              </p>
            </div>
          </div>
        </div>

        {feedback && (
          <div
            className={`p-3.5 rounded-2xl text-xs font-bold flex items-center gap-2 border ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        <form onSubmit={handleRecordSingleOfflineSale} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-4">
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Product Sold Offline *
            </label>
            <select
              required
              value={selectedProductId}
              onChange={(e) => handleSelectProduct(e.target.value)}
              className="w-full text-xs font-semibold bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
            >
              <option value="">-- Choose a product --</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.stockQuantity} in stock) — {formatNaira(p.offlinePrice || p.promotionalPrice || p.regularPrice)}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Quantity *
            </label>
            <input
              type="number"
              required
              min="1"
              step="1"
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
              className="w-full text-xs font-black bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-center focus:bg-white focus:outline-none focus:border-[#F5A623]"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Unit Price (NGN) *
            </label>
            <input
              type="number"
              required
              min="0"
              value={unitPrice}
              placeholder="0"
              onChange={(e) => setUnitPrice(e.target.value === '' ? '' : Number(e.target.value))}
              className="w-full text-xs font-bold bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Offline Channel
            </label>
            <select
              value={salesChannel}
              onChange={(e) => setSalesChannel(e.target.value as any)}
              className="w-full text-xs font-bold bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 focus:outline-none focus:border-[#F5A623]"
            >
              <option value="walk_in">Walk-in Store</option>
              <option value="offline_pos">POS Terminal</option>
              <option value="direct_whatsapp">Direct WhatsApp</option>
              <option value="exhibition">Market / Exhibition</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Payment
            </label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as any)}
              className="w-full text-xs font-bold bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 focus:outline-none focus:border-[#F5A623]"
            >
              <option value="cash">Cash</option>
              <option value="pos_terminal">POS / Card</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="split">Split</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Customer Name
            </label>
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Walk-in Customer"
              className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Customer Phone (Optional)
            </label>
            <input
              type="text"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="e.g. 080..."
              className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Note (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Paid via Moniepoint"
              className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
            />
          </div>

          <div className="md:col-span-3 flex items-center justify-between gap-3">
            <div className="text-right flex-1">
              <span className="text-[10px] font-bold text-gray-400 uppercase block">Total</span>
              <span className="text-sm font-black text-[#333333] tabular-nums">
                {formatNaira(lineTotal)}
              </span>
            </div>
            <button
              type="submit"
              disabled={isSubmitting || !selectedProductId}
              className="bg-[#F5A623] hover:bg-[#D98200] text-white font-black px-5 py-2.5 rounded-xl text-xs shadow-xs transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {isSubmitting ? 'Saving...' : 'Record Offline Sale'}
            </button>
          </div>
        </form>
      </div>

      {/* Product-by-Product Online (Auto) vs Offline (Manual) Sales Breakdown */}
      <div className="bg-white rounded-3xl border border-gray-100 overflow-hidden shadow-xs">
        <div className="p-4 sm:p-6 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="font-extrabold text-base text-[#333333]">
              Product Sales Split: Online (Automatic) vs Offline (Manual)
            </h4>
            <p className="text-xs text-gray-500">
              See units sold online automatically compared to units recorded offline per product.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <input
              type="text"
              placeholder="Search products..."
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl pl-8 pr-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
            />
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2.5" />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-gray-700">
            <thead className="bg-gray-50 text-[11px] text-gray-400 uppercase font-bold tracking-wider border-b border-gray-100">
              <tr>
                <th className="py-3.5 px-5">Product</th>
                <th className="py-3.5 px-3">In Stock</th>
                <th className="py-3.5 px-3">Online Sold (Auto)</th>
                <th className="py-3.5 px-3">Offline Sold (Manual)</th>
                <th className="py-3.5 px-3">Total Sold</th>
                <th className="py-3.5 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredProducts.map((prod) => {
                const onlineQty = salesMetrics.onlineUnitsByProd.get(prod.id) || 0;
                const onlineRev = salesMetrics.onlineRevByProd.get(prod.id) || 0;
                const offlineOrderQty = salesMetrics.offlineUnitsByProd.get(prod.id) || 0;
                const offlineQty = Math.max(offlineOrderQty, prod.offlineSoldCount || 0);
                const extraUnits = Math.max(0, offlineQty - offlineOrderQty);
                const offlineRev =
                  (salesMetrics.offlineRevByProd.get(prod.id) || 0) +
                  extraUnits * (prod.offlinePrice || prod.promotionalPrice || prod.regularPrice || 0);

                return (
                  <tr key={prod.id} className="hover:bg-gray-50/60 transition-colors">
                    <td className="py-3 px-5">
                      <div className="flex items-center gap-3">
                        <img
                          src={prod.mainImage || PRODUCT_IMAGE_FALLBACK}
                          alt={prod.name}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-xl object-cover border border-gray-100 shrink-0"
                        />
                        <div>
                          <p className="font-bold text-gray-900 line-clamp-1">{prod.name}</p>
                          <span className="text-[10px] font-mono text-gray-400">{prod.sku}</span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <span className="font-bold text-gray-800">{prod.stockQuantity}</span>
                    </td>
                    <td className="py-3 px-3">
                      <span className="inline-block bg-blue-50 text-blue-800 font-bold px-2 py-0.5 rounded-lg">
                        {onlineQty} units • {formatNaira(onlineRev)}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <span className="inline-block bg-emerald-50 text-emerald-800 font-bold px-2 py-0.5 rounded-lg">
                        {offlineQty} units • {formatNaira(offlineRev)}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-black text-gray-900">
                      {onlineQty + offlineQty} units ({formatNaira(onlineRev + offlineRev)})
                    </td>
                    <td className="py-3 px-5 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenPosModal(prod)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-[#B45309] border border-amber-200 rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                      >
                        <ShoppingBag className="w-3 h-3" />
                        <span>Record Offline</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recorded Offline Sales Log */}
      <div className="bg-white rounded-3xl border border-gray-100 overflow-hidden shadow-xs">
        <div className="p-4 sm:p-6 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h4 className="font-extrabold text-base text-[#333333]">
              Recorded Offline Sales Ledger ({salesMetrics.offlineOrders.length})
            </h4>
            <p className="text-xs text-gray-500">
              All manual counter, walk-in, POS, and direct offline sales recorded by admin and shopkeepers.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-gray-700">
            <thead className="bg-gray-50 text-[11px] text-gray-400 uppercase font-bold tracking-wider border-b border-gray-100">
              <tr>
                <th className="py-3.5 px-5">Receipt #</th>
                <th className="py-3.5 px-3">Products Sold</th>
                <th className="py-3.5 px-3">Customer</th>
                <th className="py-3.5 px-3">Channel &amp; Payment</th>
                <th className="py-3.5 px-3">Recorded By</th>
                <th className="py-3.5 px-5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {salesMetrics.offlineOrders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-gray-400">
                    No offline sales recorded yet. Use the form above to record your first offline sale.
                  </td>
                </tr>
              ) : (
                salesMetrics.offlineOrders.map((ord) => (
                  <tr key={ord.id} className="hover:bg-gray-50/60">
                    <td className="py-3.5 px-5">
                      <span className="font-black text-gray-900 block">{ord.orderNumber}</span>
                      <span className="text-[10px] text-gray-400">
                        {new Date(ord.createdAt).toLocaleString('en-GB')}
                      </span>
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="space-y-0.5">
                        {ord.items.map((it, idx) => (
                          <div key={idx} className="font-semibold text-gray-800">
                            {it.quantity} × {it.productName}
                          </div>
                        ))}
                      </div>
                    </td>
                    <td className="py-3.5 px-3">
                      <span className="font-bold text-gray-900 block">{ord.customerName}</span>
                      <span className="text-[10px] text-gray-400">{ord.phone}</span>
                    </td>
                    <td className="py-3.5 px-3">
                      <span className="bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded font-bold text-[10px] uppercase">
                        {(ord.salesChannel || 'offline').replace(/_/g, ' ')} • {ord.paymentMethod.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-gray-600 font-medium">
                      {ord.cashierName || 'Staff'}
                    </td>
                    <td className="py-3.5 px-5 text-right font-black text-gray-900">
                      {formatNaira(ord.totalAmount)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
