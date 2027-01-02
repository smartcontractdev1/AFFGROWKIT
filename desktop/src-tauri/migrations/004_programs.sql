-- Rename projects → programs and keep campaign links.
-- Old rows: name → project_name, program_url → website_url, network → platform,
-- commission_notes → notes. domain is the lower-case host, www. stripped.
-- A linked campaign means the program already entered the operational stage, so
-- status becomes CAMPAIGNING. Later syncs apply the campaign inference rules.
-- Report amounts stay NULL (missing), never a fabricated 0.

CREATE TABLE programs (
    id INTEGER PRIMARY KEY,
    project_name TEXT,
    website_url TEXT UNIQUE,
    domain TEXT,
    niche TEXT,
    platform TEXT,
    program_type TEXT,
    product_type TEXT,
    notes TEXT,
    project_age INTEGER,
    monthly_traffic TEXT,
    traffic_score INTEGER,
    traffic_trend TEXT,
    traffic_data TEXT,
    keyword_exact TEXT,
    secondary_keywords TEXT,
    tier_cpc TEXT,
    cpc_primary REAL,
    traffic_primary INTEGER,
    cpc_campaign_bid REAL,
    avg_commission_rate REAL,
    commission_flat REAL,
    avg_order_value REAL,
    commission_type TEXT,
    cookie_days INTEGER,
    min_payout TEXT,
    payout_schedule TEXT,
    payout_delay_days INTEGER,
    commission_hold_days INTEGER,
    payout_day_of_month INTEGER,
    payout_weekday TEXT,
    payout_methods TEXT,
    ship_to_countries TEXT,
    ship_to_worldwide INTEGER CHECK (ship_to_worldwide IS NULL OR ship_to_worldwide IN (0, 1)),
    ship_excluded_countries TEXT,
    regional_stores TEXT,
    signup_options TEXT,
    landing_url TEXT,
    referral_url TEXT,
    ads_url TEXT,
    aff_signup_url TEXT,
    aff_dashboard_url TEXT,
    pricing_url TEXT,
    logo_url TEXT,
    image_url TEXT,
    affiliate_contact_email TEXT,
    support_email TEXT,
    ad_headlines TEXT,
    ad_descriptions TEXT,
    coupon_code TEXT,
    coupon_discount TEXT,
    coupon_discount_mode TEXT,
    coupon_item TEXT,
    status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN (
        'DRAFT', 'PASSED', 'FAILED', 'READY', 'APPLIED', 'APPROVED',
        'CAMPAIGNING', 'RETIRED', 'REJECTED'
    )),
    reject_code TEXT,
    reject_reason TEXT,
    retired_reason TEXT,
    affiliate_closed_at TEXT,
    ads_banned_at TEXT,
    ads_banned_topics TEXT,
    report_currency TEXT,
    orders_count INTEGER,
    actual_earnings REAL,
    total_sales REAL,
    amount_paid REAL,
    amount_pending REAL,
    amount_approved REAL,
    referrals_clicks INTEGER,
    last_synced_at TEXT,
    sync_status TEXT,
    report_data_at TEXT,
    report_screenshot TEXT,
    brandkw TEXT,
    callouts TEXT,
    snippet_header TEXT,
    snippet_values TEXT,
    sitelinks TEXT,
    field_provenance TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO programs (id, project_name, website_url, platform, notes, domain, status)
SELECT
    id,
    name,
    NULLIF(TRIM(program_url), ''),
    NULLIF(TRIM(network), ''),
    NULLIF(TRIM(commission_notes), ''),
    CASE
        WHEN length(host) BETWEEN 1 AND 255
         AND instr(host, '.') > 1
         AND host NOT LIKE '% %'
         AND host NOT LIKE '.%'
         AND host NOT LIKE '%.'
         AND host NOT LIKE '%..%'
        THEN host
        ELSE NULL
    END,
    'DRAFT'
FROM (
    SELECT
        id, name, program_url, network, commission_notes,
        CASE WHEN cut LIKE 'www.%' THEN substr(cut, 5) ELSE cut END AS host
    FROM (
        SELECT
            id, name, program_url, network, commission_notes,
            trim(trim(
                CASE
                    WHEN instr(authority, ':') > 0 THEN substr(authority, 1, instr(authority, ':') - 1)
                    ELSE authority
                END
            ), '.') AS cut
        FROM (
            SELECT
                id, name, program_url, network, commission_notes,
                CASE
                    WHEN instr(stripped, '/') > 0 THEN substr(stripped, 1, instr(stripped, '/') - 1)
                    WHEN instr(stripped, '?') > 0 THEN substr(stripped, 1, instr(stripped, '?') - 1)
                    WHEN instr(stripped, '#') > 0 THEN substr(stripped, 1, instr(stripped, '#') - 1)
                    ELSE stripped
                END AS authority
            FROM (
                SELECT
                    id, name, program_url, network, commission_notes,
                    CASE
                        WHEN lower(trim(program_url)) LIKE 'https://%' THEN substr(lower(trim(program_url)), 9)
                        WHEN lower(trim(program_url)) LIKE 'http://%' THEN substr(lower(trim(program_url)), 8)
                        ELSE lower(trim(program_url))
                    END AS stripped
                FROM projects
            )
        )
    )
);

UPDATE programs
SET status = 'CAMPAIGNING'
WHERE id IN (SELECT project_id FROM campaigns WHERE project_id IS NOT NULL);

CREATE INDEX ix_programs_domain ON programs(domain);
CREATE INDEX ix_programs_status ON programs(status);
CREATE INDEX ix_programs_platform ON programs(platform);
CREATE INDEX ix_programs_niche ON programs(niche);
CREATE INDEX ix_programs_name ON programs(project_name);

CREATE TABLE campaigns__v4 (
    customer_id TEXT NOT NULL,
    campaign_id TEXT NOT NULL,
    project_id INTEGER REFERENCES programs(id) ON DELETE SET NULL,
    report_json TEXT NOT NULL,
    brake_on INTEGER NOT NULL DEFAULT 0 CHECK (brake_on IN (0, 1)),
    PRIMARY KEY (customer_id, campaign_id)
);
INSERT INTO campaigns__v4 (customer_id, campaign_id, project_id, report_json, brake_on)
SELECT customer_id, campaign_id, project_id, report_json, brake_on FROM campaigns;

CREATE TABLE campaign_daily_metrics__v4 (
    customer_id TEXT NOT NULL,
    campaign_id TEXT NOT NULL,
    date TEXT NOT NULL,
    cost_micros INTEGER,
    clicks INTEGER,
    impressions INTEGER,
    PRIMARY KEY (customer_id, campaign_id, date),
    FOREIGN KEY (customer_id, campaign_id) REFERENCES campaigns__v4(customer_id, campaign_id) ON DELETE CASCADE
);
INSERT INTO campaign_daily_metrics__v4 (customer_id, campaign_id, date, cost_micros, clicks, impressions)
SELECT customer_id, campaign_id, date, cost_micros, clicks, impressions FROM campaign_daily_metrics;

CREATE TABLE commissions__v4 (
    id INTEGER PRIMARY KEY,
    customer_id TEXT NOT NULL,
    campaign_id TEXT NOT NULL,
    date TEXT NOT NULL,
    amount_micros INTEGER NOT NULL,
    note TEXT NOT NULL,
    FOREIGN KEY (customer_id, campaign_id) REFERENCES campaigns__v4(customer_id, campaign_id) ON DELETE CASCADE
);
INSERT INTO commissions__v4 (id, customer_id, campaign_id, date, amount_micros, note)
SELECT id, customer_id, campaign_id, date, amount_micros, note FROM commissions;

DROP TABLE commissions;
DROP TABLE campaign_daily_metrics;
DROP TABLE campaigns;
DROP TABLE projects;

ALTER TABLE campaigns__v4 RENAME TO campaigns;
ALTER TABLE campaign_daily_metrics__v4 RENAME TO campaign_daily_metrics;
ALTER TABLE commissions__v4 RENAME TO commissions;

CREATE INDEX commission_period ON commissions(customer_id, campaign_id, date);
CREATE INDEX ix_campaigns_project ON campaigns(project_id);
