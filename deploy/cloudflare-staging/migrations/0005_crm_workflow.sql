-- Additive, idempotent workflow tables. Never replaces or deletes existing orders.
CREATE TABLE IF NOT EXISTS crm_staff (
  email TEXT PRIMARY KEY REFERENCES staff_admins(email),
  workflow_role TEXT NOT NULL CHECK(workflow_role IN ('closer','delivery_agent')),
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS crm_order_workflows (
  order_id TEXT PRIMARY KEY REFERENCES orders(id),
  stage TEXT NOT NULL CHECK(stage IN ('pending','needs_review','contacted','unreachable','confirmed','scheduled','dispatched','delivered','cancelled','failed','returned')),
  closer_email TEXT REFERENCES crm_staff(email),
  agent_email TEXT REFERENCES crm_staff(email),
  next_followup_at TEXT,
  version INTEGER NOT NULL DEFAULT 0 CHECK(version >= 0),
  last_event_id TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS crm_order_history (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  at TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type IN ('created','imported','updated','comment')),
  stage_from TEXT,
  stage_to TEXT,
  payment_from TEXT,
  payment_to TEXT,
  closer_email TEXT,
  agent_email TEXT,
  comment TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL CHECK(version >= 0),
  UNIQUE(order_id,version)
);
CREATE INDEX IF NOT EXISTS idx_crm_workflow_closer ON crm_order_workflows(closer_email,stage);
CREATE INDEX IF NOT EXISTS idx_crm_workflow_agent ON crm_order_workflows(agent_email,stage);
CREATE INDEX IF NOT EXISTS idx_crm_history_order ON crm_order_history(order_id,version DESC);
