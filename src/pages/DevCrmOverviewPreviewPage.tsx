import React, { useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import {
  AbandonedLead,
  AdminRole,
  FulfillmentStage,
  Order,
  RemittanceStatus,
} from '../types';
import {
  CRM_PREVIEW_AUDIT,
  CRM_PREVIEW_LEADS,
  CRM_PREVIEW_ORDERS,
  CRM_PREVIEW_PRODUCTS,
} from '../data/crmDemoFixtures';
import { SniperCrmWorkspace } from '../components/admin/SniperCrmWorkspace';
import { formatNaira } from '../firebase/services';

interface DevCrmOverviewPreviewPageProps {
  onNavigate: (page: string, params?: Record<string, any>) => void;
}

/**
 * DEV-ONLY ISOLATED CRM OVERVIEW & ORDERS PREVIEW (`/dev/crm-overview-preview`)
 * - Uses synthetic `TEST DO NOT FULFIL` fixtures in local React state only.
 * - Zero Firestore / API reads or writes; zero real customer PII; zero live pixel fires.
 * - Never mounted in production builds (`import.meta.env.DEV` guard in `App.tsx`).
 */
export const DevCrmOverviewPreviewPage: React.FC<DevCrmOverviewPreviewPageProps> = ({
  onNavigate,
}) => {
  const [orders, setOrders] = useState<Order[]>(CRM_PREVIEW_ORDERS);
  const [leads, setLeads] = useState<AbandonedLead[]>(CRM_PREVIEW_LEADS);
  const [previewRole, setPreviewRole] = useState<AdminRole>('overall_admin');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const showPreviewNotice = (message: string) => {
    setNotice({ type: 'success', message: `[Preview Only — Not Saved] ${message}` });
    window.setTimeout(() => setNotice(null), 4000);
  };

  const patchOrderLocal = (orderId: string, patch: Partial<Order>, msg: string) => {
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              ...patch,
              crmVersion: (o.crmVersion || 1) + 1,
              updatedAt: new Date().toISOString(),
            }
          : o
      )
    );
    showPreviewNotice(msg);
  };

  return (
    <div className="min-h-screen bg-[#F7F7F8]">
      {/* Explicit DEV Synthetic Banner */}
      <div className="bg-[#FFFBEB] border-b border-amber-300 px-4 py-2 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold">
          <ShieldAlert className="w-4 h-4 text-[#B45309] shrink-0" />
          <span>
            DEV CRM PREVIEW (/dev/crm-overview-preview) — Synthetic TEST DO NOT FULFIL fixtures only. Zero live DB writes, zero PII, zero external messages.
          </span>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-[11px] font-bold text-amber-900">Role View:</label>
          <select
            value={previewRole}
            onChange={(e) => setPreviewRole(e.target.value as AdminRole)}
            className="text-xs font-bold bg-white border border-amber-300 rounded-lg px-2 py-1"
          >
            <option value="overall_admin">Overall Admin</option>
            <option value="store_keeper">Shopkeeper</option>
            <option value="order_dispatcher">Order Dispatcher</option>
          </select>
          <button
            type="button"
            onClick={() => {
              setOrders(CRM_PREVIEW_ORDERS);
              setLeads(CRM_PREVIEW_LEADS);
              showPreviewNotice('Reset synthetic preview fixtures.');
            }}
            className="px-2.5 py-1 rounded-lg bg-[#111111] text-[#F5A623] text-xs font-bold cursor-pointer"
          >
            Reset Fixtures
          </button>
        </div>
      </div>

      <SniperCrmWorkspace
        orders={orders}
        products={CRM_PREVIEW_PRODUCTS}
        leads={leads}
        summary={null}
        auditEntries={CRM_PREVIEW_AUDIT}
        adminRole={previewRole}
        staffName="DEV Preview Staff"
        isPreviewMode
        notice={notice}
        onDismissNotice={() => setNotice(null)}
        onNavigateStorefront={() => onNavigate('home')}
        onRefreshAll={async () => {
          showPreviewNotice('Synthetic state refreshed.');
        }}
        onOpenOfflinePos={() => {
          showPreviewNotice('Offline POS drawer is disabled in read-only synthetic preview.');
        }}
        onAddProduct={(mode) => {
          showPreviewNotice(`Add ${mode} product modal opens here in live staff portal.`);
        }}
        onOpenOrderModal={(ord) => setSelectedOrder(ord)}
        onConfirmOrder={async (ord) => {
          patchOrderLocal(
            ord.id,
            { status: 'confirmed', fulfillmentStage: 'confirmed' },
            `Confirmed ${ord.orderNumber}`
          );
        }}
        onAssignOrder={async (ord, agentName) => {
          patchOrderLocal(
            ord.id,
            {
              assignedAgentName: agentName || 'Assigned Rider',
              assignedAgentUid: 'preview-agent',
            },
            `Assigned ${ord.orderNumber} to ${agentName || 'Assigned Rider'}`
          );
        }}
        onMarkShipped={async (ord) => {
          patchOrderLocal(
            ord.id,
            { status: 'shipped', fulfillmentStage: 'dispatched' },
            `Marked ${ord.orderNumber} as shipped / dispatched`
          );
        }}
        onMarkDelivered={async (ord) => {
          patchOrderLocal(
            ord.id,
            { status: 'delivered', fulfillmentStage: 'delivered' },
            `Marked ${ord.orderNumber} as delivered (COD remains unpaid until verified paid)`
          );
        }}
        onRecordPaid={async (ord) => {
          patchOrderLocal(
            ord.id,
            {
              paymentStatus: 'paid',
              collectedAmount: ord.totalAmount,
              remittedAmount: ord.totalAmount,
              remittanceStatus: 'remitted',
              trackingPurchaseEventId: `purchase_${ord.orderNumber}`,
              trackingPurchaseFiredAt: new Date().toISOString(),
            },
            `Recorded verified payment for ${ord.orderNumber}`
          );
        }}
        onUpdateOrderRemittance={async (
          ord,
          patch: {
            fulfillmentStage?: FulfillmentStage;
            remittanceStatus?: RemittanceStatus;
            collectedAmount?: number;
            remittedAmount?: number;
          }
        ) => {
          patchOrderLocal(ord.id, patch, `Updated remittance for ${ord.orderNumber}`);
        }}
        onRecordPurchaseEvent={async (ord) => {
          patchOrderLocal(
            ord.id,
            {
              trackingPurchaseEventId: `purchase_${ord.orderNumber}`,
              trackingPurchaseFiredAt: new Date().toISOString(),
            },
            `Recorded Purchase conversion dry-run for ${ord.orderNumber}`
          );
        }}
        onUpdateLead={async (lead, patch) => {
          setLeads((prev) =>
            prev.map((l) =>
              l.id === lead.id
                ? {
                    ...l,
                    ...(patch.status ? { status: patch.status as any } : {}),
                    ...(patch.markContacted
                      ? { status: 'contacted', contactedAt: new Date().toISOString() }
                      : {}),
                    ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
                    updatedAt: new Date().toISOString(),
                  }
                : l
            )
          );
          showPreviewNotice(`Updated abandoned recovery record ${lead.id}`);
        }}
      />

      {/* Preview Order Details Drawer */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl border border-neutral-200">
            <div className="flex items-center justify-between border-b border-neutral-200 pb-3">
              <div>
                <p className="font-black text-base text-[#111111]">
                  {selectedOrder.orderNumber}
                </p>
                <p className="text-xs text-neutral-500">{selectedOrder.customerName}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="p-1.5 rounded-lg text-neutral-500 hover:bg-neutral-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <p>
                <strong>Phone:</strong> {selectedOrder.phone}
              </p>
              <p>
                <strong>Location:</strong> {selectedOrder.deliveryAddress} ({selectedOrder.city},{' '}
                {selectedOrder.state})
              </p>
              <p>
                <strong>Status:</strong> {selectedOrder.status} · <strong>Payment:</strong>{' '}
                {selectedOrder.paymentStatus}
              </p>
              <p className="tabular-nums">
                <strong>Total:</strong> {formatNaira(selectedOrder.totalAmount)} (Delivery:{' '}
                {selectedOrder.deliveryFee === 0 ? 'Free' : formatNaira(selectedOrder.deliveryFee)})
              </p>
              {selectedOrder.notes && (
                <p className="p-2.5 bg-neutral-50 border border-neutral-200 rounded-lg">
                  <strong>Note:</strong> {selectedOrder.notes}
                </p>
              )}
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="px-4 py-2 rounded-xl bg-[#111111] text-white text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
