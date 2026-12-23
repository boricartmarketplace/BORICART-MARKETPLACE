import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  AbandonedLead,
  AbandonedLeadStatus,
  FulfillmentStage,
  OrderOfferType,
  OrderSourceDomain,
  RemittanceStatus,
} from '../src/types';

export interface StoredOrderRecord {
  id: string;
  orderNumber: string;
  customerName: string;
  phone: string;
  whatsappNumber?: string;
  email?: string;
  state: string;
  city: string;
  deliveryAddress: string;
  items: Array<Record<string, any>>;
  subtotal: number;
  deliveryFee: number;
  deliveryMode?: 'free_delivery' | 'self_arranged';
  totalAmount: number;
  costAmount?: number;
  adSpendAmount?: number;
  netProfit?: number;
  paymentMethod: string;
  paymentStatus: 'unpaid' | 'paid';
  status: string;
  channel: 'online' | 'offline';
  salesChannel: string;
  cashierName?: string;
  cashierUid?: string;
  cashierEmail?: string;
  notes?: string;

  // Phase 2 Source Separation & Unified CRM
  sourceDomain?: OrderSourceDomain;
  offerType?: OrderOfferType;
  offerSlug?: string;
  crmSourceTag?: string;
  externalOrderId?: string;
  assignedAgentUid?: string;
  assignedAgentName?: string;
  assignedAt?: string;
  fulfillmentStage?: FulfillmentStage;
  remittanceStatus?: RemittanceStatus;
  collectedAmount?: number;
  remittedAmount?: number;
  agentBalanceDue?: number;
  remittanceRef?: string;
  remittedAt?: string;
  crmVersion?: number;

  // QuickWipe / Bundle COD Deposit, Dispatch Feasibility, Inventory Reservation & Delivery Attempt Cost Tracking
  currency?: 'NGN';
  paymentTerm?: 'cod_full' | 'deposit_required';
  depositRequired?: boolean;
  depositStatus?: 'not_required' | 'pending' | 'paid';
  depositAmount?: number | null;
  depositRecordedAt?: string;
  depositRef?: string;
  dispatchConfirmationRequired?: boolean;
  dispatchFeasibilityNote?: string;
  inventoryReservedPacks?: number;
  inventoryStatus?: 'none' | 'reserved' | 'released' | 'deducted';
  deliveryAttempts?: DeliveryAttemptRecord[];
  deliveryAttemptCount?: number;
  totalDeliveryTripCost?: number;
  rescheduledFor?: string;
  recognizedRevenue?: number;

  // Stable tracking event IDs (Lead on COD submit after durable commit; Purchase ONLY on verified paid)
  trackingLeadEventId?: string;
  trackingLeadFiredAt?: string;
  trackingPurchaseEventId?: string;
  trackingPurchaseFiredAt?: string;

  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  fbclid?: string;
  ttclid?: string;
  gclid?: string;
  idempotencyKey?: string;
  phoneHash?: string;
  lookupTokenHash?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryAttemptRecord {
  attemptNumber: number;
  outcome: 'failed' | 'rescheduled' | 'delivered';
  cost: number;
  reason?: string;
  at: string;
  riderOrHub?: string;
}

export type ExplicitInventoryStockUnit = 'pack' | 'tube';

export interface PackInventoryRecord {
  productId: string;
  stockUnit: ExplicitInventoryStockUnit;
  totalPacks: number;
  availablePacks: number;
  reservedPacks: number;
  packsPerOffer: Record<string, number>;
  updatedAt: string;
}

export interface PackInventoryReservation {
  id: string; // orderId
  orderId: string;
  orderNumber: string;
  items: Array<{ productId: string; packageId?: string; packs: number }>;
  totalPacks: number;
  status: 'reserved' | 'released' | 'deducted';
  createdAt: string;
  updatedAt: string;
}

export interface StoredAbandonedLeadRecord extends AbandonedLead {
  optOutTokenHash: string;
  optOutTokenHashes?: string[];
  dedupeKey: string;
}

export type TrackingOutboxStatus = 'pending' | 'claimed' | 'sent' | 'failed_retryable';

export interface TrackingOutboxRecord {
  id: string; // stable eventId: purchase_<ORDER_NUMBER>
  eventId: string;
  eventType: 'Purchase';
  orderId: string;
  orderNumber: string;
  sourceDomain: OrderSourceDomain;
  value: number;
  currency: 'NGN';
  status: TrackingOutboxStatus;
  attempts: number;
  maxAttempts: number;
  claimedBy?: string;
  claimedAt?: string;
  claimLeaseUntilMs?: number;
  nextRetryAtMs?: number;
  sentAt?: string;
  confirmationRef?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditEvent {
  at: string;
  action: string;
  actorUid?: string;
  actorEmail?: string;
  actorRole?: string;
  targetId?: string;
  sourceDomain?: OrderSourceDomain;
  ip?: string;
  outcome: 'ok' | 'denied' | 'error';
  detail?: string;
}

export type StorageBackendMode = 'firestore' | 'memory_test_fixture' | 'unconfigured_production';

export class StorageNotConfiguredError extends Error {
  public readonly statusCode = 503;
  public readonly code = 'STORAGE_NOT_CONFIGURED';
  constructor(
    message = 'Durable server-only order storage (Firestore) is not configured for production.'
  ) {
    super(message);
    this.name = 'StorageNotConfiguredError';
  }
}

export class StorageUnavailableError extends Error {
  public readonly statusCode = 503;
  public readonly code = 'STORAGE_UNAVAILABLE';
  constructor(message = 'Durable storage write or read failed. Please retry.') {
    super(message);
    this.name = 'StorageUnavailableError';
  }
}

export class ConflictError extends Error {
  public readonly statusCode = 409;
  public readonly code: string;
  public readonly details?: Record<string, any>;
  constructor(message: string, code = 'CONFLICT', details?: Record<string, any>) {
    super(message);
    this.name = 'ConflictError';
    this.code = code;
    this.details = details;
  }
}

export class AmbiguousInventorySchemaError extends Error {
  public readonly statusCode = 400;
  public readonly code = 'AMBIGUOUS_INVENTORY_SCHEMA';
  constructor(message: string) {
    super(message);
    this.name = 'AmbiguousInventorySchemaError';
  }
}

export interface DurableDoc<T = Record<string, any>> {
  collection: string;
  id: string;
  data: T;
  updateTime: string;
}

export interface DurableTxWrite {
  op: 'set' | 'createIfAbsent' | 'update' | 'delete';
  collection: string;
  id: string;
  data?: Record<string, any>;
  expectedUpdateTime?: string;
}

export interface DurableTransactionContext {
  get<T = Record<string, any>>(collection: string, id: string): Promise<DurableDoc<T> | null>;
  set(collection: string, id: string, data: Record<string, any>): void;
  createIfAbsent(collection: string, id: string, data: Record<string, any>): void;
  update(
    collection: string,
    id: string,
    data: Record<string, any>,
    expectedUpdateTime?: string
  ): void;
  delete(collection: string, id: string): void;
}

/**
 * Authoritative transactional storage contract.
 * Implementations MUST guarantee awaited durable commits before resolving.
 */
export interface DurablePersistenceBackend {
  getDocument<T = Record<string, any>>(collection: string, id: string): Promise<DurableDoc<T> | null>;
  listDocuments<T = Record<string, any>>(
    collection: string,
    options?: { pageSize?: number; maxDocs?: number }
  ): Promise<DurableDoc<T>[]>;
  deleteDocument(collection: string, id: string): Promise<void>;
  runTransaction<R>(fn: (tx: DurableTransactionContext) => Promise<R>): Promise<R>;
}

export interface FirestoreAdapterConfig {
  projectId: string;
  databaseId: string;
  getAccessToken?: () => Promise<string>;
}

export function hashSensitiveValue(value: string): string {
  return crypto.createHash('sha256').update(value.trim().toLowerCase(), 'utf8').digest('hex');
}

export function hashLookupToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function generateLookupToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function verifyLookupToken(token: string, expectedHash?: string): boolean {
  if (!token || !expectedHash || typeof token !== 'string' || typeof expectedHash !== 'string') {
    return false;
  }
  const actualHex = hashLookupToken(token);
  if (actualHex.length !== expectedHash.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(actualHex, 'hex'), Buffer.from(expectedHash, 'hex'));
  } catch {
    return false;
  }
}

export function generateOrderNumber(channel: 'online' | 'offline', prefixOverride?: string): string {
  const suffix = crypto.randomInt(100000, 999999).toString();
  const prefix = prefixOverride || (channel === 'offline' ? 'BC-POS' : 'BOR');
  const ts = Date.now().toString().slice(-4);
  return `${prefix}-${ts}${suffix.slice(0, 4)}`;
}

export function buildStableLeadEventId(orderNumber: string): string {
  const clean = String(orderNumber || '').trim().toUpperCase();
  return clean ? `lead_${clean}` : '';
}

export function buildStablePurchaseEventId(orderNumber: string): string {
  const clean = String(orderNumber || '').trim().toUpperCase();
  return clean ? `purchase_${clean}` : '';
}

function deterministicDocId(parts: string[]): string {
  return crypto
    .createHash('sha256')
    .update(parts.map((p) => String(p || '').trim()).join(':'), 'utf8')
    .digest('hex');
}

export function stripInternalOrderFields(order: StoredOrderRecord): Record<string, any> {
  const { lookupTokenHash: _h, idempotencyKey: _k, phoneHash: _p, ...rest } = order;
  return rest;
}

export function stripInternalLeadFields(lead: StoredAbandonedLeadRecord): AbandonedLead {
  const { optOutTokenHash: _o, optOutTokenHashes: _oh, dedupeKey: _d, ...rest } = lead as any;
  return rest;
}

export function sanitizePublicOrderResponse(order: StoredOrderRecord): Record<string, any> {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    customerFirstName: order.customerName.split(/\s+/)[0] || 'Customer',
    state: order.state,
    city: order.city,
    items: (order.items || []).map((i) => ({
      productId: i.productId,
      productName: i.productName,
      productImage: i.productImage,
      price: i.price,
      quantity: i.quantity,
      sku: i.sku,
      ...(i.packageTitle ? { packageTitle: i.packageTitle } : {}),
      ...(i.gift ? { gift: i.gift } : {}),
    })),
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    deliveryMode: order.deliveryMode,
    totalAmount: order.totalAmount,
    currency: order.currency || 'NGN',
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    ...(order.paymentTerm ? { paymentTerm: order.paymentTerm } : {}),
    ...(order.depositRequired !== undefined ? { depositRequired: order.depositRequired } : {}),
    ...(order.depositStatus ? { depositStatus: order.depositStatus } : {}),
    ...(order.depositAmount !== undefined ? { depositAmount: order.depositAmount } : {}),
    ...(order.dispatchConfirmationRequired !== undefined
      ? { dispatchConfirmationRequired: order.dispatchConfirmationRequired }
      : {}),
    ...(order.dispatchFeasibilityNote
      ? { dispatchFeasibilityNote: order.dispatchFeasibilityNote }
      : {}),
    status: order.status,
    channel: order.channel,
    sourceDomain: order.sourceDomain || 'boricart.com.ng',
    offerType: order.offerType || 'single',
    ...(order.offerSlug ? { offerSlug: order.offerSlug } : {}),
    ...(order.crmSourceTag ? { crmSourceTag: order.crmSourceTag } : {}),
    trackingLeadEventId: order.trackingLeadEventId || buildStableLeadEventId(order.orderNumber),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

export function sanitizeOrderLookupResponse(order: StoredOrderRecord): Record<string, any> {
  return {
    orderNumber: order.orderNumber,
    status: order.status,
    fulfillmentStage: order.fulfillmentStage,
    paymentStatus: order.paymentStatus,
    paymentMethod: order.paymentMethod,
    deliveryMode: order.deliveryMode,
    sourceDomain: order.sourceDomain || 'boricart.com.ng',
    offerType: order.offerType || 'single',
    ...(order.offerSlug ? { offerSlug: order.offerSlug } : {}),
    ...(order.crmSourceTag ? { crmSourceTag: order.crmSourceTag } : {}),
    state: order.state,
    itemCount: (order.items || []).reduce((sum, i) => sum + (Number(i.quantity) || 0), 0),
    items: (order.items || []).map((i) => ({
      productName: i.productName,
      quantity: i.quantity,
      price: i.price,
      ...(i.packageTitle ? { packageTitle: i.packageTitle } : {}),
    })),
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    totalAmount: order.totalAmount,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

export function isProductionEnvironment(): boolean {
  return (
    process.env.NODE_ENV === 'production' ||
    process.env.VERCEL_ENV === 'production'
  );
}

/**
 * Authoritative Firestore REST v1 transactional backend.
 * Uses real beginTransaction / batchGet / commit (with currentDocument preconditions) / rollback.
 * Never swallows write errors and never falls back to process memory.
 */
export class FirestoreRestPersistence implements DurablePersistenceBackend {
  private readonly projectId: string;
  private readonly databaseId: string;
  private readonly getAccessToken: () => Promise<string>;
  private readonly docBaseUrl: string;
  private readonly dbRootPath: string;

  constructor(config: FirestoreAdapterConfig) {
    this.projectId = config.projectId;
    this.databaseId = config.databaseId || '(default)';
    this.dbRootPath = `projects/${this.projectId}/databases/${this.databaseId}/documents`;
    this.docBaseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      this.projectId
    )}/databases/${encodeURIComponent(this.databaseId)}/documents`;
    this.getAccessToken =
      config.getAccessToken ||
      (async () => {
        if (process.env.FIRESTORE_ACCESS_TOKEN) {
          return process.env.FIRESTORE_ACCESS_TOKEN;
        }
        const res = await fetch(
          'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
          { headers: { 'Metadata-Flavor': 'Google' } }
        );
        if (!res.ok) {
          throw new StorageNotConfiguredError(
            'Unable to obtain server runtime credentials for Firestore persistence.'
          );
        }
        const json = (await res.json()) as { access_token?: string };
        if (!json.access_token) {
          throw new StorageNotConfiguredError('Empty runtime token for Firestore persistence.');
        }
        return json.access_token;
      });
  }

  private fullDocName(collection: string, id: string): string {
    return `${this.dbRootPath}/${collection}/${id}`;
  }

  private parseDoc<T>(raw: any, collection: string, fallbackId?: string): DurableDoc<T> | null {
    const payload = raw?.fields?.payloadJson?.stringValue;
    if (!payload) return null;
    const nameParts = typeof raw?.name === 'string' ? raw.name.split('/') : [];
    const id = nameParts[nameParts.length - 1] || fallbackId || '';
    try {
      return {
        collection,
        id,
        data: JSON.parse(payload) as T,
        updateTime: String(raw?.updateTime || new Date().toISOString()),
      };
    } catch {
      throw new StorageUnavailableError(`Malformed JSON record in ${collection}/${id}`);
    }
  }

  public async getDocument<T = Record<string, any>>(
    collection: string,
    id: string
  ): Promise<DurableDoc<T> | null> {
    const token = await this.getAccessToken();
    let res: Response;
    try {
      res = await fetch(
        `${this.docBaseUrl}/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
    } catch (err: any) {
      throw new StorageUnavailableError(`Firestore read failed: ${err?.message || err}`);
    }
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new StorageUnavailableError(
        `Firestore getDocument failed (${res.status}) for ${collection}/${id}`
      );
    }
    return this.parseDoc<T>(await res.json(), collection, id);
  }

  public async listDocuments<T = Record<string, any>>(
    collection: string,
    options: { pageSize?: number; maxDocs?: number } = {}
  ): Promise<DurableDoc<T>[]> {
    const token = await this.getAccessToken();
    const pageSize = Math.min(Math.max(1, options.pageSize || 300), 1000);
    const maxDocs = options.maxDocs || 2000;
    const out: DurableDoc<T>[] = [];
    let pageToken = '';

    do {
      const qs = new URLSearchParams({ pageSize: String(pageSize) });
      if (pageToken) qs.set('pageToken', pageToken);
      let res: Response;
      try {
        res = await fetch(
          `${this.docBaseUrl}/${encodeURIComponent(collection)}?${qs.toString()}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
      } catch (err: any) {
        throw new StorageUnavailableError(`Firestore list failed: ${err?.message || err}`);
      }
      if (!res.ok) {
        throw new StorageUnavailableError(
          `Firestore listDocuments failed (${res.status}) for ${collection}`
        );
      }
      const body = (await res.json()) as { documents?: any[]; nextPageToken?: string };
      for (const rawDoc of body.documents || []) {
        const parsed = this.parseDoc<T>(rawDoc, collection);
        if (parsed) out.push(parsed);
        if (out.length >= maxDocs) return out;
      }
      pageToken = body.nextPageToken || '';
    } while (pageToken);

    return out;
  }

  public async deleteDocument(collection: string, id: string): Promise<void> {
    const token = await this.getAccessToken();
    let res: Response;
    try {
      res = await fetch(
        `${this.docBaseUrl}/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
    } catch (err: any) {
      throw new StorageUnavailableError(`Firestore delete failed: ${err?.message || err}`);
    }
    if (!res.ok && res.status !== 404) {
      throw new StorageUnavailableError(
        `Firestore deleteDocument failed (${res.status}) for ${collection}/${id}`
      );
    }
  }

  public async runTransaction<R>(fn: (tx: DurableTransactionContext) => Promise<R>): Promise<R> {
    const maxRetries = 4;
    let lastError: unknown;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const token = await this.getAccessToken();
      let txId = '';
      try {
        const beginRes = await fetch(`${this.docBaseUrl}:beginTransaction`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ options: { readWrite: {} } }),
        });
        if (!beginRes.ok) {
          throw new StorageUnavailableError(
            `Firestore beginTransaction failed (${beginRes.status})`
          );
        }
        const beginBody = (await beginRes.json()) as { transaction?: string };
        txId = beginBody.transaction || '';
        if (!txId) {
          throw new StorageUnavailableError('Firestore returned an empty transaction token.');
        }

        const stagedWrites: DurableTxWrite[] = [];
        const txCtx: DurableTransactionContext = {
          get: async <T = Record<string, any>>(
            collection: string,
            id: string
          ): Promise<DurableDoc<T> | null> => {
            const docName = this.fullDocName(collection, id);
            const batchRes = await fetch(`${this.docBaseUrl}:batchGet`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                documents: [docName],
                transaction: txId,
              }),
            });
            if (!batchRes.ok) {
              throw new StorageUnavailableError(
                `Firestore transactional read failed (${batchRes.status}) for ${collection}/${id}`
              );
            }
            const rows = (await batchRes.json()) as Array<{ found?: any; missing?: string }>;
            const first = rows?.[0];
            if (!first || first.missing || !first.found) return null;
            return this.parseDoc<T>(first.found, collection, id);
          },
          set: (collection, id, data) => {
            stagedWrites.push({ op: 'set', collection, id, data });
          },
          createIfAbsent: (collection, id, data) => {
            stagedWrites.push({ op: 'createIfAbsent', collection, id, data });
          },
          update: (collection, id, data, expectedUpdateTime) => {
            stagedWrites.push({ op: 'update', collection, id, data, expectedUpdateTime });
          },
          delete: (collection, id) => {
            stagedWrites.push({ op: 'delete', collection, id });
          },
        };

        const result = await fn(txCtx);

        const writes = stagedWrites.map((w) => {
          const name = this.fullDocName(w.collection, w.id);
          if (w.op === 'delete') {
            return { delete: name };
          }
          const writeObj: Record<string, any> = {
            update: {
              name,
              fields: {
                payloadJson: { stringValue: JSON.stringify(w.data || {}) },
                updatedAt: { stringValue: new Date().toISOString() },
              },
            },
          };
          if (w.op === 'createIfAbsent') {
            writeObj.currentDocument = { exists: false };
          } else if (w.op === 'update' && w.expectedUpdateTime) {
            writeObj.currentDocument = { updateTime: w.expectedUpdateTime };
          }
          return writeObj;
        });

        const commitRes = await fetch(`${this.docBaseUrl}:commit`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ transaction: txId, writes }),
        });

        if (commitRes.ok) {
          return result;
        }

        const errText = await commitRes.text().catch(() => '');
        // Transient contention -> retry cleanly
        if (commitRes.status === 409 && attempt < maxRetries - 1) {
          if (errText.includes('ALREADY_EXISTS')) {
            throw new ConflictError(
              'A record with this unique key already exists.',
              'ALREADY_EXISTS'
            );
          }
          lastError = new ConflictError('Concurrent transaction conflict.', 'TX_ABORTED');
          await new Promise((r) => setTimeout(r, 25 + Math.floor(Math.random() * 60)));
          continue;
        }
        if (commitRes.status === 409 || commitRes.status === 412) {
          throw new ConflictError(
            'Record was modified concurrently or already exists.',
            errText.includes('ALREADY_EXISTS') ? 'ALREADY_EXISTS' : 'PRECONDITION_FAILED'
          );
        }
        throw new StorageUnavailableError(
          `Firestore commit failed (${commitRes.status}): ${errText.slice(0, 200)}`
        );
      } catch (err) {
        // Best-effort rollback if a transaction was opened and not committed
        if (txId) {
          await fetch(`${this.docBaseUrl}:rollback`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ transaction: txId }),
          }).catch(() => {});
        }
        if (err instanceof ConflictError || err instanceof StorageNotConfiguredError) {
          throw err;
        }
        lastError = err;
        if (attempt >= maxRetries - 1) {
          if (err instanceof StorageUnavailableError) throw err;
          throw new StorageUnavailableError(
            `Firestore transaction failed: ${(err as any)?.message || err}`
          );
        }
        throw err instanceof StorageUnavailableError
          ? err
          : new StorageUnavailableError(`Firestore transaction failed: ${(err as any)?.message || err}`);
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new StorageUnavailableError('Firestore transaction exhausted retries.');
  }
}

export interface FaultInjectionHooks {
  writeDelayMs?: number;
  readDelayMs?: number;
  failAllWrites?: boolean;
  failAllReads?: boolean;
  failNextCommits?: number;
  failOnCollections?: Set<string>;
}

/**
 * Transactional in-memory fixture strictly for non-production development & automated tests.
 * Supports shared instance attachment across multiple independent OrderStore/Express instances
 * and fault injection (slow/failed writes, races, simulated restarts).
 */
export class InMemoryTransactionalBackend implements DurablePersistenceBackend {
  private readonly collections = new Map<string, Map<string, DurableDoc<any>>>();
  private txTail: Promise<void> = Promise.resolve();
  private seq = 0;
  public faults: FaultInjectionHooks = {};
  public committedCount = 0;
  public failedCommitCount = 0;

  private getCollection(name: string): Map<string, DurableDoc<any>> {
    let col = this.collections.get(name);
    if (!col) {
      col = new Map();
      this.collections.set(name, col);
    }
    return col;
  }

  private cloneDoc<T>(doc: DurableDoc<T>): DurableDoc<T> {
    return {
      collection: doc.collection,
      id: doc.id,
      data: JSON.parse(JSON.stringify(doc.data)) as T,
      updateTime: doc.updateTime,
    };
  }

  private nextUpdateTime(): string {
    this.seq += 1;
    return `${new Date().toISOString()}#${this.seq}`;
  }

  private async maybeDelay(ms?: number): Promise<void> {
    if (ms && ms > 0) {
      await new Promise((r) => setTimeout(r, ms));
    }
  }

  public async getDocument<T = Record<string, any>>(
    collection: string,
    id: string
  ): Promise<DurableDoc<T> | null> {
    await this.maybeDelay(this.faults.readDelayMs);
    if (this.faults.failAllReads) {
      throw new StorageUnavailableError('Simulated storage read failure.');
    }
    const found = this.getCollection(collection).get(id);
    return found ? this.cloneDoc<T>(found) : null;
  }

  public async listDocuments<T = Record<string, any>>(
    collection: string,
    options: { pageSize?: number; maxDocs?: number } = {}
  ): Promise<DurableDoc<T>[]> {
    await this.maybeDelay(this.faults.readDelayMs);
    if (this.faults.failAllReads) {
      throw new StorageUnavailableError('Simulated storage list failure.');
    }
    const maxDocs = options.maxDocs || 2000;
    return Array.from(this.getCollection(collection).values())
      .slice(0, maxDocs)
      .map((d) => this.cloneDoc<T>(d));
  }

  public async deleteDocument(collection: string, id: string): Promise<void> {
    await this.maybeDelay(this.faults.writeDelayMs);
    if (this.faults.failAllWrites || this.faults.failOnCollections?.has(collection)) {
      this.failedCommitCount += 1;
      throw new StorageUnavailableError(`Simulated delete failure for ${collection}/${id}`);
    }
    this.getCollection(collection).delete(id);
    this.committedCount += 1;
  }

  public async runTransaction<R>(fn: (tx: DurableTransactionContext) => Promise<R>): Promise<R> {
    let release!: () => void;
    const prev = this.txTail;
    this.txTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;

    try {
      const stagedWrites: DurableTxWrite[] = [];
      const txCtx: DurableTransactionContext = {
        get: async <T = Record<string, any>>(collection: string, id: string) => {
          await this.maybeDelay(this.faults.readDelayMs);
          if (this.faults.failAllReads) {
            throw new StorageUnavailableError('Simulated transactional read failure.');
          }
          const found = this.getCollection(collection).get(id);
          return found ? this.cloneDoc<T>(found) : null;
        },
        set: (collection, id, data) => {
          stagedWrites.push({
            op: 'set',
            collection,
            id,
            data: JSON.parse(JSON.stringify(data)),
          });
        },
        createIfAbsent: (collection, id, data) => {
          stagedWrites.push({
            op: 'createIfAbsent',
            collection,
            id,
            data: JSON.parse(JSON.stringify(data)),
          });
        },
        update: (collection, id, data, expectedUpdateTime) => {
          stagedWrites.push({
            op: 'update',
            collection,
            id,
            data: JSON.parse(JSON.stringify(data)),
            expectedUpdateTime,
          });
        },
        delete: (collection, id) => {
          stagedWrites.push({ op: 'delete', collection, id });
        },
      };

      const result = await fn(txCtx);

      if (stagedWrites.length > 0) {
        await this.maybeDelay(this.faults.writeDelayMs);
        if (this.faults.failAllWrites) {
          this.failedCommitCount += 1;
          throw new StorageUnavailableError('Simulated durable write failure.');
        }
        if (this.faults.failNextCommits && this.faults.failNextCommits > 0) {
          this.faults.failNextCommits -= 1;
          this.failedCommitCount += 1;
          throw new StorageUnavailableError('Simulated transient commit failure.');
        }
        for (const w of stagedWrites) {
          if (this.faults.failOnCollections?.has(w.collection)) {
            this.failedCommitCount += 1;
            throw new StorageUnavailableError(`Simulated commit failure on ${w.collection}.`);
          }
        }

        // Validate ALL preconditions before mutating ANY collection (all-or-nothing atomicity)
        for (const w of stagedWrites) {
          const existing = this.getCollection(w.collection).get(w.id);
          if (w.op === 'createIfAbsent' && existing) {
            throw new ConflictError(
              `Document ${w.collection}/${w.id} already exists.`,
              'ALREADY_EXISTS'
            );
          }
          if (w.op === 'update' && w.expectedUpdateTime && existing?.updateTime !== w.expectedUpdateTime) {
            throw new ConflictError(
              `Precondition failed on ${w.collection}/${w.id}.`,
              'PRECONDITION_FAILED'
            );
          }
        }

        // Apply atomically
        for (const w of stagedWrites) {
          const col = this.getCollection(w.collection);
          if (w.op === 'delete') {
            col.delete(w.id);
          } else {
            col.set(w.id, {
              collection: w.collection,
              id: w.id,
              data: w.data || {},
              updateTime: this.nextUpdateTime(),
            });
          }
        }
        this.committedCount += 1;
      }

      return result;
    } finally {
      release();
    }
  }
}

export interface OrderStoreOptions {
  backendMode?: StorageBackendMode;
  firestoreConfig?: FirestoreAdapterConfig;
  backend?: DurablePersistenceBackend;
  legacyStorePath?: string;
}

export interface CreateOrderResult {
  order: StoredOrderRecord;
  duplicate: boolean;
  suppressedLeads: number;
}

export type ClaimPurchaseOutboxResult =
  | { status: 'claimed'; outbox: TrackingOutboxRecord }
  | { status: 'already_sent'; outbox: TrackingOutboxRecord }
  | { status: 'currently_claimed'; outbox: TrackingOutboxRecord }
  | { status: 'not_ready_retry'; outbox: TrackingOutboxRecord }
  | { status: 'ineligible'; error: string };

/**
 * Authoritative, awaited, transactional server-only repository.
 *
 * GUARANTEES:
 * - ZERO fire-and-forget writes; HTTP success is impossible until durable commit resolves.
 * - ZERO per-process authority Maps for orders, idempotency, nonces, leads, or versions.
 * - Deterministic source-scoped hashed idempotency keys and external order reservations.
 * - Atomic durable webhook nonce reservations with expiry.
 * - Transactional optimistic concurrency (crmVersion + expectedAssignedUid) on updates.
 * - Verified-payment-only Purchase tracking outbox with claim/confirm/retry leasing.
 * - Real retention redaction and deletion for expired leads & nonces.
 */
export class OrderStore {
  public readonly backendMode: StorageBackendMode;
  private readonly backend?: DurablePersistenceBackend;
  private readonly legacyStorePath?: string;

  constructor(options: OrderStoreOptions = {}) {
    this.legacyStorePath = options.legacyStorePath;

    const envMode = (process.env.ORDERS_STORAGE_BACKEND || '').trim().toLowerCase();
    if (options.backendMode) {
      this.backendMode = options.backendMode;
    } else if (envMode === 'firestore') {
      this.backendMode = 'firestore';
    } else if (envMode && envMode !== 'memory_test_fixture') {
      // Fail closed if ORDERS_STORAGE_BACKEND is set to an invalid/unknown value
      this.backendMode = 'unconfigured_production';
    } else if (isProductionEnvironment()) {
      this.backendMode = 'unconfigured_production';
    } else {
      this.backendMode = 'memory_test_fixture';
    }

    if (this.backendMode === 'firestore') {
      if (options.backend) {
        this.backend = options.backend;
      } else if (options.firestoreConfig?.projectId) {
        this.backend = new FirestoreRestPersistence(options.firestoreConfig);
      } else {
        const projectId = process.env.FIREBASE_PROJECT_ID || this.readProjectIdFromAppletConfig();
        const databaseId =
          process.env.FIREBASE_DATABASE_ID || this.readDatabaseIdFromAppletConfig() || '(default)';
        if (projectId) {
          this.backend = new FirestoreRestPersistence({ projectId, databaseId });
        } else {
          this.backendMode = 'unconfigured_production';
        }
      }
    } else if (this.backendMode === 'memory_test_fixture') {
      this.backend = options.backend || new InMemoryTransactionalBackend();
    }
  }

  private readProjectIdFromAppletConfig(): string {
    try {
      const p = path.resolve('firebase-applet-config.json');
      if (fs.existsSync(p)) {
        const cfg = JSON.parse(fs.readFileSync(p, 'utf-8'));
        return typeof cfg.projectId === 'string' ? cfg.projectId : '';
      }
    } catch {
      // ignore
    }
    return '';
  }

  private readDatabaseIdFromAppletConfig(): string {
    try {
      const p = path.resolve('firebase-applet-config.json');
      if (fs.existsSync(p)) {
        const cfg = JSON.parse(fs.readFileSync(p, 'utf-8'));
        return typeof cfg.firestoreDatabaseId === 'string' ? cfg.firestoreDatabaseId : '';
      }
    } catch {
      // ignore
    }
    return '';
  }

  private requireBackend(): DurablePersistenceBackend {
    if (this.backendMode === 'unconfigured_production' || !this.backend) {
      throw new StorageNotConfiguredError();
    }
    return this.backend;
  }

  public assertReady(): void {
    this.requireBackend();
  }

  public readLegacyRecordsCount(): { path: string; count: number } {
    const target = path.resolve(this.legacyStorePath || 'orders_store.json');
    if (!fs.existsSync(target)) return { path: target, count: 0 };
    try {
      const raw = fs.readFileSync(target, 'utf-8').trim();
      if (!raw) return { path: target, count: 0 };
      const parsed = JSON.parse(raw);
      return { path: target, count: Array.isArray(parsed) ? parsed.length : 0 };
    } catch {
      return { path: target, count: 0 };
    }
  }

  // =================== ORDERS (TRANSACTIONAL & AWAITED) ===================

  public async getAll(): Promise<StoredOrderRecord[]> {
    const db = this.requireBackend();
    const docs = await db.listDocuments<StoredOrderRecord>('orders_server', { maxDocs: 2000 });
    return docs
      .map((d) => d.data)
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }

  public async getById(id: string): Promise<StoredOrderRecord | null> {
    const db = this.requireBackend();
    const doc = await db.getDocument<StoredOrderRecord>('orders_server', id);
    return doc ? doc.data : null;
  }

  public async getByOrderNumber(orderNumber: string): Promise<StoredOrderRecord | null> {
    const db = this.requireBackend();
    const clean = (orderNumber || '').trim().toUpperCase();
    if (!clean) return null;
    const idxDoc = await db.getDocument<{ orderId: string }>(
      'orders_number',
      deterministicDocId([clean])
    );
    if (!idxDoc?.data?.orderId) return null;
    const orderDoc = await db.getDocument<StoredOrderRecord>('orders_server', idxDoc.data.orderId);
    return orderDoc ? orderDoc.data : null;
  }

  public async getByIdempotencyKey(
    key: string,
    sourceDomain: string = 'boricart.com.ng'
  ): Promise<StoredOrderRecord | null> {
    const db = this.requireBackend();
    if (!key) return null;
    const idxDoc = await db.getDocument<{ orderId: string }>(
      'orders_idempotency',
      deterministicDocId([sourceDomain, key])
    );
    if (!idxDoc?.data?.orderId) return null;
    const orderDoc = await db.getDocument<StoredOrderRecord>('orders_server', idxDoc.data.orderId);
    return orderDoc ? orderDoc.data : null;
  }

  public async getByExternalOrderId(
    sourceDomain: OrderSourceDomain,
    externalOrderId: string
  ): Promise<StoredOrderRecord | null> {
    const db = this.requireBackend();
    if (!externalOrderId) return null;
    const idxDoc = await db.getDocument<{ orderId: string }>(
      'orders_external',
      deterministicDocId([sourceDomain, externalOrderId])
    );
    if (!idxDoc?.data?.orderId) return null;
    const orderDoc = await db.getDocument<StoredOrderRecord>('orders_server', idxDoc.data.orderId);
    return orderDoc ? orderDoc.data : null;
  }

  public async seedPackInventory(
    productId: string,
    input: {
      stockUnit?: string;
      totalPacks?: number;
      packsPerOffer?: Record<string, number>;
    }
  ): Promise<PackInventoryRecord> {
    const db = this.requireBackend();
    const cleanId = (productId || '').trim();
    if (!cleanId) {
      throw new AmbiguousInventorySchemaError('Inventory seed requires a valid productId.');
    }
    if (input.stockUnit !== 'pack' && input.stockUnit !== 'tube') {
      throw new AmbiguousInventorySchemaError(
        `Ambiguous stock unit "${String(input.stockUnit || 'missing')}" for "${cleanId}". Expected explicit stockUnit: "pack" or "tube".`
      );
    }
    if (
      typeof input.totalPacks !== 'number' ||
      !Number.isInteger(input.totalPacks) ||
      input.totalPacks < 0
    ) {
      throw new AmbiguousInventorySchemaError(
        `Invalid totalPacks "${String(input.totalPacks)}" for "${cleanId}". Must be a non-negative integer count of ${input.stockUnit}s.`
      );
    }
    if (!input.packsPerOffer || typeof input.packsPerOffer !== 'object' || Object.keys(input.packsPerOffer).length === 0) {
      throw new AmbiguousInventorySchemaError(
        `Missing packsPerOffer schema for "${cleanId}". Refusing to assume unit vs bundle ${input.stockUnit} arithmetic.`
      );
    }
    for (const [pkgId, count] of Object.entries(input.packsPerOffer)) {
      if (!pkgId || typeof count !== 'number' || !Number.isInteger(count) || count <= 0) {
        throw new AmbiguousInventorySchemaError(
          `Invalid packsPerOffer mapping "${pkgId}" -> "${String(count)}" for "${cleanId}".`
        );
      }
    }

    const nowIso = new Date().toISOString();
    const record: PackInventoryRecord = {
      productId: cleanId,
      stockUnit: input.stockUnit,
      totalPacks: input.totalPacks,
      availablePacks: input.totalPacks,
      reservedPacks: 0,
      packsPerOffer: { ...input.packsPerOffer },
      updatedAt: nowIso,
    };

    await db.runTransaction(async (tx) => {
      tx.set('inventory_packs', cleanId, record);
    });
    return record;
  }

  public async getPackInventory(productId: string): Promise<PackInventoryRecord | null> {
    const db = this.requireBackend();
    const doc = await db.getDocument<PackInventoryRecord>('inventory_packs', productId);
    return doc ? doc.data : null;
  }

  public async getInventoryReservation(orderId: string): Promise<PackInventoryReservation | null> {
    const db = this.requireBackend();
    const doc = await db.getDocument<PackInventoryReservation>('inventory_reservations', orderId);
    return doc ? doc.data : null;
  }

  /**
   * Atomically creates an order alongside its deterministic idempotency reservation,
   * externalOrderId reservation, orderNumber index, open abandoned lead suppression,
   * optional atomic pack inventory reservation, and audit record.
   * If a concurrent request wins the idempotency/externalOrderId race, returns the
   * winning order with duplicate: true and zero new writes or inventory decrements.
   */
  public async createAtomic(
    order: StoredOrderRecord,
    options?: {
      audit?: AuditEvent;
      suppressAbandoned?: boolean;
      suppressScopeProductIds?: string[];
      idempotencyScope?: string;
      reservePackItems?: Array<{ productId: string; packageId?: string; packageQty: number }>;
    }
  ): Promise<CreateOrderResult> {
    const db = this.requireBackend();
    const sourceDomain: OrderSourceDomain =
      order.sourceDomain || (order.channel === 'offline' ? 'in_store_pos' : 'boricart.com.ng');
    const idemScope = options?.idempotencyScope || sourceDomain;
    const idemDocId = order.idempotencyKey
      ? deterministicDocId([idemScope, order.idempotencyKey])
      : '';
    const extDocId = order.externalOrderId
      ? deterministicDocId([sourceDomain, order.externalOrderId])
      : '';
    const numDocId = deterministicDocId([order.orderNumber.toUpperCase()]);
    const phoneHash = order.phoneHash || (order.phone ? hashSensitiveValue(order.phone) : undefined);

    const enriched: StoredOrderRecord = {
      ...order,
      sourceDomain,
      currency: order.currency || 'NGN',
      offerType: order.offerType || (order.channel === 'offline' ? 'pos_sale' : 'single'),
      fulfillmentStage:
        order.fulfillmentStage || (order.status === 'delivered' ? 'delivered' : 'new'),
      remittanceStatus:
        order.remittanceStatus ||
        (order.channel === 'offline' ? 'remitted' : 'pending_collection'),
      collectedAmount:
        order.collectedAmount ?? (order.paymentStatus === 'paid' ? order.totalAmount : 0),
      remittedAmount:
        order.remittedAmount ??
        (order.channel === 'offline' && order.paymentStatus === 'paid' ? order.totalAmount : 0),
      agentBalanceDue:
        order.agentBalanceDue ??
        Math.max(
          0,
          (order.collectedAmount ?? (order.paymentStatus === 'paid' ? order.totalAmount : 0)) -
            (order.remittedAmount ??
              (order.channel === 'offline' && order.paymentStatus === 'paid'
                ? order.totalAmount
                : 0))
        ),
      // Strictly 0 until verified paymentStatus === 'paid'
      recognizedRevenue: order.paymentStatus === 'paid' ? order.totalAmount : 0,
      deliveryAttempts: order.deliveryAttempts || [],
      deliveryAttemptCount: order.deliveryAttemptCount ?? (order.deliveryAttempts?.length || 0),
      totalDeliveryTripCost:
        order.totalDeliveryTripCost ??
        (order.deliveryAttempts || []).reduce((sum, a) => sum + (Number(a.cost) || 0), 0),
      crmVersion: order.crmVersion ?? 1,
      trackingLeadEventId:
        order.channel === 'online'
          ? order.trackingLeadEventId || buildStableLeadEventId(order.orderNumber)
          : order.trackingLeadEventId,
      // Purchase event ID is ONLY populated once paymentStatus === 'paid'
      trackingPurchaseEventId:
        order.paymentStatus === 'paid'
          ? order.trackingPurchaseEventId || buildStablePurchaseEventId(order.orderNumber)
          : undefined,
      phoneHash,
    };

    try {
      return await db.runTransaction<CreateOrderResult>(async (tx) => {
        if (extDocId) {
          const existingExt = await tx.get<{ orderId: string }>('orders_external', extDocId);
          if (existingExt?.data?.orderId) {
            const win = await tx.get<StoredOrderRecord>('orders_server', existingExt.data.orderId);
            if (win) return { order: win.data, duplicate: true, suppressedLeads: 0 };
          }
        }
        if (idemDocId) {
          const existingIdem = await tx.get<{ orderId: string }>('orders_idempotency', idemDocId);
          if (existingIdem?.data?.orderId) {
            const win = await tx.get<StoredOrderRecord>('orders_server', existingIdem.data.orderId);
            if (win) return { order: win.data, duplicate: true, suppressedLeads: 0 };
          }
        }

        // Atomic pack inventory reservation (fails closed on ambiguous schema or insufficient stock)
        let reservedPacksTotal = 0;
        const reservationItems: Array<{ productId: string; packageId?: string; packs: number }> = [];
        if (options?.reservePackItems && options.reservePackItems.length > 0) {
          const pendingInvDocs = new Map<string, DurableDoc<PackInventoryRecord>>();
          const demandByProduct = new Map<string, number>();

          for (const reqItem of options.reservePackItems) {
            let invDoc = pendingInvDocs.get(reqItem.productId);
            if (!invDoc) {
              const fetched = await tx.get<PackInventoryRecord>('inventory_packs', reqItem.productId);
              if (!fetched) {
                throw new AmbiguousInventorySchemaError(
                  `Missing explicit pack inventory schema for product "${reqItem.productId}".`
                );
              }
              if (
                (fetched.data.stockUnit !== 'pack' && fetched.data.stockUnit !== 'tube') ||
                !fetched.data.packsPerOffer
              ) {
                throw new AmbiguousInventorySchemaError(
                  `Ambiguous inventory schema for "${reqItem.productId}": stockUnit must be "pack" or "tube" with explicit packsPerOffer.`
                );
              }
              invDoc = fetched;
              pendingInvDocs.set(reqItem.productId, invDoc);
            }

            if (!reqItem.packageId || !Object.prototype.hasOwnProperty.call(invDoc.data.packsPerOffer, reqItem.packageId)) {
              throw new AmbiguousInventorySchemaError(
                `Ambiguous pack mapping: packageId "${reqItem.packageId || 'missing'}" is not defined in packsPerOffer for "${reqItem.productId}".`
              );
            }
            const packsPerUnit = invDoc.data.packsPerOffer[reqItem.packageId];
            if (!Number.isInteger(packsPerUnit) || packsPerUnit <= 0) {
              throw new AmbiguousInventorySchemaError(
                `Invalid pack count for packageId "${reqItem.packageId}" on "${reqItem.productId}".`
              );
            }
            if (!Number.isInteger(reqItem.packageQty) || reqItem.packageQty <= 0) {
              throw new AmbiguousInventorySchemaError(
                `Invalid package quantity for "${reqItem.productId}".`
              );
            }

            const packsNeeded = packsPerUnit * reqItem.packageQty;
            reservedPacksTotal += packsNeeded;
            reservationItems.push({
              productId: reqItem.productId,
              packageId: reqItem.packageId,
              packs: packsNeeded,
            });
            demandByProduct.set(
              reqItem.productId,
              (demandByProduct.get(reqItem.productId) || 0) + packsNeeded
            );
          }

          // Verify available stock and stage decrements
          for (const [productId, needed] of demandByProduct.entries()) {
            const invDoc = pendingInvDocs.get(productId)!;
            const current = invDoc.data;
            if (current.availablePacks < needed) {
              throw new ConflictError(
                `Insufficient pack stock for "${productId}": requested ${needed} packs, available ${current.availablePacks} packs.`,
                'INSUFFICIENT_STOCK',
                { productId, requestedPacks: needed, availablePacks: current.availablePacks }
              );
            }
            tx.update(
              'inventory_packs',
              productId,
              {
                ...current,
                availablePacks: current.availablePacks - needed,
                reservedPacks: (current.reservedPacks || 0) + needed,
                updatedAt: enriched.createdAt,
              },
              invDoc.updateTime
            );
          }

          enriched.inventoryReservedPacks = reservedPacksTotal;
          enriched.inventoryStatus = 'reserved';
        }

        // Suppress any open consent-based abandoned leads for this converted phone atomically
        let suppressedLeads = 0;
        const suppressScopeSet =
          Array.isArray(options?.suppressScopeProductIds) && options.suppressScopeProductIds.length > 0
            ? new Set(options.suppressScopeProductIds.map((p) => String(p).toLowerCase()))
            : null;
        if (options?.suppressAbandoned && phoneHash) {
          const phoneIdx = await tx.get<{ leadIds: string[] }>('abandoned_phone_index', phoneHash);
          const leadIds = Array.isArray(phoneIdx?.data?.leadIds) ? phoneIdx.data.leadIds : [];
          const remainingIds: string[] = [];
          for (const lid of leadIds) {
            const leadDoc = await tx.get<StoredAbandonedLeadRecord>('abandoned_leads', lid);
            if (!leadDoc) continue;
            const lead = leadDoc.data;
            const matchesScope =
              !suppressScopeSet ||
              (lead.productId && suppressScopeSet.has(String(lead.productId).toLowerCase()));
            if (matchesScope && (lead.status === 'pending_followup' || lead.status === 'contacted')) {
              tx.update(
                'abandoned_leads',
                lead.id,
                {
                  ...lead,
                  status: 'suppressed_converted',
                  convertedOrderNumber: enriched.orderNumber,
                  convertedAt: enriched.createdAt,
                  updatedAt: enriched.createdAt,
                },
                leadDoc.updateTime
              );
              suppressedLeads += 1;
            } else {
              remainingIds.push(lid);
            }
          }
          if (phoneIdx) {
            tx.update(
              'abandoned_phone_index',
              phoneHash,
              { leadIds: remainingIds, updatedAt: enriched.createdAt },
              phoneIdx.updateTime
            );
          }
        }

        tx.createIfAbsent('orders_server', enriched.id, enriched);
        if (reservationItems.length > 0) {
          tx.createIfAbsent('inventory_reservations', enriched.id, {
            id: enriched.id,
            orderId: enriched.id,
            orderNumber: enriched.orderNumber,
            items: reservationItems,
            totalPacks: reservedPacksTotal,
            status: 'reserved',
            createdAt: enriched.createdAt,
            updatedAt: enriched.createdAt,
          } satisfies PackInventoryReservation);
        }
        tx.createIfAbsent('orders_number', numDocId, {
          orderId: enriched.id,
          orderNumber: enriched.orderNumber,
          sourceDomain,
        });
        if (idemDocId) {
          tx.createIfAbsent('orders_idempotency', idemDocId, {
            orderId: enriched.id,
            orderNumber: enriched.orderNumber,
            sourceDomain,
            createdAt: enriched.createdAt,
          });
        }
        if (extDocId) {
          tx.createIfAbsent('orders_external', extDocId, {
            orderId: enriched.id,
            orderNumber: enriched.orderNumber,
            sourceDomain,
            createdAt: enriched.createdAt,
          });
        }

        // If verified online order is already paid, seed pending outbox entry atomically
        if (enriched.paymentStatus === 'paid' && enriched.channel === 'online') {
          const eventId = buildStablePurchaseEventId(enriched.orderNumber);
          tx.createIfAbsent('tracking_outbox', eventId, {
            id: eventId,
            eventId,
            eventType: 'Purchase',
            orderId: enriched.id,
            orderNumber: enriched.orderNumber,
            sourceDomain,
            value: enriched.totalAmount,
            currency: 'NGN',
            status: 'pending',
            attempts: 0,
            maxAttempts: 5,
            createdAt: enriched.createdAt,
            updatedAt: enriched.createdAt,
          } satisfies TrackingOutboxRecord);
        }

        if (options?.audit) {
          const audId = `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
          tx.createIfAbsent('audit_logs_server', audId, {
            ...options.audit,
            targetId: enriched.id,
            detail: `${enriched.orderNumber} NGN ${enriched.totalAmount}${
              reservedPacksTotal ? ` reservedPacks=${reservedPacksTotal}` : ''
            }${suppressedLeads ? ` suppressedLeads=${suppressedLeads}` : ''}`,
          });
        }

        return { order: enriched, duplicate: false, suppressedLeads };
      });
    } catch (err) {
      if (err instanceof ConflictError && err.code === 'ALREADY_EXISTS') {
        // Re-read the winning reservation after conflict
        if (extDocId) {
          const win = await this.getByExternalOrderId(sourceDomain, order.externalOrderId!);
          if (win) return { order: win, duplicate: true, suppressedLeads: 0 };
        }
        if (idemDocId) {
          const win = await this.getByIdempotencyKey(order.idempotencyKey!, idemScope);
          if (win) return { order: win, duplicate: true, suppressedLeads: 0 };
        }
      }
      throw err;
    }
  }

  /**
   * Transactional update with live version & assignment conflict checks.
   * Automatically creates a durable Purchase tracking outbox entry ONLY when paymentStatus transitions to 'paid'.
   */
  public async updateTransactional(
    id: string,
    mutator: (existing: StoredOrderRecord) => Partial<StoredOrderRecord> | null,
    options?: { audit?: (updated: StoredOrderRecord, existing: StoredOrderRecord) => AuditEvent }
  ): Promise<StoredOrderRecord | null> {
    const db = this.requireBackend();
    return db.runTransaction<StoredOrderRecord | null>(async (tx) => {
      const existingDoc = await tx.get<StoredOrderRecord>('orders_server', id);
      if (!existingDoc) return null;
      const existing = existingDoc.data;

      const patch = mutator(existing);
      if (!patch) return existing;

      const nowIso = new Date().toISOString();
      const nextPaymentStatus = patch.paymentStatus ?? existing.paymentStatus;
      const collectedAmount =
        patch.collectedAmount !== undefined ? patch.collectedAmount : existing.collectedAmount ?? 0;
      const remittedAmount =
        patch.remittedAmount !== undefined ? patch.remittedAmount : existing.remittedAmount ?? 0;
      const agentBalanceDue = Math.max(0, Math.round(collectedAmount - remittedAmount));

      // STRICT RULE: Purchase event ID only exists once paymentStatus === 'paid' (delivery alone with unpaid is NOT enough!)
      const purchaseEventId =
        existing.trackingPurchaseEventId ||
        (nextPaymentStatus === 'paid'
          ? buildStablePurchaseEventId(existing.orderNumber)
          : undefined);

      const nextStatus = patch.status ?? existing.status;
      const nextAttempts = patch.deliveryAttempts ?? existing.deliveryAttempts ?? [];
      const nextTotalTripCost = nextAttempts.reduce((sum, a) => sum + (Number(a.cost) || 0), 0);

      // Strictly 0 until paymentStatus === 'paid' (deposit alone or failed/delivered unpaid is 0)
      const nextRecognizedRevenue = nextPaymentStatus === 'paid' ? existing.totalAmount : 0;

      const updated: StoredOrderRecord = {
        ...existing,
        ...patch,
        id: existing.id,
        orderNumber: existing.orderNumber,
        collectedAmount: Math.round(collectedAmount),
        remittedAmount: Math.round(remittedAmount),
        agentBalanceDue,
        recognizedRevenue: nextRecognizedRevenue,
        deliveryAttempts: nextAttempts,
        deliveryAttemptCount: nextAttempts.length,
        totalDeliveryTripCost: Math.round(nextTotalTripCost),
        trackingPurchaseEventId: purchaseEventId,
        crmVersion: (existing.crmVersion || 1) + 1,
        updatedAt: nowIso,
      };

      // Release reserved pack inventory ONCE on cancellation
      if (nextStatus === 'cancelled' && existing.status !== 'cancelled') {
        const resDoc = await tx.get<PackInventoryReservation>('inventory_reservations', id);
        if (resDoc && resDoc.data.status === 'reserved') {
          const releaseByProduct = new Map<string, number>();
          for (const item of resDoc.data.items || []) {
            releaseByProduct.set(
              item.productId,
              (releaseByProduct.get(item.productId) || 0) + (Number(item.packs) || 0)
            );
          }
          for (const [productId, packsToRelease] of releaseByProduct.entries()) {
            const invDoc = await tx.get<PackInventoryRecord>('inventory_packs', productId);
            if (invDoc && packsToRelease > 0) {
              tx.update(
                'inventory_packs',
                productId,
                {
                  ...invDoc.data,
                  availablePacks: invDoc.data.availablePacks + packsToRelease,
                  reservedPacks: Math.max(0, (invDoc.data.reservedPacks || 0) - packsToRelease),
                  updatedAt: nowIso,
                },
                invDoc.updateTime
              );
            }
          }
          tx.update(
            'inventory_reservations',
            id,
            { ...resDoc.data, status: 'released', updatedAt: nowIso },
            resDoc.updateTime
          );
          updated.inventoryStatus = 'released';
        }
      }

      // Transition reserved packs to deducted when paid and delivered
      if (
        nextStatus === 'delivered' &&
        nextPaymentStatus === 'paid' &&
        updated.inventoryStatus === 'reserved'
      ) {
        const resDoc = await tx.get<PackInventoryReservation>('inventory_reservations', id);
        if (resDoc && resDoc.data.status === 'reserved') {
          const deductByProduct = new Map<string, number>();
          for (const item of resDoc.data.items || []) {
            deductByProduct.set(
              item.productId,
              (deductByProduct.get(item.productId) || 0) + (Number(item.packs) || 0)
            );
          }
          for (const [productId, packsToDeduct] of deductByProduct.entries()) {
            const invDoc = await tx.get<PackInventoryRecord>('inventory_packs', productId);
            if (invDoc && packsToDeduct > 0) {
              tx.update(
                'inventory_packs',
                productId,
                {
                  ...invDoc.data,
                  totalPacks: Math.max(0, invDoc.data.totalPacks - packsToDeduct),
                  reservedPacks: Math.max(0, (invDoc.data.reservedPacks || 0) - packsToDeduct),
                  updatedAt: nowIso,
                },
                invDoc.updateTime
              );
            }
          }
          tx.update(
            'inventory_reservations',
            id,
            { ...resDoc.data, status: 'deducted', updatedAt: nowIso },
            resDoc.updateTime
          );
          updated.inventoryStatus = 'deducted';
        }
      }

      tx.update('orders_server', id, updated, existingDoc.updateTime);

      // Enqueue Purchase outbox entry durably when payment becomes verified 'paid'
      if (nextPaymentStatus === 'paid' && existing.paymentStatus !== 'paid' && purchaseEventId) {
        const existingOutbox = await tx.get<TrackingOutboxRecord>('tracking_outbox', purchaseEventId);
        if (!existingOutbox) {
          tx.createIfAbsent('tracking_outbox', purchaseEventId, {
            id: purchaseEventId,
            eventId: purchaseEventId,
            eventType: 'Purchase',
            orderId: updated.id,
            orderNumber: updated.orderNumber,
            sourceDomain: updated.sourceDomain || 'boricart.com.ng',
            value: updated.totalAmount,
            currency: 'NGN',
            status: 'pending',
            attempts: 0,
            maxAttempts: 5,
            createdAt: nowIso,
            updatedAt: nowIso,
          } satisfies TrackingOutboxRecord);
        }
      }

      if (options?.audit) {
        const audId = `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
        tx.createIfAbsent('audit_logs_server', audId, options.audit(updated, existing));
      }

      return updated;
    });
  }

  public async deleteAtomic(
    id: string,
    options?: { audit?: (deleted: boolean) => AuditEvent }
  ): Promise<boolean> {
    const db = this.requireBackend();
    return db.runTransaction<boolean>(async (tx) => {
      const existingDoc = await tx.get<StoredOrderRecord>('orders_server', id);
      if (!existingDoc) {
        if (options?.audit) {
          const audId = `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
          tx.createIfAbsent('audit_logs_server', audId, options.audit(false));
        }
        return false;
      }
      const existing = existingDoc.data;
      // Release active pack reservation if deleting an uncancelled reserved order
      const resDoc = await tx.get<PackInventoryReservation>('inventory_reservations', id);
      if (resDoc && resDoc.data.status === 'reserved') {
        const nowIso = new Date().toISOString();
        const releaseByProduct = new Map<string, number>();
        for (const item of resDoc.data.items || []) {
          releaseByProduct.set(
            item.productId,
            (releaseByProduct.get(item.productId) || 0) + (Number(item.packs) || 0)
          );
        }
        for (const [productId, packsToRelease] of releaseByProduct.entries()) {
          const invDoc = await tx.get<PackInventoryRecord>('inventory_packs', productId);
          if (invDoc && packsToRelease > 0) {
            tx.update(
              'inventory_packs',
              productId,
              {
                ...invDoc.data,
                availablePacks: invDoc.data.availablePacks + packsToRelease,
                reservedPacks: Math.max(0, (invDoc.data.reservedPacks || 0) - packsToRelease),
                updatedAt: nowIso,
              },
              invDoc.updateTime
            );
          }
        }
        tx.delete('inventory_reservations', id);
      }

      tx.delete('orders_server', id);
      if (existing.orderNumber) {
        tx.delete('orders_number', deterministicDocId([existing.orderNumber.toUpperCase()]));
      }
      if (existing.idempotencyKey) {
        tx.delete(
          'orders_idempotency',
          deterministicDocId([existing.sourceDomain || 'boricart.com.ng', existing.idempotencyKey])
        );
      }
      if (existing.externalOrderId && existing.sourceDomain) {
        tx.delete(
          'orders_external',
          deterministicDocId([existing.sourceDomain, existing.externalOrderId])
        );
      }
      if (options?.audit) {
        const audId = `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
        tx.createIfAbsent('audit_logs_server', audId, options.audit(true));
      }
      return true;
    });
  }

  // =================== PURCHASE TRACKING OUTBOX (PAID ONLY, CLAIM/CONFIRM/RETRY) ===================

  public async listTrackingOutbox(limit = 200): Promise<TrackingOutboxRecord[]> {
    const db = this.requireBackend();
    const docs = await db.listDocuments<TrackingOutboxRecord>('tracking_outbox', {
      maxDocs: Math.min(Math.max(1, limit), 1000),
    });
    return docs
      .map((d) => d.data)
      .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
  }

  public async claimPurchaseEvent(
    orderId: string,
    actor: string,
    options?: { leaseMs?: number; nowMs?: number; audit?: AuditEvent }
  ): Promise<ClaimPurchaseOutboxResult> {
    const db = this.requireBackend();
    const nowMs = options?.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const leaseMs = options?.leaseMs ?? 120_000;

    return db.runTransaction<ClaimPurchaseOutboxResult>(async (tx) => {
      const orderDoc = await tx.get<StoredOrderRecord>('orders_server', orderId);
      if (!orderDoc) {
        return { status: 'ineligible', error: 'Order not found.' };
      }
      const order = orderDoc.data;
      if (order.paymentStatus !== 'paid') {
        return {
          status: 'ineligible',
          error: 'Purchase conversion requires verified payment (paymentStatus === "paid"). Delivery alone while unpaid is not eligible.',
        };
      }

      const eventId = order.trackingPurchaseEventId || buildStablePurchaseEventId(order.orderNumber);
      const outboxDoc = await tx.get<TrackingOutboxRecord>('tracking_outbox', eventId);
      const current = outboxDoc?.data;

      if (current?.status === 'sent') {
        return { status: 'already_sent', outbox: current };
      }
      if (
        current?.status === 'claimed' &&
        typeof current.claimLeaseUntilMs === 'number' &&
        current.claimLeaseUntilMs > nowMs
      ) {
        return { status: 'currently_claimed', outbox: current };
      }
      if (
        current?.status === 'failed_retryable' &&
        typeof current.nextRetryAtMs === 'number' &&
        current.nextRetryAtMs > nowMs
      ) {
        return { status: 'not_ready_retry', outbox: current };
      }

      const next: TrackingOutboxRecord = {
        id: eventId,
        eventId,
        eventType: 'Purchase',
        orderId: order.id,
        orderNumber: order.orderNumber,
        sourceDomain: order.sourceDomain || 'boricart.com.ng',
        value: order.totalAmount,
        currency: 'NGN',
        status: 'claimed',
        attempts: (current?.attempts || 0) + 1,
        maxAttempts: current?.maxAttempts || 5,
        claimedBy: actor,
        claimedAt: nowIso,
        claimLeaseUntilMs: nowMs + leaseMs,
        createdAt: current?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      if (outboxDoc) {
        tx.update('tracking_outbox', eventId, next, outboxDoc.updateTime);
      } else {
        tx.createIfAbsent('tracking_outbox', eventId, next);
      }

      if (options?.audit) {
        const audId = `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
        tx.createIfAbsent('audit_logs_server', audId, {
          ...options.audit,
          targetId: order.id,
          detail: `claim ${eventId} attempt=${next.attempts}`,
        });
      }

      return { status: 'claimed', outbox: next };
    });
  }

  public async confirmPurchaseEventSent(
    orderId: string,
    confirmationRef?: string,
    options?: { audit?: AuditEvent }
  ): Promise<TrackingOutboxRecord | null> {
    const db = this.requireBackend();
    const nowIso = new Date().toISOString();

    return db.runTransaction<TrackingOutboxRecord | null>(async (tx) => {
      const orderDoc = await tx.get<StoredOrderRecord>('orders_server', orderId);
      if (!orderDoc) return null;
      const order = orderDoc.data;
      if (order.paymentStatus !== 'paid') {
        throw new ConflictError(
          'Cannot confirm Purchase event for an unpaid order.',
          'ORDER_UNPAID'
        );
      }

      const eventId = order.trackingPurchaseEventId || buildStablePurchaseEventId(order.orderNumber);
      const outboxDoc = await tx.get<TrackingOutboxRecord>('tracking_outbox', eventId);
      const current = outboxDoc?.data;

      if (current?.status === 'sent') {
        return current;
      }

      const sentRecord: TrackingOutboxRecord = {
        id: eventId,
        eventId,
        eventType: 'Purchase',
        orderId: order.id,
        orderNumber: order.orderNumber,
        sourceDomain: order.sourceDomain || 'boricart.com.ng',
        value: order.totalAmount,
        currency: 'NGN',
        status: 'sent',
        attempts: Math.max(1, current?.attempts || 1),
        maxAttempts: current?.maxAttempts || 5,
        claimedBy: current?.claimedBy,
        claimedAt: current?.claimedAt,
        sentAt: nowIso,
        confirmationRef: confirmationRef?.slice(0, 120),
        createdAt: current?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      if (outboxDoc) {
        tx.update('tracking_outbox', eventId, sentRecord, outboxDoc.updateTime);
      } else {
        tx.createIfAbsent('tracking_outbox', eventId, sentRecord);
      }

      tx.update(
        'orders_server',
        order.id,
        {
          ...order,
          trackingPurchaseEventId: eventId,
          trackingPurchaseFiredAt: order.trackingPurchaseFiredAt || nowIso,
          updatedAt: nowIso,
        },
        orderDoc.updateTime
      );

      if (options?.audit) {
        const audId = `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
        tx.createIfAbsent('audit_logs_server', audId, {
          ...options.audit,
          targetId: order.id,
          detail: `sent ${eventId}`,
        });
      }

      return sentRecord;
    });
  }

  public async recordPurchaseEventFailure(
    orderId: string,
    errorMessage: string,
    options?: { retryDelayMs?: number; nowMs?: number }
  ): Promise<TrackingOutboxRecord | null> {
    const db = this.requireBackend();
    const nowMs = options?.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();

    return db.runTransaction<TrackingOutboxRecord | null>(async (tx) => {
      const orderDoc = await tx.get<StoredOrderRecord>('orders_server', orderId);
      if (!orderDoc) return null;
      const order = orderDoc.data;
      const eventId = order.trackingPurchaseEventId || buildStablePurchaseEventId(order.orderNumber);
      const outboxDoc = await tx.get<TrackingOutboxRecord>('tracking_outbox', eventId);
      if (!outboxDoc) return null;
      if (outboxDoc.data.status === 'sent') return outboxDoc.data;

      const attempts = outboxDoc.data.attempts || 1;
      const backoffMs = options?.retryDelayMs ?? Math.min(30 * 60_000, 15_000 * Math.pow(2, attempts - 1));
      const updated: TrackingOutboxRecord = {
        ...outboxDoc.data,
        status: 'failed_retryable',
        claimLeaseUntilMs: undefined,
        nextRetryAtMs: nowMs + backoffMs,
        lastError: String(errorMessage || 'Dispatch failed').slice(0, 240),
        updatedAt: nowIso,
      };
      tx.update('tracking_outbox', eventId, updated, outboxDoc.updateTime);
      return updated;
    });
  }

  // =================== CONSENT-BASED ABANDONED ORDER RECOVERY ===================

  public async upsertAbandonedLead(
    input: Omit<
      StoredAbandonedLeadRecord,
      | 'id'
      | 'attemptCount'
      | 'followupAttempts'
      | 'createdAt'
      | 'updatedAt'
      | 'optOutTokenHash'
      | 'optOutTokenHashes'
      | 'dedupeKey'
    >,
    options: { nowIso?: string; audit?: AuditEvent } = {}
  ): Promise<{ lead: StoredAbandonedLeadRecord; optOutToken: string; deduplicated: boolean }> {
    const db = this.requireBackend();
    const nowIso = options.nowIso || new Date().toISOString();
    const dedupeKey = `${input.sourceDomain}:${input.phoneHash}:${input.productId || 'cart'}`;
    const leadId = `lead-${deterministicDocId([dedupeKey]).slice(0, 32)}`;

    return db.runTransaction(async (tx) => {
      const existingDoc = await tx.get<StoredAbandonedLeadRecord>('abandoned_leads', leadId);
      const phoneIdxDoc = await tx.get<{ leadIds: string[] }>(
        'abandoned_phone_index',
        input.phoneHash
      );
      const optOutToken = generateLookupToken();
      const newHash = hashLookupToken(optOutToken);

      if (
        existingDoc &&
        existingDoc.data.status !== 'opted_out' &&
        existingDoc.data.status !== 'suppressed_converted' &&
        existingDoc.data.status !== 'expired'
      ) {
        const existing = existingDoc.data;
        const prevHashes = Array.isArray(existing.optOutTokenHashes)
          ? existing.optOutTokenHashes
          : [existing.optOutTokenHash];
        const updated: StoredAbandonedLeadRecord = {
          ...existing,
          customerFirstName: input.customerFirstName || existing.customerFirstName,
          customerName: input.customerName || existing.customerName,
          phone: input.phone || existing.phone,
          whatsappNumber: input.whatsappNumber || existing.whatsappNumber,
          state: input.state || existing.state,
          productName: input.productName || existing.productName,
          packageId: input.packageId || existing.packageId,
          packageTitle: input.packageTitle || existing.packageTitle,
          estimatedValue: input.estimatedValue ?? existing.estimatedValue,
          consentTimestamp: input.consentTimestamp,
          consentVersion: input.consentVersion,
          consentTextHash: input.consentTextHash,
          expiresAt: input.expiresAt,
          optOutTokenHash: newHash,
          optOutTokenHashes: [newHash, ...prevHashes].slice(0, 3),
          attemptCount: (existing.attemptCount || 1) + 1,
          updatedAt: nowIso,
        };
        tx.update('abandoned_leads', leadId, updated, existingDoc.updateTime);

        const ids = new Set(phoneIdxDoc?.data?.leadIds || []);
        ids.add(leadId);
        if (phoneIdxDoc) {
          tx.update(
            'abandoned_phone_index',
            input.phoneHash,
            { leadIds: Array.from(ids), updatedAt: nowIso },
            phoneIdxDoc.updateTime
          );
        } else {
          tx.createIfAbsent('abandoned_phone_index', input.phoneHash, {
            leadIds: Array.from(ids),
            updatedAt: nowIso,
          });
        }

        if (options.audit) {
          const audId = `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
          tx.createIfAbsent('audit_logs_server', audId, {
            ...options.audit,
            targetId: leadId,
            detail: `consent=${input.consentVersion} dedup=true`,
          });
        }
        return { lead: updated, optOutToken, deduplicated: true };
      }

      const created: StoredAbandonedLeadRecord = {
        ...input,
        id: leadId,
        attemptCount: 1,
        followupAttempts: 0,
        status: 'pending_followup',
        dedupeKey,
        optOutTokenHash: newHash,
        optOutTokenHashes: [newHash],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      if (existingDoc) {
        tx.update('abandoned_leads', leadId, created, existingDoc.updateTime);
      } else {
        tx.createIfAbsent('abandoned_leads', leadId, created);
      }

      const ids = new Set(phoneIdxDoc?.data?.leadIds || []);
      ids.add(leadId);
      if (phoneIdxDoc) {
        tx.update(
          'abandoned_phone_index',
          input.phoneHash,
          { leadIds: Array.from(ids), updatedAt: nowIso },
          phoneIdxDoc.updateTime
        );
      } else {
        tx.createIfAbsent('abandoned_phone_index', input.phoneHash, {
          leadIds: Array.from(ids),
          updatedAt: nowIso,
        });
      }

      if (options.audit) {
        const audId = `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
        tx.createIfAbsent('audit_logs_server', audId, {
          ...options.audit,
          targetId: leadId,
          detail: `consent=${input.consentVersion} dedup=false`,
        });
      }
      return { lead: created, optOutToken, deduplicated: false };
    });
  }

  public async optOutAbandonedLeadByToken(
    leadId: string,
    token: string,
    options?: { audit?: AuditEvent }
  ): Promise<boolean> {
    const db = this.requireBackend();
    return db.runTransaction<boolean>(async (tx) => {
      const leadDoc = await tx.get<StoredAbandonedLeadRecord>('abandoned_leads', leadId);
      if (!leadDoc) return false;
      const lead = leadDoc.data;
      const candidateHashes: string[] = Array.isArray(lead.optOutTokenHashes)
        ? lead.optOutTokenHashes
        : [lead.optOutTokenHash];
      const matched = candidateHashes.some((h) => verifyLookupToken(token, h));
      if (!matched) return false;

      const nowIso = new Date().toISOString();
      const updated: StoredAbandonedLeadRecord = {
        ...lead,
        status: 'opted_out',
        customerFirstName: 'Redacted',
        customerName: undefined,
        phone: undefined,
        whatsappNumber: undefined,
        optedOutAt: nowIso,
        contactPurgedAt: nowIso,
        updatedAt: nowIso,
      };
      tx.update('abandoned_leads', leadId, updated, leadDoc.updateTime);

      if (lead.phoneHash) {
        const phoneIdx = await tx.get<{ leadIds: string[] }>('abandoned_phone_index', lead.phoneHash);
        if (phoneIdx) {
          const remaining = (phoneIdx.data.leadIds || []).filter((id) => id !== leadId);
          if (remaining.length === 0) {
            tx.delete('abandoned_phone_index', lead.phoneHash);
          } else {
            tx.update(
              'abandoned_phone_index',
              lead.phoneHash,
              { leadIds: remaining, updatedAt: nowIso },
              phoneIdx.updateTime
            );
          }
        }
      }

      if (options?.audit) {
        const audId = `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
        tx.createIfAbsent('audit_logs_server', audId, options.audit);
      }
      return true;
    });
  }

  /**
   * Actually redacts expired contact fields on disk/Firestore and hard-deletes tombstones
   * older than hardDeleteAfterDays (default 30 days after expiry purge).
   */
  public async purgeExpiredAbandonedLeads(
    nowMs = Date.now(),
    hardDeleteAfterDays = 30
  ): Promise<{ redactedCount: number; hardDeletedCount: number }> {
    const db = this.requireBackend();
    const docs = await db.listDocuments<StoredAbandonedLeadRecord>('abandoned_leads', {
      maxDocs: 2000,
    });
    const nowIso = new Date(nowMs).toISOString();
    const hardDeleteCutoffMs = nowMs - Math.max(1, hardDeleteAfterDays) * 24 * 60 * 60 * 1000;
    let redactedCount = 0;
    let hardDeletedCount = 0;

    for (const d of docs) {
      const lead = d.data;
      const expMs = new Date(lead.expiresAt).getTime();
      const purgedMs = lead.contactPurgedAt ? new Date(lead.contactPurgedAt).getTime() : NaN;

      if (
        (lead.status === 'expired' || lead.status === 'opted_out') &&
        Number.isFinite(purgedMs) &&
        purgedMs <= hardDeleteCutoffMs
      ) {
        await db.deleteDocument('abandoned_leads', lead.id);
        hardDeletedCount += 1;
        continue;
      }

      if (
        (lead.status === 'pending_followup' || lead.status === 'contacted') &&
        Number.isFinite(expMs) &&
        expMs <= nowMs
      ) {
        await db.runTransaction(async (tx) => {
          const fresh = await tx.get<StoredAbandonedLeadRecord>('abandoned_leads', lead.id);
          if (!fresh) return;
          if (fresh.data.status !== 'pending_followup' && fresh.data.status !== 'contacted') return;

          tx.update(
            'abandoned_leads',
            lead.id,
            {
              ...fresh.data,
              status: 'expired',
              customerFirstName: 'Redacted',
              customerName: undefined,
              phone: undefined,
              whatsappNumber: undefined,
              contactPurgedAt: nowIso,
              updatedAt: nowIso,
            },
            fresh.updateTime
          );

          if (fresh.data.phoneHash) {
            const idx = await tx.get<{ leadIds: string[] }>(
              'abandoned_phone_index',
              fresh.data.phoneHash
            );
            if (idx) {
              const remaining = (idx.data.leadIds || []).filter((id) => id !== lead.id);
              if (remaining.length === 0) {
                tx.delete('abandoned_phone_index', fresh.data.phoneHash);
              } else {
                tx.update(
                  'abandoned_phone_index',
                  fresh.data.phoneHash,
                  { leadIds: remaining, updatedAt: nowIso },
                  idx.updateTime
                );
              }
            }
          }
        });
        redactedCount += 1;
      }
    }

    return { redactedCount, hardDeletedCount };
  }

  public async listAbandonedLeads(filter?: {
    status?: AbandonedLeadStatus;
    sourceDomain?: OrderSourceDomain;
    includeSuppressed?: boolean;
  }): Promise<StoredAbandonedLeadRecord[]> {
    const db = this.requireBackend();
    const docs = await db.listDocuments<StoredAbandonedLeadRecord>('abandoned_leads', {
      maxDocs: 1000,
    });
    const nowMs = Date.now();
    return docs
      .map((d) => d.data)
      .filter((l) => {
        // Never expose contact fields of past-expiry leads even before scheduled cleanup runs
        if (
          (l.status === 'pending_followup' || l.status === 'contacted') &&
          new Date(l.expiresAt).getTime() <= nowMs
        ) {
          l.status = 'expired';
          l.phone = undefined;
          l.whatsappNumber = undefined;
          l.customerName = undefined;
        }
        if (filter?.status && l.status !== filter.status) return false;
        if (filter?.sourceDomain && l.sourceDomain !== filter.sourceDomain) return false;
        if (!filter?.status && !filter?.includeSuppressed) {
          if (l.status === 'expired' || l.status === 'opted_out') return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
  }

  public async getAbandonedLeadById(id: string): Promise<StoredAbandonedLeadRecord | null> {
    const db = this.requireBackend();
    const doc = await db.getDocument<StoredAbandonedLeadRecord>('abandoned_leads', id);
    return doc ? doc.data : null;
  }

  public async updateAbandonedLead(
    id: string,
    patch: Partial<
      Pick<
        StoredAbandonedLeadRecord,
        | 'status'
        | 'notes'
        | 'assignedAgentUid'
        | 'assignedAgentName'
        | 'lastContactedAt'
        | 'lastContactedBy'
        | 'followupAttempts'
      >
    >,
    options?: { audit?: AuditEvent }
  ): Promise<StoredAbandonedLeadRecord | null> {
    const db = this.requireBackend();
    return db.runTransaction<StoredAbandonedLeadRecord | null>(async (tx) => {
      const doc = await tx.get<StoredAbandonedLeadRecord>('abandoned_leads', id);
      if (!doc) return null;
      const existing = doc.data;
      const nowIso = new Date().toISOString();
      const updated: StoredAbandonedLeadRecord = {
        ...existing,
        ...patch,
        updatedAt: nowIso,
      };
      if (updated.status === 'opted_out') {
        updated.customerFirstName = 'Redacted';
        updated.customerName = undefined;
        updated.phone = undefined;
        updated.whatsappNumber = undefined;
        updated.optedOutAt = updated.optedOutAt || nowIso;
        updated.contactPurgedAt = updated.contactPurgedAt || nowIso;
      }
      tx.update('abandoned_leads', id, updated, doc.updateTime);

      if (updated.status === 'opted_out' && existing.phoneHash) {
        const idx = await tx.get<{ leadIds: string[] }>('abandoned_phone_index', existing.phoneHash);
        if (idx) {
          const remaining = (idx.data.leadIds || []).filter((lid) => lid !== id);
          if (remaining.length === 0) {
            tx.delete('abandoned_phone_index', existing.phoneHash);
          } else {
            tx.update(
              'abandoned_phone_index',
              existing.phoneHash,
              { leadIds: remaining, updatedAt: nowIso },
              idx.updateTime
            );
          }
        }
      }

      if (options?.audit) {
        const audId = `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
        tx.createIfAbsent('audit_logs_server', audId, options.audit);
      }
      return updated;
    });
  }

  // =================== ATOMIC DURABLE WEBHOOK NONCE RESERVATION ===================

  /**
   * Atomically reserves a webhook replay nonce in durable storage.
   * Returns true if newly reserved (or previously expired and safely recycled);
   * returns false if already reserved and still valid (replay detected across all instances & restarts).
   */
  public async reserveNonce(
    nonceKey: string,
    ttlMs: number,
    nowMs = Date.now()
  ): Promise<boolean> {
    const db = this.requireBackend();
    const docId = deterministicDocId([nonceKey]);
    const expiresAtMs = nowMs + Math.max(10_000, ttlMs);

    try {
      return await db.runTransaction<boolean>(async (tx) => {
        const existing = await tx.get<{ expiresAtMs: number }>('webhook_nonces', docId);
        if (existing && Number(existing.data.expiresAtMs) > nowMs) {
          return false;
        }
        const record = {
          nonceHash: docId,
          expiresAtMs,
          expiresAt: new Date(expiresAtMs).toISOString(),
          createdAt: new Date(nowMs).toISOString(),
        };
        if (existing) {
          tx.update('webhook_nonces', docId, record, existing.updateTime);
        } else {
          tx.createIfAbsent('webhook_nonces', docId, record);
        }
        return true;
      });
    } catch (err) {
      if (err instanceof ConflictError && err.code === 'ALREADY_EXISTS') {
        return false;
      }
      throw err;
    }
  }

  public async purgeExpiredNonces(nowMs = Date.now()): Promise<number> {
    const db = this.requireBackend();
    const docs = await db.listDocuments<{ expiresAtMs: number }>('webhook_nonces', {
      maxDocs: 2000,
    });
    let deleted = 0;
    for (const d of docs) {
      if (Number(d.data.expiresAtMs) <= nowMs) {
        await db.deleteDocument('webhook_nonces', d.id);
        deleted += 1;
      }
    }
    return deleted;
  }

  // =================== APPEND-ONLY DURABLE AUDIT LOG (NO RAW PII) ===================

  public async appendAudit(event: AuditEvent): Promise<void> {
    const db = this.requireBackend();
    const audId = `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    await db.runTransaction(async (tx) => {
      tx.createIfAbsent('audit_logs_server', audId, event);
    });
  }

  public async getAuditEvents(limit = 100): Promise<AuditEvent[]> {
    const db = this.requireBackend();
    const docs = await db.listDocuments<AuditEvent>('audit_logs_server', {
      maxDocs: Math.min(Math.max(1, limit * 2), 1000),
    });
    return docs
      .map((d) => d.data)
      .sort((a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime())
      .slice(0, Math.min(Math.max(1, limit), 500));
  }
}

/**
 * Sliding-window rate limiter for abuse protection.
 * NOTE: Per-instance best-effort throttling; complement with edge/WAF rate limiting in multi-instance production.
 */
export class RateLimiter {
  private readonly buckets = new Map<string, number[]>();

  public check(key: string, maxRequests: number, windowMs: number): {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
  } {
    const now = Date.now();
    const cutoff = now - windowMs;
    const prev = this.buckets.get(key) || [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= maxRequests) {
      const oldest = active[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      this.buckets.set(key, active);
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }

    active.push(now);
    this.buckets.set(key, active);

    if (this.buckets.size > 5000) {
      for (const [k, list] of this.buckets.entries()) {
        const filtered = list.filter((ts) => ts > cutoff);
        if (filtered.length === 0) this.buckets.delete(k);
        else this.buckets.set(k, filtered);
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - active.length),
      retryAfterSeconds: 0,
    };
  }
}

export function getClientIp(req: { ip?: string; headers: Record<string, any> }): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}
