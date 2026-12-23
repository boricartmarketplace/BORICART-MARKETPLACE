import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock,
  Globe,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  Wallet,
} from 'lucide-react';
import {
  AbandonedLead,
  AdminRole,
  FulfillmentStage,
  Order,
  RemittanceStatus,
} from '../../types';
import {
  CrmSummaryResponse,
  claimPurchaseTrackingOutbox,
  confirmPurchaseTrackingOutbox,
  failPurchaseTrackingOutbox,
  formatNaira,
  getCrmSummary,
  listAbandonedLeads,
  runMaintenanceCleanup,
  updateAbandonedLead,
  updateOrderCrm,
} from '../../firebase/services';
import {
  isOrderEligibleForPurchaseEvent,
  isPixelDispatchSuppressed,
  trackPurchase,
} from '../../services/pixelService';

interface CrmDashboardTabProps {
  orders: Order[];
  adminRole: AdminRole;
  currentUid?: string;
  currentDisplayName?: string;
  onRefreshOrders: () => Promise<void>;
}

const FULFILLMENT_STAGES: Array<{ value: FulfillmentStage; label: string }> = [
  { value: 'new', label: 'New' },
  { value: 'awaiting_confirmation', label: 'Awaiting Confirmation' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'dispatched', label: 'Dispatched' },
  { value: 'in_transit', label: 'In Transit' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'returned', label: 'Returned' },
  { value: 'cancelled', label: 'Cancelled' },
];

const REMITTANCE_STATUSES: Array<{ value: RemittanceStatus; label: string }> = [
  { value: 'pending_collection', label: 'Pending Collection' },
  { value: 'collected_by_agent', label: 'Collected by Agent' },
  { value: 'remitted', label: 'Remitted' },
  { value: 'disputed', label: 'Disputed' },
  { value: 'not_applicable', label: 'N/A' },
];

export const CrmDashboardTab: React.FC<CrmDashboardTabProps> = ({
  orders,
  adminRole,
  currentUid,
  currentDisplayName,
  onRefreshOrders,
}) => {
  const [summary, setSummary] = useState<CrmSummaryResponse | null>(null);
  const [leads, setLeads] = useState<AbandonedLead[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Order filters
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [offerFilter, setOfferFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [remittanceFilter, setRemittanceFilter] = useState<string>('all');

  // Lead filters
  const [leadStatusFilter, setLeadStatusFilter] = useState<string>('pending_followup');
  const [leadSourceFilter, setLeadSourceFilter] = useState<string>('all');
  const [leadNoteDrafts, setLeadNoteDrafts] = useState<Record<string, string>>({});

  // Inline CRM edit drafts keyed by order.id
  const [agentNameDrafts, setAgentNameDrafts] = useState<Record<string, string>>({});
  const [collectedDrafts, setCollectedDrafts] = useState<Record<string, string>>({});
  const [remittedDrafts, setRemittedDrafts] = useState<Record<string, string>>({});
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [busyLeadId, setBusyLeadId] = useState<string | null>(null);

  const showNotice = (type: 'success' | 'error', message: string) => {
    setNotice({ type, message });
    window.setTimeout(() => setNotice(null), 5000);
  };

  const loadCrmData = useCallback(async () => {
    setLoading(true);
    try {
      const [summaryRes, leadsRes] = await Promise.all([
        getCrmSummary(),
        listAbandonedLeads({
          includeSuppressed: true,
          ...(leadSourceFilter !== 'all' ? { sourceDomain: leadSourceFilter } : {}),
        }),
      ]);
      setSummary(summaryRes);
      setLeads(leadsRes);
    } catch (err: any) {
      showNotice('error', err?.message || 'Unable to load CRM summary and recovery queue.');
    } finally {
      setLoading(false);
    }
  }, [leadSourceFilter]);

  useEffect(() => {
    void loadCrmData();
  }, [loadCrmData]);

  const handleRefreshAll = async () => {
    await Promise.all([onRefreshOrders(), loadCrmData()]);
  };

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      const src = order.sourceDomain || (order.channel === 'offline' ? 'offline_pos' : 'boricart.com.ng');
      const offer = order.offerType || (order.channel === 'offline' ? 'offline_pos' : 'single');
      const remit = order.remittanceStatus || (order.channel === 'offline' ? 'not_applicable' : 'pending_collection');

      if (sourceFilter !== 'all' && src !== sourceFilter) return false;
      if (offerFilter !== 'all' && offer !== offerFilter) return false;
      if (statusFilter !== 'all' && order.status !== statusFilter) return false;
      if (remittanceFilter !== 'all' && remit !== remittanceFilter) return false;

      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          order.orderNumber.toLowerCase().includes(q) ||
          order.customerName.toLowerCase().includes(q) ||
          order.phone.includes(q) ||
          (order.city || '').toLowerCase().includes(q) ||
          (order.assignedAgentName || '').toLowerCase().includes(q) ||
          (order.utmCampaign || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [orders, search, sourceFilter, offerFilter, statusFilter, remittanceFilter]);

  const filteredLeads = useMemo(() => {
    return leads.filter((lead) => {
      if (leadStatusFilter !== 'all' && lead.status !== leadStatusFilter) return false;
      if (leadSourceFilter !== 'all' && lead.sourceDomain !== leadSourceFilter) return false;
      return true;
    });
  }, [leads, leadStatusFilter, leadSourceFilter]);

  const handleAssignAgent = async (order: Order, selfAssign = false) => {
    const nextUid = selfAssign ? currentUid || 'self-agent' : undefined;
    const nextName = selfAssign
      ? currentDisplayName || 'Assigned Staff'
      : (agentNameDrafts[order.id] ?? order.assignedAgentName ?? '').trim();

    if (!nextName) {
      showNotice('error', 'Enter an agent name before assigning.');
      return;
    }

    setBusyOrderId(order.id);
    try {
      await updateOrderCrm(order.id, {
        assignedAgentUid: nextUid || nextName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 64),
        assignedAgentName: nextName,
        expectedAssignedUid: order.assignedAgentUid || '',
        expectedVersion: order.crmVersion,
      });
      await handleRefreshAll();
      showNotice('success', `Assigned ${order.orderNumber} to ${nextName}.`);
    } catch (err: any) {
      showNotice('error', err?.message || 'Assignment conflict. Refresh and try again.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleStageOrRemittanceSave = async (
    order: Order,
    patch: {
      fulfillmentStage?: FulfillmentStage;
      remittanceStatus?: RemittanceStatus;
      collectedAmount?: number;
      remittedAmount?: number;
    }
  ) => {
    setBusyOrderId(order.id);
    try {
      await updateOrderCrm(order.id, {
        ...patch,
        expectedVersion: order.crmVersion,
      });
      await handleRefreshAll();
      showNotice('success', `Updated CRM details for ${order.orderNumber}.`);
    } catch (err: any) {
      showNotice('error', err?.message || 'Failed to update order CRM state.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleRecordPurchaseEvent = async (order: Order) => {
    if (!isOrderEligibleForPurchaseEvent(order)) {
      showNotice(
        'error',
        'Purchase events require verified paid status (delivery alone while unpaid is not enough).'
      );
      return;
    }
    setBusyOrderId(order.id);
    try {
      const claim = await claimPurchaseTrackingOutbox(order.id);
      if (claim.alreadyTracked || claim.status === 'already_sent') {
        await handleRefreshAll();
        showNotice('success', `Purchase event already recorded (${claim.eventId}).`);
        return;
      }

      try {
        const suppressed = isPixelDispatchSuppressed();
        if (!suppressed) {
          trackPurchase(order, undefined, { allowConfirmedOverride: false });
        }
        await confirmPurchaseTrackingOutbox(
          order.id,
          suppressed ? 'dev_suppressed_dry_run' : 'browser_pixel_dispatched'
        );
        await handleRefreshAll();
        showNotice(
          'success',
          suppressed
            ? `Outbox marked sent in dev dry-run (${claim.eventId}; live pixels suppressed).`
            : `Purchase event recorded once (${claim.eventId}).`
        );
      } catch (dispatchErr: any) {
        await failPurchaseTrackingOutbox(
          order.id,
          dispatchErr?.message || 'Purchase dispatch failed'
        );
        throw dispatchErr;
      }
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not record Purchase event.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleRunCleanup = async () => {
    setLoading(true);
    try {
      const res = await runMaintenanceCleanup(30);
      await loadCrmData();
      showNotice(
        'success',
        `Cleanup done: ${res.redactedCount} expired lead(s) redacted, ${res.hardDeletedCount} hard-deleted, ${res.noncesPurged} nonce(s) purged.`
      );
    } catch (err: any) {
      showNotice('error', err?.message || 'Maintenance cleanup failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleLeadUpdate = async (
    lead: AbandonedLead,
    patch: { status?: string; notes?: string; markContacted?: boolean }
  ) => {
    setBusyLeadId(lead.id);
    try {
      await updateAbandonedLead(lead.id, patch);
      await loadCrmData();
      showNotice('success', 'Updated follow-up record.');
    } catch (err: any) {
      showNotice('error', err?.message || 'Failed to update recovery lead.');
    } finally {
      setBusyLeadId(null);
    }
  };

  const totalBalanceDue = useMemo(
    () =>
      (summary?.agentRemittances || []).reduce(
        (sum, row) => sum + (Number(row.balanceDue) || 0),
        0
      ),
    [summary]
  );

  const pendingLeadsCount = summary?.abandonedCounts?.pending_followup || 0;
  const convertedLeadsCount = summary?.abandonedCounts?.suppressed_converted || 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-gray-900">
            Unified CRM &amp; Remittance Console
          </h2>
          <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
            Track orders across boricart.com.ng and shopatboricart.com.ng, prevent double assignments,
            reconcile agent remittances, and manually follow up consented checkouts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {adminRole === 'overall_admin' && (
            <button
              type="button"
              onClick={handleRunCleanup}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 hover:bg-amber-100 text-xs font-bold text-amber-900 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Run Retention Cleanup</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-gray-200 hover:bg-gray-50 text-xs font-bold text-gray-700 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh CRM</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {notice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.message}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-gray-500">
            <Globe className="w-3.5 h-3.5 text-[#D98200]" />
            <span>boricart.com.ng</span>
          </div>
          <p className="text-2xl font-black text-gray-900">
            {summary?.bySource?.['boricart.com.ng']?.count ?? 0}
          </p>
          <p className="text-xs text-gray-500">
            {formatNaira(summary?.bySource?.['boricart.com.ng']?.totalAmount ?? 0)}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-gray-500">
            <Activity className="w-3.5 h-3.5 text-purple-600" />
            <span>shopatboricart.com.ng</span>
          </div>
          <p className="text-2xl font-black text-gray-900">
            {summary?.bySource?.['shopatboricart.com.ng']?.count ?? 0}
          </p>
          <p className="text-xs text-gray-500">
            {formatNaira(summary?.bySource?.['shopatboricart.com.ng']?.totalAmount ?? 0)}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-gray-500">
            <Wallet className="w-3.5 h-3.5 text-emerald-600" />
            <span>Agent Balance Due</span>
          </div>
          <p className="text-2xl font-black text-gray-900">{formatNaira(totalBalanceDue)}</p>
          <p className="text-xs text-gray-500">
            {(summary?.agentRemittances || []).length} assigned agent
            {(summary?.agentRemittances || []).length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-gray-500">
            <Clock className="w-3.5 h-3.5 text-amber-600" />
            <span>Abandoned Queue</span>
          </div>
          <p className="text-2xl font-black text-gray-900">{pendingLeadsCount}</p>
          <p className="text-xs text-gray-500">
            {convertedLeadsCount} auto-suppressed on order
          </p>
        </div>
      </div>

      {/* Filters & Unified Orders Table */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-gray-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-extrabold text-sm sm:text-base text-gray-900">
              Cross-Domain Orders &amp; Fulfillment Ledger ({filteredOrders.length})
            </h3>
            <span className="text-[11px] font-bold text-gray-500">
              Lead fires on COD submit • Purchase fires once when verified paid
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <div className="relative lg:col-span-2">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search order #, customer, phone, agent, campaign..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl pl-8 pr-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>

            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="text-xs bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-2 font-medium"
            >
              <option value="all">All Sources</option>
              <option value="boricart.com.ng">boricart.com.ng</option>
              <option value="shopatboricart.com.ng">shopatboricart.com.ng</option>
              <option value="offline_pos">Offline POS</option>
            </select>

            <select
              value={offerFilter}
              onChange={(e) => setOfferFilter(e.target.value)}
              className="text-xs bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-2 font-medium"
            >
              <option value="all">All Offer Types</option>
              <option value="single">Single Offer</option>
              <option value="marketplace_bundle">Marketplace Bundle</option>
              <option value="premium_bundle">Premium Bundle</option>
              <option value="offline_pos">Offline POS</option>
            </select>

            <select
              value={remittanceFilter}
              onChange={(e) => setRemittanceFilter(e.target.value)}
              className="text-xs bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-2 font-medium"
            >
              <option value="all">All Remittances</option>
              {REMITTANCE_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            {['all', 'pending', 'confirmed', 'shipped', 'delivered', 'cancelled'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold capitalize cursor-pointer ${
                  statusFilter === st
                    ? 'bg-[#1F1F1F] text-[#F5A623]'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-200">
                <th className="py-3 px-4">Order / Source</th>
                <th className="py-3 px-4">Customer &amp; Attribution</th>
                <th className="py-3 px-4">Assignment (Conflict-Safe)</th>
                <th className="py-3 px-4">Fulfillment Stage</th>
                <th className="py-3 px-4">Remittance</th>
                <th className="py-3 px-4">Tracking</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-gray-400">
                    No orders match the current filters.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const src =
                    order.sourceDomain ||
                    (order.channel === 'offline' ? 'offline_pos' : 'boricart.com.ng');
                  const offer =
                    order.offerType ||
                    (order.channel === 'offline' ? 'offline_pos' : 'single');
                  const collectedVal =
                    collectedDrafts[order.id] ?? String(order.collectedAmount ?? 0);
                  const remittedVal =
                    remittedDrafts[order.id] ?? String(order.remittedAmount ?? 0);
                  const balanceDue =
                    order.agentBalanceDue ??
                    Math.max(0, (Number(order.collectedAmount) || 0) - (Number(order.remittedAmount) || 0));
                  const canTrackPurchase = isOrderEligibleForPurchaseEvent(order);
                  const isBusy = busyOrderId === order.id;

                  return (
                    <tr key={order.id} className="align-top hover:bg-gray-50/60">
                      <td className="py-3 px-4 space-y-1 min-w-[155px]">
                        <p className="font-black text-gray-900">{order.orderNumber}</p>
                        <p className="text-[11px] font-bold text-[#B45309]">
                          {formatNaira(order.totalAmount)}
                        </p>
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-gray-100 text-gray-700">
                            {src}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                            {offer}
                          </span>
                        </div>
                      </td>

                      <td className="py-3 px-4 space-y-1 min-w-[175px]">
                        <p className="font-bold text-gray-900">{order.customerName}</p>
                        <p className="text-[11px] text-gray-500">
                          {order.phone} • {order.state}
                        </p>
                        {(order.utmSource || order.utmCampaign) && (
                          <p className="text-[10px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded inline-block">
                            {order.utmSource || 'direct'}
                            {order.utmCampaign ? ` / ${order.utmCampaign}` : ''}
                          </p>
                        )}
                      </td>

                      <td className="py-3 px-4 space-y-1.5 min-w-[190px]">
                        <div className="flex items-center gap-1 text-[11px] font-semibold text-gray-700">
                          <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>{order.assignedAgentName || 'Unassigned'}</span>
                        </div>
                        <div className="flex gap-1">
                          <input
                            type="text"
                            placeholder="Agent name"
                            value={agentNameDrafts[order.id] ?? ''}
                            onChange={(e) =>
                              setAgentNameDrafts((prev) => ({
                                ...prev,
                                [order.id]: e.target.value,
                              }))
                            }
                            className="w-full text-[11px] bg-gray-50 border border-gray-200 rounded-lg px-2 py-1"
                          />
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleAssignAgent(order, false)}
                            className="px-2 py-1 rounded-lg bg-[#1F1F1F] text-white text-[10px] font-bold cursor-pointer shrink-0 disabled:opacity-50"
                          >
                            Assign
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAssignAgent(order, true)}
                          className="text-[10px] font-bold text-[#B45309] hover:underline cursor-pointer"
                        >
                          Claim order for me
                        </button>
                      </td>

                      <td className="py-3 px-4 space-y-1.5 min-w-[155px]">
                        <select
                          disabled={isBusy}
                          value={order.fulfillmentStage || 'new'}
                          onChange={(e) =>
                            handleStageOrRemittanceSave(order, {
                              fulfillmentStage: e.target.value as FulfillmentStage,
                            })
                          }
                          className="w-full text-[11px] bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 font-semibold"
                        >
                          {FULFILLMENT_STAGES.map((st) => (
                            <option key={st.value} value={st.value}>
                              {st.label}
                            </option>
                          ))}
                        </select>
                        <p className="text-[10px] text-gray-500 capitalize">
                          Status: <strong>{order.status}</strong> • {order.paymentStatus}
                        </p>
                      </td>

                      <td className="py-3 px-4 space-y-1.5 min-w-[200px]">
                        <div className="grid grid-cols-2 gap-1">
                          <label className="text-[10px] text-gray-500">
                            Collected
                            <input
                              type="number"
                              min={0}
                              value={collectedVal}
                              onChange={(e) =>
                                setCollectedDrafts((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value,
                                }))
                              }
                              className="w-full mt-0.5 text-[11px] bg-gray-50 border border-gray-200 rounded px-1.5 py-1"
                            />
                          </label>
                          <label className="text-[10px] text-gray-500">
                            Remitted
                            <input
                              type="number"
                              min={0}
                              value={remittedVal}
                              onChange={(e) =>
                                setRemittedDrafts((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value,
                                }))
                              }
                              className="w-full mt-0.5 text-[11px] bg-gray-50 border border-gray-200 rounded px-1.5 py-1"
                            />
                          </label>
                        </div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-bold text-gray-700">
                            Due: {formatNaira(balanceDue)}
                          </span>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleStageOrRemittanceSave(order, {
                                collectedAmount: Math.max(0, Number(collectedVal) || 0),
                                remittedAmount: Math.max(0, Number(remittedVal) || 0),
                              })
                            }
                            className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            Save
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-4 space-y-1 min-w-[140px]">
                        <p className="text-[10px] text-gray-600">
                          Lead:{' '}
                          <span className="font-semibold">
                            {order.trackingLeadEventId || `lead_${order.orderNumber}`}
                          </span>
                        </p>
                        {order.trackingPurchaseFiredAt ? (
                          <p className="text-[10px] font-bold text-emerald-700">
                            Purchase Recorded
                          </p>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy || !canTrackPurchase}
                            onClick={() => handleRecordPurchaseEvent(order)}
                            className="px-2 py-1 rounded-lg bg-[#F5A623] hover:bg-[#D98200] disabled:bg-gray-200 disabled:text-gray-400 text-black text-[10px] font-black cursor-pointer"
                            title={
                              canTrackPurchase
                                ? 'Claim & record Purchase conversion once via durable outbox'
                                : 'Requires verified paid status (delivery alone is not enough)'
                            }
                          >
                            Record Purchase
                          </button>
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

      {/* Agent Remittance Summary */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 space-y-3">
        <h3 className="font-extrabold text-sm sm:text-base text-gray-900">
          Agent Remittance Balances
        </h3>
        {(summary?.agentRemittances || []).length === 0 ? (
          <p className="text-xs text-gray-500">No orders have been assigned to agents yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-200">
                  <th className="py-2.5 px-3">Agent</th>
                  <th className="py-2.5 px-3">Orders</th>
                  <th className="py-2.5 px-3">Collected</th>
                  <th className="py-2.5 px-3">Remitted</th>
                  <th className="py-2.5 px-3">Balance Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {summary!.agentRemittances.map((row) => (
                  <tr key={row.agentUid}>
                    <td className="py-2.5 px-3 font-bold text-gray-900">{row.agentName}</td>
                    <td className="py-2.5 px-3">{row.ordersCount}</td>
                    <td className="py-2.5 px-3">{formatNaira(row.collectedAmount)}</td>
                    <td className="py-2.5 px-3 text-emerald-700 font-semibold">
                      {formatNaira(row.remittedAmount)}
                    </td>
                    <td className="py-2.5 px-3 font-black text-amber-800">
                      {formatNaira(row.balanceDue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Consent-Based Abandoned Order Recovery (Manual Follow-Up Only) */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="font-extrabold text-sm sm:text-base text-gray-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Consented Abandoned Order Recovery (Manual Only)</span>
            </h3>
            <p className="text-[11px] text-gray-500 mt-0.5">
              Only voluntary, explicitly consented records appear here. No automatic messages are
              sent. Completed orders are suppressed automatically and contact info expires after 7 days.
            </p>
          </div>
          <div className="flex gap-2">
            <select
              value={leadStatusFilter}
              onChange={(e) => setLeadStatusFilter(e.target.value)}
              className="text-xs bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 font-medium"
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
              className="text-xs bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 font-medium"
            >
              <option value="all">All Domains</option>
              <option value="boricart.com.ng">boricart.com.ng</option>
              <option value="shopatboricart.com.ng">shopatboricart.com.ng</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-200">
                <th className="py-2.5 px-3">Customer / Contact</th>
                <th className="py-2.5 px-3">Form &amp; Product</th>
                <th className="py-2.5 px-3">Consent &amp; Expiry</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Manual Follow-Up</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredLeads.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 px-3 text-center text-gray-400">
                    No consented abandoned checkout records in this view.
                  </td>
                </tr>
              ) : (
                filteredLeads.map((lead) => {
                  const isBusy = busyLeadId === lead.id;
                  const canFollowUp = lead.status === 'pending_followup' || lead.status === 'contacted';
                  return (
                    <tr key={lead.id} className="align-top">
                      <td className="py-2.5 px-3 space-y-0.5">
                        <p className="font-bold text-gray-900">{lead.customerName || 'Shopper'}</p>
                        <p className="text-[11px] text-gray-600">
                          {lead.phone || 'Purged / opted out'}
                        </p>
                        <p className="text-[10px] text-gray-400">{lead.state || '—'}</p>
                      </td>
                      <td className="py-2.5 px-3 space-y-0.5">
                        <p className="font-semibold text-gray-800">{lead.productName || 'Cart checkout'}</p>
                        <p className="text-[10px] text-gray-500">
                          {lead.sourceDomain} • {lead.formType}
                          {lead.estimatedValue ? ` • ${formatNaira(lead.estimatedValue)}` : ''}
                        </p>
                        <p className="text-[10px] text-gray-400">Attempts: {lead.attemptCount}</p>
                      </td>
                      <td className="py-2.5 px-3 space-y-0.5 text-[10px] text-gray-600">
                        <p>Consent: {lead.consentVersion}</p>
                        <p>Expires: {new Date(lead.expiresAt).toLocaleDateString('en-GB')}</p>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-gray-100 text-gray-700 capitalize">
                          {lead.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 space-y-1.5 min-w-[210px]">
                        {canFollowUp ? (
                          <>
                            <input
                              type="text"
                              placeholder="Manual note..."
                              value={leadNoteDrafts[lead.id] ?? lead.notes ?? ''}
                              onChange={(e) =>
                                setLeadNoteDrafts((prev) => ({
                                  ...prev,
                                  [lead.id]: e.target.value,
                                }))
                              }
                              className="w-full text-[11px] bg-gray-50 border border-gray-200 rounded px-2 py-1"
                            />
                            <div className="flex flex-wrap gap-1">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleLeadUpdate(lead, {
                                    markContacted: true,
                                    notes: leadNoteDrafts[lead.id] ?? lead.notes ?? '',
                                  })
                                }
                                className="px-2 py-1 rounded bg-[#1F1F1F] text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                Mark Contacted
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleLeadUpdate(lead, { status: 'opted_out' })}
                                className="px-2 py-1 rounded bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                Opt Out
                              </button>
                            </div>
                          </>
                        ) : (
                          <span className="text-[10px] text-gray-400">
                            No action allowed ({lead.status.replace(/_/g, ' ')})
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

      {/* Audit Trail (Overall Admin Only) */}
      {adminRole === 'overall_admin' && (
        <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 space-y-3">
          <h3 className="font-extrabold text-sm sm:text-base text-gray-900">
            Recent CRM &amp; Intake Audit Trail
          </h3>
          {(summary?.recentAudit || []).length === 0 ? (
            <p className="text-xs text-gray-500">No audit events recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-200">
                    <th className="py-2 px-3">Time</th>
                    <th className="py-2 px-3">Action</th>
                    <th className="py-2 px-3">Actor</th>
                    <th className="py-2 px-3">Target</th>
                    <th className="py-2 px-3">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {summary!.recentAudit.slice(0, 25).map((entry, idx) => (
                    <tr key={`${entry.at}-${idx}`}>
                      <td className="py-2 px-3 text-[11px] text-gray-500 whitespace-nowrap">
                        {new Date(entry.at).toLocaleString('en-GB')}
                      </td>
                      <td className="py-2 px-3 font-semibold text-gray-800">{entry.action}</td>
                      <td className="py-2 px-3 text-[11px] text-gray-600">
                        {entry.actorEmail || entry.actorRole || 'system'}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-gray-600">{entry.targetId || '—'}</td>
                      <td className="py-2 px-3">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded capitalize ${
                            entry.outcome === 'ok'
                              ? 'bg-emerald-50 text-emerald-700'
                              : entry.outcome === 'denied'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {entry.outcome}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
