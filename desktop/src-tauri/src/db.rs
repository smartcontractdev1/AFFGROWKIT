use crate::domain::*;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::path::Path;

pub struct Db {
    pub conn: Connection,
}
impl Db {
    pub fn open(path: &Path) -> Result<Self> {
        let mut conn = Connection::open(path)?;
        conn.execute_batch(
            "PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;",
        )?;
        let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        if version > 1 {
            return Err(AppError::new(
                "database_version",
                "This workspace was created by a newer AffGrowKit version.",
            ));
        }
        if version < 1 {
            let tx = conn.transaction()?;
            tx.execute_batch(include_str!("../migrations/001_initial.sql"))?;
            tx.execute_batch("PRAGMA user_version=1;")?;
            tx.commit()?;
        }
        Ok(Self { conn })
    }
    pub fn setting(&self, key: &str, default: &str) -> Result<String> {
        Ok(self
            .conn
            .query_row("SELECT value FROM settings WHERE key=?", [key], |r| {
                r.get(0)
            })
            .optional()?
            .unwrap_or(default.into()))
    }
    pub fn set(&self, key: &str, value: &str) -> Result<()> {
        self.conn.execute("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",params![key,value])?;
        Ok(())
    }
    pub fn selection(&self) -> Result<Option<Account>> {
        let s: Option<String> = self
            .conn
            .query_row(
                "SELECT account_json FROM google_selection WHERE id=1",
                [],
                |r| r.get(0),
            )
            .optional()?;
        s.map(|s| serde_json::from_str(&s).map_err(Into::into))
            .transpose()
    }
    pub fn select(&self, a: &Account) -> Result<()> {
        self.conn.execute("INSERT INTO google_selection(id,account_json) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET account_json=excluded.account_json",[serde_json::to_string(a)?])?;
        Ok(())
    }
    pub fn projects(&self) -> Result<Vec<Project>> {
        let mut q = self.conn.prepare(
            "SELECT id,name,program_url,network,commission_notes FROM projects ORDER BY name",
        )?;
        let rows = q.query_map([], |r| {
            Ok(Project {
                id: r.get(0)?,
                name: r.get(1)?,
                program_url: r.get(2)?,
                network: r.get(3)?,
                commission_notes: r.get(4)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }
    pub fn save_project(&self, p: &Value) -> Result<()> {
        let name = p["name"].as_str().unwrap_or("").trim();
        let url = p["program_url"].as_str().unwrap_or("").trim();
        if name.is_empty() || name.chars().count() > 150 {
            return Err(AppError::invalid(
                "Project name must contain 1–150 characters.",
            ));
        }
        if !url.is_empty() {
            let u = reqwest::Url::parse(url)
                .map_err(|_| AppError::invalid("Enter a valid program URL."))?;
            if !matches!(u.scheme(), "http" | "https")
                || !u.username().is_empty()
                || u.password().is_some()
            {
                return Err(AppError::invalid("Program URL must use HTTP or HTTPS."));
            }
        }
        self.conn.execute("INSERT INTO projects(id,name,program_url,network,commission_notes) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,program_url=excluded.program_url,network=excluded.network,commission_notes=excluded.commission_notes",params![p["id"].as_i64(),name,url,p["network"].as_str().unwrap_or(""),p["commission_notes"].as_str().unwrap_or("")])?;
        Ok(())
    }
    pub fn campaign(&self, customer: &str, id: &str) -> Result<Campaign> {
        let raw: String = self
            .conn
            .query_row(
                "SELECT report_json FROM campaigns WHERE customer_id=? AND campaign_id=?",
                params![customer, id],
                |r| r.get(0),
            )
            .optional()?
            .ok_or_else(|| {
                AppError::new(
                    "not_found",
                    "Campaign not found in this account. Sync first.",
                )
            })?;
        Ok(serde_json::from_str(&raw)?)
    }
    pub fn update_campaign(&self, customer: &str, c: &Campaign) -> Result<()> {
        self.conn.execute(
            "UPDATE campaigns SET report_json=? WHERE customer_id=? AND campaign_id=?",
            params![serde_json::to_string(c)?, customer, c.campaign_id],
        )?;
        Ok(())
    }
    pub fn save_report(&mut self, customer: &str, report: &Report, days: i64) -> Result<()> {
        let tx = self.conn.transaction()?;
        for c in &report.campaigns {
            tx.execute("INSERT INTO campaigns(customer_id,campaign_id,report_json,brake_on) VALUES(?,?,?,0) ON CONFLICT(customer_id,campaign_id) DO UPDATE SET report_json=excluded.report_json",params![customer,c.campaign_id,serde_json::to_string(c)?])?;
            for d in &c.daily {
                tx.execute("INSERT INTO campaign_daily_metrics(customer_id,campaign_id,date,cost_micros,clicks,impressions) VALUES(?,?,?,?,?,?) ON CONFLICT(customer_id,campaign_id,date) DO UPDATE SET cost_micros=excluded.cost_micros,clicks=excluded.clicks,impressions=excluded.impressions",params![customer,c.campaign_id,d.date,d.cost_micros,d.clicks,d.impressions])?;
            }
        }
        tx.execute("INSERT INTO sync_runs(customer_id,completed_at,days,ok,error_code) VALUES(?,datetime('now'),?,1,NULL)",params![customer,days])?;
        tx.commit()?;
        self.set(&format!("report_days:{customer}"), &days.to_string())?;
        Ok(())
    }
    pub fn set_link_brake(
        &self,
        customer: &str,
        id: &str,
        project: Option<i64>,
        brake: bool,
    ) -> Result<()> {
        let n = self.conn.execute(
            "UPDATE campaigns SET project_id=?,brake_on=? WHERE customer_id=? AND campaign_id=?",
            params![project, brake, customer, id],
        )?;
        if n == 0 {
            return Err(AppError::new("not_found", "Campaign not found."));
        }
        Ok(())
    }
    pub fn campaign_views(&self, customer: &str, start: &str, end: &str) -> Result<Vec<Value>> {
        let mut stmt=self.conn.prepare("SELECT report_json,project_id,brake_on FROM campaigns WHERE customer_id=? ORDER BY campaign_id")?;
        let items = stmt
            .query_map([customer], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<i64>>(1)?,
                    r.get::<_, bool>(2)?,
                ))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        let mut out = Vec::new();
        for (raw, project, brake) in items {
            let c: Campaign = serde_json::from_str(&raw)?;
            let commission:Option<i64>=self.conn.query_row("SELECT SUM(amount_micros) FROM commissions WHERE customer_id=? AND campaign_id=? AND date>=? AND date<=?",params![customer,c.campaign_id,start,end],|r|r.get(0))?;
            let mut v = serde_json::to_value(&c)?;
            v["project_id"] = json!(project);
            v["brake_on"] = json!(brake);
            v["commission_micros"] = json!(commission);
            v["profit_micros"] = json!(profit(c.cost_micros, commission));
            out.push(v);
        }
        Ok(out)
    }
    pub fn commissions(&self, customer: &str) -> Result<Vec<Commission>> {
        let mut q=self.conn.prepare("SELECT id,campaign_id,date,amount_micros,note FROM commissions WHERE customer_id=? ORDER BY date DESC,id DESC")?;
        let rows = q.query_map([customer], |r| {
            Ok(Commission {
                id: r.get(0)?,
                campaign_id: r.get(1)?,
                date: r.get(2)?,
                amount_micros: r.get(3)?,
                note: r.get(4)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }
    pub fn import(&mut self, customer: &str, rows: &[ImportRow]) -> Result<()> {
        for r in rows {
            self.campaign(customer, &r.campaign_id)?;
            parse_date(&r.date)?;
        }
        let tx = self.conn.transaction()?;
        for r in rows {
            tx.execute("INSERT INTO commissions(customer_id,campaign_id,date,amount_micros,note) VALUES(?,?,?,?,?)",params![customer,r.campaign_id,r.date,r.amount_micros,r.note])?;
        }
        tx.commit()?;
        Ok(())
    }
    pub fn export(&self) -> Result<Value> {
        let mut data = json!({"schema_version":1,"exported_at":chrono::Utc::now().to_rfc3339()});
        for table in [
            "projects",
            "campaigns",
            "campaign_daily_metrics",
            "commissions",
            "google_selection",
            "settings",
            "sync_runs",
        ] {
            let mut stmt = self.conn.prepare(&format!("SELECT * FROM {table}"))?;
            let columns = stmt
                .column_names()
                .iter()
                .map(|s| s.to_string())
                .collect::<Vec<_>>();
            let mut rows = stmt.query([])?;
            let mut values = Vec::new();
            while let Some(row) = rows.next()? {
                let mut value = serde_json::Map::new();
                for (i, name) in columns.iter().enumerate() {
                    let v = match row.get_ref(i)? {
                        rusqlite::types::ValueRef::Null => Value::Null,
                        rusqlite::types::ValueRef::Integer(n) => json!(n),
                        rusqlite::types::ValueRef::Real(n) => json!(n),
                        rusqlite::types::ValueRef::Text(s) => json!(String::from_utf8_lossy(s)),
                        _ => Value::Null,
                    };
                    value.insert(name.clone(), v);
                }
                values.push(Value::Object(value));
            }
            data[table] = json!(values);
        }
        Ok(data)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn migrations_are_versioned_and_idempotent() {
        let temp = tempfile::tempdir().unwrap();
        let p = temp.path().join("test.sqlite3");
        let db = Db::open(&p).unwrap();
        db.set("brake_days", "3").unwrap();
        drop(db);
        let db = Db::open(&p).unwrap();
        assert_eq!(db.setting("brake_days", "").unwrap(), "3");
        let count:i64=db.conn.query_row("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",[],|r|r.get(0)).unwrap();
        assert_eq!(count, 7);
    }
    #[test]
    fn import_is_atomic_and_profit_tracks_recorded_zero() {
        let mut db = Db::open(Path::new(":memory:")).unwrap();
        let c = Campaign {
            campaign_id: "1".into(),
            name: "Test".into(),
            status: "PAUSED".into(),
            channel: "SEARCH".into(),
            daily_budget_micros: Some(1),
            end_date: None,
            cost_micros: Some(5),
            clicks: None,
            impressions: None,
            avg_cpc_micros: None,
            daily: vec![],
        };
        db.save_report(
            "100",
            &Report {
                currency: "USD".into(),
                campaigns: vec![c],
            },
            30,
        )
        .unwrap();
        assert!(db
            .campaign_views("100", "2026-01-01", "2026-12-31")
            .unwrap()[0]["profit_micros"]
            .is_null());
        db.import(
            "100",
            &[ImportRow {
                campaign_id: "1".into(),
                date: "2026-12-25".into(),
                amount_micros: 0,
                note: String::new(),
            }],
        )
        .unwrap();
        assert_eq!(
            db.campaign_views("100", "2026-01-01", "2026-12-31")
                .unwrap()[0]["profit_micros"],
            -5
        );
        assert!(db
            .import(
                "100",
                &[ImportRow {
                    campaign_id: "missing".into(),
                    date: "2026-12-25".into(),
                    amount_micros: 2,
                    note: String::new()
                }]
            )
            .is_err());
        assert_eq!(db.commissions("100").unwrap().len(), 1);
        assert!(db.commissions("other").unwrap().is_empty());
        let dump = db.export().unwrap().to_string();
        assert!(!dump.contains("token"));
    }
}
