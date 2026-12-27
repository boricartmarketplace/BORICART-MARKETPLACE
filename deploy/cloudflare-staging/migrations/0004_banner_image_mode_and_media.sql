-- Boricart Cloudflare D1 Additive Migration 0004:
-- Full-Image Banner Mode (3.5:1 desktop + optional 16:9 mobile) & Bounded Staging Media Asset Store
--
-- STRICTLY ADDITIVE: Leaves all prior tables (schema.sql, 0002, 0003) intact with zero data loss.
-- For idempotent application on existing DBs where columns may already exist, use
-- applyHomepageSchemaMigrations(db) in homepage-admin.ts.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS staging_media_assets (
  id TEXT PRIMARY KEY,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg', 'image/webp')),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 768000),
  sha256 TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'banner_desktop' CHECK (purpose IN ('banner_desktop', 'banner_mobile', 'category', 'catalog')),
  original_filename TEXT NOT NULL DEFAULT '',
  alt_hint TEXT NOT NULL DEFAULT '',
  data_base64 TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_staging_media_created
  ON staging_media_assets (created_at DESC);

ALTER TABLE homepage_banners ADD COLUMN render_mode TEXT NOT NULL DEFAULT 'full_image';
ALTER TABLE homepage_banners ADD COLUMN mobile_image_url TEXT NOT NULL DEFAULT '';
