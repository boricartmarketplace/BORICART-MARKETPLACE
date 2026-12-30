-- Owner-only cash expense ledger. No existing orders or financial fields are overwritten.
CREATE TABLE IF NOT EXISTS crm_expenses (
 id TEXT PRIMARY KEY,
 request_id TEXT NOT NULL UNIQUE,
 expense_date TEXT NOT NULL,
 category TEXT NOT NULL CHECK(category IN ('product','delivery','packaging','advertising','refund','other')),
 amount_kobo INTEGER NOT NULL CHECK(amount_kobo>0),
 product TEXT NOT NULL DEFAULT '',
 order_id TEXT REFERENCES orders(id),
 description TEXT NOT NULL,
 recorded_at TEXT NOT NULL,
 recorded_by TEXT NOT NULL,
 voided_at TEXT,
 voided_by TEXT,
 void_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_crm_expenses_date ON crm_expenses(expense_date,category);
