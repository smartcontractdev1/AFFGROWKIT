use crate::{
    db::Db,
    domain::*,
    gateway::{Gateway, HttpGateway, MockGateway},
};
use chrono::{Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::PathBuf,
    time::{Duration as Timeout, Instant},
};
use zeroize::Zeroizing;

pub fn digest(s: &str) -> String {
    format!("{:x}", Sha256::digest(s.as_bytes()))
}
pub trait Vault: Send {
    fn get(&self, key: &str) -> Result<Option<Zeroizing<String>>>;
    fn set(&mut self, key: &str, value: &str) -> Result<()>;
    fn delete(&mut self, key: &str) -> Result<()>;
}
pub struct NativeVault;
impl NativeVault {
    fn entry(key: &str) -> Result<keyring::Entry> {
        keyring::Entry::new("com.affgrowkit.desktop", key).map_err(|_| credential_error())
    }
}
fn credential_error() -> AppError {
    AppError::new("credential_error","Windows Credential Manager is unavailable. No credentials were saved to disk. Try again from your Windows user account.")
}
impl Vault for NativeVault {
    fn get(&self, key: &str) -> Result<Option<Zeroizing<String>>> {
        match Self::entry(key)?.get_password() {
            Ok(s) => Ok(Some(Zeroizing::new(s))),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err(credential_error()),
        }
    }
    fn set(&mut self, key: &str, value: &str) -> Result<()> {
        Self::entry(key)?
            .set_password(value)
            .map_err(|_| credential_error())
    }
    fn delete(&mut self, key: &str) -> Result<()> {
        match Self::entry(key)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err(credential_error()),
        }
    }
}
#[derive(Default, Serialize, Deserialize)]
struct Config {
    gateway_url: String,
    last_user: Option<User>,
    #[serde(default)]
    last_scope: String,
}
struct Pending {
    handle: Zeroizing<String>,
    expires: Instant,
}
struct DesktopPending {
    handle: Zeroizing<String>,
    poll_secret: Zeroizing<String>,
    expires: Instant,
}
pub type BrowserOpener = Box<dyn Fn(&str) -> Result<()> + Send>;
pub fn web_app_url(gateway: &str) -> &'static str {
    if reqwest::Url::parse(gateway)
        .ok()
        .and_then(|u| u.host_str().map(str::to_owned))
        .map(|h| matches!(h.as_str(), "localhost" | "127.0.0.1" | "[::1]"))
        .unwrap_or(false)
    {
        "http://127.0.0.1:5174"
    } else {
        "https://app.affgrowkit.com"
    }
}
struct Preview {
    customer: String,
    rows: Vec<ImportRow>,
    id: String,
}
pub struct Service {
    dir: PathBuf,
    config: Config,
    user: Option<User>,
    gateway: Box<dyn Gateway>,
    vault: Box<dyn Vault>,
    pending: Option<Pending>,
    preview: Option<Preview>,
    pub mock: bool,
    scenario: String,
    notice: Option<AppError>,
    quota: Value,
    plan: Value,
    entitlements: Value,
    desktop_pending: Option<DesktopPending>,
    desktop_session_issued: bool,
    opener: BrowserOpener,
}
impl Service {
    pub fn new(dir: PathBuf, opener: BrowserOpener) -> Result<Self> {
        fs::create_dir_all(&dir)?;
        let mut config = if dir.join("config.json").exists() {
            serde_json::from_slice::<Config>(&fs::read(dir.join("config.json"))?).map_err(|_| {
                AppError::new("config_error", "Could not read application configuration.")
            })?
        } else {
            Config {
                gateway_url: "https://api.affgrowkit.com".into(),
                last_user: None,
                last_scope: String::new(),
            }
        };
        config.gateway_url = validate_gateway(&config.gateway_url)?;
        let mock = std::env::var("AFFGROWKIT_GATEWAY").ok().as_deref() == Some("mock");
        let gateway: Box<dyn Gateway> = if mock {
            Box::new(MockGateway::new())
        } else {
            Box::new(HttpGateway::new(&config.gateway_url)?)
        };
        Ok(Self {
            dir,
            config,
            user: None,
            gateway,
            vault: Box::new(NativeVault),
            pending: None,
            preview: None,
            mock,
            scenario: "normal".into(),
            notice: None,
            quota: Value::Null,
            plan: json!({"code":"free","expires_at":null}),
            entitlements: json!({"ads":false}),
            desktop_pending: None,
            desktop_session_issued: false,
            opener,
        })
    }
    fn scope(&self) -> String {
        digest(&format!(
            "{}:{}",
            if self.mock { "mock" } else { "live" },
            self.config.gateway_url
        ))
    }
    fn session_key(&self) -> String {
        format!("session:{}", self.scope())
    }
    fn google_key(&self) -> Result<String> {
        Ok(format!(
            "google:{}:{}",
            self.scope(),
            digest(
                &self
                    .user
                    .as_ref()
                    .ok_or_else(|| AppError::new("unauthorized", "Sign in first."))?
                    .id
            )
        ))
    }
    fn db_path(&self) -> Result<PathBuf> {
        let user = self
            .user
            .as_ref()
            .ok_or_else(|| AppError::new("unauthorized", "Sign in first."))?;
        Ok(self.dir.join(format!(
            "workspace-{}-{}.sqlite3",
            self.scope(),
            digest(&user.id)
        )))
    }
    fn db(&self) -> Result<Db> {
        let path = self.db_path()?;
        let db = Db::open(&path)?;
        crate::telemetry::remember_db(&path);
        Ok(db)
    }
    fn restore_mock(&mut self) -> Result<()> {
        if !self.mock || self.user.is_none() {
            return Ok(());
        }
        let db = self.db()?;
        if let Some(a) = db.selection()? {
            let mut q = db
                .conn
                .prepare("SELECT report_json FROM campaigns WHERE customer_id=?")?;
            let raw = q
                .query_map([&a.customer_id], |r| r.get::<_, String>(0))?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            let campaigns = raw
                .iter()
                .map(|r| serde_json::from_str(r))
                .collect::<std::result::Result<Vec<Campaign>, _>>()?;
            self.gateway.restore(&a.customer_id, campaigns);
        }
        Ok(())
    }
    fn save_config(&self) -> Result<()> {
        let p = self.dir.join("config.json");
        fs::write(&p, serde_json::to_vec_pretty(&self.config)?)?;
        Ok(())
    }
    fn call(&mut self, method: &str, path: &str, body: Value, ads: bool) -> Result<Value> {
        let session = self
            .vault
            .get(&self.session_key())?
            .ok_or_else(|| AppError::new("unauthorized", "Sign in first."))?;
        let refresh = if ads {
            Some(self.vault.get(&self.google_key()?)?.ok_or_else(|| {
                AppError::new("google_auth_revoked", "Connect Google Ads to continue.")
            })?)
        } else {
            None
        };
        let result = self.gateway.request(
            method,
            path,
            body,
            Some(&session),
            refresh.as_deref().map(|s| s.as_str()),
        );
        if let Err(e) = &result {
            if e.code == "google_auth_revoked" {
                self.vault.delete(&self.google_key()?)?;
            } else if e.code == "unauthorized" {
                self.vault.delete(&self.session_key())?;
            } else if e.code == "plan_required" {
                self.entitlements = json!({"ads":false});
                self.plan = json!({"code":"free","expires_at":null});
            }
        }
        result
    }
    fn account(&self) -> Result<Account> {
        self.db()?
            .selection()?
            .ok_or_else(|| AppError::invalid("Choose a Google Ads account first."))
    }
    fn today(&self) -> Result<chrono::NaiveDate> {
        let a = self.account()?;
        let tz = a.time_zone.parse::<chrono_tz::Tz>().map_err(|_| {
            AppError::new(
                "invalid_response",
                "The Ads account returned an invalid time zone.",
            )
        })?;
        Ok(Utc::now().with_timezone(&tz).date_naive())
    }
    fn ads(&mut self, command: &str, mut body: Value) -> Result<Value> {
        self.require_ads()?;
        if command != "list_accounts" {
            let a = self.account()?;
            body["customer_id"] = json!(a.customer_id);
            if let Some(id) = a.parent_manager_id {
                body["login_customer_id"] = json!(id);
            }
        }
        self.call("POST", &format!("/v1/ads/{command}"), body, true)
    }
    pub fn bootstrap(&mut self) -> Result<Value> {
        // Keep the last local workspace exportable after its server session expires.
        self.user = if self.config.last_scope == self.scope() {
            self.config.last_user.clone()
        } else {
            None
        };
        if self.vault.get(&self.session_key())?.is_some() {
            match self.call("GET", "/v1/me", json!({}), false) {
                Ok(v) => {
                    self.user = Some(parse_user(&v["user"])?);
                    self.config.last_user = self.user.clone();
                    self.config.last_scope = self.scope();
                    self.apply_account(&v)?;
                    self.save_config()?;
                }
                Err(e) => {
                    self.notice = Some(e);
                }
            }
        }
        self.restore_mock()?;
        self.note_event("app_open");
        let _ = self.flush_telemetry();
        self.snapshot()
    }
    pub fn snapshot(&self) -> Result<Value> {
        let signed = self.user.is_some() && self.vault.get(&self.session_key())?.is_some();
        let mut out = json!({"signed_in":signed,"user":self.user,"mock":self.mock,"scenario":self.scenario,"gateway_url":self.config.gateway_url,"google_connected":false,"selection":null,"campaigns":[],"projects":[],"commissions":[],"brake_days":3,"period_days":30,"last_sync":null,"notice":self.notice,"quota":self.quota,"app_version":env!("CARGO_PKG_VERSION"),"telemetry_consent":null});
        out["plan"] = self.plan.clone();
        out["entitlements"] = self.entitlements.clone();
        out["web_app_url"] = json!(web_app_url(&self.config.gateway_url));
        if self.user.is_none() {
            return Ok(out);
        }
        let db = self.db()?;
        let a = db.selection()?;
        out["google_connected"] = json!(self.vault.get(&self.google_key()?)?.is_some());
        out["projects"] = json!(db.projects()?);
        out["brake_days"] = json!(db.setting("brake_days", "3")?.parse::<i64>().unwrap_or(3));
        out["selection"] = json!(a);
        out["google_email"] = json!(db.setting("google_email", "")?);
        let consent = db.setting("telemetry.consent", "")?;
        if consent == "yes" || consent == "no" {
            out["telemetry_consent"] = json!(consent);
        }
        if let Some(a) = a {
            let days = db
                .setting(&format!("report_days:{}", a.customer_id), "30")?
                .parse::<i64>()
                .unwrap_or(30);
            let end = db.setting(
                &format!("period_end:{}", a.customer_id),
                &self.today()?.to_string(),
            )?;
            let start = (parse_date(&end)? - Duration::days(days - 1)).to_string();
            out["period_days"] = json!(days);
            out["period_start"] = json!(start);
            out["period_end"] = json!(end);
            out["campaigns"] = json!(db.campaign_views(&a.customer_id, &start, &end)?);
            out["commissions"] = json!(db.commissions(&a.customer_id)?);
            let stamp: Option<String> = db.conn.query_row(
                "SELECT MAX(completed_at) FROM sync_runs WHERE customer_id=? AND ok=1",
                [a.customer_id],
                |r| r.get(0),
            )?;
            out["last_sync"] = json!(stamp.map(|s| format!("{}Z", s.replace(' ', "T"))));
        }
        Ok(out)
    }
    fn logout(&mut self) -> Result<Value> {
        self.desktop_session_issued = false;
        let _ = self.call("POST", "/v1/auth/logout", json!({}), false);
        self.vault.delete(&self.session_key())?;
        self.user = None;
        self.config.last_user = None;
        self.pending = None;
        self.desktop_pending = None;
        self.preview = None;
        self.save_config()?;
        self.snapshot()
    }
    pub fn execute(&mut self, action: &str, p: Value) -> Result<Value> {
        let result = self.execute_inner(action, p);
        self.observe(action, &result);
        result
    }
    fn execute_inner(&mut self, action: &str, p: Value) -> Result<Value> {
        self.notice = None;
        if [
            "google_begin",
            "accounts",
            "select_account",
            "sync",
            "keyword_metrics",
            "campaign_status",
            "campaign_budget",
            "create_campaign",
            "link_brake",
        ]
        .contains(&action)
        {
            self.require_ads()?;
        }
        match action {
            "snapshot" => self.snapshot(),
            "refresh_account" => {
                self.refresh_me()?;
                self.snapshot()
            }
            "desktop_begin" => {
                self.desktop_pending = None;
                self.desktop_session_issued = false;
                let v = self.gateway.request(
                    "POST",
                    "/v1/auth/desktop/begin",
                    json!({}),
                    None,
                    None,
                )?;
                let handle = field(&v, "handle")?;
                let url = field(&v, "login_url")?;
                validate_login_url(
                    url,
                    web_app_url(&self.config.gateway_url),
                    handle,
                    self.mock,
                )?;
                let ttl = v["expires_in"].as_u64().unwrap_or(600).clamp(1, 600);
                let interval = v["interval"].as_u64().unwrap_or(2).clamp(1, 30);
                let code = field(&v, "user_code")?;
                let secret = field(&v, "poll_secret")?;
                if code.len() > 32 || code.is_empty() || handle.is_empty() || secret.is_empty() {
                    return Err(AppError::new(
                        "invalid_response",
                        "Missing desktop sign-in details.",
                    ));
                }
                (self.opener)(url)?;
                self.desktop_pending = Some(DesktopPending {
                    handle: Zeroizing::new(handle.into()),
                    poll_secret: Zeroizing::new(secret.into()),
                    expires: Instant::now() + Timeout::from_secs(ttl),
                });
                Ok(
                    json!({"user_code":code,"expires_in":ttl,"interval":interval,"status":"pending"}),
                )
            }
            "desktop_poll" => {
                let pending = self
                    .desktop_pending
                    .as_ref()
                    .ok_or_else(|| AppError::invalid("Start a browser sign-in first."))?;
                if Instant::now() >= pending.expires {
                    self.desktop_pending = None;
                    return Ok(json!({"status":"expired"}));
                }
                let result = self.gateway.request("POST", "/v1/auth/desktop/claim", json!({"handle":pending.handle.as_str(),"poll_secret":pending.poll_secret.as_str()}), None, None);
                let mut v = match result {
                    Ok(v) => v,
                    Err(e) if e.code == "not_found" => {
                        self.desktop_pending = None;
                        return Ok(json!({"status":"expired"}));
                    }
                    Err(e) => return Err(e),
                };
                match v["status"].as_str().unwrap_or("") {
                    "pending" => Ok(json!({"status":"pending"})),
                    "denied" | "expired" => {
                        self.desktop_pending = None;
                        Ok(json!({"status":v["status"]}))
                    }
                    "done" => {
                        self.desktop_pending = None;
                        let token = Zeroizing::new(field(&v, "session_token")?.to_owned());
                        v["session_token"] = Value::Null;
                        let user = parse_user(&v["user"])?;
                        self.vault.set(&self.session_key(), &token)?;
                        self.desktop_session_issued = true;
                        self.user = Some(user);
                        self.config.last_user = self.user.clone();
                        self.config.last_scope = self.scope();
                        self.save_config()?;
                        self.db()?;
                        self.restore_mock()?;
                        self.refresh_me()?;
                        // Public DTO contains no session token, handle or polling secret.
                        self.snapshot()
                    }
                    _ => Err(AppError::new(
                        "invalid_response",
                        "Unexpected desktop sign-in status.",
                    )),
                }
            }
            "desktop_cancel" => {
                self.desktop_pending = None;
                // The mutex serializes claim/cancel. If claim just won that race,
                // revoke its new session and clear the local credential as well.
                if self.desktop_session_issued {
                    self.desktop_session_issued = false;
                    return self.logout();
                }
                Ok(json!({}))
            }
            "account_web" => {
                (self.opener)(&format!(
                    "{}/account",
                    web_app_url(&self.config.gateway_url)
                ))?;
                Ok(json!({}))
            }
            "logout" => self.logout(),
            "telemetry_consent" => {
                let value = field(&p, "value")?;
                self.set_setting("telemetry.consent", value)?;
                self.snapshot()
            }
            "gateway" => {
                self.desktop_session_issued = false;
                let base = validate_gateway(p["url"].as_str().unwrap_or(""))?;
                if base == self.config.gateway_url {
                    return self.snapshot();
                }
                self.vault.delete(&self.session_key())?;
                self.user = None;
                self.config.last_user = None;
                self.config.gateway_url = base.clone();
                self.pending = None;
                self.desktop_pending = None;
                self.plan = json!({"code":"free","expires_at":null});
                self.entitlements = json!({"ads":false});
                self.preview = None;
                self.gateway = if self.mock {
                    Box::new(MockGateway::new())
                } else {
                    Box::new(HttpGateway::new(&base)?)
                };
                self.save_config()?;
                self.snapshot()
            }
            "google_begin" => {
                let mut v = self.call("POST", "/v1/google/connect/begin", json!({}), false)?;
                let url = v["auth_url"].as_str().ok_or_else(|| {
                    AppError::new("invalid_response", "Missing Google consent URL.")
                })?;
                if !(self.mock && url == "about:blank") {
                    let u = reqwest::Url::parse(url).map_err(|_| {
                        AppError::new("invalid_response", "Invalid Google consent URL.")
                    })?;
                    if u.scheme() != "https"
                        || u.host_str() != Some("accounts.google.com")
                        || u.query_pairs()
                            .find(|(k, _)| k == "scope")
                            .map(|(_, v)| v.into_owned())
                            != Some("https://www.googleapis.com/auth/adwords".into())
                    {
                        return Err(AppError::new(
                            "invalid_response",
                            "The gateway returned an unexpected consent URL or scope.",
                        ));
                    }
                }
                (self.opener)(url)?;
                let ttl = v["expires_in"].as_u64().unwrap_or(300).min(300);
                self.pending = Some(Pending {
                    handle: Zeroizing::new(
                        v["handle"]
                            .take()
                            .as_str()
                            .ok_or_else(|| {
                                AppError::new("invalid_response", "Missing connection handle.")
                            })?
                            .to_owned(),
                    ),
                    expires: Instant::now() + Timeout::from_secs(ttl),
                });
                Ok(json!({"status":"pending","expires_in":ttl}))
            }
            "google_poll" => {
                let pending = self
                    .pending
                    .as_ref()
                    .ok_or_else(|| AppError::invalid("Start a Google connection first."))?;
                if Instant::now() >= pending.expires {
                    self.pending = None;
                    return Ok(json!({"status":"expired"}));
                }
                let body = json!({"handle":pending.handle.as_str()});
                let mut v = self.call("POST", "/v1/google/connect/claim", body, false)?;
                match v["status"].as_str().unwrap_or("") {
                    "pending" => Ok(json!({"status":"pending"})),
                    "done" => {
                        let token = Zeroizing::new(
                            v["refresh_token"]
                                .take()
                                .as_str()
                                .ok_or_else(|| {
                                    AppError::new("invalid_response", "Missing Google credential.")
                                })?
                                .to_owned(),
                        );
                        self.vault.set(&self.google_key()?, &token)?;
                        self.db()?
                            .set("google_email", v["google_email"].as_str().unwrap_or(""))?;
                        self.pending = None;
                        Ok(json!({"status":"done"}))
                    }
                    "denied" | "expired" => {
                        self.pending = None;
                        Ok(json!({"status":v["status"]}))
                    }
                    _ => Err(AppError::new(
                        "invalid_response",
                        "Unexpected Google connection status.",
                    )),
                }
            }
            "google_cancel" => {
                self.pending = None;
                Ok(json!({}))
            }
            "accounts" => {
                let v = self.ads("list_accounts", json!({}))?;
                let accounts: Vec<Account> = serde_json::from_value(v["accounts"].clone())?;
                Ok(json!(accounts))
            }
            "select_account" => {
                let v = self.ads("list_accounts", json!({}))?;
                let accounts: Vec<Account> = serde_json::from_value(v["accounts"].clone())?;
                let a = accounts
                    .into_iter()
                    .find(|a| Some(a.customer_id.as_str()) == p["customer_id"].as_str())
                    .ok_or_else(|| {
                        AppError::invalid("This Google Ads account is not available.")
                    })?;
                if a.is_manager {
                    return Err(AppError::invalid(
                        "Select a client account under the manager, not the manager itself.",
                    ));
                }
                self.db()?.select(&a)?;
                self.preview = None;
                self.restore_mock()?;
                self.snapshot()
            }
            "disconnect" => {
                let token = self
                    .vault
                    .get(&self.google_key()?)?
                    .ok_or_else(|| AppError::invalid("Google Ads is already disconnected."))?;
                self.call(
                    "POST",
                    "/v1/google/disconnect",
                    json!({"refresh_token":token.as_str()}),
                    false,
                )?;
                self.vault.delete(&self.google_key()?)?;
                let db = self.db()?;
                db.conn.execute("DELETE FROM google_selection", [])?;
                db.set("google_email", "")?;
                self.pending = None;
                self.preview = None;
                self.snapshot()
            }
            "sync" => self.sync(p["days"].as_i64().unwrap_or(30)),
            "save_project" => {
                self.db()?.save_project(&p)?;
                self.snapshot()
            }
            "delete_project" | "delete_program" => {
                let id = p["id"]
                    .as_i64()
                    .ok_or_else(|| AppError::invalid("Select a program."))?;
                crate::program_store::delete_program(&self.db()?.conn, id)?;
                self.snapshot()
            }
            "list_programs" => crate::program_store::list_programs(&self.db()?.conn, &p),
            "get_program" => {
                let id = p["id"]
                    .as_i64()
                    .ok_or_else(|| AppError::invalid("Select a program."))?;
                crate::program_store::get_program(&self.db()?.conn, id)
            }
            "create_program" => crate::program_store::create_program(&self.db()?.conn, &p),
            "update_program" => crate::program_store::update_program(&self.db()?.conn, &p),
            "change_program_status" => crate::program_store::change_status(&self.db()?.conn, &p),
            "link_brake" => {
                let a = self.account()?;
                let id = field(&p, "campaign_id")?;
                let on = p["brake_on"].as_bool().unwrap_or(false);
                let project = p["project_id"].as_i64();
                let db = self.db()?;
                let mut c = db.campaign(&a.customer_id, id)?;
                if on {
                    if let Some(end) = brake_target(
                        true,
                        &c.status,
                        c.end_date.as_deref(),
                        self.today()?,
                        self.brake_days()?,
                    )? {
                        self.ads("set_end_date", json!({"campaign_id":id,"end_date":end}))?;
                        c.end_date = Some(end);
                        db.update_campaign(&a.customer_id, &c)?;
                    }
                }
                let previous: Option<i64> = db.conn.query_row(
                    "SELECT project_id FROM campaigns WHERE customer_id=? AND campaign_id=?",
                    rusqlite::params![a.customer_id, id],
                    |row| row.get(0),
                )?;
                db.set_link_brake(&a.customer_id, id, project, on)?;
                if let Some(previous) = previous {
                    crate::program_store::refresh_program(&db.conn, previous)?;
                }
                if let Some(project) = project {
                    if Some(project) != previous {
                        crate::program_store::refresh_program(&db.conn, project)?;
                    }
                }
                self.snapshot()
            }
            "campaign_status" | "campaign_budget" => {
                let a = self.account()?;
                let id = field(&p, "campaign_id")?;
                let db = self.db()?;
                let mut c = db.campaign(&a.customer_id, id)?;
                if action == "campaign_status" {
                    let status = field(&p, "status")?;
                    if !["ENABLED", "PAUSED"].contains(&status) {
                        return Err(AppError::invalid("Choose Enabled or Paused."));
                    }
                    let on: bool = db.conn.query_row(
                        "SELECT brake_on FROM campaigns WHERE customer_id=? AND campaign_id=?",
                        rusqlite::params![a.customer_id, id],
                        |r| r.get(0),
                    )?;
                    if status == "ENABLED" && on {
                        if let Some(end) = brake_target(
                            on,
                            status,
                            c.end_date.as_deref(),
                            self.today()?,
                            self.brake_days()?,
                        )? {
                            self.ads("set_end_date", json!({"campaign_id":id,"end_date":end}))?;
                            c.end_date = Some(end);
                        }
                    }
                    self.ads(
                        "set_campaign_status",
                        json!({"campaign_id":id,"status":status}),
                    )?;
                    c.status = status.into();
                } else {
                    let amount = parse_micros(field(&p, "amount")?)?;
                    if amount <= 0 {
                        return Err(AppError::invalid("Daily budget must be positive."));
                    }
                    self.ads(
                        "set_daily_budget",
                        json!({"campaign_id":id,"daily_budget_micros":amount}),
                    )?;
                    c.daily_budget_micros = Some(amount);
                }
                db.update_campaign(&a.customer_id, &c)?;
                self.snapshot()
            }
            "keyword_metrics" => {
                validate_locale(&p)?;
                let keywords = p["keywords"]
                    .as_array()
                    .ok_or_else(|| AppError::invalid("Enter keywords."))?;
                if keywords.is_empty()
                    || keywords.len() > 20
                    || keywords.iter().any(|k| {
                        k.as_str()
                            .map(|s| s.trim().is_empty() || s.chars().count() > 80)
                            .unwrap_or(true)
                    })
                {
                    return Err(AppError::invalid(
                        "Enter 1–20 keywords of at most 80 characters each.",
                    ));
                }
                let v=self.ads("keyword_metrics",json!({"keywords":keywords,"country_code":p["country_code"],"language":p["language"]}))?;
                // Return only contract fields, not arbitrary fields from a gateway response.
                let rows=v["keywords"].as_array().ok_or_else(||AppError::new("invalid_response","Missing keyword results."))?.iter().map(|k|json!({"text":k["text"],"avg_monthly_searches":k["avg_monthly_searches"],"low_bid_micros":k["low_bid_micros"],"high_bid_micros":k["high_bid_micros"],"competition":k["competition"]})).collect::<Vec<_>>();
                Ok(json!(rows))
            }
            "create_campaign" => {
                let a = self.account()?;
                let db = self.db()?;
                let project = p["project_id"]
                    .as_i64()
                    .ok_or_else(|| AppError::invalid("Choose a project."))?;
                if !db.projects()?.iter().any(|x| x.id == project) {
                    return Err(AppError::invalid("Project not found."));
                }
                let budget = parse_micros(field(&p, "budget")?)?;
                let end = (self.today()? + Duration::days(self.brake_days()?)).to_string();
                let body = json!({"name":p["name"],"daily_budget_micros":budget,"country_code":p["country_code"],"language":p["language"],"keywords":p["keywords"],"ad":p["ad"],"max_cpc_micros":null,"end_date":end});
                validate_ad(&body)?;
                let v = self.ads("create_search_campaign", body.clone())?;
                let id = field(&v, "campaign_id")?.to_owned();
                if v["status"] != "PAUSED" {
                    let _ = self.ads(
                        "set_campaign_status",
                        json!({"campaign_id":id,"status":"PAUSED"}),
                    );
                    return Err(AppError::new("invalid_response","The gateway did not confirm PAUSED status. Check your Google Ads account before trying again."));
                }
                let c = Campaign {
                    campaign_id: id.clone(),
                    name: field(&p, "name")?.into(),
                    status: "PAUSED".into(),
                    channel: "SEARCH".into(),
                    daily_budget_micros: Some(budget),
                    end_date: Some(end),
                    cost_micros: Some(0),
                    clicks: Some(0),
                    impressions: Some(0),
                    avg_cpc_micros: None,
                    daily: vec![],
                };
                db.conn.execute("INSERT INTO campaigns(customer_id,campaign_id,project_id,report_json,brake_on) VALUES(?,?,?,?,1)",rusqlite::params![a.customer_id,id,project,serde_json::to_string(&c)?])?;
                crate::program_store::refresh_program(&db.conn, project)?;
                Ok(json!({"campaign_id":id,"status":"PAUSED"}))
            }
            "commission_add" => {
                let a = self.account()?;
                let row = ImportRow {
                    campaign_id: field(&p, "campaign_id")?.into(),
                    date: parse_date(field(&p, "date")?)?.to_string(),
                    amount_micros: parse_micros(field(&p, "amount")?)?,
                    note: p["note"].as_str().unwrap_or("").into(),
                };
                self.db()?.import(&a.customer_id, &[row])?;
                self.snapshot()
            }
            "commission_delete" => {
                let a = self.account()?;
                self.db()?.conn.execute(
                    "DELETE FROM commissions WHERE customer_id=? AND id=?",
                    rusqlite::params![
                        a.customer_id,
                        p["id"]
                            .as_i64()
                            .ok_or_else(|| AppError::invalid("Choose a commission."))?
                    ],
                )?;
                self.snapshot()
            }
            "csv_inspect" => {
                let text = field(&p, "text")?;
                if text.len() > 5_000_000 {
                    return Err(AppError::invalid("CSV files must be smaller than 5 MB."));
                }
                let mut reader = csv::ReaderBuilder::new()
                    .trim(csv::Trim::All)
                    .from_reader(text.trim_start_matches('\u{feff}').as_bytes());
                let headers = reader
                    .headers()
                    .map_err(|_| AppError::invalid("Could not read CSV headers."))?
                    .iter()
                    .map(String::from)
                    .collect::<Vec<_>>();
                if headers.len() < 3 {
                    return Err(AppError::invalid(
                        "CSV needs at least campaign ID, date and amount columns.",
                    ));
                }
                Ok(json!({"headers":headers}))
            }
            "import_preview" => {
                let a = self.account()?;
                let text = field(&p, "text")?;
                let mapping: CsvMapping = serde_json::from_value(p["mapping"].clone())?;
                let rows = parse_commissions(text, &mapping)?;
                let db = self.db()?;
                for r in &rows {
                    db.campaign(&a.customer_id, &r.campaign_id)?;
                }
                let id = digest(&format!("{text}{}", p["mapping"]));
                let out = json!({"preview_id":id,"count":rows.len(),"rows":rows.iter().take(50).collect::<Vec<_>>()});
                self.preview = Some(Preview {
                    customer: a.customer_id,
                    rows,
                    id,
                });
                Ok(out)
            }
            "import_commit" => {
                let a = self.account()?;
                let preview = self
                    .preview
                    .take()
                    .ok_or_else(|| AppError::invalid("Preview the CSV before importing."))?;
                if preview.customer != a.customer_id
                    || Some(preview.id.as_str()) != p["preview_id"].as_str()
                {
                    return Err(AppError::invalid(
                        "This preview is no longer current. Preview the CSV again.",
                    ));
                }
                self.db()?.import(&a.customer_id, &preview.rows)?;
                self.snapshot()
            }
            "brake_days" => {
                let days = p["days"].as_i64().unwrap_or(0);
                if !(1..=90).contains(&days) {
                    return Err(AppError::invalid("Brake days must be between 1 and 90."));
                }
                self.db()?.set("brake_days", &days.to_string())?;
                self.snapshot()
            }
            "export" => self.export(),
            "remove_local_data" => {
                self.desktop_session_issued = false;
                if p["confirmation"] != "DELETE" {
                    return Err(AppError::invalid(
                        "Type DELETE to confirm local-data deletion.",
                    ));
                }
                self.vault.delete(&self.google_key()?)?;
                self.vault.delete(&self.session_key())?;
                let path = self.db_path()?;
                for suffix in ["", "-wal", "-shm"] {
                    let p = PathBuf::from(format!("{}{suffix}", path.display()));
                    if p.exists() {
                        fs::remove_file(p)?;
                    }
                }
                self.user = None;
                self.config.last_user = None;
                self.pending = None;
                self.desktop_pending = None;
                self.preview = None;
                self.save_config()?;
                self.snapshot()
            }
            "mock_scenario" => {
                if !self.mock {
                    return Err(AppError::invalid("Mock mode is disabled."));
                }
                let s = field(&p, "scenario")?;
                self.gateway.scenario(s)?;
                self.scenario = s.into();
                self.snapshot()
            }
            _ => Err(AppError::invalid("Unknown application command.")),
        }
    }
    pub fn get_setting(&self, key: &str) -> Result<Value> {
        let allowed = match key {
            "ui.language" => ["vi", "en"].as_slice(),
            "telemetry.consent" => ["yes", "no"].as_slice(),
            _ => return Err(AppError::invalid("Unknown setting.")),
        };
        let stored = self.db()?.setting(key, "")?;
        let value = if allowed.contains(&stored.as_str()) {
            json!(stored)
        } else {
            Value::Null
        };
        Ok(json!({"key": key, "value": value}))
    }
    pub fn set_setting(&mut self, key: &str, value: &str) -> Result<Value> {
        match key {
            "ui.language" => {
                if value != "vi" && value != "en" {
                    return Err(AppError::invalid("Language must be vi or en."));
                }
                self.db()?.set(key, value)?;
                let name = if value == "vi" {
                    "language_vi"
                } else {
                    "language_en"
                };
                self.note_event(name);
            }
            "telemetry.consent" => {
                if value != "yes" && value != "no" {
                    return Err(AppError::invalid("Consent must be yes or no."));
                }
                let db = self.db()?;
                db.set(key, value)?;
                if value == "no" {
                    crate::telemetry::clear_queue(&db)?;
                }
                drop(db);
                if value == "yes" {
                    let _ = self.flush_telemetry();
                }
            }
            _ => return Err(AppError::invalid("Unknown setting.")),
        }
        Ok(json!({"key": key, "value": value}))
    }
    pub fn note_event(&mut self, name: &str) {
        let Ok(db) = self.db() else { return };
        let day = Utc::now().date_naive().to_string();
        let _ = crate::telemetry::bump_event(&db, &day, name);
    }
    pub fn note_error(&mut self, code: &str, command: &str) {
        let Ok(db) = self.db() else { return };
        let day = Utc::now().date_naive().to_string();
        let _ = crate::telemetry::bump_error(&db, &day, code, command);
    }
    fn observe(&mut self, action: &str, result: &Result<Value>) {
        match result {
            Ok(value) => {
                if let Some(name) = crate::telemetry::event_for(action, value) {
                    self.note_event(name);
                }
            }
            Err(error) => self.note_error(&error.code, action),
        }
    }
    fn flush_telemetry(&mut self) -> Result<()> {
        let db = self.db()?;
        if db.setting("telemetry.consent", "")? != "yes" {
            return Ok(());
        }
        let today = Utc::now().date_naive().to_string();
        if db.setting("telemetry.sent_on", "")? == today {
            return Ok(());
        }
        let reports = crate::telemetry::pending_reports(&db, &self.dir, &today)?;
        if reports.is_empty() {
            return Ok(());
        }
        drop(db);
        for report in &reports {
            match self
                .gateway
                .request("POST", "/v1/telemetry", report.body.clone(), None, None)
            {
                Ok(_) => {
                    if let Ok(db) = self.db() {
                        let _ = crate::telemetry::forget_day(&db, &report.day);
                    }
                }
                Err(_) => return Ok(()),
            }
        }
        if let Ok(db) = self.db() {
            let _ = db.set("telemetry.sent_on", &today);
        }
        Ok(())
    }
    fn brake_days(&self) -> Result<i64> {
        Ok(self.db()?.setting("brake_days", "3")?.parse().unwrap_or(3))
    }
    fn require_ads(&self) -> Result<()> {
        if self.entitlements["ads"] != true {
            return Err(crate::gateway::safe_error("plan_required", None));
        }
        Ok(())
    }
    fn refresh_me(&mut self) -> Result<()> {
        let v = self.call("GET", "/v1/me", json!({}), false)?;
        self.apply_account(&v)
    }
    fn apply_account(&mut self, v: &Value) -> Result<()> {
        let code = field(&v["plan"], "code")?;
        let ads = v["entitlements"]["ads"]
            .as_bool()
            .ok_or_else(|| AppError::new("invalid_response", "Missing plan entitlements."))?;
        if !["free", "pro"].contains(&code) || (code == "free" && ads) {
            return Err(AppError::new(
                "invalid_response",
                "Invalid plan entitlements.",
            ));
        }
        self.plan = json!({"code":code,"expires_at":v["plan"]["expires_at"].as_str()});
        self.entitlements = json!({"ads":ads});
        self.quota = json!({"used_today":v["quota"]["used_today"].as_u64(),"limit_today":v["quota"]["limit_today"].as_u64()});
        Ok(())
    }
    fn sync(&mut self, days: i64) -> Result<Value> {
        if !(1..=90).contains(&days) {
            return Err(AppError::invalid("Choose a period between 1 and 90 days."));
        }
        let a = self.account()?;
        let today = self.today()?;
        let report: Report =
            serde_json::from_value(self.ads("campaign_report", json!({"days":days}))?)?;
        if report.currency != a.currency {
            return Err(AppError::new(
                "invalid_response",
                "The gateway returned a different account currency. Select the account again.",
            ));
        }
        let mut db = self.db()?;
        db.save_report(&a.customer_id, &report, days)?;
        crate::program_store::refresh_linked(&db.conn)?;
        db.set(&format!("period_end:{}", a.customer_id), &today.to_string())?;
        for mut c in report.campaigns {
            let on: bool = db.conn.query_row(
                "SELECT brake_on FROM campaigns WHERE customer_id=? AND campaign_id=?",
                rusqlite::params![a.customer_id, c.campaign_id],
                |r| r.get(0),
            )?;
            if let Some(end) = brake_target(
                on,
                &c.status,
                c.end_date.as_deref(),
                today,
                self.brake_days()?,
            )? {
                if let Err(mut e) = self.ads(
                    "set_end_date",
                    json!({"campaign_id":c.campaign_id,"end_date":end}),
                ) {
                    e.message = format!(
                        "Reports synced, but a safety brake could not be renewed. {}",
                        e.message
                    );
                    self.notice = Some(e.clone());
                    return Err(e);
                }
                c.end_date = Some(end);
                db.update_campaign(&a.customer_id, &c)?;
            }
        }
        if self.mock && db.setting(&format!("mock_seed:{}", a.customer_id), "")? != "done" {
            if db.projects()?.is_empty() {
                db.save_project(&json!({"name":"Workspace tools","program_url":"https://example.com","network":"Demo network","commission_notes":"Example project. Replace with your own affiliate program."}))?;
            }
            let campaigns = db.campaign_views(&a.customer_id, "1900-01-01", "2100-01-01")?;
            let rows = campaigns
                .iter()
                .take(2)
                .enumerate()
                .map(|(i, c)| ImportRow {
                    campaign_id: c["campaign_id"].as_str().unwrap().into(),
                    date: today.to_string(),
                    amount_micros: if i == 0 { 960_000_000 } else { 220_000_000 },
                    note: "Mock example commission".into(),
                })
                .collect::<Vec<_>>();
            if !rows.is_empty() {
                db.import(&a.customer_id, &rows)?;
            }
            db.set(&format!("mock_seed:{}", a.customer_id), "done")?;
        }
        self.snapshot()
    }
    fn export(&self) -> Result<Value> {
        let folder = rfd::FileDialog::new()
            .set_title("Choose where to export AffGrowKit data")
            .pick_folder()
            .ok_or_else(|| AppError::new("cancelled", "Export cancelled."))?;
        self.export_to(folder)
    }
    fn export_to(&self, folder: PathBuf) -> Result<Value> {
        let mut data = self.db()?.export()?;
        data["gateway_url"] = json!(self.config.gateway_url);
        data["user"] = json!(self.user);
        let name = format!(
            "affgrowkit-export-{}",
            Utc::now().format("%Y%m%d-%H%M%S-%f")
        );
        let json_path = folder.join(format!("{name}.json"));
        let zip_path = folder.join(format!("{name}.zip"));
        let bytes = serde_json::to_vec_pretty(&data)?;
        fs::write(&json_path, &bytes)?;
        let mut archive = zip::ZipWriter::new(fs::File::create(&zip_path)?);
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        archive
            .start_file("data.json", options)
            .map_err(|_| AppError::local())?;
        archive.write_all(&bytes)?;
        for table in [
            "programs",
            "campaigns",
            "campaign_daily_metrics",
            "commissions",
            "google_selection",
            "settings",
            "sync_runs",
        ] {
            let rows = data[table].as_array().unwrap();
            let mut writer = csv::Writer::from_writer(Vec::new());
            if let Some(first) = rows.first() {
                let keys = first.as_object().unwrap().keys().collect::<Vec<_>>();
                writer.write_record(&keys).map_err(|_| AppError::local())?;
                for row in rows {
                    let cells = keys
                        .iter()
                        .map(|k| {
                            let v = &row[*k];
                            let s = if let Some(s) = v.as_str() {
                                s.to_string()
                            } else if v.is_null() {
                                String::new()
                            } else {
                                v.to_string()
                            };
                            if v.is_string()
                                && s.trim_start()
                                    .starts_with(['=', '+', '-', '@', '\t', '\r', '\n'])
                            {
                                format!("'{s}")
                            } else {
                                s
                            }
                        })
                        .collect::<Vec<_>>();
                    writer.write_record(cells).map_err(|_| AppError::local())?;
                }
            }
            let csv = writer.into_inner().map_err(|_| AppError::local())?;
            archive
                .start_file(format!("{table}.csv"), options)
                .map_err(|_| AppError::local())?;
            archive.write_all(&csv)?;
        }
        archive.finish().map_err(|_| AppError::local())?;
        Ok(json!({"json_path":json_path,"zip_path":zip_path}))
    }
}
fn field<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    v[k].as_str()
        .ok_or_else(|| AppError::invalid("A required field is missing."))
}
fn validate_login_url(raw: &str, web_origin: &str, handle: &str, mock: bool) -> Result<()> {
    if mock && raw == "about:blank" {
        return Ok(());
    }
    let url = reqwest::Url::parse(raw)
        .map_err(|_| AppError::new("invalid_response", "Invalid browser sign-in URL."))?;
    if url.origin().ascii_serialization() != web_origin
        || url.path() != "/desktop"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || url.query_pairs().collect::<Vec<_>>() != vec![("handle".into(), handle.into())]
    {
        return Err(AppError::new(
            "invalid_response",
            "The gateway returned an unexpected browser sign-in URL.",
        ));
    }
    Ok(())
}
fn parse_user(v: &Value) -> Result<User> {
    let id = if let Some(id) = v["id"].as_str() {
        id.into()
    } else if let Some(id) = v["id"].as_i64() {
        id.to_string()
    } else {
        return Err(AppError::new("invalid_response", "Missing user identity."));
    };
    Ok(User {
        id,
        email: field(v, "email")?.into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;
    struct MemoryVault(BTreeMap<String, String>);
    impl Vault for MemoryVault {
        fn get(&self, k: &str) -> Result<Option<Zeroizing<String>>> {
            Ok(self.0.get(k).cloned().map(Zeroizing::new))
        }
        fn set(&mut self, k: &str, v: &str) -> Result<()> {
            self.0.insert(k.into(), v.into());
            Ok(())
        }
        fn delete(&mut self, k: &str) -> Result<()> {
            self.0.remove(k);
            Ok(())
        }
    }
    fn service(dir: PathBuf) -> Service {
        let mut gateway = MockGateway::new();
        gateway.pro = true;
        Service {
            dir,
            config: Config {
                gateway_url: "https://api.affgrowkit.com".into(),
                last_user: None,
                last_scope: String::new(),
            },
            user: None,
            gateway: Box::new(gateway),
            vault: Box::new(MemoryVault(BTreeMap::new())),
            pending: None,
            preview: None,
            mock: true,
            scenario: "normal".into(),
            notice: None,
            quota: Value::Null,
            plan: json!({"code":"free","expires_at":null}),
            entitlements: json!({"ads":false}),
            desktop_pending: None,
            desktop_session_issued: false,
            opener: Box::new(|_| Ok(())),
        }
    }
    fn login(s: &mut Service, email: &str) -> Value {
        let mut gateway = MockGateway::new();
        gateway.email = email.into();
        gateway.pro = true;
        s.gateway = Box::new(gateway);
        s.execute("desktop_begin", json!({})).unwrap();
        std::thread::sleep(Timeout::from_millis(2050));
        s.execute("desktop_poll", json!({})).unwrap()
    }
    #[test]
    fn auth_dto_has_no_tokens_and_workspaces_are_isolated() {
        let d = tempfile::tempdir().unwrap();
        let mut s = service(d.path().into());
        let v = login(&mut s, "one@example.test");
        assert!(v["signed_in"].as_bool().unwrap());
        assert!(!v.to_string().contains("token"));
        s.execute("save_project", json!({"name":"Private project"}))
            .unwrap();
        let path = s.db_path().unwrap();
        s.execute("logout", json!({})).unwrap();
        login(&mut s, "two@example.test");
        assert_ne!(path, s.db_path().unwrap());
        assert_eq!(
            s.snapshot().unwrap()["projects"].as_array().unwrap().len(),
            0
        );
        assert!(!fs::read_to_string(d.path().join("config.json"))
            .unwrap()
            .contains("mock-session-value"));
    }
    fn connected(dir: PathBuf) -> Service {
        let mut s = service(dir);
        login(&mut s, "demo@example.test");
        s.vault
            .set(&s.google_key().unwrap(), "mock-google-value")
            .unwrap();
        s.execute("select_account", json!({"customer_id":"1001"}))
            .unwrap();
        s.execute("sync", json!({"days":30})).unwrap();
        s
    }
    #[test]
    fn full_mock_campaign_workflow_is_paused_braked_and_restorable() {
        let d = tempfile::tempdir().unwrap();
        let mut s = connected(d.path().into());
        let snapshot = s.snapshot().unwrap();
        let project = snapshot["projects"][0]["id"].clone();
        assert!(s
            .execute("select_account", json!({"customer_id":"100"}))
            .is_err());
        let created=s.execute("create_campaign",json!({"project_id":project,"name":"New search","budget":"12.50","country_code":"US","language":"en","keywords":[{"text":"tools","match":"EXACT"}],"ad":{"final_url":"https://example.com","headlines":["Explore Tools","Find a Plan","Build Your Workflow"],"descriptions":["Find tools for your workflow.","Explore plans for your next project."]}})).unwrap();
        assert_eq!(created["status"], "PAUSED");
        let id = created["campaign_id"].as_str().unwrap();
        let a = s.account().unwrap();
        let c = s.db().unwrap().campaign(&a.customer_id, id).unwrap();
        assert_eq!(c.status, "PAUSED");
        assert!(c.end_date.is_some());
        let on: bool = s
            .db()
            .unwrap()
            .conn
            .query_row(
                "SELECT brake_on FROM campaigns WHERE customer_id=? AND campaign_id=?",
                rusqlite::params![a.customer_id, id],
                |r| r.get(0),
            )
            .unwrap();
        assert!(on);
        s.execute(
            "campaign_status",
            json!({"campaign_id":id,"status":"ENABLED"}),
        )
        .unwrap();
        s.execute(
            "campaign_budget",
            json!({"campaign_id":id,"amount":"20.25"}),
        )
        .unwrap();
        s.gateway = Box::new(MockGateway::new());
        s.restore_mock().unwrap();
        s.execute(
            "campaign_status",
            json!({"campaign_id":id,"status":"PAUSED"}),
        )
        .unwrap();
        let c = s.db().unwrap().campaign(&a.customer_id, id).unwrap();
        assert_eq!(c.status, "PAUSED");
        assert_eq!(c.daily_budget_micros, Some(20_250_000));
        let kw = s
            .execute(
                "keyword_metrics",
                json!({"keywords":["one","two","three"],"country_code":"US","language":"en"}),
            )
            .unwrap();
        assert!(kw[2]["avg_monthly_searches"].is_null());
        assert!(s
            .execute(
                "keyword_metrics",
                json!({"keywords":vec!["a";21],"country_code":"US","language":"en"})
            )
            .is_err());
    }
    #[test]
    fn import_preview_commits_once_and_export_contains_no_credentials() {
        let d = tempfile::tempdir().unwrap();
        let mut s = connected(d.path().into());
        let id = s.snapshot().unwrap()["campaigns"][0]["campaign_id"]
            .as_str()
            .unwrap()
            .to_string();
        let csv = format!(
            "id,date,amount,note\n{id},{},0,recorded zero\n",
            s.today().unwrap()
        );
        let p = s
            .execute(
                "import_preview",
                json!({"text":csv,"mapping":{"campaign":0,"date":1,"amount":2,"note":3}}),
            )
            .unwrap();
        s.execute("import_commit", json!({"preview_id":p["preview_id"]}))
            .unwrap();
        assert!(s
            .execute("import_commit", json!({"preview_id":p["preview_id"]}))
            .is_err());
        s.execute(
            "save_project",
            json!({"name":"=UNTRUSTED()","commission_notes":"@formula"}),
        )
        .unwrap();
        let exported = s.export_to(d.path().into()).unwrap();
        let bytes = fs::read(exported["json_path"].as_str().unwrap()).unwrap();
        let raw = String::from_utf8(bytes).unwrap();
        assert!(!raw.contains("mock-google-value"));
        assert!(!raw.contains("mock-session-value"));
        let mut zip =
            zip::ZipArchive::new(fs::File::open(exported["zip_path"].as_str().unwrap()).unwrap())
                .unwrap();
        assert_eq!(zip.len(), 8);
        let mut text = String::new();
        std::io::Read::read_to_string(&mut zip.by_name("programs.csv").unwrap(), &mut text)
            .unwrap();
        assert!(text.contains("'=UNTRUSTED()"));
    }
    #[test]
    fn offline_quota_revocation_and_delete_preserve_safety() {
        let d = tempfile::tempdir().unwrap();
        let mut s = connected(d.path().into());
        let before = s.snapshot().unwrap()["campaigns"].clone();
        s.execute("mock_scenario", json!({"scenario":"offline"}))
            .unwrap();
        assert_eq!(
            s.execute("sync", json!({"days":7})).unwrap_err().code,
            "offline"
        );
        assert_eq!(s.snapshot().unwrap()["campaigns"], before);
        s.execute("mock_scenario", json!({"scenario":"quota_exceeded"}))
            .unwrap();
        assert_eq!(
            s.execute("sync", json!({"days":30}))
                .unwrap_err()
                .retry_after,
            Some(60)
        );
        s.execute("mock_scenario", json!({"scenario":"google_auth_revoked"}))
            .unwrap();
        assert_eq!(
            s.execute("sync", json!({"days":30})).unwrap_err().code,
            "google_auth_revoked"
        );
        assert_eq!(s.snapshot().unwrap()["google_connected"], false);
        s.execute("mock_scenario", json!({"scenario":"normal"}))
            .unwrap();
        let path = s.db_path().unwrap();
        assert!(s
            .execute("remove_local_data", json!({"confirmation":"NO"}))
            .is_err());
        s.execute("remove_local_data", json!({"confirmation":"DELETE"}))
            .unwrap();
        assert!(!path.exists());
        assert_eq!(s.snapshot().unwrap()["signed_in"], false);
    }
    #[test]
    fn expired_session_does_not_block_local_export() {
        let d = tempfile::tempdir().unwrap();
        let mut s = connected(d.path().into());
        s.vault.delete(&s.session_key()).unwrap();
        s.user = None;
        let state = s.bootstrap().unwrap();
        assert_eq!(state["signed_in"], false);
        assert!(state["user"].is_object());
        let exported = s.export_to(d.path().into()).unwrap();
        assert!(std::path::Path::new(exported["json_path"].as_str().unwrap()).exists());
    }
    #[test]
    fn cached_identity_is_scoped_to_gateway_and_mode() {
        let d = tempfile::tempdir().unwrap();
        let mut s = connected(d.path().into());
        s.config.last_scope = "another-origin-or-mode".into();
        s.config.gateway_url = "https://another-gateway.test".into();
        s.user = None;
        let out = s.bootstrap().unwrap();
        assert_eq!(out["signed_in"], false);
        assert!(out["user"].is_null());
        assert_eq!(out["campaigns"].as_array().unwrap().len(), 0);
    }
    #[test]
    fn ui_language_is_the_only_setting_command() {
        let d = tempfile::tempdir().unwrap();
        let mut s = service(d.path().into());
        assert!(s.set_setting("ui.language", "vi").is_err());
        login(&mut s, "lang@example.test");
        assert!(s.set_setting("brake_days", "9").is_err());
        assert!(s.get_setting("brake_days").is_err());
        assert!(s.set_setting("ui.language", "fr").is_err());
        assert!(s.get_setting("ui.language").unwrap()["value"].is_null());
        assert_eq!(s.set_setting("ui.language", "vi").unwrap()["value"], "vi");
        assert_eq!(s.get_setting("ui.language").unwrap()["value"], "vi");
        assert_eq!(s.set_setting("ui.language", "en").unwrap()["value"], "en");
        assert_eq!(s.db().unwrap().setting("brake_days", "3").unwrap(), "3");
        assert!(s.set_setting("telemetry.consent", "maybe").is_err());
        assert!(s.get_setting("telemetry.consent").unwrap()["value"].is_null());
        assert_eq!(
            s.set_setting("telemetry.consent", "no").unwrap()["value"],
            "no"
        );
    }
    #[test]
    fn telemetry_waits_for_consent_and_the_payload_has_no_private_fields() {
        let d = tempfile::tempdir().unwrap();
        let mut s = service(d.path().into());
        login(&mut s, "hidden@example.test");
        assert!(s.execute("brake_days", json!({"days": 0})).is_err());
        s.flush_telemetry().unwrap();
        assert!(s.gateway.drain_telemetry().is_empty());
        assert_eq!(queued(&s), 0);
        s.set_setting("telemetry.consent", "yes").unwrap();
        assert!(s.execute("brake_days", json!({"days": 0})).is_err());
        assert!(queued(&s) >= 1);
        s.set_setting("telemetry.consent", "no").unwrap();
        assert_eq!(queued(&s), 0);
        assert!(s.gateway.drain_telemetry().is_empty());
        s.set_setting("telemetry.consent", "yes").unwrap();
        let day = (Utc::now().date_naive() - Duration::days(2)).to_string();
        s.db()
            .unwrap()
            .conn
            .execute(
                "INSERT INTO telemetry_queue(day,kind,name,code,command,count) VALUES(?1,'event','campaign_sync','','',2),(?1,'error','','invalid_request','brake_days',1)",
                [&day],
            )
            .unwrap();
        s.db()
            .unwrap()
            .set("google_email", "hidden@example.test")
            .unwrap();
        s.flush_telemetry().unwrap();
        let posted = s.gateway.drain_telemetry();
        assert_eq!(posted.len(), 1);
        let text = posted[0].to_string();
        for leaked in [
            "hidden@example.test",
            "Brake days",
            "message",
            "customer",
            "@",
        ] {
            assert!(!text.contains(leaked), "{leaked} in {text}");
        }
        assert!(!s.gateway.telemetry_used_credentials());
        let mut keys = posted[0]
            .as_object()
            .unwrap()
            .keys()
            .cloned()
            .collect::<Vec<_>>();
        keys.sort();
        assert_eq!(
            keys,
            vec!["app_version", "day", "errors", "events", "install_id", "os"]
        );
        assert_eq!(posted[0]["events"][0]["name"], "campaign_sync");
        assert_eq!(posted[0]["errors"][0]["command"], "brake_days");
        assert!(posted[0]["errors"][0].get("message").is_none());
    }
    fn queued(s: &Service) -> i64 {
        s.db()
            .unwrap()
            .conn
            .query_row("SELECT COUNT(*) FROM telemetry_queue", [], |row| row.get(0))
            .unwrap()
    }
    #[test]
    fn desktop_handoff_keeps_secrets_in_rust_and_cancel_invalidates_it() {
        let d = tempfile::tempdir().unwrap();
        let mut s = service(d.path().into());
        let b = s.execute("desktop_begin", json!({})).unwrap();
        assert_eq!(b["user_code"], "ABCD-2345");
        assert!(!b.to_string().contains("poll_secret"));
        assert!(!b.to_string().contains("handle"));
        s.execute("desktop_cancel", json!({})).unwrap();
        assert!(s.execute("desktop_poll", json!({})).is_err());
    }
    #[test]
    fn browser_url_is_bound_to_the_expected_web_origin_and_handle() {
        assert_eq!(
            web_app_url("https://api.affgrowkit.com"),
            "https://app.affgrowkit.com"
        );
        assert_eq!(
            web_app_url("http://127.0.0.1:8787"),
            "http://127.0.0.1:5174"
        );
        let web = "https://app.affgrowkit.com";
        assert!(validate_login_url(
            "https://app.affgrowkit.com/desktop?handle=abc",
            web,
            "abc",
            false
        )
        .is_ok());
        for url in [
            "https://evil.test/desktop?handle=abc",
            "https://app.affgrowkit.com/account?handle=abc",
            "https://app.affgrowkit.com/desktop?handle=other",
            "https://user:password@app.affgrowkit.com/desktop?handle=abc",
            "https://app.affgrowkit.com/desktop?handle=abc&next=evil",
        ] {
            assert!(validate_login_url(url, web, "abc", false).is_err());
        }
        assert!(validate_login_url("about:blank", web, "abc", false).is_err());
    }
    #[test]
    fn desktop_terminal_states_clear_secrets_and_do_not_create_sessions() {
        let d = tempfile::tempdir().unwrap();
        let mut s = service(d.path().into());
        for terminal in ["denied", "expired"] {
            s.gateway.scenario(terminal).unwrap();
            s.execute("desktop_begin", json!({})).unwrap();
            assert_eq!(
                s.execute("desktop_poll", json!({})).unwrap()["status"],
                terminal
            );
            assert!(s.desktop_pending.is_none());
            assert_eq!(s.snapshot().unwrap()["signed_in"], false);
        }
        s.gateway.scenario("normal").unwrap();
        s.execute("desktop_begin", json!({})).unwrap();
        s.desktop_pending.as_mut().unwrap().expires = Instant::now();
        assert_eq!(
            s.execute("desktop_poll", json!({})).unwrap()["status"],
            "expired"
        );
        assert!(s.desktop_pending.is_none());
    }
    #[test]
    fn cancelling_an_inflight_claim_clears_a_just_issued_session() {
        let d = tempfile::tempdir().unwrap();
        let mut s = service(d.path().into());
        login(&mut s, "cancel@example.test");
        s.execute("desktop_cancel", json!({})).unwrap();
        assert_eq!(s.snapshot().unwrap()["signed_in"], false);
        assert!(s.vault.get(&s.session_key()).unwrap().is_none());
    }
    #[test]
    fn account_snapshot_allowlists_public_plan_and_quota_fields() {
        let d = tempfile::tempdir().unwrap();
        let mut s = service(d.path().into());
        s.apply_account(&json!({"plan":{"code":"pro","expires_at":null,"unexpected":"private-value"},"entitlements":{"ads":true,"unexpected":"private-value"},"quota":{"used_today":null,"limit_today":1500,"unexpected":"private-value"}})).unwrap();
        let state = s.snapshot().unwrap();
        assert_eq!(state["plan"]["code"], "pro");
        assert!(state["quota"]["used_today"].is_null());
        assert!(!state.to_string().contains("private-value"));
    }
    #[test]
    fn free_plan_blocks_ads_but_preserves_projects_and_local_removal() {
        let d = tempfile::tempdir().unwrap();
        let mut s = connected(d.path().into());
        s.entitlements = json!({"ads":false});
        for action in [
            "google_begin",
            "sync",
            "keyword_metrics",
            "campaign_status",
            "campaign_budget",
            "create_campaign",
            "link_brake",
        ] {
            assert_eq!(
                s.execute(action, json!({})).unwrap_err().code,
                "plan_required"
            );
        }
        assert!(s
            .execute("save_project", json!({"name":"Free workspace"}))
            .is_ok());
        let path = s.db_path().unwrap();
        s.execute("remove_local_data", json!({"confirmation":"DELETE"}))
            .unwrap();
        assert!(!path.exists());
        assert_eq!(s.snapshot().unwrap()["signed_in"], false);
        assert!(s.execute("auth", json!({})).is_err());
    }
    #[test]
    fn oauth_claim_never_returns_credentials_to_ipc() {
        let d = tempfile::tempdir().unwrap();
        let mut s = service(d.path().into());
        login(&mut s, "oauth@example.test");
        for scenario in ["denied", "expired", "normal"] {
            s.gateway.scenario(scenario).unwrap();
            let v = s
                .call("POST", "/v1/google/connect/begin", json!({}), false)
                .unwrap();
            s.pending = Some(Pending {
                handle: Zeroizing::new(v["handle"].as_str().unwrap().into()),
                expires: Instant::now() + Timeout::from_secs(300),
            });
            let first = s.execute("google_poll", json!({})).unwrap();
            let last = if scenario == "normal" {
                assert_eq!(first["status"], "pending");
                s.execute("google_poll", json!({})).unwrap()
            } else {
                first
            };
            assert_eq!(
                last["status"],
                if scenario == "normal" {
                    "done"
                } else {
                    scenario
                }
            );
            assert!(s.pending.is_none());
            assert!(!last.to_string().contains("mock-google-value"));
            assert!(!last.to_string().contains("refresh_token"));
        }
        assert_eq!(s.snapshot().unwrap()["google_connected"], true);
    }
}
