-- Boricart Cloudflare D1 Additive Migration 0002: Catalog, Categories, Offers & Bundle Components
-- IDEMPOTENT: Uses IF NOT EXISTS everywhere. Safe to apply multiple times.
-- STRICTLY ADDITIVE: Leaves all 8 existing tables in schema.sql completely UNMODIFIED:
--   orders, inventory_packs, inventory_reservations, abandoned_leads,
--   webhook_nonces, tracking_outbox, staff_admins, audit_logs.
--
-- Apply on staging D1 ONLY after backup/verification:
--   npx wrangler d1 execute boricart-staging-db --remote --file=deploy/cloudflare-staging/migrations/0002_catalog_and_bundles.sql

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  icon_name TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_categories_status_sort
  ON categories (status, sort_order);

CREATE TABLE IF NOT EXISTS catalog_products (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  offer_type TEXT NOT NULL CHECK (offer_type IN ('single', 'bundle', 'tiered')),
  product_type TEXT NOT NULL DEFAULT 'physical' CHECK (product_type IN ('physical', 'bundle', 'digital')),
  category_id TEXT REFERENCES categories (id),
  category_name TEXT NOT NULL DEFAULT '',
  short_description TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  specifications TEXT NOT NULL DEFAULT '',
  usage_instructions TEXT NOT NULL DEFAULT '',
  headline TEXT,
  problem TEXT,
  solution TEXT,
  benefits_json TEXT NOT NULL DEFAULT '[]',
  faqs_json TEXT NOT NULL DEFAULT '[]',
  guarantee_text TEXT,
  main_image TEXT NOT NULL DEFAULT '',
  images_json TEXT NOT NULL DEFAULT '[]',
  video_url TEXT,
  regular_price INTEGER NOT NULL CHECK (regular_price > 0),
  promotional_price INTEGER CHECK (promotional_price IS NULL OR promotional_price > 0),
  cost_price INTEGER NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
  ad_spend INTEGER NOT NULL DEFAULT 0 CHECK (ad_spend >= 0),
  offline_price INTEGER CHECK (offline_price IS NULL OR offline_price >= 0),
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  stock_unit TEXT NOT NULL DEFAULT 'unit' CHECK (stock_unit IN ('unit', 'pack', 'tube')),
  stock_status TEXT NOT NULL DEFAULT 'in_stock' CHECK (stock_status IN ('in_stock', 'low_stock', 'out_of_stock')),
  is_free_delivery INTEGER NOT NULL DEFAULT 0 CHECK (is_free_delivery IN (0, 1)),
  delivery_discount_percent INTEGER NOT NULL DEFAULT 0 CHECK (delivery_discount_percent >= 0 AND delivery_discount_percent <= 100),
  reviews_json TEXT NOT NULL DEFAULT '[]',
  sales_page_config_json TEXT NOT NULL DEFAULT '{}',
  crm_source_tag TEXT NOT NULL DEFAULT 'storefront_catalog',
  is_featured INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  published_at TEXT,
  published_by TEXT,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (promotional_price IS NULL OR promotional_price < regular_price)
);

CREATE INDEX IF NOT EXISTS idx_catalog_products_status_type
  ON catalog_products (status, offer_type);

CREATE INDEX IF NOT EXISTS idx_catalog_products_category
  ON catalog_products (category_id, status);

CREATE TABLE IF NOT EXISTS bundle_components (
  id TEXT PRIMARY KEY,
  bundle_product_id TEXT NOT NULL REFERENCES catalog_products (id) ON DELETE CASCADE,
  component_product_id TEXT NOT NULL REFERENCES catalog_products (id),
  component_sku TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  created_at TEXT NOT NULL,
  CHECK (bundle_product_id <> component_product_id),
  UNIQUE (bundle_product_id, component_product_id)
);

CREATE INDEX IF NOT EXISTS idx_bundle_components_bundle
  ON bundle_components (bundle_product_id);

CREATE INDEX IF NOT EXISTS idx_bundle_components_component
  ON bundle_components (component_product_id);

CREATE TABLE IF NOT EXISTS bundle_package_tiers (
  id TEXT PRIMARY KEY,
  bundle_product_id TEXT NOT NULL REFERENCES catalog_products (id) ON DELETE CASCADE,
  package_id TEXT NOT NULL,
  title TEXT NOT NULL,
  units INTEGER NOT NULL CHECK (units > 0),
  price_ngn INTEGER NOT NULL CHECK (price_ngn > 0),
  is_free_delivery INTEGER NOT NULL DEFAULT 1 CHECK (is_free_delivery IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (bundle_product_id, package_id)
);

CREATE INDEX IF NOT EXISTS idx_bundle_package_tiers_bundle
  ON bundle_package_tiers (bundle_product_id, sort_order);
