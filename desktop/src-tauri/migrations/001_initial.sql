CREATE TABLE projects(id INTEGER PRIMARY KEY, name TEXT NOT NULL, program_url TEXT NOT NULL, network TEXT NOT NULL, commission_notes TEXT NOT NULL);
CREATE TABLE campaigns(customer_id TEXT NOT NULL, campaign_id TEXT NOT NULL, project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL, report_json TEXT NOT NULL, brake_on INTEGER NOT NULL DEFAULT 0 CHECK(brake_on IN (0,1)), PRIMARY KEY(customer_id,campaign_id));
CREATE TABLE campaign_daily_metrics(customer_id TEXT NOT NULL, campaign_id TEXT NOT NULL, date TEXT NOT NULL, cost_micros INTEGER, clicks INTEGER, impressions INTEGER, PRIMARY KEY(customer_id,campaign_id,date), FOREIGN KEY(customer_id,campaign_id) REFERENCES campaigns(customer_id,campaign_id) ON DELETE CASCADE);
CREATE TABLE commissions(id INTEGER PRIMARY KEY, customer_id TEXT NOT NULL, campaign_id TEXT NOT NULL, date TEXT NOT NULL, amount_micros INTEGER NOT NULL, note TEXT NOT NULL, FOREIGN KEY(customer_id,campaign_id) REFERENCES campaigns(customer_id,campaign_id) ON DELETE CASCADE);
CREATE INDEX commission_period ON commissions(customer_id,campaign_id,date);
CREATE TABLE google_selection(id INTEGER PRIMARY KEY CHECK(id=1), account_json TEXT NOT NULL);
CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE sync_runs(id INTEGER PRIMARY KEY, customer_id TEXT NOT NULL, completed_at TEXT NOT NULL, days INTEGER NOT NULL, ok INTEGER NOT NULL, error_code TEXT);
