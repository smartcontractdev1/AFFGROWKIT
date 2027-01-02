use serde_json::{Map, Value};
use std::collections::BTreeMap;

#[derive(Debug)]
pub enum ProgramError {
    Transition,
    RejectRequired,
    Field(String),
    Locked(String),
}

pub const SELECTABLE_REJECT: &[&str] = &[
    "POLICY_RESTRICTED",
    "LOW_COMMISSION",
    "SHORT_COOKIE",
    "LOW_SEARCH_TRAFFIC",
    "NOT_APPROVED",
    "HIGH_MIN_PAYOUT",
    "NO_PAYPAL",
    "COUNTRY_NOT_ALLOWED",
    "PROGRAM_CLOSED",
    "HIGH_BREAKEVEN_CPC",
    "HARD_NETWORK_SIGNUP",
    "OTHER",
];

const COMMISSION_TYPES: &[&str] = &[
    "ONE_TIME",
    "RECURRING_1Y",
    "RECURRING_2Y",
    "RECURRING_3Y",
    "LIFETIME",
];
const PROGRAM_TYPES: &[&str] = &[
    "AFFILIATE_TRADITIONAL",
    "SAAS_RECURRING",
    "ECOMMERCE_PHYSICAL",
];
const PRODUCT_TYPES: &[&str] = &["physical", "digital"];
const TRAFFIC_TRENDS: &[&str] = &["NEW", "INCREASING", "DECREASING", "STABLE"];
const PAYOUT_SCHEDULES: &[&str] = &[
    "Hàng tuần",
    "Nhiều lần một tuần",
    "Hai tuần một lần",
    "Hàng tháng",
    "Hàng quý",
    "Theo yêu cầu",
];
const PAYOUT_WEEKDAYS: &[&str] = &[
    "Thứ Hai",
    "Thứ Ba",
    "Thứ Tư",
    "Thứ Năm",
    "Thứ Sáu",
    "Thứ Bảy",
    "Chủ Nhật",
];
const PAYOUT_METHODS: &[&str] = &[
    "PayPal",
    "Chuyển khoản ngân hàng",
    "Payoneer",
    "Wise",
    "Stripe",
    "Tiền mã hoá",
    "Séc",
    "Tín dụng cửa hàng",
    "Thẻ quà tặng",
    "Khác",
];
const COUPON_MODES: &[&str] = &["PERCENT", "MONEY", "DYNAMIC"];

const TEXT_LIMITS: &[(&str, usize)] = &[
    ("project_name", 150),
    ("website_url", 255),
    ("niche", 100),
    ("platform", 100),
    ("program_type", 100),
    ("product_type", 100),
    ("commission_type", 100),
    ("traffic_trend", 50),
    ("payout_schedule", 100),
    ("payout_weekday", 20),
    ("coupon_discount_mode", 16),
    ("reject_code", 30),
    ("reject_reason", 2000),
    ("monthly_traffic", 50),
    ("keyword_exact", 255),
    ("min_payout", 100),
    ("landing_url", 255),
    ("referral_url", 512),
    ("ads_url", 512),
    ("aff_signup_url", 512),
    ("aff_dashboard_url", 512),
    ("pricing_url", 512),
    ("logo_url", 500),
    ("image_url", 500),
    ("affiliate_contact_email", 255),
    ("support_email", 255),
    ("coupon_code", 50),
    ("coupon_discount", 50),
    ("coupon_item", 100),
    ("snippet_header", 30),
    ("report_currency", 10),
    ("report_screenshot", 512),
    ("retired_reason", 2000),
    ("notes", 8000),
    ("ad_headlines", 8000),
    ("ad_descriptions", 8000),
    ("callouts", 8000),
    ("snippet_values", 8000),
    ("sitelinks", 8000),
    ("affiliate_closed_at", 40),
    ("ads_banned_at", 40),
    ("last_synced_at", 40),
    ("report_data_at", 40),
    ("sync_status", 50),
];

const INTS: &[(&str, i64, i64)] = &[
    ("project_age", 0, 200),
    ("traffic_score", 0, 100),
    ("traffic_primary", 0, 2_000_000_000),
    ("cookie_days", 0, 3650),
    ("payout_delay_days", 0, 365),
    ("commission_hold_days", 0, 365),
    ("payout_day_of_month", 1, 31),
    ("orders_count", 0, 2_000_000_000),
    ("referrals_clicks", 0, 2_000_000_000),
];

const REALS: &[&str] = &[
    "cpc_primary",
    "cpc_campaign_bid",
    "avg_commission_rate",
    "commission_flat",
    "avg_order_value",
    "actual_earnings",
    "total_sales",
    "amount_paid",
    "amount_pending",
    "amount_approved",
];

const JSON_FIELDS: &[&str] = &[
    "traffic_data",
    "secondary_keywords",
    "tier_cpc",
    "payout_methods",
    "ship_to_countries",
    "ship_excluded_countries",
    "regional_stores",
    "signup_options",
    "ads_banned_topics",
    "brandkw",
    "field_provenance",
];

const URLS: &[&str] = &[
    "website_url",
    "landing_url",
    "referral_url",
    "ads_url",
    "aff_signup_url",
    "aff_dashboard_url",
    "pricing_url",
    "logo_url",
    "image_url",
];

/// Drop derived and identity keys. `status` is changed only by `change_status`.
pub fn normalize_patch(
    fields: &Map<String, Value>,
) -> Result<BTreeMap<String, Value>, ProgramError> {
    let mut out = BTreeMap::new();
    for (key, value) in fields {
        if matches!(
            key.as_str(),
            "id" | "domain"
                | "created_at"
                | "updated_at"
                | "campaign_count"
                | "locked"
                | "profit_micros"
                | "hh_min"
                | "cpc_breakeven"
                | "next_statuses"
        ) {
            continue;
        }
        if key == "status" {
            return Err(ProgramError::Field("status".into()));
        }
        out.insert(key.clone(), normalize_one(key, value)?);
    }
    if let Some(name) = out.get("project_name") {
        if name.is_null() || name.as_str().unwrap_or("").is_empty() {
            return Err(ProgramError::Field("project_name".into()));
        }
    }
    Ok(out)
}

pub fn require_reject(code: &str, reason: &str) -> Result<(String, String), ProgramError> {
    let code = code.trim().to_ascii_uppercase();
    let reason = reason.trim();
    if code.is_empty() || reason.is_empty() {
        return Err(ProgramError::RejectRequired);
    }
    if !SELECTABLE_REJECT.contains(&code.as_str()) || code.len() > 30 {
        return Err(ProgramError::Field("reject_code".into()));
    }
    if reason.chars().count() > 2000 {
        return Err(ProgramError::Field("reject_reason".into()));
    }
    Ok((code, reason.to_string()))
}

fn normalize_one(key: &str, value: &Value) -> Result<Value, ProgramError> {
    if value.is_null() {
        return Ok(Value::Null);
    }
    if let Some(max) = TEXT_LIMITS
        .iter()
        .find(|(name, _)| *name == key)
        .map(|(_, max)| *max)
    {
        let text = match value {
            Value::String(text) => text.trim().to_string(),
            _ => return Err(ProgramError::Field(key.into())),
        };
        if text.is_empty() {
            return Ok(Value::Null);
        }
        if text.chars().count() > max {
            return Err(ProgramError::Field(key.into()));
        }
        return check_text(key, text);
    }
    if let Some((_, min, max)) = INTS.iter().find(|(name, _, _)| *name == key) {
        let number = value
            .as_i64()
            .ok_or_else(|| ProgramError::Field(key.into()))?;
        if number < *min || number > *max {
            return Err(ProgramError::Field(key.into()));
        }
        return Ok(Value::from(number));
    }
    if REALS.contains(&key) {
        let number = value
            .as_f64()
            .ok_or_else(|| ProgramError::Field(key.into()))?;
        if !number.is_finite() {
            return Err(ProgramError::Field(key.into()));
        }
        return Ok(Value::from(number));
    }
    if JSON_FIELDS.contains(&key) {
        return check_json(key, value);
    }
    if key == "ship_to_worldwide" {
        let flag = value
            .as_bool()
            .ok_or_else(|| ProgramError::Field(key.into()))?;
        return Ok(Value::from(flag));
    }
    Err(ProgramError::Field(key.into()))
}

fn check_text(key: &str, text: String) -> Result<Value, ProgramError> {
    let bad = || Err(ProgramError::Field(key.into()));
    if key == "program_type" && !PROGRAM_TYPES.contains(&text.as_str()) {
        return bad();
    }
    if key == "product_type" && !PRODUCT_TYPES.contains(&text.as_str()) {
        return bad();
    }
    if key == "commission_type" && !COMMISSION_TYPES.contains(&text.as_str()) {
        return bad();
    }
    if key == "traffic_trend" && !TRAFFIC_TRENDS.contains(&text.as_str()) {
        return bad();
    }
    if key == "payout_schedule" && !PAYOUT_SCHEDULES.contains(&text.as_str()) {
        return bad();
    }
    if key == "payout_weekday" && !PAYOUT_WEEKDAYS.contains(&text.as_str()) {
        return bad();
    }
    if key == "coupon_discount_mode" && !COUPON_MODES.contains(&text.as_str()) {
        return bad();
    }
    if key == "reject_code" {
        let code = text.to_ascii_uppercase();
        if !SELECTABLE_REJECT.contains(&code.as_str()) {
            return bad();
        }
        return Ok(Value::String(code));
    }
    if key == "sync_status" && !token(&text) {
        return bad();
    }
    if key == "report_currency"
        && (text.len() < 3 || !text.chars().all(|ch| ch.is_ascii_alphabetic()))
    {
        return bad();
    }
    if (key == "affiliate_contact_email" || key == "support_email")
        && (!text.contains('@') || text.contains(' ') || text.matches('@').count() != 1)
    {
        return bad();
    }
    if URLS.contains(&key) && !http_url(&text) {
        return bad();
    }
    if key == "report_currency" {
        return Ok(Value::String(text.to_ascii_uppercase()));
    }
    Ok(Value::String(text))
}

fn token(text: &str) -> bool {
    !text.is_empty()
        && text
            .chars()
            .all(|ch| ch.is_ascii_uppercase() || ch.is_ascii_digit() || ch == '_')
}

fn http_url(text: &str) -> bool {
    let lower = text.to_lowercase();
    let rest = if let Some(rest) = lower.strip_prefix("https://") {
        rest
    } else if let Some(rest) = lower.strip_prefix("http://") {
        rest
    } else {
        return false;
    };
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    !host.is_empty() && !host.contains('@') && !text.chars().any(char::is_whitespace)
}

fn check_json(key: &str, value: &Value) -> Result<Value, ProgramError> {
    let value = if let Some(text) = value.as_str() {
        if text.trim().is_empty() {
            return Ok(Value::Null);
        }
        serde_json::from_str::<Value>(text).map_err(|_| ProgramError::Field(key.into()))?
    } else {
        value.clone()
    };
    match key {
        "secondary_keywords"
        | "ship_to_countries"
        | "ship_excluded_countries"
        | "ads_banned_topics" => {
            string_array(&value).map_err(|_| ProgramError::Field(key.into()))?;
            if key != "secondary_keywords" && key != "ads_banned_topics" {
                let mut upper = Vec::new();
                for item in value.as_array().unwrap() {
                    let code = item.as_str().unwrap().to_ascii_uppercase();
                    if code.len() != 2 || !code.chars().all(|ch| ch.is_ascii_alphabetic()) {
                        return Err(ProgramError::Field(key.into()));
                    }
                    upper.push(Value::String(code));
                }
                return Ok(Value::Array(upper));
            }
        }
        "payout_methods" => {
            let items = string_array(&value).map_err(|_| ProgramError::Field(key.into()))?;
            if items
                .iter()
                .any(|item| !PAYOUT_METHODS.contains(&item.as_str()))
            {
                return Err(ProgramError::Field(key.into()));
            }
        }
        "regional_stores" | "signup_options" => {
            if !value.is_array() {
                return Err(ProgramError::Field(key.into()));
            }
        }
        "traffic_data" | "tier_cpc" | "brandkw" | "field_provenance" => {
            if !value.is_object() && !value.is_array() {
                return Err(ProgramError::Field(key.into()));
            }
        }
        _ => return Err(ProgramError::Field(key.into())),
    }
    Ok(value)
}

fn string_array(value: &Value) -> Result<Vec<String>, ()> {
    let array = value.as_array().ok_or(())?;
    let mut out = Vec::new();
    for item in array {
        let text = item.as_str().ok_or(())?.trim();
        if text.is_empty() || text.chars().count() > 255 {
            return Err(());
        }
        out.push(text.to_string());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn patch_checks_enums_and_json_and_ignores_domain() {
        let mut fields = Map::new();
        fields.insert("project_name".into(), json!("Shop"));
        fields.insert("domain".into(), json!("evil.test"));
        fields.insert("commission_type".into(), json!("ONE_TIME"));
        fields.insert("payout_schedule".into(), json!("Hàng tháng"));
        fields.insert("ship_to_countries".into(), json!(["us", "DE"]));
        fields.insert("secondary_keywords".into(), json!(["b", "c"]));
        let patch = normalize_patch(&fields).unwrap();
        assert!(!patch.contains_key("domain"));
        assert_eq!(patch["ship_to_countries"][0], "US");
        fields.insert("commission_type".into(), json!("MAYBE"));
        assert!(normalize_patch(&fields).is_err());
        assert!(require_reject("", "because").is_err());
        assert!(require_reject("OTHER", "").is_err());
        assert_eq!(require_reject("other", "note").unwrap().0, "OTHER");
        assert!(require_reject("NETWORK_REJECTED", "note").is_err());
    }
}
