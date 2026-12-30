-- Separate stock locations and immutable movement ledger; no inferred opening quantities.
CREATE TABLE IF NOT EXISTS crm_stock_agents (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 state TEXT NOT NULL,
 city TEXT NOT NULL,
 phone TEXT NOT NULL DEFAULT '',
 staff_email TEXT UNIQUE REFERENCES staff_admins(email),
 created_at TEXT NOT NULL,
 created_by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS crm_stock_products (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL UNIQUE,
 unit TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS crm_stock_balances (
 agent_id TEXT NOT NULL REFERENCES crm_stock_agents(id),
 product_id TEXT NOT NULL REFERENCES crm_stock_products(id),
 available INTEGER NOT NULL DEFAULT 0 CHECK(available>=0),
 reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved>=0),
 incoming INTEGER NOT NULL DEFAULT 0 CHECK(incoming>=0),
 dispatched INTEGER NOT NULL DEFAULT 0 CHECK(dispatched>=0),
 delivered INTEGER NOT NULL DEFAULT 0 CHECK(delivered>=0),
 returned_hub INTEGER NOT NULL DEFAULT 0 CHECK(returned_hub>=0),
 damaged INTEGER NOT NULL DEFAULT 0 CHECK(damaged>=0),
 version INTEGER NOT NULL DEFAULT 0,
 last_movement_id TEXT,
 updated_at TEXT NOT NULL,
 PRIMARY KEY(agent_id,product_id)
);
CREATE TABLE IF NOT EXISTS crm_stock_movements (
 id TEXT PRIMARY KEY,
 request_id TEXT NOT NULL UNIQUE,
 agent_id TEXT NOT NULL REFERENCES crm_stock_agents(id),
 product_id TEXT NOT NULL REFERENCES crm_stock_products(id),
 kind TEXT NOT NULL CHECK(kind IN ('opening_stock','stock_sent','stock_received','transfer_cancel','reserve','release_reservation','dispatch','dispatch_direct','delivered','customer_return','return_after_delivery','hub_return','damaged','correction_in','correction_out')),
 quantity INTEGER NOT NULL CHECK(quantity>0),
 order_id TEXT REFERENCES orders(id),
 comment TEXT NOT NULL,
 at TEXT NOT NULL,
 actor_email TEXT NOT NULL,
 actor_name TEXT NOT NULL,
 available_after INTEGER NOT NULL,
 reserved_after INTEGER NOT NULL,
 incoming_after INTEGER NOT NULL,
 dispatched_after INTEGER NOT NULL,
 version INTEGER NOT NULL,
 UNIQUE(agent_id,product_id,version)
);
CREATE INDEX IF NOT EXISTS idx_crm_stock_moves_at ON crm_stock_movements(at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_stock_moves_agent ON crm_stock_movements(agent_id,product_id,at DESC);
INSERT OR IGNORE INTO crm_stock_products(id,name,unit,created_at) VALUES
('quickwipe','QuickWipe Shoe Cleaning Wipes','packs',datetime('now')),
('motion-light','Rechargeable Motion Sensor Cabinet Light','lights',datetime('now')),
('smartkid','SmartKid 2-in-1 Learning Kit','kits',datetime('now')),
('sp6','SP6 Teethwhitening','tubes',datetime('now')),
('kitchen-wipes','Kitchen Cleaning Wipes','packs',datetime('now')),
('usb-lamp','Portable USB LED Lamp','units',datetime('now')),
('magiccopy','MagicCopy Handwriting Set','sets',datetime('now')),
('tongue-scraper','Tongue Scraper','units',datetime('now'));
-- HR membership explicitly separates HR from operational staff and owner permissions.
CREATE TABLE IF NOT EXISTS crm_hr_staff (
 email TEXT PRIMARY KEY REFERENCES staff_admins(email),
 created_at TEXT NOT NULL,
 created_by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS crm_staff_management_history (
 id TEXT PRIMARY KEY,
 staff_email TEXT NOT NULL,
 old_role TEXT,
 new_role TEXT NOT NULL,
 old_status TEXT,
 new_status TEXT NOT NULL,
 display_name TEXT NOT NULL,
 reason TEXT NOT NULL,
 actor_email TEXT NOT NULL,
 actor_name TEXT NOT NULL,
 at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_crm_staff_management_history_at ON crm_staff_management_history(at DESC);
