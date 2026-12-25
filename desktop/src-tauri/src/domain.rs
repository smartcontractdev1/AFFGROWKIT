#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn missing_commission_is_not_zero() {
        assert_eq!(profit(Some(1_000_000), None), None);
        assert_eq!(profit(None, Some(0)), None);
        assert_eq!(profit(Some(1_000_000), Some(0)), Some(-1_000_000));
    }
    #[test]
    fn brake_only_extends_enabled_campaigns() {
        let today = chrono::NaiveDate::from_ymd_opt(2026, 12, 25).unwrap();
        assert_eq!(
            brake_target(true, "ENABLED", Some("2026-12-26"), today, 3).unwrap(),
            Some("2026-12-28".into())
        );
        assert_eq!(
            brake_target(true, "ENABLED", Some("2026-12-30"), today, 3).unwrap(),
            None
        );
        assert_eq!(brake_target(true, "PAUSED", None, today, 3).unwrap(), None);
        assert_eq!(
            brake_target(false, "ENABLED", None, today, 3).unwrap(),
            None
        );
        assert!(brake_target(true, "ENABLED", None, today, 0).is_err());
    }
    #[test]
    fn csv_parses_quotes_and_rejects_invalid_rows_without_partial_import() {
        let map = CsvMapping {
            campaign: 0,
            date: 1,
            amount: 2,
            note: Some(3),
        };
        let rows = parse_commissions(
            "campaign,date,amount,note\n1001,2026-12-25,12.34,\"a,b\"\n",
            &map,
        )
        .unwrap();
        assert_eq!(rows[0].amount_micros, 12_340_000);
        assert_eq!(rows[0].note, "a,b");
        assert!(parse_commissions("id,date,amount\n1001,2026-12-25,no\n", &map).is_err());
        assert!(parse_micros("1.0000001").is_err());
        assert_eq!(parse_micros("0").unwrap(), 0);
        assert_eq!(parse_micros("-2.50").unwrap(), -2_500_000);
    }
    #[test]
    fn gateway_origin_prevents_credentials_and_insecure_remote_http() {
        assert!(validate_gateway("http://example.com").is_err());
        assert!(validate_gateway("https://user:password@example.com").is_err());
        assert!(validate_gateway("https://example.com/path").is_err());
        assert!(validate_gateway("http://127.0.0.1:8787").is_ok());
    }
}
use chrono::{Duration, NaiveDate};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppError {
    pub code: String,
    pub message: String,
    pub retry_after: Option<u64>,
}
pub type Result<T> = std::result::Result<T, AppError>;
impl AppError {
    pub fn new(code: &str, message: &str) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            retry_after: None,
        }
    }
    pub fn invalid(message: &str) -> Self {
        Self::new("invalid_request", message)
    }
    pub fn local() -> Self {
        Self::new(
            "local_error",
            "Could not read or save local data. Check disk space and folder permissions.",
        )
    }
}
impl From<rusqlite::Error> for AppError {
    fn from(_: rusqlite::Error) -> Self {
        Self::local()
    }
}
impl From<std::io::Error> for AppError {
    fn from(_: std::io::Error) -> Self {
        Self::local()
    }
}
impl From<serde_json::Error> for AppError {
    fn from(_: serde_json::Error) -> Self {
        Self::new(
            "invalid_response",
            "The gateway returned an unexpected response.",
        )
    }
}

#[derive(Clone, Serialize, Deserialize, Default)]
pub struct User {
    pub id: String,
    pub email: String,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Account {
    pub customer_id: String,
    pub name: String,
    pub currency: String,
    pub time_zone: String,
    pub is_manager: bool,
    pub parent_manager_id: Option<String>,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Daily {
    pub date: String,
    pub cost_micros: Option<i64>,
    pub clicks: Option<i64>,
    pub impressions: Option<i64>,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Campaign {
    pub campaign_id: String,
    pub name: String,
    pub status: String,
    pub channel: String,
    pub daily_budget_micros: Option<i64>,
    pub end_date: Option<String>,
    pub cost_micros: Option<i64>,
    pub clicks: Option<i64>,
    pub impressions: Option<i64>,
    pub avg_cpc_micros: Option<i64>,
    pub daily: Vec<Daily>,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Report {
    pub currency: String,
    pub campaigns: Vec<Campaign>,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Project {
    pub id: i64,
    pub name: String,
    pub program_url: String,
    pub network: String,
    pub commission_notes: String,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Commission {
    pub id: i64,
    pub campaign_id: String,
    pub date: String,
    pub amount_micros: i64,
    pub note: String,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct CsvMapping {
    pub campaign: usize,
    pub date: usize,
    pub amount: usize,
    pub note: Option<usize>,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct ImportRow {
    pub campaign_id: String,
    pub date: String,
    pub amount_micros: i64,
    pub note: String,
}

pub fn profit(cost: Option<i64>, commission: Option<i64>) -> Option<i64> {
    cost.zip(commission).and_then(|(c, r)| r.checked_sub(c))
}
pub fn brake_target(
    on: bool,
    status: &str,
    current: Option<&str>,
    today: NaiveDate,
    days: i64,
) -> Result<Option<String>> {
    if !(1..=90).contains(&days) {
        return Err(AppError::invalid("Brake days must be between 1 and 90."));
    }
    if !on || status != "ENABLED" {
        return Ok(None);
    }
    let target = today + Duration::days(days);
    let old = current.map(parse_date).transpose()?;
    Ok(if old.map(|d| d < target).unwrap_or(true) {
        Some(target.to_string())
    } else {
        None
    })
}
pub fn parse_date(s: &str) -> Result<NaiveDate> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d")
        .map_err(|_| AppError::invalid("Use a valid date in YYYY-MM-DD format."))
}
pub fn parse_micros(s: &str) -> Result<i64> {
    let raw = s.trim();
    let neg = raw.starts_with('-');
    let raw = raw.strip_prefix('-').unwrap_or(raw);
    let mut parts = raw.split('.');
    let whole = parts.next().unwrap_or("");
    let frac = parts.next().unwrap_or("");
    if whole.is_empty()
        || !whole.bytes().all(|b| b.is_ascii_digit())
        || !frac.bytes().all(|b| b.is_ascii_digit())
        || frac.len() > 6
        || parts.next().is_some()
    {
        return Err(AppError::invalid("Amount must be a decimal number with at most 6 decimal places, without currency symbols or thousands separators."));
    }
    let units = whole
        .parse::<i64>()
        .ok()
        .and_then(|v| v.checked_mul(1_000_000));
    let fraction = format!("{frac:0<6}").parse::<i64>().ok();
    let n = units
        .zip(fraction)
        .and_then(|(a, b)| a.checked_add(b))
        .ok_or_else(|| AppError::invalid("Amount is too large."))?;
    Ok(if neg { -n } else { n })
}
pub fn parse_commissions(text: &str, mapping: &CsvMapping) -> Result<Vec<ImportRow>> {
    if text.len() > 5_000_000 {
        return Err(AppError::invalid("CSV files must be smaller than 5 MB."));
    }
    let mut reader = csv::ReaderBuilder::new()
        .trim(csv::Trim::All)
        .from_reader(text.trim_start_matches('\u{feff}').as_bytes());
    let mut rows = Vec::new();
    for record in reader.records() {
        let r = record.map_err(|_| {
            AppError::invalid("CSV row has invalid quoting or a different number of columns.")
        })?;
        let get = |i: usize| {
            r.get(i)
                .ok_or_else(|| AppError::invalid("A mapped column is missing."))
        };
        let campaign_id = get(mapping.campaign)?.to_owned();
        if campaign_id.is_empty() || !campaign_id.bytes().all(|b| b.is_ascii_digit()) {
            return Err(AppError::invalid("Campaign IDs must contain digits only."));
        }
        let date = parse_date(get(mapping.date)?)?.to_string();
        let amount_micros = parse_micros(get(mapping.amount)?)?;
        let note = mapping.note.map(get).transpose()?.unwrap_or("").to_string();
        rows.push(ImportRow {
            campaign_id,
            date,
            amount_micros,
            note,
        });
        if rows.len() > 10_000 {
            return Err(AppError::invalid("Import at most 10,000 rows at a time."));
        }
    }
    if rows.is_empty() {
        return Err(AppError::invalid("The CSV contains no data rows."));
    }
    Ok(rows)
}
pub fn validate_gateway(raw: &str) -> Result<String> {
    let u =
        reqwest::Url::parse(raw).map_err(|_| AppError::invalid("Enter a valid gateway origin."))?;
    let local = matches!(u.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if (u.scheme() != "https" && !(u.scheme() == "http" && local))
        || !u.username().is_empty()
        || u.password().is_some()
        || u.query().is_some()
        || u.fragment().is_some()
        || u.path() != "/"
    {
        return Err(AppError::invalid("Use an HTTPS gateway origin without credentials, path or query. HTTP is allowed only on loopback for development."));
    }
    Ok(u.origin().ascii_serialization())
}
pub fn validate_ad(v: &Value) -> Result<()> {
    let headlines = v["ad"]["headlines"]
        .as_array()
        .ok_or_else(|| AppError::invalid("Add 3–15 headlines."))?;
    let descriptions = v["ad"]["descriptions"]
        .as_array()
        .ok_or_else(|| AppError::invalid("Add 2–4 descriptions."))?;
    for (items, min, max, limit) in [(headlines, 3, 15, 30), (descriptions, 2, 4, 90)] {
        if items.len() < min
            || items.len() > max
            || items.iter().any(|x| {
                x.as_str()
                    .map(|s| s.trim().is_empty() || s.chars().count() > limit)
                    .unwrap_or(true)
            })
        {
            return Err(AppError::invalid("RSA needs 3–15 headlines (1–30 characters) and 2–4 descriptions (1–90 characters)."));
        }
    }
    let url = reqwest::Url::parse(v["ad"]["final_url"].as_str().unwrap_or(""))
        .map_err(|_| AppError::invalid("Enter a valid final URL."))?;
    if !matches!(url.scheme(), "https" | "http")
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(AppError::invalid(
            "Final URL must be an HTTP or HTTPS URL without credentials.",
        ));
    }
    let keywords = v["keywords"]
        .as_array()
        .ok_or_else(|| AppError::invalid("Add keywords."))?;
    if keywords.is_empty()
        || keywords.iter().any(|k| {
            k["text"]
                .as_str()
                .map(|s| s.trim().is_empty() || s.chars().count() > 80)
                .unwrap_or(true)
                || !matches!(k["match"].as_str(), Some("EXACT" | "PHRASE"))
        })
    {
        return Err(AppError::invalid(
            "Add EXACT or PHRASE keywords of 1–80 characters each.",
        ));
    }
    if v["name"].as_str().unwrap_or("").trim().is_empty()
        || v["daily_budget_micros"].as_i64().unwrap_or(0) <= 0
    {
        return Err(AppError::invalid(
            "Campaign name and a positive daily budget are required.",
        ));
    }
    validate_locale(v)?;
    Ok(())
}
pub fn validate_locale(v: &Value) -> Result<()> {
    let country = v["country_code"].as_str().unwrap_or("");
    let language = v["language"].as_str().unwrap_or("");
    if country.len() != 2
        || !country.bytes().all(|b| b.is_ascii_uppercase())
        || language.is_empty()
        || language.len() > 10
        || !language
            .bytes()
            .all(|b| b.is_ascii_alphabetic() || b == b'-')
    {
        return Err(AppError::invalid(
            "Use a two-letter country code and a language code, for example US and en.",
        ));
    }
    Ok(())
}
