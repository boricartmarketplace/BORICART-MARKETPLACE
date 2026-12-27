import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  LogOut,
  Menu,
  Package,
  PhoneCall,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  AbandonedLead,
  AdminRole,
  CrmAuditEntry,
  FulfillmentStage,
  Order,
  OrderStatus,
  PaymentStatus,
  Product,
  RemittanceStatus,
} from '../../types';
import {
  CrmSummaryResponse,
  formatNaira,
} from '../../firebase/services';
import {
  CrmDateFilter,
  CrmDatePreset,
  CrmOrderStageTab,
  computeCrmKpiMetrics,
  getOrderStageCounts,
  getProductInventoryUnitSummary,
  isReturnedOrCancelledOrder,
  isTimestampInDateRange,
  matchesOrderStageTab,
} from '../../utils/crmMetrics';

export type CrmWorkspaceSection =
  | 'overview'
  | 'orders'
  | 'abandoned'
  | 'products'
  | 'banners'
  | 'inventory'
  | 'remittance'
  | 'reports'
  | 'settings';

export type CrmSettingsSubTab =
  | 'store_delivery'
  | 'sales_reviews'
  | 'cms_categories'
  | 'staff'
  | 'marketing';

interface SniperCrmWorkspaceProps {
  orders: Order[];
  products: Product[];
  leads: AbandonedLead[];
  summary: CrmSummaryResponse | null;
  auditEntries?: CrmAuditEntry[];
  adminRole: AdminRole;
  baseRole?: AdminRole;
  staffName: string;
  customDomain?: string;
  isLoading?: boolean;
  isPreviewMode?: boolean;
  activeSection?: CrmWorkspaceSection;
  onSectionChange?: (section: CrmWorkspaceSection) => void;
  activeSettingsSubTab?: CrmSettingsSubTab;
  onSettingsSubTabChange?: (sub: CrmSettingsSubTab) => void;
  productOfferFilter?: 'all' | 'single' | 'bundle';
  onProductOfferFilterChange?: (filter: 'all' | 'single' | 'bundle') => void;
  onSwitchRole?: (role: AdminRole) => void;
  onNavigateStorefront?: () => void;
  onCopyAdminLink?: () => void;
  onLogout?: () => void;
  onRefreshAll: () => Promise<void>;
  onOpenOfflinePos: (product?: Product | null) => void;
  onAddProduct: (mode: 'single' | 'bundle') => void;
  onOpenOrderModal: (order: Order) => void;
  onConfirmOrder: (order: Order) => Promise<void>;
  onAssignOrder: (order: Order, agentName: string, selfAssign?: boolean) => Promise<void>;
  onMarkShipped: (order: Order) => Promise<void>;
  onMarkDelivered: (order: Order) => Promise<void>;
  onRecordPaid: (order: Order) => Promise<void>;
  onUpdateOrderRemittance: (
    order: Order,
    patch: {
      fulfillmentStage?: FulfillmentStage;
      remittanceStatus?: RemittanceStatus;
      collectedAmount?: number;
      remittedAmount?: number;
    }
  ) => Promise<void>;
  onRecordPurchaseEvent: (order: Order) => Promise<void>;
  onUpdateLead: (
    lead: AbandonedLead,
    patch: { status?: string; notes?: string; markContacted?: boolean }
  ) => Promise<void>;
  onRunRetentionCleanup?: () => Promise<void>;
  onNavigateOrderStatusFallback?: (
    orderId: string,
    status: OrderStatus,
    paymentStatus?: PaymentStatus
  ) => Promise<void>;
  renderProductsSection?: (offerFilter: 'all' | 'single' | 'bundle') => React.ReactNode;
  renderBannersSection?: () => React.ReactNode;
  renderOfflineSalesSection?: () => React.ReactNode;
  renderReportsSection?: () => React.ReactNode;
  renderSettingsSection?: (subTab: CrmSettingsSubTab) => React.ReactNode;
  notice?: { type: 'success' | 'error'; message: string } | null;
  onDismissNotice?: () => void;
}

const ORDER_STAGE_TABS: Array<{ id: CrmOrderStageTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'new_pending', label: 'New / Pending' },
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'assigned_dispatch', label: 'Assigned / Dispatch' },
  { id: 'delivered', label: 'Delivered' },
  { id: 'paid', label: 'Paid' },
  { id: 'returned_cancelled', label: 'Returned / Cancelled' },
];

export const SniperCrmWorkspace: React.FC<SniperCrmWorkspaceProps> = ({
  orders,
  products,
  leads,
  summary,
  auditEntries = [],
  adminRole,
  baseRole,
  staffName,
  isLoading = false,
  isPreviewMode = false,
  activeSection: controlledSection,
  onSectionChange,
  activeSettingsSubTab: controlledSettingsSub,
  onSettingsSubTabChange,
  productOfferFilter: controlledOfferFilter,
  onProductOfferFilterChange,
  onSwitchRole,
  onNavigateStorefront,
  onCopyAdminLink,
  onLogout,
  onRefreshAll,
  onOpenOfflinePos,
  onAddProduct,
  onOpenOrderModal,
  onConfirmOrder,
  onAssignOrder,
  onMarkShipped,
  onMarkDelivered,
  onRecordPaid,
  onUpdateOrderRemittance,
  onRecordPurchaseEvent,
  onUpdateLead,
  onRunRetentionCleanup,
  renderProductsSection,
  renderBannersSection,
  renderOfflineSalesSection,
  renderReportsSection,
  renderSettingsSection,
  notice,
  onDismissNotice,
}) => {
  const [internalSection, setInternalSection] = useState<CrmWorkspaceSection>('overview');
  const [internalSettingsSub, setInternalSettingsSub] =
    useState<CrmSettingsSubTab>('store_delivery');
  const [internalOfferFilter, setInternalOfferFilter] = useState<'all' | 'single' | 'bundle'>(
    'all'
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const activeSection = controlledSection ?? internalSection;
  const setActiveSection = (s: CrmWorkspaceSection) => {
    setInternalSection(s);
    onSectionChange?.(s);
    setMobileNavOpen(false);
  };

  const activeSettingsSub = controlledSettingsSub ?? internalSettingsSub;
  const setActiveSettingsSub = (sub: CrmSettingsSubTab) => {
    setInternalSettingsSub(sub);
    onSettingsSubTabChange?.(sub);
  };

  const productOfferFilter = controlledOfferFilter ?? internalOfferFilter;
  const setProductOfferFilter = (f: 'all' | 'single' | 'bundle') => {
    setInternalOfferFilter(f);
    onProductOfferFilterChange?.(f);
  };

  // Date range & Orders filters
  const [dateFilter, setDateFilter] = useState<CrmDateFilter>({ preset: 'all' });
  const [orderStageTab, setOrderStageTab] = useState<CrmOrderStageTab>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [stateFilter, setStateFilter] = useState<string>('all');
  const [productFilter, setProductFilter] = useState<string>('all');

  // Inline action drafts
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [busyLeadId, setBusyLeadId] = useState<string | null>(null);
  const [assigningOrderId, setAssigningOrderId] = useState<string | null>(null);
  const [agentNameDrafts, setAgentNameDrafts] = useState<Record<string, string>>({});
  const [verifyingPaidOrderId, setVerifyingPaidOrderId] = useState<string | null>(null);
  const [collectedDrafts, setCollectedDrafts] = useState<Record<string, string>>({});
  const [remittedDrafts, setRemittedDrafts] = useState<Record<string, string>>({});

  // Leads filters & notes
  const [leadStatusFilter, setLeadStatusFilter] = useState<string>('pending_followup');
  const [leadSourceFilter, setLeadSourceFilter] = useState<string>('all');
  const [leadNoteDrafts, setLeadNoteDrafts] = useState<Record<string, string>>({});

  const allowedSections = useMemo<CrmWorkspaceSection[]>(() => {
    if (adminRole === 'store_keeper') {
      return ['overview', 'products', 'inventory', 'reports'];
    }
    if (adminRole === 'order_dispatcher') {
      return ['overview', 'orders', 'abandoned', 'remittance'];
    }
    return [
      'overview',
      'orders',
      'abandoned',
      'products',
      'banners',
      'inventory',
      'remittance',
      'reports',
      'settings',
    ];
  }, [adminRole]);

  const effectiveSection = allowedSections.includes(activeSection) ? activeSection : 'overview';

  const metrics = useMemo(
    () => computeCrmKpiMetrics(orders, leads, products, dateFilter),
    [orders, leads, products, dateFilter]
  );

  // Date-filtered orders for Status Tabs & Orders list
  const dateFilteredOrders = useMemo(
    () => orders.filter((o) => isTimestampInDateRange(o.createdAt, dateFilter)),
    [orders, dateFilter]
  );

  const stageCounts = useMemo(
    () => getOrderStageCounts(dateFilteredOrders),
    [dateFilteredOrders]
  );

  const availableOrderStates = useMemo(() => {
    const s = new Set<string>();
    orders.forEach((o) => {
      if (o.state) s.add(o.state);
    });
    return Array.from(s).sort();
  }, [orders]);

  const availableOrderProducts = useMemo(() => {
    const map = new Map<string, string>();
    orders.forEach((o) => {
      o.items.forEach((it) => {
        if (it.productId && it.productName) {
          map.set(it.productId, it.productName);
        }
      });
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [orders]);

  const filteredOrders = useMemo(() => {
    return dateFilteredOrders.filter((ord) => {
      if (!matchesOrderStageTab(ord, orderStageTab)) return false;

      const src =
        ord.sourceDomain || (ord.channel === 'offline' ? 'offline_pos' : 'boricart.com.ng');
      if (sourceFilter !== 'all' && src !== sourceFilter) return false;
      if (stateFilter !== 'all' && ord.state !== stateFilter) return false;
      if (
        productFilter !== 'all' &&
        !ord.items.some((it) => it.productId === productFilter)
      ) {
        return false;
      }

      if (orderSearch.trim()) {
        const q = orderSearch.toLowerCase().trim();
        return (
          ord.orderNumber.toLowerCase().includes(q) ||
          ord.customerName.toLowerCase().includes(q) ||
          (ord.phone || '').toLowerCase().includes(q) ||
          (ord.city || '').toLowerCase().includes(q) ||
          (ord.assignedAgentName || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [
    dateFilteredOrders,
    orderStageTab,
    sourceFilter,
    stateFilter,
    productFilter,
    orderSearch,
  ]);

  const filteredLeads = useMemo(() => {
    return leads.filter((lead) => {
      if (!isTimestampInDateRange(lead.updatedAt || lead.createdAt, dateFilter)) return false;
      if (leadStatusFilter !== 'all' && lead.status !== leadStatusFilter) return false;
      if (leadSourceFilter !== 'all' && lead.sourceDomain !== leadSourceFilter) return false;
      return true;
    });
  }, [leads, dateFilter, leadStatusFilter, leadSourceFilter]);

  const computedAgentRemittances = useMemo(() => {
    if (summary?.agentRemittances && !isPreviewMode) {
      return summary.agentRemittances;
    }
    const grouped = new Map<
      string,
      {
        agentUid: string;
        agentName: string;
        ordersCount: number;
        collectedAmount: number;
        remittedAmount: number;
        balanceDue: number;
      }
    >();
    orders.forEach((o) => {
      if (!o.assignedAgentName && !o.assignedAgentUid) return;
      const uid = o.assignedAgentUid || o.assignedAgentName || 'unassigned';
      const existing = grouped.get(uid) || {
        agentUid: uid,
        agentName: o.assignedAgentName || 'Assigned Rider',
        ordersCount: 0,
        collectedAmount: 0,
        remittedAmount: 0,
        balanceDue: 0,
      };
      const collected = Number(o.collectedAmount) || 0;
      const remitted = Number(o.remittedAmount) || 0;
      existing.ordersCount += 1;
      existing.collectedAmount += collected;
      existing.remittedAmount += remitted;
      existing.balanceDue += Math.max(0, collected - remitted);
      grouped.set(uid, existing);
    });
    return Array.from(grouped.values());
  }, [summary, isPreviewMode, orders]);

  const inventorySummary = useMemo(() => {
    let singleCount = 0;
    let singleUnits = 0;
    let bundleCount = 0;
    let bundlePacks = 0;
    let lowStockCount = 0;
    products.forEach((p) => {
      const unitInfo = getProductInventoryUnitSummary(p);
      const qty = Math.max(0, Number(p.stockQuantity) || 0);
      if (unitInfo.kindLabel === 'Bundle Packs') {
        bundleCount++;
        bundlePacks += qty;
      } else {
        singleCount++;
        singleUnits += qty;
      }
      if (qty <= 5) lowStockCount++;
    });
    return { singleCount, singleUnits, bundleCount, bundlePacks, lowStockCount };
  }, [products]);

  const allNavItems: Array<{
    id: CrmWorkspaceSection;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Overview', icon: <Activity className="w-4 h-4" /> },
    {
      id: 'orders',
      label: 'Orders',
      icon: <ShoppingBag className="w-4 h-4" />,
      badge: metrics.newOrders > 0 ? metrics.newOrders : undefined,
    },
    {
      id: 'abandoned',
      label: 'Abandoned Carts',
      icon: <Clock className="w-4 h-4" />,
      badge: metrics.abandonedConsented > 0 ? metrics.abandonedConsented : undefined,
    },
    { id: 'products', label: 'Products', icon: <Package className="w-4 h-4" /> },
    { id: 'banners', label: 'Homepage Banners', icon: <ImageIcon className="w-4 h-4" /> },
    { id: 'inventory', label: 'Inventory', icon: <Layers className="w-4 h-4" /> },
    { id: 'remittance', label: 'Delivery Agents', icon: <Truck className="w-4 h-4" /> },
    { id: 'reports', label: 'Reports', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
  ];
  const navItems = allNavItems.filter((item) => allowedSections.includes(item.id));

  const runOrderAction = async (orderId: string, fn: () => Promise<void>) => {
    setBusyOrderId(orderId);
    try {
      await fn();
    } finally {
      setBusyOrderId(null);
    }
  };

  const renderDateFilterBar = () => (
    <div className="bg-white border border-neutral-200/90 rounded-2xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600">
          <Calendar className="w-3.5 h-3.5 text-[#D98200]" />
          <span>Period</span>
        </span>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-neutral-100 rounded-full">
          {(
            [
              { id: 'today', label: 'Today' },
              { id: '7d', label: '7 Days' },
              { id: '30d', label: '30 Days' },
              { id: 'all', label: 'All Time' },
              { id: 'custom', label: 'Custom' },
            ] as Array<{ id: CrmDatePreset; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setDateFilter((prev) => ({ ...prev, preset: opt.id }))}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                dateFilter.preset === opt.id
                  ? 'bg-[#111111] text-[#F5A623] shadow-2xs'
                  : 'text-neutral-600 hover:text-[#111111]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {dateFilter.preset === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="date"
            value={dateFilter.fromDate || ''}
            onChange={(e) => setDateFilter((prev) => ({ ...prev, fromDate: e.target.value }))}
            className="border border-neutral-300 rounded-lg px-2.5 py-1 text-xs bg-white"
            aria-label="Start date"
          />
          <span className="text-neutral-400">to</span>
          <input
            type="date"
            value={dateFilter.toDate || ''}
            onChange={(e) => setDateFilter((prev) => ({ ...prev, toDate: e.target.value }))}
            className="border border-neutral-300 rounded-lg px-2.5 py-1 text-xs bg-white"
            aria-label="End date"
          />
        </div>
      )}
    </div>
  );

  const renderStatusLabel = (ord: Order) => {
    if (isReturnedOrCancelledOrder(ord)) {
      return (
        <span className="text-[11px] font-bold text-red-700">
          {ord.fulfillmentStage === 'returned' ? 'Returned' : 'Cancelled'}
        </span>
      );
    }
    const label = (ord.fulfillmentStage || ord.status).replace(/_/g, ' ');
    const tone =
      ord.status === 'delivered'
        ? 'text-emerald-700'
        : ord.status === 'shipped' || ord.status === 'out_for_delivery'
        ? 'text-blue-700'
        : ord.status === 'confirmed'
        ? 'text-[#B45309]'
        : 'text-neutral-700';
    return <span className={`text-[11px] font-bold capitalize ${tone}`}>{label}</span>;
  };

  return (
    <div className="min-h-screen bg-[#F6F6F4] text-[#111111] flex flex-col">
      {/* Top Bar */}
      <header className="bg-[#111111] text-white border-b border-neutral-800 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              className="lg:hidden w-9 h-9 rounded-full flex items-center justify-center text-neutral-300 hover:bg-neutral-800 cursor-pointer"
              aria-label="Toggle CRM navigation"
            >
              {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#F5A623] text-[#111111] font-display font-bold text-sm flex items-center justify-center shrink-0">
                B
              </div>
              <div className="min-w-0">
                <p className="font-display text-sm sm:text-base font-bold tracking-tight truncate">
                  Boricart CRM {isPreviewMode ? '· Dev Preview' : ''}
                </p>
                <p className="text-[11px] text-neutral-400 truncate">
                  {staffName} ·{' '}
                  {adminRole === 'overall_admin'
                    ? 'Overall Admin'
                    : adminRole === 'store_keeper'
                    ? 'Shopkeeper'
                    : 'Order Dispatcher'}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {baseRole === 'overall_admin' && onSwitchRole && !isPreviewMode && (
              <select
                value={adminRole}
                onChange={(e) => onSwitchRole(e.target.value as AdminRole)}
                className="hidden md:block bg-neutral-900 border border-neutral-700 text-white text-xs font-medium rounded-full px-3 py-1.5 focus:outline-none cursor-pointer"
                aria-label="Switch active role view"
              >
                <option value="overall_admin">Overall Admin</option>
                <option value="store_keeper">Shopkeeper</option>
                <option value="order_dispatcher">Order Dispatcher</option>
              </select>
            )}

            {allowedSections.includes('inventory') && (
              <button
                type="button"
                onClick={() => onOpenOfflinePos(null)}
                className="h-9 bg-[#F5A623] hover:bg-[#D98200] text-[#111111] font-semibold text-xs px-4 rounded-full inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Receipt className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Record Offline Sale</span>
                <span className="sm:hidden">POS</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void onRefreshAll()}
              disabled={isLoading}
              className="h-9 bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-medium px-3 rounded-full inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              title="Refresh CRM data"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline">Refresh</span>
            </button>

            {onCopyAdminLink && !isPreviewMode && (
              <button
                type="button"
                onClick={onCopyAdminLink}
                className="hidden xl:inline-flex items-center gap-1 h-9 bg-neutral-800 hover:bg-neutral-700 text-[#F5A623] text-xs font-medium px-3.5 rounded-full cursor-pointer whitespace-nowrap"
              >
                <span>Copy Admin Link</span>
              </button>
            )}

            {onNavigateStorefront && (
              <button
                type="button"
                onClick={onNavigateStorefront}
                className="hidden sm:inline-flex items-center gap-1.5 h-9 text-xs text-neutral-300 hover:text-white px-3 rounded-full hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
              >
                <span>Storefront</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}

            {onLogout && !isPreviewMode && (
              <button
                type="button"
                onClick={onLogout}
                className="h-9 text-xs text-red-400 hover:text-red-300 px-3 rounded-full hover:bg-neutral-800 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Quick Nav Rail */}
        <div className="lg:hidden border-t border-neutral-800 px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveSection(item.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer ${
                effectiveSection === item.id
                  ? 'bg-[#F5A623] text-[#111111]'
                  : 'bg-neutral-900 text-neutral-300'
              }`}
            >
              <span>{item.label}</span>
              {typeof item.badge === 'number' && (
                <span className="text-[10px] font-bold tabular-nums">({item.badge})</span>
              )}
            </button>
          ))}
        </div>
      </header>

      {/* Main Body */}
      <div className="max-w-[1440px] w-full mx-auto flex-1 flex">
        {/* Desktop Sidebar */}
        <aside
          className={`${
            mobileNavOpen ? 'fixed inset-y-0 left-0 z-40 w-64 bg-[#111111] text-white p-4 pt-6 shadow-2xl' : 'hidden'
          } lg:block lg:static lg:w-64 lg:bg-white lg:text-[#111111] lg:border-r lg:border-neutral-200/80 shrink-0`}
        >
          {mobileNavOpen && (
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-neutral-800 lg:hidden">
              <span className="font-display text-sm font-bold text-white">Workspace</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 text-neutral-400 hover:text-white rounded-full"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          )}

          <nav className="p-2 lg:p-4 space-y-1.5 lg:sticky lg:top-16">
            {navItems.map((item) => {
              const isActive = effectiveSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#111111] text-[#F5A623]'
                      : 'lg:text-neutral-700 text-neutral-200 lg:hover:bg-neutral-100 hover:bg-neutral-800'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.badge === 'number' && (
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
                        isActive ? 'bg-[#F5A623] text-[#111111]' : 'bg-neutral-200/80 text-[#111111]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Workspace Content */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 space-y-6">
          {notice && (
            <div
              className={`p-3.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
                notice.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              <div className="flex items-center gap-2">
                {notice.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                )}
                <span>{notice.message}</span>
              </div>
              {onDismissNotice && (
                <button
                  type="button"
                  onClick={onDismissNotice}
                  className="text-neutral-500 hover:text-neutral-800 px-1.5 cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
          )}

          {/* =================================================================
              SECTION 1: OVERVIEW
             ================================================================= */}
          {effectiveSection === 'overview' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111111]">
                    CRM Operations Overview
                  </h1>
                  <p className="text-xs sm:text-sm text-neutral-600 mt-1">
                    Daily fulfillment status, paid revenue vs uncollected COD, and consented follow-ups.
                  </p>
                </div>
                {allowedSections.includes('orders') && (
                  <button
                    type="button"
                    onClick={() => setActiveSection('orders')}
                    className="h-10 px-5 rounded-full bg-[#111111] hover:bg-neutral-800 text-[#F5A623] text-xs font-semibold cursor-pointer self-start sm:self-auto whitespace-nowrap"
                  >
                    Open Orders Queue ({metrics.newOrders} new)
                  </button>
                )}
              </div>

              {renderDateFilterBar()}

              {/* Operational KPI Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5 sm:gap-4">
                <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 sm:p-5 space-y-1.5">
                  <p className="text-[11px] font-medium text-neutral-500">New Orders</p>
                  <p className="font-display text-2xl sm:text-[26px] font-bold text-[#111111] tabular-nums">
                    {metrics.newOrders}
                  </p>
                  <p className="text-[11px] text-neutral-500">Awaiting first touch</p>
                </div>

                <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 sm:p-5 space-y-1.5">
                  <p className="text-[11px] font-medium text-neutral-500">Pending Confirmation</p>
                  <p className="font-display text-2xl sm:text-[26px] font-bold text-[#B45309] tabular-nums">
                    {metrics.pendingConfirmation}
                  </p>
                  <p className="text-[11px] text-neutral-500">Call / deposit check</p>
                </div>

                <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 sm:p-5 space-y-1.5">
                  <p className="text-[11px] font-medium text-neutral-500">Abandoned (Consented)</p>
                  <p className="font-display text-2xl sm:text-[26px] font-bold text-[#111111] tabular-nums">
                    {metrics.abandonedConsented}
                  </p>
                  <p className="text-[11px] text-neutral-500">Manual follow-up only</p>
                </div>

                <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 sm:p-5 space-y-1.5">
                  <p className="text-[11px] font-medium text-neutral-500">Confirmed</p>
                  <p className="font-display text-2xl sm:text-[26px] font-bold text-[#111111] tabular-nums">
                    {metrics.confirmed}
                  </p>
                  <p className="text-[11px] text-neutral-500">Ready for dispatch</p>
                </div>

                <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 sm:p-5 space-y-1.5">
                  <p className="text-[11px] font-medium text-neutral-500">Dispatch / Shipped</p>
                  <p className="font-display text-2xl sm:text-[26px] font-bold text-blue-700 tabular-nums">
                    {metrics.dispatchedShipped}
                  </p>
                  <p className="text-[11px] text-neutral-500">With delivery riders</p>
                </div>

                <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 sm:p-5 space-y-1.5">
                  <p className="text-[11px] font-medium text-neutral-500">Delivered</p>
                  <p className="font-display text-2xl sm:text-[26px] font-bold text-emerald-700 tabular-nums">
                    {metrics.delivered}
                  </p>
                  <p className="text-[11px] text-neutral-500">Handed to buyer</p>
                </div>

                <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 sm:p-5 space-y-1.5">
                  <p className="text-[11px] font-medium text-neutral-500">Paid Orders</p>
                  <p className="font-display text-2xl sm:text-[26px] font-bold text-emerald-700 tabular-nums">
                    {metrics.paidCount}
                  </p>
                  <p className="text-[11px] text-neutral-500">Verified payment</p>
                </div>

                <div className="bg-[#111111] text-white border border-neutral-800 rounded-2xl p-4 sm:p-5 space-y-1.5">
                  <p className="text-[11px] font-medium text-neutral-400">Actual Revenue</p>
                  <p className="font-display text-xl sm:text-2xl font-bold text-[#F5A623] tabular-nums">
                    {formatNaira(metrics.actualRevenue)}
                  </p>
                  <p className="text-[11px] text-neutral-400">Paid orders only</p>
                </div>

                <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 sm:p-5 space-y-1.5">
                  <p className="text-[11px] font-medium text-neutral-500">Uncollected COD</p>
                  <p className="font-display text-xl sm:text-2xl font-bold text-[#B45309] tabular-nums">
                    {formatNaira(metrics.uncollectedCod)}
                  </p>
                  <p className="text-[11px] text-neutral-500">Awaiting collection/remit</p>
                </div>

                <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 sm:p-5 space-y-1.5">
                  <p className="text-[11px] font-medium text-neutral-500">Return / Cancelled</p>
                  <p className="font-display text-2xl sm:text-[26px] font-bold text-red-700 tabular-nums">
                    {metrics.returnedCancelled}
                  </p>
                  <p className="text-[11px] text-neutral-500">Failed or returned</p>
                </div>
              </div>

              {/* Online vs Offline + Authoritative Cost/Profit (Never Shown to Dispatchers or Invented) */}
              {adminRole !== 'order_dispatcher' && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="bg-white border border-neutral-200/90 rounded-2xl p-5 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-neutral-500">Online Store &amp; Bundles</p>
                      <p className="font-display text-xl sm:text-2xl font-bold text-[#111111] tabular-nums mt-1">
                        {formatNaira(metrics.onlineSalesTotal)}
                      </p>
                      <p className="text-[11px] text-neutral-500 tabular-nums mt-0.5">
                        {metrics.onlineOrdersCount} order(s) recorded
                      </p>
                    </div>
                    <ShoppingBag className="w-5 h-5 text-neutral-400 shrink-0" />
                  </div>

                  <div className="bg-white border border-neutral-200/90 rounded-2xl p-5 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-neutral-500">Offline POS Sales</p>
                      <p className="font-display text-xl sm:text-2xl font-bold text-emerald-700 tabular-nums mt-1">
                        {formatNaira(metrics.offlineSalesTotal)}
                      </p>
                      <p className="text-[11px] text-neutral-500 tabular-nums mt-0.5">
                        {metrics.offlineOrdersCount} manual POS sale(s)
                      </p>
                    </div>
                    <Store className="w-5 h-5 text-emerald-600/70 shrink-0" />
                  </div>

                  <div className="bg-white border border-neutral-200/90 rounded-2xl p-5 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-neutral-500">
                        Ad Spend &amp; Net Profit
                      </p>
                      {metrics.authoritativeNetProfit !== null ? (
                        <p className="font-display text-xl sm:text-2xl font-bold text-[#111111] tabular-nums mt-1">
                          {formatNaira(metrics.authoritativeNetProfit)}
                        </p>
                      ) : (
                        <p className="text-sm font-semibold text-neutral-600 mt-1.5">
                          Not recorded yet
                        </p>
                      )}
                      <p className="text-[11px] text-neutral-500 mt-0.5">{metrics.costBasisNote}</p>
                    </div>
                    <Wallet className="w-5 h-5 text-[#D98200] shrink-0" />
                  </div>
                </div>
              )}

              {/* Quick Operational Queues */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Actionable New / Pending Orders */}
                <div className="bg-white border border-neutral-200/90 rounded-2xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                    <h2 className="font-display text-base font-bold text-[#111111]">
                      Recent Orders Needing Action
                    </h2>
                    {allowedSections.includes('orders') && (
                      <button
                        type="button"
                        onClick={() => {
                          setOrderStageTab('new_pending');
                          setActiveSection('orders');
                        }}
                        className="text-xs font-semibold text-[#B45309] hover:underline cursor-pointer"
                      >
                        Manage Orders →
                      </button>
                    )}
                  </div>

                  {dateFilteredOrders.length === 0 ? (
                    <p className="text-xs text-neutral-500 py-6 text-center">
                      No orders in the selected period.
                    </p>
                  ) : (
                    <div className="divide-y divide-neutral-100">
                      {dateFilteredOrders.slice(0, 5).map((ord) => (
                        <div
                          key={ord.id}
                          className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <button
                                type="button"
                                onClick={() => onOpenOrderModal(ord)}
                                className="font-bold text-xs text-[#111111] hover:text-[#D98200] cursor-pointer"
                              >
                                {ord.orderNumber}
                              </button>
                              {renderStatusLabel(ord)}
                              {(ord.paymentTerm === 'deposit_required' || ord.depositRequired) && (
                                <span className="text-[10px] font-bold text-[#B45309] bg-amber-50 px-1.5 py-0.5 rounded">
                                  Deposit check
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-neutral-600 truncate mt-0.5">
                              {ord.customerName} · {ord.city}, {ord.state}
                            </p>
                          </div>
                            <div className="flex items-center gap-2.5 shrink-0">
                              <span className="text-xs font-extrabold text-[#111111] tabular-nums">
                                {formatNaira(ord.totalAmount)}
                              </span>
                              {ord.status === 'pending' && allowedSections.includes('orders') && (
                                <button
                                  type="button"
                                  disabled={busyOrderId === ord.id}
                                  onClick={() => runOrderAction(ord.id, () => onConfirmOrder(ord))}
                                  className="px-3 py-1.5 rounded-full bg-[#111111] hover:bg-neutral-800 text-[#F5A623] text-[11px] font-bold cursor-pointer disabled:opacity-50 transition-colors"
                                >
                                  Confirm
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Consented Abandoned Leads Summary */}
                  <div className="bg-white border border-neutral-200/90 rounded-2xl p-6 space-y-4">
                    <div className="flex items-center justify-between border-b border-neutral-100 pb-3.5">
                      <h2 className="font-display text-sm font-extrabold text-[#111111]">
                        Consented Abandoned Carts
                      </h2>
                      {allowedSections.includes('abandoned') && (
                        <button
                          type="button"
                          onClick={() => setActiveSection('abandoned')}
                          className="text-xs font-bold text-[#B45309] hover:text-[#111111] cursor-pointer transition-colors"
                        >
                          Open Recovery Queue →
                        </button>
                      )}
                    </div>

                    {leads.filter(
                      (l) => l.status === 'pending_followup' || l.status === 'contacted'
                    ).length === 0 ? (
                      <p className="text-xs text-neutral-500 py-8 text-center">
                        No pending consented abandoned checkouts right now.
                      </p>
                    ) : (
                      <div className="divide-y divide-neutral-100">
                        {leads
                          .filter((l) => l.status === 'pending_followup' || l.status === 'contacted')
                          .slice(0, 4)
                          .map((lead) => (
                            <div
                              key={lead.id}
                              className="py-3.5 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-[#111111] truncate">
                                  {lead.customerName || 'Shopper'}
                                </p>
                                <p className="text-[11px] text-neutral-500 truncate mt-0.5">
                                  {lead.productName || 'Checkout'} · {lead.state || 'Nigeria'}
                                </p>
                              </div>
                              <span className="text-xs font-bold text-neutral-700 tabular-nums shrink-0">
                                {lead.estimatedValue ? formatNaira(lead.estimatedValue) : '—'}
                              </span>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

          {/* =================================================================
              SECTION 2: ORDERS (STATUS TABS + SEARCH/FILTERS + EXPLICIT WORKFLOW ACTIONS)
             ================================================================= */}
          {effectiveSection === 'orders' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#111111]">
                    Orders Queue
                  </h1>
                  <p className="text-xs text-neutral-500 mt-1">
                    Manual staff confirmations and verified collections. Zero automatic customer messages are sent.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenOfflinePos(null)}
                  className="px-4 py-2 rounded-full bg-[#F5A623] hover:bg-[#D98200] text-[#111111] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Record Offline POS Sale</span>
                </button>
              </div>

              {renderDateFilterBar()}

              {/* Status Tabs */}
              <div className="flex items-center gap-2 overflow-x-auto border-b border-neutral-200 pb-0.5">
                {ORDER_STAGE_TABS.map((tab) => {
                  const isActive = orderStageTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setOrderStageTab(tab.id)}
                      className={`px-3.5 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                        isActive
                          ? 'border-[#111111] text-[#111111]'
                          : 'border-transparent text-neutral-500 hover:text-[#111111]'
                      }`}
                    >
                      {tab.label}{' '}
                      <span className="text-[11px] font-semibold text-neutral-400 tabular-nums">
                        ({stageCounts[tab.id]})
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Search & Multi-Filter Row */}
              <div className="bg-white border border-neutral-200/90 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="relative lg:col-span-2">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3.5 top-2.5" />
                  <input
                    type="text"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="Search order #, name, phone, city, agent..."
                    className="w-full text-xs bg-[#FAF9F6] border border-neutral-200 rounded-xl pl-9 pr-3 py-2 focus:bg-white focus:outline-none focus:border-[#111111]"
                  />
                </div>

                <select
                  value={sourceFilter}
                  onChange={(e) => setSourceFilter(e.target.value)}
                  className="text-xs bg-[#FAF9F6] border border-neutral-200 rounded-xl px-3 py-2 font-medium focus:outline-none focus:border-[#111111]"
                >
                  <option value="all">All Sources</option>
                  <option value="boricart.com.ng">boricart.com.ng</option>
                  <option value="shopatboricart.com.ng">shopatboricart.com.ng</option>
                  <option value="offline_pos">Offline POS</option>
                </select>

                <select
                  value={productFilter}
                  onChange={(e) => setProductFilter(e.target.value)}
                  className="text-xs bg-[#FAF9F6] border border-neutral-200 rounded-xl px-3 py-2 font-medium focus:outline-none focus:border-[#111111]"
                >
                  <option value="all">All Products</option>
                  {availableOrderProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>

                <select
                  value={stateFilter}
                  onChange={(e) => setStateFilter(e.target.value)}
                  className="text-xs bg-[#FAF9F6] border border-neutral-200 rounded-xl px-3 py-2 font-medium focus:outline-none focus:border-[#111111]"
                >
                  <option value="all">All States</option>
                  {availableOrderStates.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              {/* Orders List / Table */}
              <div className="bg-white border border-neutral-200/90 rounded-2xl overflow-hidden">
                {filteredOrders.length === 0 ? (
                  <div className="py-14 text-center text-xs text-neutral-500">
                    No orders match your current filters.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#FAF9F6] border-b border-neutral-200 text-[11px] font-bold text-neutral-500 uppercase tracking-wider">
                          <th className="py-3.5 px-4">Order</th>
                          <th className="py-3.5 px-4">Customer &amp; Location</th>
                          <th className="py-3.5 px-4">Items &amp; Total</th>
                          <th className="py-3.5 px-4">Fulfillment &amp; Payment</th>
                          <th className="py-3.5 px-4">Manual Workflow Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {filteredOrders.map((ord) => {
                          const isBusy = busyOrderId === ord.id;
                          const returnedOrCancelled = isReturnedOrCancelledOrder(ord);
                          const isAssigning = assigningOrderId === ord.id;
                          const isVerifyingPaid = verifyingPaidOrderId === ord.id;

                          return (
                            <tr key={ord.id} className="align-top hover:bg-neutral-50/70">
                              <td className="py-3.5 px-4 space-y-1 min-w-[140px]">
                                <button
                                  type="button"
                                  onClick={() => onOpenOrderModal(ord)}
                                  className="font-black text-[#111111] hover:text-[#D98200] cursor-pointer text-left"
                                >
                                  {ord.orderNumber}
                                </button>
                                <p className="text-[11px] text-neutral-500">
                                  {new Date(ord.createdAt).toLocaleDateString('en-GB')}
                                </p>
                                <p className="text-[10px] font-semibold text-neutral-500">
                                  {ord.sourceDomain || (ord.channel === 'offline' ? 'offline_pos' : 'boricart.com.ng')}
                                </p>
                              </td>

                              <td className="py-3.5 px-4 space-y-1 min-w-[180px]">
                                <p className="font-bold text-[#111111]">{ord.customerName}</p>
                                <p className="text-[11px] font-mono text-neutral-600">{ord.phone}</p>
                                <p className="text-[11px] text-neutral-600">
                                  {ord.city}, {ord.state}
                                </p>
                                {(ord.paymentTerm === 'deposit_required' || ord.depositRequired) && (
                                  <p className="text-[10px] font-bold text-[#B45309]">
                                    Deposit required ({ord.depositStatus?.replace(/_/g, ' ') || 'confirm manually'})
                                  </p>
                                )}
                              </td>

                              <td className="py-3.5 px-4 space-y-1 min-w-[170px]">
                                <p className="font-black text-[#111111] tabular-nums">
                                  {formatNaira(ord.totalAmount)}
                                </p>
                                <p className="text-[11px] text-neutral-600 line-clamp-2">
                                  {ord.items
                                    .map((it) => `${it.quantity}× ${it.productName}`)
                                    .join(', ')}
                                </p>
                                {ord.deliveryFee === 0 ? (
                                  <span className="text-[10px] font-semibold text-emerald-700">
                                    Free delivery
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-neutral-500 tabular-nums">
                                    Delivery: {formatNaira(ord.deliveryFee)}
                                  </span>
                                )}
                              </td>

                              <td className="py-3.5 px-4 space-y-1 min-w-[160px]">
                                <div>{renderStatusLabel(ord)}</div>
                                <p className="text-[11px] font-semibold">
                                  Payment:{' '}
                                  <span
                                    className={
                                      ord.paymentStatus === 'paid'
                                        ? 'text-emerald-700'
                                        : 'text-[#B45309]'
                                    }
                                  >
                                    {ord.paymentStatus === 'paid' ? 'Paid' : 'Unpaid COD'}
                                  </span>
                                </p>
                                <p className="text-[11px] text-neutral-600 flex items-center gap-1">
                                  <UserCheck className="w-3 h-3 text-neutral-400 shrink-0" />
                                  <span className="truncate">
                                    {ord.assignedAgentName || 'Unassigned'}
                                  </span>
                                </p>
                              </td>

                              <td className="py-3.5 px-4 min-w-[270px] space-y-2">
                                {!returnedOrCancelled && (
                                  <div className="flex flex-wrap gap-1.5">
                                    {ord.status === 'pending' && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          runOrderAction(ord.id, () => onConfirmOrder(ord))
                                        }
                                        className="px-3 py-1 rounded-full bg-[#111111] hover:bg-neutral-800 text-[#F5A623] text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                      >
                                        Confirm
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        setAssigningOrderId(isAssigning ? null : ord.id)
                                      }
                                      className="px-3 py-1 rounded-full bg-neutral-100 hover:bg-neutral-200 text-[#111111] text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                    >
                                      Assign
                                    </button>

                                    {(ord.status === 'pending' || ord.status === 'confirmed') && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          runOrderAction(ord.id, () => onMarkShipped(ord))
                                        }
                                        className="px-3 py-1 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                      >
                                        Mark Shipped
                                      </button>
                                    )}

                                    {ord.status !== 'delivered' && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          runOrderAction(ord.id, () => onMarkDelivered(ord))
                                        }
                                        className="px-3 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                      >
                                        Mark Delivered
                                      </button>
                                    )}

                                    {ord.paymentStatus !== 'paid' && !isVerifyingPaid && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => setVerifyingPaidOrderId(ord.id)}
                                        className="px-3 py-1 rounded-full bg-[#F5A623] hover:bg-[#D98200] text-[#111111] text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                      >
                                        Record Paid
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() => onOpenOrderModal(ord)}
                                      className="px-3 py-1 rounded-full border border-neutral-300 hover:border-[#111111] text-neutral-700 text-[11px] font-bold cursor-pointer"
                                    >
                                      Details
                                    </button>
                                  </div>
                                )}

                                {returnedOrCancelled && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenOrderModal(ord)}
                                    className="px-3 py-1 rounded-full border border-neutral-300 text-neutral-700 text-[11px] font-bold cursor-pointer"
                                  >
                                    Details
                                  </button>
                                )}

                                {isAssigning && (
                                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                    <input
                                      type="text"
                                      placeholder="Rider or agent name"
                                      value={agentNameDrafts[ord.id] ?? ord.assignedAgentName ?? ''}
                                      onChange={(e) =>
                                        setAgentNameDrafts((prev) => ({
                                          ...prev,
                                          [ord.id]: e.target.value,
                                        }))
                                      }
                                      className="text-[11px] bg-white border border-neutral-300 rounded-lg px-2 py-1 flex-1 min-w-[120px]"
                                    />
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        runOrderAction(ord.id, async () => {
                                          await onAssignOrder(
                                            ord,
                                            (
                                              agentNameDrafts[ord.id] ??
                                              ord.assignedAgentName ??
                                              ''
                                            ).trim(),
                                            false
                                          );
                                          setAssigningOrderId(null);
                                        })
                                      }
                                      className="px-2.5 py-1 rounded-lg bg-[#111111] text-white text-[11px] font-bold cursor-pointer"
                                    >
                                      Save
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        runOrderAction(ord.id, async () => {
                                          await onAssignOrder(ord, staffName, true);
                                          setAssigningOrderId(null);
                                        })
                                      }
                                      className="text-[11px] font-bold text-[#B45309] hover:underline cursor-pointer"
                                    >
                                      Assign to me
                                    </button>
                                  </div>
                                )}

                                {isVerifyingPaid && (
                                  <div className="p-2 bg-amber-50 border border-amber-200 rounded-lg flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[11px] font-semibold text-[#111111]">
                                      Confirm verified payment of {formatNaira(ord.totalAmount)}?
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          runOrderAction(ord.id, async () => {
                                            await onRecordPaid(ord);
                                            setVerifyingPaidOrderId(null);
                                          })
                                        }
                                        className="px-2.5 py-1 rounded bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                                      >
                                        Confirm Paid
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setVerifyingPaidOrderId(null)}
                                        className="px-2 py-1 rounded bg-white border border-neutral-300 text-[11px] font-semibold cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 3: ABANDONED CARTS (CONSENTED ONLY, MANUAL FOLLOW-UP)
             ================================================================= */}
          {effectiveSection === 'abandoned' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#111111]">
                    Abandoned Carts (Consented Only)
                  </h1>
                  <p className="text-xs text-neutral-500 mt-1">
                    Only explicitly consented records are saved here. Completed orders auto-suppress follow-ups; no auto messages are ever sent.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {adminRole === 'overall_admin' && onRunRetentionCleanup && (
                    <button
                      type="button"
                      onClick={() => void onRunRetentionCleanup()}
                      className="px-4 py-2 rounded-full bg-amber-50 hover:bg-amber-100 border border-amber-200 text-xs font-bold text-amber-900 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Run Retention Cleanup</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="bg-white border border-neutral-200/90 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={leadStatusFilter}
                      onChange={(e) => setLeadStatusFilter(e.target.value)}
                      className="text-xs bg-[#FAF9F6] border border-neutral-200 rounded-xl px-3 py-2 font-medium"
                    >
                      <option value="pending_followup">Pending Follow-Up</option>
                      <option value="contacted">Contacted</option>
                      <option value="suppressed_converted">Suppressed (Ordered)</option>
                      <option value="opted_out">Opted Out</option>
                      <option value="expired">Expired</option>
                      <option value="all">All Statuses</option>
                    </select>

                    <select
                      value={leadSourceFilter}
                      onChange={(e) => setLeadSourceFilter(e.target.value)}
                      className="text-xs bg-[#FAF9F6] border border-neutral-200 rounded-xl px-3 py-2 font-medium"
                    >
                      <option value="all">All Domains</option>
                      <option value="boricart.com.ng">boricart.com.ng</option>
                      <option value="shopatboricart.com.ng">shopatboricart.com.ng</option>
                    </select>
                  </div>

                  <span className="text-xs text-neutral-500 font-semibold tabular-nums">
                    {filteredLeads.length} record(s)
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#FAF9F6] border-b border-neutral-200 text-[11px] uppercase tracking-wider text-neutral-500">
                        <th className="py-3 px-3.5">Customer / Contact</th>
                        <th className="py-3 px-3.5">Form &amp; Product</th>
                        <th className="py-3 px-3.5">Consent &amp; Expiry</th>
                        <th className="py-3 px-3.5">Status</th>
                        <th className="py-3 px-3.5">Manual Follow-Up</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {filteredLeads.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 px-3 text-center text-neutral-400">
                            No consented abandoned checkout records match this view.
                          </td>
                        </tr>
                      ) : (
                        filteredLeads.map((lead) => {
                          const isBusy = busyLeadId === lead.id;
                          const canFollowUp =
                            lead.status === 'pending_followup' || lead.status === 'contacted';

                          return (
                            <tr key={lead.id} className="align-top">
                              <td className="py-3 px-3 space-y-0.5">
                                <p className="font-bold text-[#111111]">
                                  {lead.customerName || 'Shopper'}
                                </p>
                                <p className="text-[11px] font-mono text-neutral-600 flex items-center gap-1">
                                  <PhoneCall className="w-3 h-3 text-neutral-400" />
                                  <span>{lead.phone || 'Purged / opted out'}</span>
                                </p>
                                <p className="text-[11px] text-neutral-500">{lead.state || '—'}</p>
                              </td>

                              <td className="py-3 px-3 space-y-0.5">
                                <p className="font-semibold text-[#111111]">
                                  {lead.productName || 'Cart checkout'}
                                </p>
                                <p className="text-[11px] text-neutral-500">
                                  {lead.sourceDomain} · {lead.formType}
                                  {lead.estimatedValue
                                    ? ` · ${formatNaira(lead.estimatedValue)}`
                                    : ''}
                                </p>
                              </td>

                              <td className="py-3 px-3 space-y-0.5 text-[11px] text-neutral-600">
                                <p>Consent v{lead.consentVersion}</p>
                                <p>
                                  Expires {new Date(lead.expiresAt).toLocaleDateString('en-GB')}
                                </p>
                              </td>

                              <td className="py-3 px-3">
                                <span className="text-[11px] font-bold text-neutral-700 capitalize">
                                  {lead.status.replace(/_/g, ' ')}
                                </span>
                              </td>

                              <td className="py-3 px-3 space-y-1.5 min-w-[220px]">
                                {canFollowUp ? (
                                  <>
                                    <input
                                      type="text"
                                      placeholder="Manual call / WhatsApp note..."
                                      value={leadNoteDrafts[lead.id] ?? lead.notes ?? ''}
                                      onChange={(e) =>
                                        setLeadNoteDrafts((prev) => ({
                                          ...prev,
                                          [lead.id]: e.target.value,
                                        }))
                                      }
                                      className="w-full text-[11px] bg-neutral-50 border border-neutral-200 rounded-lg px-2 py-1"
                                    />
                                    <div className="flex flex-wrap gap-1.5">
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={async () => {
                                          setBusyLeadId(lead.id);
                                          try {
                                            await onUpdateLead(lead, {
                                              markContacted: true,
                                              notes:
                                                leadNoteDrafts[lead.id] ?? lead.notes ?? '',
                                            });
                                          } finally {
                                            setBusyLeadId(null);
                                          }
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-[#111111] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                      >
                                        Mark Contacted
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={async () => {
                                          setBusyLeadId(lead.id);
                                          try {
                                            await onUpdateLead(lead, { status: 'opted_out' });
                                          } finally {
                                            setBusyLeadId(null);
                                          }
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                      >
                                        Opt Out
                                      </button>
                                    </div>
                                  </>
                                ) : (
                                  <span className="text-[11px] text-neutral-400">
                                    Closed ({lead.status.replace(/_/g, ' ')})
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 4: PRODUCTS (SINGLES VS BUNDLES FILTER TABS)
             ================================================================= */}
          {effectiveSection === 'products' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#111111]">
                    Products Catalog
                  </h1>
                  <p className="text-xs text-neutral-500 mt-1">
                    Separate Single Offers and Bundle Offers management.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onAddProduct('single')}
                    className="px-4 py-2 rounded-full bg-[#F5A623] hover:bg-[#D98200] text-[#111111] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Single Product</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddProduct('bundle')}
                    className="px-4 py-2 rounded-full bg-[#111111] hover:bg-neutral-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#F5A623]" />
                    <span>Add Bundle Offer</span>
                  </button>
                </div>
              </div>

              {/* Singles vs Bundles Filter Tabs */}
              <div className="flex items-center gap-2 border-b border-neutral-200 text-xs font-bold">
                {(
                  [
                    { id: 'all', label: `All Products (${products.length})` },
                    {
                      id: 'single',
                      label: `Single Offers (${
                        products.filter(
                          (p) =>
                            p.offerMode !== 'bundle' &&
                            p.productType !== 'bundle' &&
                            !(p.bundleItems && p.bundleItems.length > 0)
                        ).length
                      })`,
                    },
                    {
                      id: 'bundle',
                      label: `Bundle Offers (${
                        products.filter(
                          (p) =>
                            p.offerMode === 'bundle' ||
                            p.productType === 'bundle' ||
                            Boolean(p.bundleItems && p.bundleItems.length > 0)
                        ).length
                      })`,
                    },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setProductOfferFilter(t.id)}
                    className={`px-3 py-2.5 border-b-2 cursor-pointer transition-colors ${
                      productOfferFilter === t.id
                        ? 'border-[#F5A623] text-[#111111]'
                        : 'border-transparent text-neutral-500 hover:text-[#111111]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {renderProductsSection ? (
                renderProductsSection(productOfferFilter)
              ) : (
                <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-neutral-50 border-b border-neutral-200 text-[11px] uppercase text-neutral-500">
                        <th className="py-3 px-4">Product</th>
                        <th className="py-3 px-4">Offer Type</th>
                        <th className="py-3 px-4">Selling Price</th>
                        <th className="py-3 px-4">Stock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {products
                        .filter((p) => {
                          const isBundle =
                            p.offerMode === 'bundle' ||
                            p.productType === 'bundle' ||
                            Boolean(p.bundleItems && p.bundleItems.length > 0);
                          if (productOfferFilter === 'single') return !isBundle;
                          if (productOfferFilter === 'bundle') return isBundle;
                          return true;
                        })
                        .map((p) => {
                          const unitInfo = getProductInventoryUnitSummary(p);
                          return (
                            <tr key={p.id}>
                              <td className="py-3 px-4 font-bold text-[#111111]">{p.name}</td>
                              <td className="py-3 px-4 text-neutral-600">{unitInfo.kindLabel}</td>
                              <td className="py-3 px-4 font-bold tabular-nums">
                                {formatNaira(p.promotionalPrice || p.regularPrice)}
                              </td>
                              <td className="py-3 px-4 tabular-nums">{p.stockQuantity}</td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* =================================================================
              SECTION 5: INVENTORY (PACK VS SINGLE UNITS + OFFLINE POS DESK)
             ================================================================= */}
          {effectiveSection === 'inventory' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#111111]">
                    Inventory &amp; Offline Sales
                  </h1>
                  <p className="text-xs text-neutral-500 mt-1">
                    Pack inventory and individual retail units tracked distinctly alongside walk-in POS records.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenOfflinePos(null)}
                  className="px-4 py-2 rounded-full bg-[#111111] hover:bg-neutral-800 text-[#F5A623] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto transition-colors"
                >
                  <Receipt className="w-4 h-4" />
                  <span>Record Offline POS Sale</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-neutral-200/90 rounded-2xl p-5 space-y-1.5">
                  <p className="text-xs font-semibold text-neutral-500">Single Retail Units</p>
                  <p className="font-display text-2xl font-bold text-[#111111] tabular-nums">
                    {inventorySummary.singleUnits}
                  </p>
                  <p className="text-[11px] text-neutral-500 tabular-nums">
                    Across {inventorySummary.singleCount} single SKU(s)
                  </p>
                </div>

                <div className="bg-white border border-neutral-200/90 rounded-2xl p-5 space-y-1.5">
                  <p className="text-xs font-semibold text-neutral-500">Bundle Packs</p>
                  <p className="font-display text-2xl font-bold text-[#111111] tabular-nums">
                    {inventorySummary.bundlePacks}
                  </p>
                  <p className="text-[11px] text-neutral-500 tabular-nums">
                    Across {inventorySummary.bundleCount} bundle pack SKU(s)
                  </p>
                </div>

                <div className="bg-white border border-neutral-200/90 rounded-2xl p-5 space-y-1.5">
                  <p className="text-xs font-semibold text-neutral-500">Low Stock Alerts (&le; 5)</p>
                  <p className="font-display text-2xl font-bold text-red-700 tabular-nums">
                    {inventorySummary.lowStockCount}
                  </p>
                  <p className="text-[11px] text-neutral-500">Needs restock review</p>
                </div>
              </div>

              {/* Inventory Breakdown Table */}
              <div className="bg-white border border-neutral-200/90 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#FAF9F6] border-b border-neutral-200 text-[11px] uppercase tracking-wider text-neutral-500">
                        <th className="py-3.5 px-4">Product / SKU</th>
                        <th className="py-3.5 px-4">Unit Type</th>
                        <th className="py-3.5 px-4">Available Stock</th>
                        <th className="py-3.5 px-4">Offline Sold</th>
                        <th className="py-3.5 px-4 text-right">POS Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {products.map((prod) => {
                        const unitInfo = getProductInventoryUnitSummary(prod);
                        return (
                          <tr key={prod.id} className="hover:bg-neutral-50/70">
                            <td className="py-3 px-4">
                              <p className="font-bold text-[#111111]">{prod.name}</p>
                              <p className="text-[11px] font-mono text-neutral-500">{prod.sku}</p>
                            </td>
                            <td className="py-3 px-4">
                              <p className="font-bold text-[#111111]">{unitInfo.kindLabel}</p>
                              <p className="text-[11px] text-neutral-500">
                                {unitInfo.unitDescription}
                              </p>
                            </td>
                            <td className="py-3 px-4 font-bold tabular-nums">
                              <span
                                className={
                                  prod.stockQuantity <= 0
                                    ? 'text-red-700'
                                    : prod.stockQuantity <= 5
                                    ? 'text-[#B45309]'
                                    : 'text-emerald-700'
                                }
                              >
                                {prod.stockQuantity} {unitInfo.kindLabel === 'Bundle Packs' ? 'packs' : 'units'}
                              </span>
                            </td>
                            <td className="py-3 px-4 tabular-nums">
                              {prod.offlineSoldCount ?? 0}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                disabled={prod.stockQuantity <= 0}
                                onClick={() => onOpenOfflinePos(prod)}
                                className="px-2.5 py-1 rounded-lg bg-[#111111] hover:bg-neutral-800 text-[#F5A623] text-[11px] font-bold disabled:opacity-40 cursor-pointer"
                              >
                                Sell Offline
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {renderOfflineSalesSection && renderOfflineSalesSection()}
            </div>
          )}

          {/* =================================================================
              SECTION 6: DELIVERY AGENTS & REMITTANCE
             ================================================================= */}
          {effectiveSection === 'remittance' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#111111]">
                  Delivery Agents &amp; Remittance
                </h1>
                <p className="text-xs text-neutral-500 mt-1">
                  Reconcile COD cash/transfer collected by riders and track verified payouts.
                </p>
              </div>

              {/* Agent Balances Summary */}
              <div className="bg-white border border-neutral-200/90 rounded-2xl p-6 space-y-4">
                <h2 className="font-display text-sm font-extrabold text-[#111111]">Agent Balances</h2>
                {computedAgentRemittances.length === 0 ? (
                  <p className="text-xs text-neutral-500 py-4">
                    No orders have been assigned to delivery agents yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#FAF9F6] border-b border-neutral-200 text-[11px] uppercase tracking-wider text-neutral-500">
                          <th className="py-3 px-3.5">Agent</th>
                          <th className="py-3 px-3.5">Orders</th>
                          <th className="py-3 px-3.5">Collected</th>
                          <th className="py-3 px-3.5">Remitted</th>
                          <th className="py-3 px-3.5">Balance Due</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {computedAgentRemittances.map((row) => (
                          <tr key={row.agentUid}>
                            <td className="py-3 px-3.5 font-bold text-[#111111]">
                              {row.agentName}
                            </td>
                            <td className="py-3 px-3.5 tabular-nums">{row.ordersCount}</td>
                            <td className="py-3 px-3.5 tabular-nums">
                              {formatNaira(row.collectedAmount)}
                            </td>
                            <td className="py-3 px-3.5 text-emerald-700 font-semibold tabular-nums">
                              {formatNaira(row.remittedAmount)}
                            </td>
                            <td className="py-3 px-3.5 font-extrabold text-[#B45309] tabular-nums">
                              {formatNaira(row.balanceDue)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Per-Order Remittance & Conversion Outbox Table */}
              <div className="bg-white border border-neutral-200/90 rounded-2xl p-6 space-y-4">
                <h2 className="font-display text-sm font-extrabold text-[#111111]">
                  COD Collection &amp; Purchase Conversion Verification
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#FAF9F6] border-b border-neutral-200 text-[11px] uppercase tracking-wider text-neutral-500">
                        <th className="py-3 px-3.5">Order &amp; Agent</th>
                        <th className="py-3 px-3.5">Total Due</th>
                        <th className="py-3 px-3.5">Collected (₦)</th>
                        <th className="py-3 px-3.5">Remitted (₦)</th>
                        <th className="py-3 px-3.5">Balance &amp; Save</th>
                        <th className="py-3 px-3.5">Conversion</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {orders
                        .filter((o) => o.channel !== 'offline' && !isReturnedOrCancelledOrder(o))
                        .slice(0, 25)
                        .map((ord) => {
                          const colVal =
                            collectedDrafts[ord.id] ?? String(ord.collectedAmount ?? 0);
                          const remVal =
                            remittedDrafts[ord.id] ?? String(ord.remittedAmount ?? 0);
                          const bal = Math.max(
                            0,
                            (Number(ord.collectedAmount) || 0) - (Number(ord.remittedAmount) || 0)
                          );
                          const isBusy = busyOrderId === ord.id;
                          return (
                            <tr key={ord.id} className="align-middle">
                              <td className="py-2.5 px-3">
                                <p className="font-bold text-[#111111]">{ord.orderNumber}</p>
                                <p className="text-[11px] text-neutral-500">
                                  {ord.assignedAgentName || 'Unassigned'}
                                </p>
                              </td>
                              <td className="py-2.5 px-3 font-bold tabular-nums">
                                {formatNaira(ord.totalAmount)}
                              </td>
                              <td className="py-2.5 px-3">
                                <input
                                  type="number"
                                  min={0}
                                  value={colVal}
                                  onChange={(e) =>
                                    setCollectedDrafts((prev) => ({
                                      ...prev,
                                      [ord.id]: e.target.value,
                                    }))
                                  }
                                  className="w-24 text-xs border border-neutral-300 rounded px-2 py-1 tabular-nums"
                                />
                              </td>
                              <td className="py-2.5 px-3">
                                <input
                                  type="number"
                                  min={0}
                                  value={remVal}
                                  onChange={(e) =>
                                    setRemittedDrafts((prev) => ({
                                      ...prev,
                                      [ord.id]: e.target.value,
                                    }))
                                  }
                                  className="w-24 text-xs border border-neutral-300 rounded px-2 py-1 tabular-nums"
                                />
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-2">
                                  <span className="text-[11px] font-bold text-[#B45309] tabular-nums">
                                    {formatNaira(bal)}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      runOrderAction(ord.id, () =>
                                        onUpdateOrderRemittance(ord, {
                                          collectedAmount: Math.max(0, Number(colVal) || 0),
                                          remittedAmount: Math.max(0, Number(remVal) || 0),
                                        })
                                      )
                                    }
                                    className="px-2 py-1 rounded bg-[#111111] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                  >
                                    Save
                                  </button>
                                </div>
                              </td>
                              <td className="py-2.5 px-3">
                                {ord.trackingPurchaseFiredAt ? (
                                  <span className="text-[11px] font-bold text-emerald-700">
                                    Purchase recorded
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isBusy || ord.paymentStatus !== 'paid'}
                                    onClick={() =>
                                      runOrderAction(ord.id, () => onRecordPurchaseEvent(ord))
                                    }
                                    className="px-2 py-1 rounded bg-[#F5A623] hover:bg-[#D98200] disabled:bg-neutral-200 disabled:text-neutral-400 text-[#111111] text-[11px] font-bold cursor-pointer"
                                  >
                                    Record Purchase
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 7: REPORTS
             ================================================================= */}
          {effectiveSection === 'reports' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#111111]">
                  Sales &amp; Financial Reports
                </h1>
                <p className="text-xs text-neutral-500 mt-1">
                  Separated online vs offline revenue tracking with paid-only financial totals.
                </p>
              </div>

              {renderReportsSection ? (
                renderReportsSection()
              ) : (
                <div className="space-y-4">
                  {renderDateFilterBar()}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-white border border-neutral-200/90 rounded-2xl p-6 space-y-1.5">
                      <p className="text-xs font-semibold text-neutral-500">Paid Revenue</p>
                      <p className="font-display text-2xl font-bold text-emerald-700 tabular-nums">
                        {formatNaira(metrics.actualRevenue)}
                      </p>
                    </div>
                    <div className="bg-white border border-neutral-200/90 rounded-2xl p-6 space-y-1.5">
                      <p className="text-xs font-semibold text-neutral-500">Uncollected COD</p>
                      <p className="font-display text-2xl font-bold text-[#B45309] tabular-nums">
                        {formatNaira(metrics.uncollectedCod)}
                      </p>
                    </div>
                    <div className="bg-white border border-neutral-200/90 rounded-2xl p-6 space-y-1.5">
                      <p className="text-xs font-semibold text-neutral-500">Offline POS Sales</p>
                      <p className="font-display text-2xl font-bold text-[#111111] tabular-nums">
                        {formatNaira(metrics.offlineSalesTotal)}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {adminRole === 'overall_admin' && auditEntries.length > 0 && (
                <div className="bg-white border border-neutral-200/90 rounded-2xl p-6 space-y-4">
                  <h2 className="font-display text-sm font-extrabold text-[#111111]">
                    Recent CRM Audit Trail
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#FAF9F6] border-b border-neutral-200 text-[11px] uppercase tracking-wider text-neutral-500">
                          <th className="py-2.5 px-3.5">Time</th>
                          <th className="py-2.5 px-3.5">Action</th>
                          <th className="py-2.5 px-3.5">Actor</th>
                          <th className="py-2.5 px-3.5">Target</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {auditEntries.slice(0, 15).map((entry, idx) => (
                          <tr key={`${entry.at}-${idx}`}>
                            <td className="py-2.5 px-3.5 text-neutral-500 whitespace-nowrap">
                              {new Date(entry.at).toLocaleString('en-GB')}
                            </td>
                            <td className="py-2.5 px-3.5 font-semibold text-[#111111]">
                              {entry.action}
                            </td>
                            <td className="py-2.5 px-3.5 text-neutral-600">
                              {entry.actorEmail || entry.actorRole || 'system'}
                            </td>
                            <td className="py-2.5 px-3.5 text-neutral-600">{entry.targetId || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* =================================================================
              SECTION 7B: HOMEPAGE BANNERS (OVERALL_ADMIN ONLY)
             ================================================================= */}
          {effectiveSection === 'banners' && adminRole === 'overall_admin' && (
            <div className="space-y-6">
              {renderBannersSection ? renderBannersSection() : null}
            </div>
          )}

          {/* =================================================================
              SECTION 8: SETTINGS (CLEANLY NESTED SUB-TABS)
             ================================================================= */}
          {effectiveSection === 'settings' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#111111]">
                  Store, Content &amp; Marketing Settings
                </h1>
                <p className="text-xs text-neutral-500 mt-1">
                  Delivery rules, product sales pages, CMS content, staff roles, and pixel/traffic configuration.
                </p>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto border-b border-neutral-200 text-xs font-bold">
                {(
                  [
                    { id: 'store_delivery', label: 'Store & Delivery' },
                    { id: 'sales_reviews', label: 'Sales Pages & Reviews' },
                    { id: 'cms_categories', label: 'Categories & Pages CMS' },
                    { id: 'staff', label: 'Staff & Privileges' },
                    { id: 'marketing', label: 'Pixels, Traffic & Ad Links' },
                  ] as Array<{ id: CrmSettingsSubTab; label: string }>
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setActiveSettingsSub(sub.id)}
                    className={`px-3.5 py-2.5 border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                      activeSettingsSub === sub.id
                        ? 'border-[#111111] text-[#111111]'
                        : 'border-transparent text-neutral-500 hover:text-[#111111]'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              {renderSettingsSection ? (
                renderSettingsSection(activeSettingsSub)
              ) : (
                <div className="bg-white border border-neutral-200/90 rounded-2xl p-6 text-xs text-neutral-600 space-y-2">
                  <p className="font-bold text-[#111111]">Delivery &amp; Store Rules (Read-Only Preview)</p>
                  <p>
                    Single Offers grant free delivery at {formatNaira(25000)} or above; orders below incur a flat {formatNaira(5000)} nationwide delivery fee across all 36 states &amp; FCT Abuja.
                  </p>
                  <p>
                    Approved Bundle Offers include free nationwide delivery with Full Pay on Delivery restricted to Lagos, FCT - Abuja &amp; Port Harcourt on the QuickWipe pilot.
                  </p>
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
