-- Boricart $0 Free-Tier Staging Schema (Cloudflare D1 / SQLite)
-- Zero paid services, strict constraints, parameterized queries only.
-- Keep native bundle write routes locked closed until staging tests pass.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL UNIQUE,
  source_domain TEXT NOT NULL DEFAULT 'boricart.com.ng',
  offer_type TEXT NOT NULL CHECK (offer_type IN ('single', 'premium_bundle', 'offline')),
  offer_slug TEXT,
  crm_source_tag TEXT NOT NULL DEFAULT 'storefront_single',
  external_order_id TEXT,
  idempotency_key TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  whatsapp_number TEXT,
  email TEXT,
  state TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  delivery_address TEXT NOT NULL,
  items_json TEXT NOT NULL,
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
  delivery_fee INTEGER NOT NULL CHECK (delivery_fee >= 0),
  delivery_mode TEXT NOT NULL CHECK (delivery_mode IN ('flat_5000', 'free_threshold_25000', 'free_approved_bundle', 'offline_pickup')),
  total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  payment_method TEXT NOT NULL DEFAULT 'cod' CHECK (payment_method IN ('cod', 'bank_transfer', 'pos', 'cash')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid')),
  payment_term TEXT NOT NULL DEFAULT 'cod_full' CHECK (payment_term IN ('cod_full', 'deposit_required')),
  deposit_required INTEGER NOT NULL DEFAULT 0 CHECK (deposit_required IN (0, 1)),
  deposit_status TEXT NOT NULL DEFAULT 'not_required' CHECK (deposit_status IN ('not_required', 'pending', 'confirmed')),
  deposit_amount INTEGER,
  dispatch_confirmation_required INTEGER NOT NULL DEFAULT 0 CHECK (dispatch_confirmation_required IN (0, 1)),
  dispatch_feasibility_note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'dispatched', 'delivered', 'cancelled', 'returned')),
  channel TEXT NOT NULL DEFAULT 'online' CHECK (channel IN ('online', 'offline')),
  sales_channel TEXT NOT NULL DEFAULT 'web_storefront',
  fulfillment_stage TEXT NOT NULL DEFAULT 'new_order',
  remittance_status TEXT NOT NULL DEFAULT 'pending' CHECK (remittance_status IN ('not_applicable', 'pending', 'partial', 'remitted')),
  collected_amount INTEGER NOT NULL DEFAULT 0 CHECK (collected_amount >= 0),
  remitted_amount INTEGER NOT NULL DEFAULT 0 CHECK (remitted_amount >= 0),
  agent_balance_due INTEGER NOT NULL DEFAULT 0 CHECK (agent_balance_due >= 0),
  recognized_revenue INTEGER NOT NULL DEFAULT 0 CHECK (recognized_revenue >= 0),
  cost_total INTEGER NOT NULL DEFAULT 0 CHECK (cost_total >= 0),
  inventory_reserved_packs INTEGER NOT NULL DEFAULT 0 CHECK (inventory_reserved_packs >= 0),
  inventory_status TEXT NOT NULL DEFAULT 'not_tracked' CHECK (inventory_status IN ('not_tracked', 'reserved', 'deducted', 'released')),
  phone_hash TEXT NOT NULL,
  lookup_token_hash TEXT NOT NULL,
  tracking_lead_event_id TEXT,
  tracking_purchase_event_id TEXT,
  notes TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (source_domain, idempotency_key)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_external_unique
  ON orders (source_domain, external_order_id)
  WHERE external_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_phone_hash ON orders (phone_hash);
CREATE INDEX IF NOT EXISTS idx_orders_offer_slug ON orders (offer_slug);
CREATE INDEX IF NOT EXISTS idx_orders_payment_status ON orders (payment_status);

CREATE TABLE IF NOT EXISTS inventory_packs (
  product_id TEXT PRIMARY KEY,
  stock_unit TEXT NOT NULL CHECK (stock_unit IN ('pack', 'tube', 'unit')),
  total_packs INTEGER NOT NULL CHECK (total_packs >= 0),
  available_packs INTEGER NOT NULL CHECK (available_packs >= 0),
  reserved_packs INTEGER NOT NULL CHECK (reserved_packs >= 0),
  packs_per_offer_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inventory_reservations (
  order_id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL,
  product_id TEXT NOT NULL,
  items_json TEXT NOT NULL,
  total_packs INTEGER NOT NULL CHECK (total_packs > 0),
  status TEXT NOT NULL CHECK (status IN ('reserved', 'released', 'deducted')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (product_id) REFERENCES inventory_packs (product_id)
);

CREATE TABLE IF NOT EXISTS abandoned_leads (
  id TEXT PRIMARY KEY,
  dedupe_key TEXT NOT NULL UNIQUE,
  source_domain TEXT NOT NULL DEFAULT 'boricart.com.ng',
  form_type TEXT NOT NULL DEFAULT 'checkout',
  customer_first_name TEXT,
  customer_name TEXT,
  phone TEXT,
  whatsapp_number TEXT,
  phone_hash TEXT NOT NULL,
  state TEXT,
  product_id TEXT NOT NULL,
  product_slug TEXT,
  offer_slug TEXT,
  crm_source_tag TEXT,
  package_id TEXT,
  package_title TEXT,
  estimated_value INTEGER NOT NULL DEFAULT 0 CHECK (estimated_value >= 0),
  consent_given INTEGER NOT NULL CHECK (consent_given = 1),
  consent_version TEXT NOT NULL DEFAULT 'v1',
  consent_timestamp TEXT NOT NULL,
  consent_text_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'new', 'contacted', 'converted', 'opted_out', 'expired')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  opt_out_token_hash TEXT NOT NULL,
  converted_order_number TEXT,
  converted_at TEXT,
  opted_out_at TEXT,
  contact_purged_at TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_abandoned_phone_status ON abandoned_leads (phone_hash, status);
CREATE INDEX IF NOT EXISTS idx_abandoned_product ON abandoned_leads (product_id, status);

CREATE TABLE IF NOT EXISTS webhook_nonces (
  nonce_key TEXT PRIMARY KEY,
  source_domain TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tracking_outbox (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL CHECK (event_type IN ('Lead', 'Purchase')),
  order_id TEXT NOT NULL,
  order_number TEXT NOT NULL,
  source_domain TEXT NOT NULL,
  value INTEGER NOT NULL CHECK (value >= 0),
  currency TEXT NOT NULL DEFAULT 'NGN',
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'suppressed_staging')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  sent_at TEXT,
  confirmation_ref TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (order_id, event_type)
);

CREATE INDEX IF NOT EXISTS idx_tracking_outbox_status ON tracking_outbox (status);

CREATE TABLE IF NOT EXISTS staff_admins (
  email TEXT PRIMARY KEY,
  uid TEXT,
  role TEXT NOT NULL CHECK (role IN ('overall_admin', 'store_keeper', 'order_dispatcher')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  display_name TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_uid TEXT,
  actor_email TEXT,
  actor_role TEXT,
  target_id TEXT,
  source_domain TEXT,
  ip TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('ok', 'rejected', 'error')),
  detail TEXT
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_at ON audit_logs (at DESC);
