use crate::domain::*;
use chrono::{Duration, Utc};
use serde_json::{json, Value};
use std::{collections::BTreeMap, io::Read, time::Duration as Timeout};

pub trait Gateway: Send {
    fn request(
        &mut self,
        method: &str,
        path: &str,
        body: Value,
        session: Option<&str>,
        refresh: Option<&str>,
    ) -> Result<Value>;
    fn scenario(&mut self, _scenario: &str) -> Result<()> {
        Err(AppError::invalid(
            "Mock scenarios are only available in mock mode.",
        ))
    }
    fn restore(&mut self, _customer: &str, _campaigns: Vec<Campaign>) {}
    #[cfg(test)]
    fn drain_telemetry(&mut self) -> Vec<Value> {
        Vec::new()
    }
    #[cfg(test)]
    fn telemetry_used_credentials(&self) -> bool {
        false
    }
}
pub struct HttpGateway {
    base: String,
    client: reqwest::blocking::Client,
}
impl HttpGateway {
    pub fn new(base: &str) -> Result<Self> {
        Ok(Self {
            base: validate_gateway(base)?,
            client: reqwest::blocking::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .connect_timeout(Timeout::from_secs(10))
                .timeout(Timeout::from_secs(45))
                .build()
                .map_err(|_| {
                    AppError::new("offline", "Could not initialize the gateway connection.")
                })?,
        })
    }
}
pub fn safe_error(code: &str, retry: Option<u64>) -> AppError {
    let (code,message)=match code {
        "unauthorized"=>("unauthorized","Your app session expired. Sign in again."),
        "plan_required"=>("plan_required","Google Ads tools require Pro. Upgrade on app.affgrowkit.com."),
        "reauth_required"=>("reauth_required","Sign in again on app.affgrowkit.com to continue."),
        "forbidden_locked"=>("forbidden_locked","This account is locked. Contact support@affgrowkit.com."),
        "quota_exceeded"=>("quota_exceeded","Gateway quota exceeded. Wait before trying again."),
        "google_auth_revoked"=>("google_auth_revoked","Google Ads access was revoked. Reconnect your Google account."),
        "invalid_request"=>("invalid_request","The gateway rejected this request. Check your input and try again."),
        "not_found"=>("not_found","The requested item was not found. Sync and try again."),
        "google_error"=>("google_error","Google Ads could not complete this action. Check your account and try again."),
        "offline"=>("offline","The gateway is unreachable. Cached data is available. An interrupted action may have reached the gateway; sync and check your account before retrying."),
        _=>("internal","The gateway could not complete this request. Try again later.")
    };
    AppError {
        code: code.into(),
        message: message.into(),
        retry_after: retry,
    }
}
impl Gateway for HttpGateway {
    fn request(
        &mut self,
        method: &str,
        path: &str,
        body: Value,
        session: Option<&str>,
        refresh: Option<&str>,
    ) -> Result<Value> {
        let verb = reqwest::Method::from_bytes(method.as_bytes())
            .map_err(|_| AppError::invalid("Invalid operation."))?;
        let mut req = self.client.request(verb, format!("{}{path}", self.base));
        if let Some(s) = session {
            req = req.bearer_auth(s);
        }
        if let Some(s) = refresh {
            let mut value = reqwest::header::HeaderValue::from_str(s).map_err(|_| {
                AppError::new(
                    "credential_error",
                    "Stored Google credentials are invalid. Reconnect Google Ads.",
                )
            })?;
            value.set_sensitive(true);
            req = req.header("X-Google-Refresh-Token", value);
        }
        if method != "GET" {
            req = req.json(&body);
        }
        let response = req.send().map_err(|_| safe_error("offline", None))?;
        let status = response.status();
        let retry = response
            .headers()
            .get("retry-after")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse().ok());
        let mut bytes = Vec::new();
        response
            .take(20_000_001)
            .read_to_end(&mut bytes)
            .map_err(|_| safe_error("offline", None))?;
        if bytes.len() > 20_000_000 {
            return Err(AppError::new(
                "invalid_response",
                "Gateway response is too large.",
            ));
        }
        let v: Value = serde_json::from_slice(&bytes).map_err(|_| {
            AppError::new(
                "invalid_response",
                "The gateway returned an unexpected response.",
            )
        })?;
        if !status.is_success() {
            return Err(safe_error(
                v["error"]["code"]
                    .as_str()
                    .unwrap_or(if status.as_u16() == 401 {
                        "unauthorized"
                    } else {
                        "internal"
                    }),
                v["error"]["retry_after"]
                    .as_u64()
                    .or(v["retry_after"].as_u64())
                    .or(retry),
            ));
        }
        Ok(v)
    }
}

pub struct MockGateway {
    scenario: String,
    claims: BTreeMap<String, u8>,
    campaigns: BTreeMap<String, Vec<Campaign>>,
    next_id: u64,
    pub(crate) email: String,
    pub pro: bool,
    desktop_claims: BTreeMap<String, std::time::Instant>,
    #[cfg(test)]
    telemetry: Vec<Value>,
    #[cfg(test)]
    telemetry_authed: bool,
}
impl MockGateway {
    pub fn new() -> Self {
        Self {
            scenario: "normal".into(),
            claims: BTreeMap::new(),
            campaigns: BTreeMap::new(),
            next_id: 4000,
            email: "demo@affgrowkit.test".into(),
            pro: std::env::var("AFFGROWKIT_MOCK_PLAN").ok().as_deref() != Some("free"),
            desktop_claims: BTreeMap::new(),
            #[cfg(test)]
            telemetry: Vec::new(),
            #[cfg(test)]
            telemetry_authed: false,
        }
    }
    fn seed(customer: &str) -> Vec<Campaign> {
        let names = ["Workspace tools", "Learning platform", "Hosting essentials"];
        names
            .iter()
            .enumerate()
            .map(|(i, name)| {
                let daily = (0..90)
                    .map(|n| Daily {
                        date: (Utc::now().date_naive() - Duration::days(n)).to_string(),
                        cost_micros: if i == 2 {
                            Some(0)
                        } else {
                            Some((8 + i as i64) * 1_000_000 + (n % 7) * 250_000)
                        },
                        clicks: if i == 2 {
                            Some(0)
                        } else {
                            Some(10 + i as i64 + n % 5)
                        },
                        impressions: Some(if i == 2 { 0 } else { 220 + i as i64 * 40 }),
                    })
                    .collect();
                Campaign {
                    campaign_id: format!("{customer}{}", i + 1),
                    name: name.to_string(),
                    status: if i == 2 { "PAUSED" } else { "ENABLED" }.into(),
                    channel: "SEARCH".into(),
                    daily_budget_micros: Some((15 + i as i64 * 5) * 1_000_000),
                    end_date: Some((Utc::now().date_naive() + Duration::days(1)).to_string()),
                    cost_micros: None,
                    clicks: None,
                    impressions: None,
                    avg_cpc_micros: None,
                    daily,
                }
            })
            .collect()
    }
}
impl Gateway for MockGateway {
    fn restore(&mut self, customer: &str, cached: Vec<Campaign>) {
        let campaigns = self
            .campaigns
            .entry(customer.into())
            .or_insert_with(|| Self::seed(customer));
        for c in cached {
            self.next_id = self.next_id.max(c.campaign_id.parse().unwrap_or(0));
            if let Some(old) = campaigns
                .iter_mut()
                .find(|x| x.campaign_id == c.campaign_id)
            {
                old.status = c.status;
                old.daily_budget_micros = c.daily_budget_micros;
                old.end_date = c.end_date;
            } else {
                campaigns.push(c);
            }
        }
    }
    fn scenario(&mut self, s: &str) -> Result<()> {
        if ![
            "normal",
            "offline",
            "quota_exceeded",
            "google_auth_revoked",
            "denied",
            "expired",
            "google_error",
            "forbidden_locked",
        ]
        .contains(&s)
        {
            return Err(AppError::invalid("Unknown mock scenario."));
        }
        self.scenario = s.into();
        Ok(())
    }
    fn request(
        &mut self,
        method: &str,
        path: &str,
        body: Value,
        session: Option<&str>,
        refresh: Option<&str>,
    ) -> Result<Value> {
        if self.scenario == "offline" {
            return Err(safe_error("offline", None));
        }
        if self.scenario == "forbidden_locked" {
            return Err(safe_error("forbidden_locked", None));
        }
        if path == "/v1/telemetry" {
            #[cfg(test)]
            {
                if session.is_some() || refresh.is_some() {
                    self.telemetry_authed = true;
                }
                self.telemetry.push(body);
            }
            #[cfg(not(test))]
            {
                let _ = (session, refresh, body);
            }
            return Ok(json!({}));
        }
        if path == "/v1/auth/desktop/begin" {
            self.next_id += 1;
            let handle = format!("desktop-{}", self.next_id);
            self.desktop_claims
                .insert(handle.clone(), std::time::Instant::now());
            return Ok(
                json!({"handle":handle,"poll_secret":"mock-poll-secret","user_code":"ABCD-2345","login_url":"about:blank","expires_in":600,"interval":2}),
            );
        }
        if path == "/v1/auth/desktop/claim" {
            let h = body["handle"].as_str().unwrap_or("");
            let Some(started) = self.desktop_claims.get(h) else {
                return Ok(json!({"status":"expired"}));
            };
            if body["poll_secret"] != "mock-poll-secret" || started.elapsed().as_secs() >= 600 {
                self.desktop_claims.remove(h);
                return Ok(json!({"status":"expired"}));
            }
            if ["denied", "expired"].contains(&self.scenario.as_str()) {
                self.desktop_claims.remove(h);
                return Ok(json!({"status":self.scenario}));
            }
            if started.elapsed().as_secs() < 2 {
                return Ok(json!({"status":"pending"}));
            }
            self.desktop_claims.remove(h);
            return Ok(
                json!({"status":"done","session_token":"mock-session-value","user":{"id":format!("mock-{}",crate::service::digest(&self.email)),"email":self.email}}),
            );
        }
        if session.is_none() {
            return Err(safe_error("unauthorized", None));
        }
        if !self.pro && (path.starts_with("/v1/ads/") || path == "/v1/google/connect/begin") {
            return Err(safe_error("plan_required", None));
        }
        match path {
            "/v1/me" => {
                if method == "DELETE" {
                    Err(safe_error("invalid_request", None))
                } else {
                    Ok(
                        json!({"user":{"id":format!("mock-{}",crate::service::digest(&self.email)),"email":self.email,"name":"Demo workspace","auth_methods":["google"],"created_at":"2026-12-25T00:00:00Z"},"plan":{"code":if self.pro {"pro"} else {"free"},"expires_at":null},"entitlements":{"ads":self.pro},"quota":{"used_today":24,"limit_today":1500}}),
                    )
                }
            }
            "/v1/auth/logout" => Ok(json!({})),
            "/v1/google/connect/begin" => {
                self.next_id += 1;
                let h = format!("mock-handle-{}", self.next_id);
                self.claims.insert(h.clone(), 0);
                Ok(json!({"auth_url":"about:blank","handle":h,"expires_in":300}))
            }
            "/v1/google/connect/claim" => {
                let h = body["handle"].as_str().unwrap_or("");
                if matches!(self.scenario.as_str(), "denied" | "expired") {
                    return Ok(json!({"status":self.scenario}));
                }
                let count = self
                    .claims
                    .get_mut(h)
                    .ok_or_else(|| AppError::invalid("Claim handle is no longer available."))?;
                *count += 1;
                if *count < 2 {
                    Ok(json!({"status":"pending"}))
                } else {
                    self.claims.remove(h);
                    Ok(
                        json!({"status":"done","refresh_token":"mock-google-value","google_email":"demo-google@example.test"}),
                    )
                }
            }
            "/v1/google/disconnect" => Ok(json!({})),
            _ => {
                if !path.starts_with("/v1/ads/") {
                    return Err(safe_error("not_found", None));
                }
                if ["quota_exceeded", "google_auth_revoked", "google_error"]
                    .contains(&self.scenario.as_str())
                {
                    return Err(safe_error(
                        &self.scenario,
                        if self.scenario == "quota_exceeded" {
                            Some(60)
                        } else {
                            None
                        },
                    ));
                }
                if refresh.is_none() {
                    return Err(safe_error("google_auth_revoked", None));
                }
                let customer = body["customer_id"].as_str().unwrap_or("1001").to_string();
                let campaigns = self
                    .campaigns
                    .entry(customer.clone())
                    .or_insert_with(|| Self::seed(&customer));
                match path.trim_start_matches("/v1/ads/") {
                    "list_accounts" => Ok(
                        json!({"accounts":[{"customer_id":"100","name":"Demo manager","currency":"USD","time_zone":"America/New_York","is_manager":true,"parent_manager_id":null},{"customer_id":"1001","name":"Affiliate workspace","currency":"USD","time_zone":"America/New_York","is_manager":false,"parent_manager_id":"100"},{"customer_id":"2002","name":"Europe projects","currency":"EUR","time_zone":"Europe/Berlin","is_manager":false,"parent_manager_id":null}]}),
                    ),
                    "campaign_report" => {
                        let days = body["days"].as_i64().unwrap_or(30);
                        let start =
                            (Utc::now().date_naive() - Duration::days(days - 1)).to_string();
                        let report = campaigns
                            .iter()
                            .cloned()
                            .map(|mut c| {
                                c.daily.retain(|d| d.date >= start);
                                c.cost_micros = sum(c.daily.iter().map(|d| d.cost_micros));
                                c.clicks = sum(c.daily.iter().map(|d| d.clicks));
                                c.impressions = sum(c.daily.iter().map(|d| d.impressions));
                                c.avg_cpc_micros =
                                    c.cost_micros.zip(c.clicks).and_then(|(cost, clicks)| {
                                        if clicks > 0 {
                                            Some(cost / clicks)
                                        } else {
                                            None
                                        }
                                    });
                                c
                            })
                            .collect::<Vec<_>>();
                        Ok(
                            json!({"currency":if customer=="2002"{"EUR"}else{"USD"},"campaigns":report}),
                        )
                    }
                    "keyword_metrics" => Ok(
                        json!({"keywords":body["keywords"].as_array().unwrap_or(&vec![]).iter().enumerate().map(|(i,k)|json!({"text":k,"avg_monthly_searches":if i==2{None}else{Some(1200+i*800)},"low_bid_micros":Some(400000+i*100000),"high_bid_micros":if i==2{None}else{Some(1800000+i*100000)},"competition":"MEDIUM"})).collect::<Vec<_>>()}),
                    ),
                    "create_search_campaign" => {
                        validate_ad(&body)?;
                        self.next_id += 1;
                        let id = self.next_id.to_string();
                        campaigns.push(Campaign {
                            campaign_id: id.clone(),
                            name: body["name"].as_str().unwrap().into(),
                            status: "PAUSED".into(),
                            channel: "SEARCH".into(),
                            daily_budget_micros: body["daily_budget_micros"].as_i64(),
                            end_date: body["end_date"].as_str().map(Into::into),
                            cost_micros: Some(0),
                            clicks: Some(0),
                            impressions: Some(0),
                            avg_cpc_micros: None,
                            daily: vec![],
                        });
                        Ok(json!({"campaign_id":id,"ad_group_id":"5000","status":"PAUSED"}))
                    }
                    command => {
                        let c = campaigns
                            .iter_mut()
                            .find(|c| Some(c.campaign_id.as_str()) == body["campaign_id"].as_str())
                            .ok_or_else(|| safe_error("not_found", None))?;
                        match command {
                            "set_campaign_status" => {
                                c.status = body["status"].as_str().unwrap_or("PAUSED").into();
                                Ok(json!({"campaign_id":c.campaign_id,"status":c.status}))
                            }
                            "set_daily_budget" => {
                                c.daily_budget_micros = body["daily_budget_micros"].as_i64();
                                Ok(
                                    json!({"campaign_id":c.campaign_id,"daily_budget_micros":c.daily_budget_micros}),
                                )
                            }
                            "set_end_date" => {
                                c.end_date = body["end_date"].as_str().map(Into::into);
                                Ok(json!({"campaign_id":c.campaign_id,"end_date":c.end_date}))
                            }
                            _ => Err(safe_error("not_found", None)),
                        }
                    }
                }
            }
        }
    }
    #[cfg(test)]
    fn drain_telemetry(&mut self) -> Vec<Value> {
        std::mem::take(&mut self.telemetry)
    }
    #[cfg(test)]
    fn telemetry_used_credentials(&self) -> bool {
        self.telemetry_authed
    }
}
fn sum(mut values: impl Iterator<Item = Option<i64>>) -> Option<i64> {
    values.try_fold(0i64, |sum, n| sum.checked_add(n?))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn http_gateway_sends_auth_headers_and_sanitizes_error_bodies() {
        use std::net::TcpListener;
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let worker = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Timeout::from_secs(5)))
                .unwrap();
            let mut request = Vec::new();
            let mut buffer = [0u8; 4096];
            loop {
                let n = stream.read(&mut buffer).unwrap();
                request.extend_from_slice(&buffer[..n]);
                let text = String::from_utf8_lossy(&request);
                if let Some((headers, body)) = text.split_once("\r\n\r\n") {
                    let length = headers
                        .lines()
                        .find_map(|l| {
                            l.to_lowercase()
                                .strip_prefix("content-length: ")
                                .and_then(|s| s.parse::<usize>().ok())
                        })
                        .unwrap_or(0);
                    if body.len() >= length {
                        break;
                    }
                }
            }
            let text = String::from_utf8(request).unwrap();
            let (headers, body) = text.split_once("\r\n\r\n").unwrap();
            let headers = headers.to_ascii_lowercase();
            assert!(headers.contains("authorization: bearer test-session"));
            assert!(headers.contains("x-google-refresh-token: test-refresh"));
            assert!(!body.contains("test-refresh"));
            let data: Value = serde_json::from_str(body).unwrap();
            assert_eq!(data["customer_id"], "1001");
            assert_eq!(data["login_customer_id"], "100");
            let error = r#"{"error":{"code":"quota_exceeded","message":"DO_NOT_RETURN_THIS","retry_after":17}}"#;
            use std::io::Write;
            write!(stream,"HTTP/1.1 429 Too Many Requests\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",error.len(),error).unwrap();
        });
        let mut gateway = HttpGateway::new(&format!("http://{address}")).unwrap();
        let error = gateway
            .request(
                "POST",
                "/v1/ads/campaign_report",
                json!({"customer_id":"1001","login_customer_id":"100","days":30}),
                Some("test-session"),
                Some("test-refresh"),
            )
            .unwrap_err();
        assert_eq!(error.code, "quota_exceeded");
        assert_eq!(error.retry_after, Some(17));
        assert!(!error.message.contains("DO_NOT_RETURN_THIS"));
        worker.join().unwrap();
    }
    #[test]
    fn mock_oauth_is_single_use_and_error_scenarios_are_structured() {
        let mut g = MockGateway::new();
        let b = g
            .request(
                "POST",
                "/v1/google/connect/begin",
                json!({}),
                Some("s"),
                None,
            )
            .unwrap();
        let body = json!({"handle":b["handle"]});
        assert_eq!(
            g.request(
                "POST",
                "/v1/google/connect/claim",
                body.clone(),
                Some("s"),
                None
            )
            .unwrap()["status"],
            "pending"
        );
        assert_eq!(
            g.request(
                "POST",
                "/v1/google/connect/claim",
                body.clone(),
                Some("s"),
                None
            )
            .unwrap()["status"],
            "done"
        );
        assert!(g
            .request("POST", "/v1/google/connect/claim", body, Some("s"), None)
            .is_err());
        for code in [
            "offline",
            "quota_exceeded",
            "google_auth_revoked",
            "google_error",
            "forbidden_locked",
        ] {
            g.scenario(code).unwrap();
            let e = g
                .request(
                    "POST",
                    "/v1/ads/list_accounts",
                    json!({}),
                    Some("s"),
                    Some("g"),
                )
                .unwrap_err();
            assert_eq!(e.code, code);
            assert!(!e.message.contains("mock-google-value"));
        }
    }
    #[test]
    fn mock_reports_have_consistent_paused_data_and_support_mcc_children() {
        let mut g = MockGateway::new();
        let a = g
            .request(
                "POST",
                "/v1/ads/list_accounts",
                json!({}),
                Some("s"),
                Some("g"),
            )
            .unwrap();
        assert_eq!(a["accounts"][1]["parent_manager_id"], "100");
        let r = g
            .request(
                "POST",
                "/v1/ads/campaign_report",
                json!({"customer_id":"1001","days":30}),
                Some("s"),
                Some("g"),
            )
            .unwrap();
        let paused = &r["campaigns"][2];
        assert_eq!(paused["status"], "PAUSED");
        for metric in ["cost_micros", "clicks", "impressions"] {
            assert_eq!(paused[metric], 0);
            assert!(paused["daily"]
                .as_array()
                .unwrap()
                .iter()
                .all(|day| day[metric] == 0));
        }
        assert!(paused["avg_cpc_micros"].is_null());
        assert_eq!(r["campaigns"][0]["daily"].as_array().unwrap().len(), 30);
    }
}
