import { AbandonedLead, Order, Product } from '../types';

export type CrmDatePreset = 'today' | '7d' | '30d' | 'all' | 'custom';

export type CrmOrderStageTab =
  | 'all'
  | 'new_pending'
  | 'confirmed'
  | 'assigned_dispatch'
  | 'delivered'
  | 'paid'
  | 'returned_cancelled';

export interface CrmDateFilter {
  preset: CrmDatePreset;
  fromDate?: string; // YYYY-MM-DD
  toDate?: string; // YYYY-MM-DD
}

export interface CrmKpiMetrics {
  totalMatchingOrders: number;
  newOrders: number;
  pendingConfirmation: number;
  abandonedConsented: number;
  confirmed: number;
  dispatchedShipped: number;
  delivered: number;
  paidCount: number;
  actualRevenue: number;
  uncollectedCod: number;
  returnedCancelled: number;
  onlineSalesTotal: number;
  onlineOrdersCount: number;
  offlineSalesTotal: number;
  offlineOrdersCount: number;
  authoritativeAdSpend: number | null;
  authoritativeNetProfit: number | null;
  costBasisNote: string;
}

function toDayStartMs(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return NaN;
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

function toDayEndMs(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return NaN;
  return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
}

export function isTimestampInDateRange(
  isoOrMs: string | number | undefined,
  filter: CrmDateFilter,
  nowMs: number = Date.now()
): boolean {
  if (filter.preset === 'all') return true;
  if (!isoOrMs) return false;
  const ts = typeof isoOrMs === 'number' ? isoOrMs : new Date(isoOrMs).getTime();
  if (!Number.isFinite(ts)) return false;

  if (filter.preset === 'today') {
    const start = new Date(nowMs);
    start.setHours(0, 0, 0, 0);
    const end = new Date(nowMs);
    end.setHours(23, 59, 59, 999);
    return ts >= start.getTime() && ts <= end.getTime();
  }

  if (filter.preset === '7d') {
    return ts >= nowMs - 7 * 24 * 60 * 60 * 1000;
  }

  if (filter.preset === '30d') {
    return ts >= nowMs - 30 * 24 * 60 * 60 * 1000;
  }

  if (filter.preset === 'custom') {
    const startMs = filter.fromDate ? toDayStartMs(filter.fromDate) : -Infinity;
    const endMs = filter.toDate ? toDayEndMs(filter.toDate) : Infinity;
    if (Number.isFinite(startMs) && ts < startMs) return false;
    if (Number.isFinite(endMs) && ts > endMs) return false;
    return true;
  }

  return true;
}

export function isReturnedOrCancelledOrder(order: Order): boolean {
  return (
    order.status === 'cancelled' ||
    order.status === 'failed_delivery' ||
    order.fulfillmentStage === 'returned' ||
    order.fulfillmentStage === 'cancelled'
  );
}

export function matchesOrderStageTab(order: Order, tab: CrmOrderStageTab): boolean {
  if (tab === 'all') return true;
  const returnedOrCancelled = isReturnedOrCancelledOrder(order);
  if (tab === 'returned_cancelled') return returnedOrCancelled;
  if (returnedOrCancelled) return false;

  switch (tab) {
    case 'new_pending':
      return (
        order.status === 'pending' &&
        order.fulfillmentStage !== 'dispatched' &&
        order.fulfillmentStage !== 'in_transit' &&
        order.fulfillmentStage !== 'confirmed' &&
        order.fulfillmentStage !== 'delivered'
      );
    case 'confirmed':
      return order.status === 'confirmed' || order.fulfillmentStage === 'confirmed';
    case 'assigned_dispatch':
      return (
        order.status === 'processing' ||
        order.status === 'shipped' ||
        order.status === 'out_for_delivery' ||
        order.fulfillmentStage === 'dispatched' ||
        order.fulfillmentStage === 'in_transit' ||
        (Boolean(order.assignedAgentName) && order.status === 'pending')
      );
    case 'delivered':
      return order.status === 'delivered' || order.fulfillmentStage === 'delivered';
    case 'paid':
      return order.paymentStatus === 'paid';
    default:
      return true;
  }
}

export function getOrderStageCounts(orders: Order[]): Record<CrmOrderStageTab, number> {
  return {
    all: orders.length,
    new_pending: orders.filter((o) => matchesOrderStageTab(o, 'new_pending')).length,
    confirmed: orders.filter((o) => matchesOrderStageTab(o, 'confirmed')).length,
    assigned_dispatch: orders.filter((o) => matchesOrderStageTab(o, 'assigned_dispatch')).length,
    delivered: orders.filter((o) => matchesOrderStageTab(o, 'delivered')).length,
    paid: orders.filter((o) => matchesOrderStageTab(o, 'paid')).length,
    returned_cancelled: orders.filter((o) => matchesOrderStageTab(o, 'returned_cancelled')).length,
  };
}

export function computeCrmKpiMetrics(
  orders: Order[],
  leads: AbandonedLead[],
  products: Product[],
  dateFilter: CrmDateFilter,
  nowMs: number = Date.now()
): CrmKpiMetrics {
  const periodOrders = orders.filter((o) =>
    isTimestampInDateRange(o.createdAt, dateFilter, nowMs)
  );
  const periodLeads = leads.filter((l) =>
    isTimestampInDateRange(l.updatedAt || l.createdAt, dateFilter, nowMs)
  );

  const productById = new Map<string, Product>();
  products.forEach((p) => productById.set(p.id, p));

  let newOrders = 0;
  let pendingConfirmation = 0;
  let confirmed = 0;
  let dispatchedShipped = 0;
  let delivered = 0;
  let paidCount = 0;
  let actualRevenue = 0;
  let uncollectedCod = 0;
  let returnedCancelled = 0;
  let onlineSalesTotal = 0;
  let onlineOrdersCount = 0;
  let offlineSalesTotal = 0;
  let offlineOrdersCount = 0;

  let hasAnyAuthoritativeCost = false;
  let allPaidOrdersHaveCost = true;
  let totalPaidCogs = 0;
  let explicitAdSpendTotal = 0;
  let hasExplicitAdSpend = false;

  for (const ord of periodOrders) {
    if (isReturnedOrCancelledOrder(ord)) {
      returnedCancelled++;
      continue;
    }

    const totalAmt = Number(ord.totalAmount) || 0;
    if (ord.channel === 'offline') {
      offlineOrdersCount++;
      offlineSalesTotal += totalAmt;
    } else {
      onlineOrdersCount++;
      onlineSalesTotal += totalAmt;
    }

    if (matchesOrderStageTab(ord, 'new_pending')) {
      newOrders++;
    }
    if (
      ord.fulfillmentStage === 'awaiting_confirmation' ||
      (ord.status === 'pending' && !ord.assignedAgentName)
    ) {
      pendingConfirmation++;
    }
    if (ord.status === 'confirmed' || ord.fulfillmentStage === 'confirmed') {
      confirmed++;
    }
    if (
      ord.status === 'processing' ||
      ord.status === 'shipped' ||
      ord.status === 'out_for_delivery' ||
      ord.fulfillmentStage === 'dispatched' ||
      ord.fulfillmentStage === 'in_transit'
    ) {
      dispatchedShipped++;
    }
    if (ord.status === 'delivered' || ord.fulfillmentStage === 'delivered') {
      delivered++;
    }

    if (ord.paymentStatus === 'paid') {
      paidCount++;
      actualRevenue += totalAmt;

      if (typeof ord.costAmount === 'number' && ord.costAmount > 0) {
        hasAnyAuthoritativeCost = true;
        totalPaidCogs += ord.costAmount;
      } else {
        // Compute from catalog item costs if available for every item
        let orderCost = 0;
        let itemsHaveCost = ord.items.length > 0;
        for (const item of ord.items) {
          const prod = productById.get(item.productId);
          const unitCost = prod?.costPrice ?? prod?.importedCostPrice ?? prod?.localCostPrice;
          if (typeof unitCost === 'number' && unitCost > 0) {
            orderCost += unitCost * (item.quantity || 1);
          } else {
            itemsHaveCost = false;
          }
        }
        if (itemsHaveCost) {
          hasAnyAuthoritativeCost = true;
          totalPaidCogs += orderCost;
        } else {
          allPaidOrdersHaveCost = false;
        }
      }
    } else {
      const paidDeposit =
        ord.depositStatus === 'paid' && typeof ord.depositAmount === 'number' && ord.depositAmount > 0
          ? ord.depositAmount
          : 0;
      uncollectedCod += Math.max(0, totalAmt - paidDeposit);
    }

    if (typeof (ord as any).adSpendAmount === 'number' && (ord as any).adSpendAmount > 0) {
      hasExplicitAdSpend = true;
      explicitAdSpendTotal += Number((ord as any).adSpendAmount) || 0;
    }
  }

  // Only count explicitly consented abandoned leads that are still recoverable (not converted / opted out / expired)
  const abandonedConsented = periodLeads.filter(
    (l) =>
      l.consentGiven &&
      (l.status === 'pending_followup' || l.status === 'contacted')
  ).length;

  const authoritativeAdSpend = hasExplicitAdSpend ? explicitAdSpendTotal : null;
  const authoritativeNetProfit =
    paidCount > 0 && hasAnyAuthoritativeCost && allPaidOrdersHaveCost
      ? actualRevenue - totalPaidCogs - (authoritativeAdSpend ?? 0)
      : null;

  return {
    totalMatchingOrders: periodOrders.length,
    newOrders,
    pendingConfirmation,
    abandonedConsented,
    confirmed,
    dispatchedShipped,
    delivered,
    paidCount,
    actualRevenue,
    uncollectedCod,
    returnedCancelled,
    onlineSalesTotal,
    onlineOrdersCount,
    offlineSalesTotal,
    offlineOrdersCount,
    authoritativeAdSpend,
    authoritativeNetProfit,
    costBasisNote:
      authoritativeNetProfit !== null
        ? authoritativeAdSpend !== null
          ? 'Paid revenue minus recorded COGS and recorded ad spend'
          : 'Paid revenue minus recorded product COGS (ad spend not entered)'
        : 'Shown only when all paid orders have verified cost/spend records',
  };
}

export function getProductInventoryUnitSummary(product: Product): {
  kindLabel: 'Bundle Packs' | 'Single Units';
  unitDescription: string;
} {
  const isBundle =
    product.offerMode === 'bundle' ||
    product.productType === 'bundle' ||
    Boolean(product.bundleItems && product.bundleItems.length > 0);
  if (isBundle) {
    const itemsPerPack =
      product.bundleItems?.reduce((sum, item) => sum + (item.quantity || 1), 0) || 1;
    return {
      kindLabel: 'Bundle Packs',
      unitDescription:
        itemsPerPack > 1 ? `${itemsPerPack} items per bundle pack` : 'Multi-pack bundle stock',
    };
  }
  return {
    kindLabel: 'Single Units',
    unitDescription: 'Individual retail units',
  };
}
