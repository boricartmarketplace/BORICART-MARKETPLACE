-- Standalone Boricart native forms, isolated from legacy checkout.
CREATE TABLE IF NOT EXISTS crm_public_forms (
 slug TEXT PRIMARY KEY,
 product TEXT NOT NULL,
 packages_json TEXT NOT NULL,
 payment_policy TEXT NOT NULL,
 pixel_id TEXT NOT NULL DEFAULT '',
 active INTEGER NOT NULL DEFAULT 0 CHECK(active IN(0,1)),
 version INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL,
 updated_by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS crm_native_requests (
 request_id TEXT PRIMARY KEY,
 fingerprint TEXT NOT NULL,
 dedupe_key TEXT NOT NULL UNIQUE,
 order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
 event_id TEXT NOT NULL UNIQUE,
 slug TEXT NOT NULL REFERENCES crm_public_forms(slug),
 measurement_consent INTEGER NOT NULL CHECK(measurement_consent IN(0,1)),
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS crm_native_rate (
 rate_key TEXT PRIMARY KEY,
 attempts INTEGER NOT NULL CHECK(attempts>=1),
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_crm_native_rate_expiry ON crm_native_rate(expires_at);
INSERT OR IGNORE INTO crm_public_forms(slug,product,packages_json,payment_policy,pixel_id,active,updated_at,updated_by) VALUES
('quickwipe','QuickWipe Shoe Cleaning Wipes','[{"id":"5","title":"5 packs","units":5,"price":22000},{"id":"10","title":"10 packs","units":10,"price":32000},{"id":"20","title":"20 packs","units":20,"price":42000}]','quickwipe','1152555734070907',0,datetime('now'),'initial setup'),
('motion-light','Rechargeable Motion Sensor Cabinet Light','[{"id":"4","title":"4 lights + FREE USB lamp","units":4,"price":28500},{"id":"5","title":"5 lights + FREE USB lamp","units":5,"price":35000},{"id":"6","title":"6 lights + FREE USB lamp","units":6,"price":42000}]','pod','1153925990847433',0,datetime('now'),'initial setup'),
('sp6','SP6 Teethwhitening','[{"id":"3","title":"3 tubes","units":3,"price":23000},{"id":"6","title":"6 tubes + 2 free tongue scrapers (while available)","units":6,"price":34000},{"id":"10","title":"10 tubes + 3 free tongue scrapers (while available)","units":10,"price":44000}]','pod','1408733500887945',0,datetime('now'),'initial setup'),
('smartkid','SmartKid 2-in-1 Learning Kit','[{"id":"1","title":"1 kit (reader + writing pad)","units":1,"price":29500},{"id":"2","title":"2 kits + 1 free MagicCopy set","units":2,"price":45000},{"id":"3","title":"3 kits + 2 free MagicCopy sets","units":3,"price":65000}]','pod','',0,datetime('now'),'initial setup'),
('kitchen-wipes','Kitchen Cleaning Wipes','[{"id":"3","title":"3 packs","units":3,"price":22000},{"id":"7","title":"7 packs","units":7,"price":32000},{"id":"16","title":"16 packs","units":16,"price":42000}]','pod','',0,datetime('now'),'draft pricing');
