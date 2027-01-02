//! Program rows. Every write goes through the lock and field rules in `programs`.

use crate::domain::{AppError, Project, Result};
use crate::programs::*;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;

const LIST_COLUMNS: &str = "id, project_name, domain, platform, niche, status, avg_commission_rate, commission_flat, avg_order_value, cookie_days, traffic_primary, cpc_primary";

pub fn legacy_projects(conn: &Connection) -> Result<Vec<Project>> {
    let mut query = conn.prepare(
        "SELECT id, project_name, IFNULL(website_url, ''), IFNULL(platform, ''), IFNULL(notes, '') FROM programs ORDER BY project_name",
    )?;
    let rows = query.query_map([], |row| {
        Ok(Project {
            id: row.get(0)?,
            name: row.get(1)?,
            program_url: row.get(2)?,
            network: row.get(3)?,
            commission_notes: row.get(4)?,
        })
    })?;
    Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
}

pub fn save_legacy(conn: &Connection, value: &Value) -> Result<()> {
    let name = value["name"].as_str().unwrap_or("").trim();
    if name.is_empty() || name.chars().count() > 150 {
        return Err(AppError::invalid(
            "Project name must contain 1–150 characters.",
        ));
    }
    let url = value["program_url"].as_str().unwrap_or("").trim();
    if !url.is_empty() {
        check_url(url)?;
    }
    let website = if url.is_empty() { None } else { Some(url) };
    let domain = program_domain(website);
    let platform = empty_to_none(value["network"].as_str().unwrap_or("").trim());
    let notes = empty_to_none(value["commission_notes"].as_str().unwrap_or("").trim());
    let id = value["id"].as_i64();
    if let Some(id) = id {
        let updated = conn.execute(
            "UPDATE programs SET project_name=?, website_url=?, domain=?, platform=?, notes=?, updated_at=datetime('now') WHERE id=?",
            params![name, website, domain, platform, notes, id],
        )?;
        if updated == 0 {
            conn.execute(
                "INSERT INTO programs(id, project_name, website_url, domain, platform, notes, status) VALUES(?,?,?,?,?,?, 'DRAFT')",
                params![id, name, website, domain, platform, notes],
            )
            .map_err(map_unique)?;
        }
    } else {
        conn.execute(
            "INSERT INTO programs(project_name, website_url, domain, platform, notes, status) VALUES(?,?,?,?,?, 'DRAFT')",
            params![name, website, domain, platform, notes],
        )
        .map_err(map_unique)?;
    }
    Ok(())
}

pub fn list_programs(conn: &Connection, query: &Value) -> Result<Value> {
    let status = optional_text(query, "status");
    let platform = optional_text(query, "platform");
    let niche = optional_text(query, "niche");
    let search = optional_text(query, "q").map(|text| escape_like(&text));
    let sort = sort_sql(query["sort"].as_str().unwrap_or("name"));
    let direction = if query["dir"].as_str() == Some("desc") {
        "DESC"
    } else {
        "ASC"
    };
    let page_size = query["page_size"].as_i64().unwrap_or(50).clamp(1, 100);
    let page = query["page"].as_i64().unwrap_or(1).max(1);
    let offset = (page - 1) * page_size;
    let where_sql = "WHERE (?1 IS NULL OR status = ?1) AND (?2 IS NULL OR platform = ?2) AND (?3 IS NULL OR niche = ?3) AND (?4 IS NULL OR project_name LIKE '%' || ?4 || '%' ESCAPE '\\' OR IFNULL(domain, '') LIKE '%' || ?4 || '%' ESCAPE '\\')";
    let total: i64 = conn.query_row(
        &format!("SELECT COUNT(*) FROM programs {where_sql}"),
        params![status, platform, niche, search],
        |row| row.get(0),
    )?;
    let sql = format!(
        "SELECT {LIST_COLUMNS}, (SELECT COUNT(*) FROM campaigns c WHERE c.project_id = programs.id) AS campaign_count FROM programs {where_sql} ORDER BY {sort} {direction}, id ASC LIMIT ?5 OFFSET ?6"
    );
    let mut statement = conn.prepare(&sql)?;
    let rows = statement.query_map(
        params![status, platform, niche, search, page_size, offset],
        |row| {
            let status: String = row.get(5)?;
            let campaign_count: i64 = row.get(12)?;
            let locked = fields_locked(&status, campaign_count > 0);
            Ok(json!({
                "id": row.get::<_, i64>(0)?,
                "project_name": row.get::<_, Option<String>>(1)?,
                "domain": row.get::<_, Option<String>>(2)?,
                "platform": row.get::<_, Option<String>>(3)?,
                "niche": row.get::<_, Option<String>>(4)?,
                "status": status.clone(),
                "avg_commission_rate": row.get::<_, Option<f64>>(6)?,
                "commission_flat": row.get::<_, Option<f64>>(7)?,
                "avg_order_value": row.get::<_, Option<f64>>(8)?,
                "cookie_days": row.get::<_, Option<i64>>(9)?,
                "traffic_primary": row.get::<_, Option<i64>>(10)?,
                "cpc_primary": row.get::<_, Option<f64>>(11)?,
                "campaign_count": campaign_count,
                "profit_micros": Value::Null,
                "hh_min": Value::Null,
                "cpc_breakeven": Value::Null,
                "locked": locked,
                "lock_reason": if locked { json!("program_locked") } else { Value::Null },
                "next_statuses": next_manual(&status),
            }))
        },
    )?;
    let items = rows.collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(json!({
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "counts": status_counts(conn)?,
        "networks": networks(conn)?,
        "always_editable": ALWAYS_EDITABLE,
        "statuses": STATUSES,
    }))
}

pub fn get_program(conn: &Connection, id: i64) -> Result<Value> {
    let mut value = read_program(conn, id)?;
    let status = value["status"].as_str().unwrap_or("").to_string();
    let campaign_count = campaign_count(conn, id)?;
    let locked = fields_locked(&status, campaign_count > 0);
    value["campaign_count"] = json!(campaign_count);
    value["locked"] = json!(locked);
    value["lock_reason"] = if locked {
        json!("program_locked")
    } else {
        Value::Null
    };
    value["next_statuses"] = json!(next_manual(&status));
    value["profit_micros"] = Value::Null;
    value["hh_min"] = Value::Null;
    value["cpc_breakeven"] = Value::Null;
    value["always_editable"] = json!(ALWAYS_EDITABLE);
    Ok(value)
}

pub fn create_program(conn: &Connection, payload: &Value) -> Result<Value> {
    let fields = object_fields(payload)?;
    let patch = map_err(normalize_patch(&fields))?;
    if !patch.contains_key("project_name") {
        return Err(AppError::new(
            "program_field",
            "Check the value of project_name.",
        ));
    }
    let mut patch = patch;
    let website = patch.get("website_url").and_then(|value| value.as_str());
    let domain = program_domain(website);
    let columns = patch.keys().cloned().collect::<Vec<_>>();
    let mut names = vec!["domain".to_string(), "status".to_string()];
    names.extend(columns.iter().cloned());
    let placeholders = vec!["?"; names.len()].join(", ");
    let sql = format!(
        "INSERT INTO programs({}) VALUES({placeholders})",
        names.join(", ")
    );
    let mut values = vec![sql_value(&json!(domain)), sql_value(&json!("DRAFT"))];
    for column in &columns {
        values.push(sql_value(&patch.remove(column).unwrap()));
    }
    conn.execute(&sql, rusqlite::params_from_iter(values.iter()))
        .map_err(map_unique)?;
    let id = conn.last_insert_rowid();
    get_program(conn, id)
}

pub fn update_program(conn: &Connection, payload: &Value) -> Result<Value> {
    let id = payload["id"]
        .as_i64()
        .ok_or_else(|| AppError::invalid("Select a program."))?;
    let current = read_program(conn, id)?;
    let fields = object_fields(payload)?;
    let patch = map_err(normalize_patch(&fields))?;
    let names = patch.keys().cloned().collect::<Vec<_>>();
    let locked = fields_locked(
        current["status"].as_str().unwrap_or(""),
        campaign_count(conn, id)? > 0,
    );
    map_err(manual_rejected(locked, &names))?;
    if patch.is_empty() {
        return get_program(conn, id);
    }
    write_patch(conn, id, &patch, current["website_url"].as_str())?;
    get_program(conn, id)
}

pub fn change_status(conn: &Connection, payload: &Value) -> Result<Value> {
    let id = payload["id"]
        .as_i64()
        .ok_or_else(|| AppError::invalid("Select a program."))?;
    let current = read_program(conn, id)?;
    let from = current["status"].as_str().unwrap_or("");
    let to = payload["status"].as_str().unwrap_or("");
    map_err(manual_transition(from, to))?;
    if to == "REJECTED" {
        let (code, reason) = map_err(require_reject(
            payload["reject_code"].as_str().unwrap_or(""),
            payload["reject_reason"].as_str().unwrap_or(""),
        ))?;
        conn.execute(
            "UPDATE programs SET status=?, reject_code=?, reject_reason=?, updated_at=datetime('now') WHERE id=?",
            params![to, code, reason, id],
        )?;
    } else {
        conn.execute(
            "UPDATE programs SET status=?, reject_code=NULL, reject_reason=NULL, updated_at=datetime('now') WHERE id=?",
            params![to, id],
        )?;
    }
    get_program(conn, id)
}

pub fn delete_program(conn: &Connection, id: i64) -> Result<()> {
    if campaign_count(conn, id)? > 0 {
        return Err(AppError::new(
            "program_has_campaigns",
            "Delete is available only when the program has no campaigns.",
        ));
    }
    let deleted = conn.execute("DELETE FROM programs WHERE id=?", [id])?;
    if deleted == 0 {
        return Err(AppError::new("program_not_found", "Program not found."));
    }
    Ok(())
}

pub fn refresh_program(conn: &Connection, id: i64) -> Result<()> {
    let status: Option<String> = conn
        .query_row("SELECT status FROM programs WHERE id=?", [id], |row| {
            row.get(0)
        })
        .optional()?;
    let Some(status) = status else {
        return Ok(());
    };
    let blocked = blocked_reason(conn, id)?;
    let facts = campaign_facts(conn, id)?;
    let pairs = facts
        .iter()
        .map(|(status, reason)| (status.as_str(), reason.as_deref()))
        .collect::<Vec<_>>();
    let decision = infer_status(&status, &pairs, false, blocked.as_deref());
    if let Some(next) = decision.to_status {
        if next != status {
            conn.execute(
                "UPDATE programs SET status=?, updated_at=datetime('now') WHERE id=?",
                params![next, id],
            )?;
        }
    }
    Ok(())
}

pub fn refresh_linked(conn: &Connection) -> Result<()> {
    let mut statement =
        conn.prepare("SELECT DISTINCT project_id FROM campaigns WHERE project_id IS NOT NULL")?;
    let ids = statement
        .query_map([], |row| row.get::<_, i64>(0))?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    for id in ids {
        refresh_program(conn, id)?;
    }
    Ok(())
}

fn write_patch(
    conn: &Connection,
    id: i64,
    patch: &BTreeMap<String, Value>,
    previous_url: Option<&str>,
) -> Result<()> {
    let mut assignments = Vec::new();
    let mut values = Vec::new();
    for (key, value) in patch {
        assignments.push(format!("{key}=?"));
        values.push(sql_value(value));
    }
    let website = if patch.contains_key("website_url") {
        patch["website_url"].as_str()
    } else {
        previous_url
    };
    assignments.push("domain=?".into());
    values.push(sql_value(&json!(program_domain(website))));
    assignments.push("updated_at=datetime('now')".into());
    values.push(rusqlite::types::Value::Integer(id));
    let sql = format!("UPDATE programs SET {} WHERE id=?", assignments.join(", "));
    conn.execute(&sql, rusqlite::params_from_iter(values.iter()))
        .map_err(map_unique)?;
    Ok(())
}

fn sql_value(value: &Value) -> rusqlite::types::Value {
    match value {
        Value::Null => rusqlite::types::Value::Null,
        Value::Bool(flag) => rusqlite::types::Value::Integer(if *flag { 1 } else { 0 }),
        Value::Number(number) => {
            if let Some(integer) = number.as_i64() {
                rusqlite::types::Value::Integer(integer)
            } else if let Some(real) = number.as_f64() {
                rusqlite::types::Value::Real(real)
            } else {
                rusqlite::types::Value::Null
            }
        }
        Value::String(text) => rusqlite::types::Value::Text(text.clone()),
        other => rusqlite::types::Value::Text(other.to_string()),
    }
}

fn read_program(conn: &Connection, id: i64) -> Result<Value> {
    let mut statement = conn.prepare("SELECT * FROM programs WHERE id=?")?;
    let mut rows = statement.query([id])?;
    let Some(row) = rows.next()? else {
        return Err(AppError::new("program_not_found", "Program not found."));
    };
    let mut value = Map::new();
    for index in 0..row.as_ref().column_count() {
        let name = row.as_ref().column_name(index)?.to_string();
        let cell = match row.get_ref(index)? {
            rusqlite::types::ValueRef::Null => Value::Null,
            rusqlite::types::ValueRef::Integer(number) => {
                if name == "ship_to_worldwide" {
                    json!(number != 0)
                } else {
                    json!(number)
                }
            }
            rusqlite::types::ValueRef::Real(number) => json!(number),
            rusqlite::types::ValueRef::Text(bytes) => {
                let text = String::from_utf8_lossy(bytes).to_string();
                if matches!(
                    name.as_str(),
                    "traffic_data"
                        | "secondary_keywords"
                        | "tier_cpc"
                        | "payout_methods"
                        | "ship_to_countries"
                        | "ship_excluded_countries"
                        | "regional_stores"
                        | "signup_options"
                        | "ads_banned_topics"
                        | "brandkw"
                        | "field_provenance"
                ) {
                    serde_json::from_str(&text).unwrap_or(Value::String(text))
                } else {
                    Value::String(text)
                }
            }
            _ => Value::Null,
        };
        value.insert(name, cell);
    }
    Ok(Value::Object(value))
}

fn campaign_count(conn: &Connection, id: i64) -> Result<i64> {
    Ok(conn.query_row(
        "SELECT COUNT(*) FROM campaigns WHERE project_id=?",
        [id],
        |row| row.get(0),
    )?)
}

fn campaign_facts(conn: &Connection, id: i64) -> Result<Vec<(String, Option<String>)>> {
    let mut statement = conn.prepare("SELECT report_json FROM campaigns WHERE project_id=?")?;
    let rows = statement.query_map([id], |row| row.get::<_, String>(0))?;
    let mut facts = Vec::new();
    for raw in rows {
        let raw = raw?;
        let status = serde_json::from_str::<Value>(&raw)
            .ok()
            .and_then(|value| value["status"].as_str().map(str::to_string))
            .unwrap_or_else(|| "PAUSED".into());
        let (lifecycle, reason) = fact_from_ads_status(&status);
        facts.push((lifecycle.to_string(), reason.map(str::to_string)));
    }
    Ok(facts)
}

fn blocked_reason(conn: &Connection, id: i64) -> Result<Option<String>> {
    let (closed, banned): (Option<String>, Option<String>) = conn.query_row(
        "SELECT affiliate_closed_at, ads_banned_at FROM programs WHERE id=?",
        [id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    if closed.is_some() {
        return Ok(Some("affiliate_closed".into()));
    }
    if banned.is_some() {
        return Ok(Some("ads_banned".into()));
    }
    Ok(None)
}

fn status_counts(conn: &Connection) -> Result<Value> {
    let mut counts = Map::new();
    for status in STATUSES {
        counts.insert(status.into(), json!(0));
    }
    let mut statement = conn.prepare("SELECT status, COUNT(*) FROM programs GROUP BY status")?;
    let rows = statement.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
    })?;
    for row in rows {
        let (status, count) = row?;
        counts.insert(status, json!(count));
    }
    Ok(Value::Object(counts))
}

fn networks(conn: &Connection) -> Result<Vec<String>> {
    let mut statement = conn.prepare(
        "SELECT DISTINCT platform FROM programs WHERE platform IS NOT NULL AND platform != '' ORDER BY platform COLLATE NOCASE",
    )?;
    let rows = statement.query_map([], |row| row.get::<_, String>(0))?;
    Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
}

fn object_fields(payload: &Value) -> Result<Map<String, Value>> {
    payload["fields"]
        .as_object()
        .cloned()
        .ok_or_else(|| AppError::invalid("Program fields are missing."))
}

fn optional_text(query: &Value, key: &str) -> Option<String> {
    query[key]
        .as_str()
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_string)
}

fn escape_like(text: &str) -> String {
    text.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

fn sort_sql(sort: &str) -> &'static str {
    match sort {
        "domain" => "domain COLLATE NOCASE",
        "status" => "status",
        "platform" => "platform COLLATE NOCASE",
        "niche" => "niche COLLATE NOCASE",
        "commission" => "COALESCE(avg_commission_rate, commission_flat)",
        "aov" => "avg_order_value",
        "cookie" => "cookie_days",
        "searches" => "traffic_primary",
        "cpc" => "cpc_primary",
        "campaigns" => "campaign_count",
        _ => "project_name COLLATE NOCASE",
    }
}

fn empty_to_none(text: &str) -> Option<&str> {
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

fn check_url(url: &str) -> Result<()> {
    let parsed =
        reqwest::Url::parse(url).map_err(|_| AppError::invalid("Enter a valid program URL."))?;
    if !matches!(parsed.scheme(), "http" | "https")
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err(AppError::invalid("Program URL must use HTTP or HTTPS."));
    }
    Ok(())
}

fn map_unique(error: rusqlite::Error) -> AppError {
    let text = error.to_string();
    if text.contains("UNIQUE") {
        AppError::new(
            "program_url_taken",
            "Another program already uses this website URL.",
        )
    } else {
        AppError::local()
    }
}

fn map_err<T>(result: std::result::Result<T, ProgramError>) -> Result<T> {
    result.map_err(|error| match error {
        ProgramError::Transition => {
            AppError::new("program_transition", "That status change is not allowed.")
        }
        ProgramError::RejectRequired => AppError::new(
            "program_reject_required",
            "A rejected program needs a reason code and a note.",
        ),
        ProgramError::Field(name) => {
            AppError::new("program_field", &format!("Check the value of {name}."))
        }
        ProgramError::Locked(name) => AppError::new(
            "program_locked",
            &format!("This program is locked. {name} cannot be changed."),
        ),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Db;
    use std::path::Path;
    use std::time::Instant;

    fn db() -> Db {
        Db::open(Path::new(":memory:")).unwrap()
    }

    #[test]
    fn lock_and_transitions_guard_every_write() {
        let db = db();
        let created = create_program(
            &db.conn,
            &json!({"fields": {"project_name": "Shop", "website_url": "https://www.Shop.example/path", "platform": "Impact"}}),
        )
        .unwrap();
        assert_eq!(created["domain"], "shop.example");
        assert_eq!(created["status"], "DRAFT");
        let id = created["id"].as_i64().unwrap();
        assert!(change_status(&db.conn, &json!({"id": id, "status": "CAMPAIGNING"})).is_err());
        assert!(change_status(&db.conn, &json!({"id": id, "status": "APPROVED"})).is_err());
        change_status(&db.conn, &json!({"id": id, "status": "PASSED"})).unwrap();
        let rejected = change_status(
            &db.conn,
            &json!({"id": id, "status": "REJECTED", "reject_code": "OTHER", "reject_reason": "thin margin"}),
        )
        .unwrap();
        assert_eq!(rejected["reject_code"], "OTHER");
        assert!(change_status(&db.conn, &json!({"id": id, "status": "REJECTED"})).is_err());
        db.conn
            .execute(
                "INSERT INTO campaigns(customer_id, campaign_id, project_id, report_json, brake_on) VALUES('1','c',?,'{\"status\":\"ENABLED\"}',0)",
                [id],
            )
            .unwrap();
        refresh_program(&db.conn, id).unwrap();
        let locked = get_program(&db.conn, id).unwrap();
        assert_eq!(locked["status"], "CAMPAIGNING");
        assert_eq!(locked["locked"], true);
        let denied = update_program(
            &db.conn,
            &json!({"id": id, "fields": {"project_name": "Renamed"}}),
        )
        .unwrap_err();
        assert_eq!(denied.code, "program_locked");
        let email = update_program(
            &db.conn,
            &json!({"id": id, "fields": {"support_email": "help@shop.example"}}),
        )
        .unwrap();
        assert_eq!(email["support_email"], "help@shop.example");
        assert_eq!(email["project_name"], "Shop");
        assert!(delete_program(&db.conn, id).unwrap_err().code == "program_has_campaigns");
    }

    #[test]
    fn listing_two_thousand_programs_stays_under_200_milliseconds() {
        let db = db();
        let tx = db.conn.unchecked_transaction().unwrap();
        for index in 0..2000 {
            tx.execute(
                "INSERT INTO programs(project_name, website_url, domain, platform, niche, status) VALUES(?,?,?,?,?,?)",
                params![
                    format!("Program {index}"),
                    format!("https://shop{index}.example"),
                    format!("shop{index}.example"),
                    if index % 2 == 0 { "Impact" } else { "Awin" },
                    if index % 3 == 0 { "Pets" } else { "Home" },
                    "DRAFT"
                ],
            )
            .unwrap();
        }
        tx.commit().unwrap();
        let started = Instant::now();
        let page = list_programs(
            &db.conn,
            &json!({"status": "DRAFT", "platform": "Impact", "q": "Program 1", "page": 1, "page_size": 50, "sort": "name"}),
        )
        .unwrap();
        let elapsed = started.elapsed();
        assert!(page["items"].as_array().unwrap().len() <= 50);
        assert!(page["total"].as_i64().unwrap() > 0);
        assert!(
            elapsed.as_millis() < 200,
            "list took {} ms",
            elapsed.as_millis()
        );
    }
}
