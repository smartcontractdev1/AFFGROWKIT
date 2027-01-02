//! Anonymous diagnostics queue. Counts only. No message, email, Ads id, or path is stored.
//! Event names match gateway/gateway/telemetry_catalog.py. Add a name in both places.

use crate::db::Db;
use crate::domain::Result;
use chrono::{Duration, NaiveDate, Utc};
use serde_json::{json, Value};
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const EVENTS: &[&str] = &[
    "ads_connect",
    "app_open",
    "budget_change",
    "campaign_create",
    "campaign_status",
    "campaign_sync",
    "commission_import",
    "export",
    "keyword_lookup",
    "language_en",
    "language_vi",
    "sign_in",
    "update_install",
];

const COMMANDS: &[&str] = &[
    "account_web",
    "accounts",
    "bootstrap",
    "brake_days",
    "campaign_budget",
    "campaign_report",
    "campaign_status",
    "change_program_status",
    "commission_add",
    "commission_delete",
    "create_campaign",
    "create_program",
    "create_search_campaign",
    "csv_inspect",
    "delete_program",
    "delete_project",
    "desktop_begin",
    "desktop_cancel",
    "desktop_poll",
    "disconnect",
    "export",
    "gateway",
    "get_program",
    "get_setting",
    "google_begin",
    "google_cancel",
    "google_poll",
    "import_commit",
    "import_preview",
    "install_update",
    "keyword_metrics",
    "link_brake",
    "list_accounts",
    "list_programs",
    "logout",
    "mock_scenario",
    "panic",
    "refresh_account",
    "remove_local_data",
    "save_project",
    "select_account",
    "set_campaign_status",
    "set_daily_budget",
    "set_end_date",
    "set_setting",
    "snapshot",
    "sync",
    "telemetry_consent",
    "ui",
    "update_program",
];

const KEEP_DAYS: i64 = 30;
static LAST_DB: Mutex<Option<PathBuf>> = Mutex::new(None);

pub fn install_panic_hook() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if let Some(path) = remembered() {
            on_panic_at(&path, &info.to_string());
        }
        previous(info);
    }));
}

pub fn remember_db(path: &Path) {
    if let Ok(mut slot) = LAST_DB.lock() {
        *slot = Some(path.to_path_buf());
    }
}

fn remembered() -> Option<PathBuf> {
    LAST_DB.lock().ok().and_then(|slot| slot.clone())
}

/// Writes the panic text to a local log and queues code=panic, command=panic.
/// The queued row does not contain the panic text.
pub fn on_panic_at(db_path: &Path, message: &str) {
    if let Some(dir) = db_path.parent() {
        if let Ok(mut file) = OpenOptions::new()
            .create(true)
            .append(true)
            .open(dir.join("panic.log"))
        {
            let _ = writeln!(file, "{message}");
        }
    }
    if let Ok(db) = Db::open(db_path) {
        let _ = bump_error(&db, &today(), "panic", "panic");
    }
}

pub fn install_id(dir: &Path) -> Result<String> {
    let path = dir.join("install_id");
    if let Ok(existing) = std::fs::read_to_string(&path) {
        let id = existing.trim();
        if uuid_v4(id) {
            return Ok(id.to_string());
        }
    }
    let id = uuid::Uuid::new_v4().to_string();
    std::fs::write(path, &id)?;
    Ok(id)
}

pub fn clear_queue(db: &Db) -> Result<()> {
    db.conn.execute("DELETE FROM telemetry_queue", [])?;
    Ok(())
}

pub fn bump_event(db: &Db, day: &str, name: &str) -> Result<()> {
    if !consented(db) || !EVENTS.contains(&name) {
        return Ok(());
    }
    bump(db, day, "event", name, "", "")
}

pub fn bump_error(db: &Db, day: &str, code: &str, command: &str) -> Result<()> {
    if !consented(db) || !valid_code(code) || !allowed_command(command) {
        return Ok(());
    }
    bump(db, day, "error", "", code, command)
}

pub fn event_for(action: &str, value: &Value) -> Option<&'static str> {
    match action {
        "sync" => Some("campaign_sync"),
        "keyword_metrics" => Some("keyword_lookup"),
        "create_campaign" => Some("campaign_create"),
        "campaign_status" => Some("campaign_status"),
        "campaign_budget" => Some("budget_change"),
        "import_commit" => Some("commission_import"),
        "export" => Some("export"),
        "desktop_poll" if value.get("signed_in").and_then(|v| v.as_bool()) == Some(true) => {
            Some("sign_in")
        }
        "google_poll" if value.get("status").and_then(|v| v.as_str()) == Some("done") => {
            Some("ads_connect")
        }
        _ => None,
    }
}

pub struct DayReport {
    pub day: String,
    pub body: Value,
}

/// Past days only, oldest first, at most 20. Drops rows older than 30 days.
pub fn pending_reports(db: &Db, dir: &Path, today: &str) -> Result<Vec<DayReport>> {
    let cutoff = date_shift(today, -KEEP_DAYS)?;
    db.conn
        .execute("DELETE FROM telemetry_queue WHERE day < ?1", [cutoff])?;
    let mut stmt = db
        .conn
        .prepare("SELECT DISTINCT day FROM telemetry_queue WHERE day < ?1 ORDER BY day LIMIT 20")?;
    let days = stmt
        .query_map([today], |row| row.get::<_, String>(0))?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    let install = install_id(dir)?;
    let version = env!("CARGO_PKG_VERSION");
    let os = if cfg!(target_os = "macos") {
        "macos"
    } else {
        "windows"
    };
    let mut reports = Vec::new();
    for day in days {
        let mut events = Vec::new();
        let mut errors = Vec::new();
        let mut rows = db
            .conn
            .prepare("SELECT kind, name, code, command, count FROM telemetry_queue WHERE day=?1")?;
        let mapped = rows.query_map([&day], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, i64>(4)?,
            ))
        })?;
        for row in mapped {
            let (kind, name, code, command, count) = row?;
            if kind == "event" {
                events.push(json!({"name": name, "count": count}));
            } else {
                errors.push(json!({"code": code, "command": command, "count": count}));
            }
        }
        reports.push(DayReport {
            day: day.clone(),
            body: json!({
                "install_id": install,
                "app_version": version,
                "os": os,
                "day": day,
                "events": events,
                "errors": errors,
            }),
        });
    }
    Ok(reports)
}

pub fn forget_day(db: &Db, day: &str) -> Result<()> {
    db.conn
        .execute("DELETE FROM telemetry_queue WHERE day=?1", [day])?;
    Ok(())
}

fn bump(db: &Db, day: &str, kind: &str, name: &str, code: &str, command: &str) -> Result<()> {
    db.conn.execute(
        "INSERT INTO telemetry_queue(day,kind,name,code,command,count) VALUES(?1,?2,?3,?4,?5,1)
         ON CONFLICT(day,kind,name,code,command) DO UPDATE SET count=MIN(count+1,10000)",
        [day, kind, name, code, command],
    )?;
    Ok(())
}

fn consented(db: &Db) -> bool {
    db.setting("telemetry.consent", "").ok().as_deref() == Some("yes")
}

fn allowed_command(command: &str) -> bool {
    COMMANDS.binary_search(&command).is_ok()
}

fn valid_code(code: &str) -> bool {
    let length = code.len();
    (1..=40).contains(&length)
        && code
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte == b'_')
}

fn uuid_v4(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() != 36 {
        return false;
    }
    let hex = |index: usize| bytes[index].is_ascii_hexdigit();
    bytes[14] == b'4'
        && matches!(bytes[19], b'8' | b'9' | b'a' | b'b')
        && [8, 13, 18, 23].iter().all(|index| bytes[*index] == b'-')
        && (0..36).all(|index| [8, 13, 18, 23].contains(&index) || hex(index))
}

fn today() -> String {
    Utc::now().date_naive().to_string()
}

fn date_shift(day: &str, delta: i64) -> Result<String> {
    let date =
        NaiveDate::parse_from_str(day, "%Y-%m-%d").map_err(|_| crate::domain::AppError::local())?;
    Ok((date + Duration::days(delta)).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn consented_db(dir: &Path) -> (Db, PathBuf) {
        let path = dir.join("workspace.sqlite3");
        let db = Db::open(&path).unwrap();
        db.set("telemetry.consent", "yes").unwrap();
        (db, path)
    }

    #[test]
    fn panic_log_keeps_the_text_and_the_row_does_not() {
        let temp = tempfile::tempdir().unwrap();
        let (db, path) = consented_db(temp.path());
        drop(db);
        on_panic_at(&path, "secret boom at campaign 999 hidden@example.test");
        let db = Db::open(&path).unwrap();
        let (code, command, count): (String, String, i64) = db
            .conn
            .query_row(
                "SELECT code, command, count FROM telemetry_queue",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!((code, command, count), ("panic".into(), "panic".into(), 1));
        let stored: String = db
            .conn
            .query_row(
                "SELECT day || kind || name || code || command || count FROM telemetry_queue",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert!(!stored.contains("secret"));
        assert!(!stored.contains("999"));
        assert!(!stored.contains('@'));
        let log = std::fs::read_to_string(temp.path().join("panic.log")).unwrap();
        assert!(log.contains("secret boom"));
        let tomorrow = (Utc::now().date_naive() + Duration::days(1)).to_string();
        let reports = pending_reports(&db, temp.path(), &tomorrow).unwrap();
        let text = reports[0].body.to_string();
        assert!(!text.contains("secret"));
        assert!(!text.contains("hidden@example.test"));
        assert!(!text.contains("message"));
        assert_eq!(sorted_keys(&reports[0].body), allowlisted_keys());
    }

    #[test]
    fn refusal_and_missing_consent_leave_nothing_to_send() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("workspace.sqlite3");
        let db = Db::open(&path).unwrap();
        bump_error(&db, "2020-01-01", "offline", "sync").unwrap();
        assert_eq!(count(&db), 0);
        db.set("telemetry.consent", "yes").unwrap();
        bump_error(&db, "2020-01-01", "offline", "sync").unwrap();
        bump_event(&db, "2020-01-01", "app_open").unwrap();
        assert_eq!(count(&db), 2);
        clear_queue(&db).unwrap();
        assert_eq!(count(&db), 0);
        let reports = pending_reports(&db, temp.path(), "2026-12-25").unwrap();
        assert!(reports.is_empty());
    }

    #[test]
    fn a_report_contains_only_allowlisted_fields() {
        let temp = tempfile::tempdir().unwrap();
        let (db, _) = consented_db(temp.path());
        db.conn
            .execute(
                "INSERT INTO programs(id,project_name,website_url,platform,notes,status) VALUES(1,'hidden@example.test','https://shop.test/secret-path','net','customer 1001 do not send this message','DRAFT')",
                [],
            )
            .unwrap();
        let day = (Utc::now().date_naive() - Duration::days(2)).to_string();
        bump_event(&db, &day, "campaign_sync").unwrap();
        bump_error(&db, &day, "invalid_request", "brake_days").unwrap();
        let reports =
            pending_reports(&db, temp.path(), &Utc::now().date_naive().to_string()).unwrap();
        assert_eq!(reports.len(), 1);
        let body = &reports[0].body;
        let text = body.to_string();
        for leaked in [
            "hidden@example.test",
            "secret-path",
            "customer 1001",
            "do not send",
            "message",
        ] {
            assert!(!text.contains(leaked), "{leaked} leaked into {text}");
        }
        assert_eq!(sorted_keys(body), allowlisted_keys());
        assert!(uuid_v4(body["install_id"].as_str().unwrap()));
        assert_eq!(body["events"][0]["name"], "campaign_sync");
        assert_eq!(body["errors"][0]["code"], "invalid_request");
        assert_eq!(body["errors"][0]["command"], "brake_days");
        assert!(body["errors"][0].get("message").is_none());
        let _: Value = body.clone();
    }

    fn allowlisted_keys() -> Vec<String> {
        ["app_version", "day", "errors", "events", "install_id", "os"]
            .into_iter()
            .map(str::to_string)
            .collect()
    }

    fn sorted_keys(body: &Value) -> Vec<String> {
        let mut keys = body
            .as_object()
            .unwrap()
            .keys()
            .cloned()
            .collect::<Vec<_>>();
        keys.sort();
        keys
    }

    #[test]
    fn catalogs_stay_sorted_for_lookup() {
        let mut events = EVENTS.to_vec();
        events.sort_unstable();
        assert_eq!(events, EVENTS);
        let mut commands = COMMANDS.to_vec();
        commands.sort_unstable();
        assert_eq!(commands, COMMANDS);
    }

    fn count(db: &Db) -> i64 {
        db.conn
            .query_row("SELECT COUNT(*) FROM telemetry_queue", [], |row| row.get(0))
            .unwrap()
    }
}
