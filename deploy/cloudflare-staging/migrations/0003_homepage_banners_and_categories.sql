-- Boricart Cloudflare D1 Additive Migration 0003: Dynamic Homepage Banners & Category Merchandising
-- IDEMPOTENT: Uses IF NOT EXISTS everywhere for new tables and indexes.
-- For additive columns on `categories`, use applyHomepageSchemaMigrations(db) in homepage-admin.ts
-- which checks PRAGMA table_info(categories) before executing each ALTER TABLE so repeated runs
-- are 100% safe and never throw duplicate-column errors.
--
-- STRICTLY ADDITIVE: Leaves all 8 original schema.sql tables AND all 4 catalog tables from
-- 0002_catalog_and_bundles.sql intact with zero data loss.
--
-- Apply on staging D1 ONLY after 0002_catalog_and_bundles.sql:
--   npx wrangler d1 execute boricart-staging-db --remote --file=deploy/cloudflare-staging/migrations/0003_homepage_banners_and_categories.sql

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS homepage_banners (
  id TEXT PRIMARY KEY,
  heading TEXT NOT NULL,
  subheading TEXT NOT NULL DEFAULT '',
  eyebrow TEXT NOT NULL DEFAULT '',
  cta_label TEXT NOT NULL DEFAULT 'View Details',
  image_url TEXT NOT NULL DEFAULT '',
  image_alt TEXT NOT NULL DEFAULT '',
  theme_preset TEXT NOT NULL DEFAULT 'gold' CHECK (theme_preset IN ('gold', 'teal', 'coral', 'sage', 'charcoal', 'custom')),
  bg_color TEXT,
  fg_color TEXT,
  accent_color TEXT,
  btn_bg_color TEXT,
  btn_fg_color TEXT,
  target_type TEXT NOT NULL CHECK (target_type IN ('product', 'bundle', 'category', 'shop')),
  target_ref TEXT NOT NULL DEFAULT '',
  is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  published_at TEXT,
  published_by TEXT,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_homepage_banners_status_sort
  ON homepage_banners (status, is_enabled, sort_order);

-- Additive merchandising columns on `categories` (run once on fresh 0002 DB;
-- existing DBs safely handled by ensureCategoryMerchandisingColumns in catalog-admin.ts):
ALTER TABLE categories ADD COLUMN theme_preset TEXT NOT NULL DEFAULT 'gold';
ALTER TABLE categories ADD COLUMN bg_color TEXT;
ALTER TABLE categories ADD COLUMN fg_color TEXT;
ALTER TABLE categories ADD COLUMN image_alt TEXT NOT NULL DEFAULT '';
ALTER TABLE categories ADD COLUMN is_visible INTEGER NOT NULL DEFAULT 1;
ALTER TABLE categories ADD COLUMN updated_by TEXT;
