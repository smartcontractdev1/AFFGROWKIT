from types import SimpleNamespace

from gateway.limits import operation_cost
from tests.conftest import auth, register
from tests.fakes import GoogleFailure, RefreshError, dig


def _one_atomic_mutate(calls) -> list:
    batches = [payload for kind, payload in calls if kind == "mutate"]
    assert len(batches) == 1
    partial = {
        "mutate_campaigns",
        "mutate_campaign_budgets",
        "mutate_ad_groups",
        "mutate_campaign_criteria",
        "mutate_ad_group_criteria",
        "mutate_ad_group_ads",
    }
    assert partial.isdisjoint(kind for kind, _ in calls)
    return batches[0]


def _only(operations, field: str):
    matched = [op for op in operations if field in op._values]
    assert len(matched) == 1
    return matched[0]


def _many(operations, field: str) -> list:
    return [op for op in operations if field in op._values]


def _headers(token: str, refresh: str = "refresh-SHOULD-NOT-LOG-9f3a") -> dict[str, str]:
    return {**auth(token), "X-Google-Refresh-Token": refresh}


def _seed_planner(world) -> None:
    world.google.geo_rows = [
        SimpleNamespace(geo_target_constant=SimpleNamespace(id="2840", country_code="US"))
    ]
    world.google.language_rows = [
        SimpleNamespace(language_constant=SimpleNamespace(id="1000", code="en"))
    ]


def _campaign_body(**extra) -> dict:
    body = {
        "customer_id": "1234567890",
        "name": "Winter shoes",
        "daily_budget_micros": 5000000,
        "country_code": "US",
        "language": "en",
        "keywords": [{"text": "winter shoes", "match": "EXACT"}, {"text": "warm boots", "match": "PHRASE"}],
        "ad": {
            "final_url": "https://shop.example/winter",
            "headlines": ["Warm winter shoes", "Free shipping", "Shop the pair"],
            "descriptions": ["Leather lined boots for cold days", "Order today, ships this week"],
        },
        "max_cpc_micros": 800000,
        "end_date": "2026-12-31",
    }
    body.update(extra)
    return body


def test_each_command_maps_the_request_and_paused_campaign(world):
    token = register(world)["session_token"]
    _seed_planner(world)
    world.google.customer_rows = [
        SimpleNamespace(
            customer=SimpleNamespace(
                id="1111111111",
                descriptive_name="Main",
                currency_code="USD",
                time_zone="America/Los_Angeles",
                manager=True,
            )
        )
    ]
    world.google.child_rows = [
        SimpleNamespace(
            customer_client=SimpleNamespace(
                id="2222222222",
                descriptive_name="Child",
                currency_code="USD",
                time_zone="America/Los_Angeles",
                manager=False,
                level=1,
            )
        ),
        SimpleNamespace(
            customer_client=SimpleNamespace(
                id="1111111111",
                descriptive_name="Main",
                currency_code="USD",
                time_zone="America/Los_Angeles",
                manager=True,
                level=0,
            )
        ),
    ]
    accounts = world.client.post("/v1/ads/list_accounts", headers=_headers(token), json={})
    assert accounts.status_code == 200, accounts.text
    listed = accounts.json()["accounts"]
    assert listed[0]["customer_id"] == "1111111111"
    assert listed[0]["is_manager"] is True
    assert listed[0]["parent_manager_id"] is None
    assert listed[1]["customer_id"] == "2222222222"
    assert listed[1]["parent_manager_id"] == "1111111111"

    world.google.report_rows = [
        SimpleNamespace(
            customer=SimpleNamespace(currency_code="USD"),
            campaign=SimpleNamespace(
                id="55",
                name="Winter",
                status=SimpleNamespace(name="PAUSED"),
                advertising_channel_type=SimpleNamespace(name="SEARCH"),
                end_date_time="2037-12-30 23:59:59",
            ),
            campaign_budget=SimpleNamespace(amount_micros=5000000),
            segments=SimpleNamespace(date="2026-12-24"),
            metrics=SimpleNamespace(cost_micros=0, clicks=0, impressions=3, average_cpc=0),
        ),
        SimpleNamespace(
            customer=SimpleNamespace(currency_code="USD"),
            campaign=SimpleNamespace(
                id="55",
                name="Winter",
                status=SimpleNamespace(name="PAUSED"),
                advertising_channel_type=SimpleNamespace(name="SEARCH"),
                end_date_time="2037-12-30 23:59:59",
            ),
            campaign_budget=SimpleNamespace(amount_micros=5000000),
            segments=SimpleNamespace(date="2026-12-25"),
            metrics=SimpleNamespace(cost_micros=None, clicks=4, impressions=None, average_cpc=None),
        ),
    ]
    report = world.client.post(
        "/v1/ads/campaign_report",
        headers=_headers(token),
        json={"customer_id": "1234567890", "days": 30, "login_customer_id": "99"},
    )
    assert report.status_code == 200, report.text
    campaign = report.json()["campaigns"][0]
    assert report.json()["currency"] == "USD"
    assert campaign["end_date"] is None
    assert campaign["cost_micros"] is None
    assert campaign["impressions"] is None
    assert campaign["clicks"] == 4
    assert campaign["avg_cpc_micros"] is None
    assert campaign["daily"][0]["cost_micros"] == 0
    assert campaign["daily"][0]["clicks"] == 0
    assert campaign["daily"][1]["cost_micros"] is None
    assert world.built[-1] == ("refresh-SHOULD-NOT-LOG-9f3a", "99")

    world.google.keyword_results = [
        SimpleNamespace(
            text="winter shoes",
            keyword_metrics=SimpleNamespace(
                avg_monthly_searches=0,
                low_top_of_page_bid_micros=1500000,
                high_top_of_page_bid_micros=0,
                competition=SimpleNamespace(name="LOW"),
            ),
        )
    ]
    keywords = world.client.post(
        "/v1/ads/keyword_metrics",
        headers=_headers(token),
        json={
            "customer_id": "1234567890",
            "keywords": ["winter shoes", "missing term"],
            "country_code": "US",
            "language": "en",
        },
    )
    assert keywords.status_code == 200, keywords.text
    rows = keywords.json()["keywords"]
    assert rows[0]["avg_monthly_searches"] is None
    assert rows[0]["low_bid_micros"] == 1500000
    assert rows[0]["high_bid_micros"] is None
    assert rows[0]["competition"] == "LOW"
    assert rows[1]["avg_monthly_searches"] is None
    assert rows[1]["competition"] is None
    request = [payload for kind, payload in world.google.calls if kind == "keyword_historical"][-1]
    assert dig(request, "language") == "languageConstants/1000"
    assert dig(request, "geo_target_constants") == ["geoTargetConstants/2840"]
    assert dig(request, "keyword_plan_network").name == "GOOGLE_SEARCH"

    before = len(world.google.calls)
    created = world.client.post(
        "/v1/ads/create_search_campaign", headers=_headers(token), json=_campaign_body()
    )
    assert created.status_code == 200, created.text
    assert created.json() == {"campaign_id": "55", "ad_group_id": "77", "status": "PAUSED"}
    fresh = world.google.calls[before:]
    assert [kind for kind, _ in fresh].count("search") == 2
    operations = _one_atomic_mutate(fresh)
    budget = dig(_only(operations, "campaign_budget_operation"), "campaign_budget_operation", "create")
    assert "campaignBudgets/-1" in dig(budget, "resource_name")
    campaign = dig(_only(operations, "campaign_operation"), "campaign_operation", "create")
    assert "campaigns/-2" in dig(campaign, "resource_name")
    assert dig(campaign, "status").name == "PAUSED"
    assert dig(campaign, "advertising_channel_type").name == "SEARCH"
    assert dig(campaign, "target_spend", "cpc_bid_ceiling_micros") == 800000
    assert "manual_cpc" not in campaign._values
    network = dig(campaign, "network_settings")
    assert dig(network, "target_google_search") is True
    assert dig(network, "target_search_network") is False
    assert dig(network, "target_content_network") is False
    assert dig(network, "target_partner_search_network") is False
    assert dig(campaign, "end_date_time") == "2026-12-31 23:59:59"
    assert dig(campaign, "contains_eu_political_advertising").name == "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING"
    for criterion in _many(operations, "campaign_criterion_operation"):
        created_criterion = dig(criterion, "campaign_criterion_operation", "create")
        assert dig(created_criterion, "status").name == "ENABLED"
        assert "campaigns/-2" in dig(created_criterion, "campaign")
    ad_group = dig(_only(operations, "ad_group_operation"), "ad_group_operation", "create")
    assert "adGroups/-3" in dig(ad_group, "resource_name")
    assert dig(ad_group, "status").name == "ENABLED"
    assert "cpc_bid_micros" not in ad_group._values
    assert dig(ad_group, "type_").name == "SEARCH_STANDARD"
    keyword_ops = _many(operations, "ad_group_criterion_operation")
    first_keyword = dig(keyword_ops[0], "ad_group_criterion_operation", "create")
    second_keyword = dig(keyword_ops[1], "ad_group_criterion_operation", "create")
    assert dig(first_keyword, "status").name == "ENABLED"
    assert dig(first_keyword, "keyword", "match_type").name == "EXACT"
    assert dig(second_keyword, "status").name == "ENABLED"
    assert dig(second_keyword, "keyword", "match_type").name == "PHRASE"
    ad_op = dig(_only(operations, "ad_group_ad_operation"), "ad_group_ad_operation", "create")
    assert dig(ad_op, "status").name == "ENABLED"
    assert dig(ad_op, "ad", "final_urls") == ["https://shop.example/winter"]
    headlines = dig(ad_op, "ad", "responsive_search_ad", "headlines")
    assert [dig(item, "text") for item in headlines] == [
        "Warm winter shoes",
        "Free shipping",
        "Shop the pair",
    ]

    world.google.budget_rows = [
        SimpleNamespace(campaign_budget=SimpleNamespace(resource_name="customers/1234567890/campaignBudgets/99"))
    ]
    status = world.client.post(
        "/v1/ads/set_campaign_status",
        headers=_headers(token),
        json={"customer_id": "1234567890", "campaign_id": "55", "status": "ENABLED"},
    )
    assert status.json() == {"campaign_id": "55", "status": "ENABLED"}
    status_op = [payload for kind, payload in world.google.calls if kind == "mutate_campaigns"][-1][0]
    assert dig(status_op, "update", "status").name == "ENABLED"
    assert dig(status_op, "update_mask", "paths") == ["status"]

    budget = world.client.post(
        "/v1/ads/set_daily_budget",
        headers=_headers(token),
        json={"customer_id": "1234567890", "campaign_id": "55", "daily_budget_micros": 9000000},
    )
    assert budget.json()["daily_budget_micros"] == 9000000
    budget_op = [payload for kind, payload in world.google.calls if kind == "mutate_campaign_budgets"][-1][0]
    assert dig(budget_op, "update", "amount_micros") == 9000000

    end = world.client.post(
        "/v1/ads/set_end_date",
        headers=_headers(token),
        json={"customer_id": "1234567890", "campaign_id": "55", "end_date": "2027-01-15"},
    )
    assert end.json() == {"campaign_id": "55", "end_date": "2027-01-15"}
    end_op = [payload for kind, payload in world.google.calls if kind == "mutate_campaigns"][-1][0]
    assert dig(end_op, "update", "end_date_time") == "2027-01-15 23:59:59"
    assert dig(end_op, "update_mask", "paths") == ["end_date_time"]
    assert operation_cost("create_search_campaign", _campaign_body()) == 10


def test_create_uses_target_spend_without_ceiling(world):
    token = register(world)["session_token"]
    _seed_planner(world)
    body = _campaign_body()
    del body["max_cpc_micros"]
    created = world.client.post("/v1/ads/create_search_campaign", headers=_headers(token), json=body)
    assert created.status_code == 200, created.text
    operations = _one_atomic_mutate(world.google.calls)
    campaign = dig(_only(operations, "campaign_operation"), "campaign_operation", "create")
    assert "target_spend" in campaign._values
    assert "cpc_bid_ceiling_micros" not in dig(campaign, "target_spend")._values
    assert "manual_cpc" not in campaign._values
    ad_group = dig(_only(operations, "ad_group_operation"), "ad_group_operation", "create")
    assert "cpc_bid_micros" not in ad_group._values
    assert operation_cost("create_search_campaign", body) == 10


def test_create_mutate_failure_creates_nothing(world):
    token = register(world)["session_token"]
    _seed_planner(world)
    world.google.mutate_error = GoogleFailure("POLICY_FINDING")
    before = len(world.google.calls)
    failed = world.client.post(
        "/v1/ads/create_search_campaign", headers=_headers(token), json=_campaign_body()
    )
    assert failed.status_code == 502
    assert failed.json()["error"]["code"] == "google_error"
    assert "shoes" not in failed.text
    fresh = world.google.calls[before:]
    kinds = [kind for kind, _ in fresh]
    assert kinds.count("search") == 2
    assert kinds.count("mutate") == 1
    assert not any(kind.startswith("mutate_") for kind in kinds)


def test_create_rejects_any_status_other_than_paused(world):
    token = register(world)["session_token"]
    _seed_planner(world)
    rejected = world.client.post(
        "/v1/ads/create_search_campaign",
        headers=_headers(token),
        json=_campaign_body(status="ENABLED"),
    )
    assert rejected.status_code == 400
    assert rejected.json()["error"]["code"] == "invalid_request"
    assert world.built == []

    allowed = world.client.post(
        "/v1/ads/create_search_campaign",
        headers=_headers(token),
        json=_campaign_body(status="PAUSED"),
    )
    assert allowed.status_code == 200
    assert allowed.json()["status"] == "PAUSED"


def test_customer_id_must_be_digits_and_days_are_bounded(world):
    token = register(world)["session_token"]
    bad_id = world.client.post(
        "/v1/ads/campaign_report",
        headers=_headers(token),
        json={"customer_id": "123-456", "days": 30},
    )
    assert bad_id.status_code == 400
    assert bad_id.json()["error"]["code"] == "invalid_request"
    bad_days = world.client.post(
        "/v1/ads/campaign_report",
        headers=_headers(token),
        json={"customer_id": "123", "days": 91},
    )
    assert bad_days.status_code == 400
    broad = world.client.post(
        "/v1/ads/create_search_campaign",
        headers=_headers(token),
        json=_campaign_body(keywords=[{"text": "shoes", "match": "BROAD"}]),
    )
    assert broad.status_code == 400
    assert world.built == []


def test_google_errors_map_to_contract_codes(world):
    token = register(world)["session_token"]
    world.google.explode = RefreshError("invalid_grant")
    revoked = world.client.post(
        "/v1/ads/campaign_report",
        headers=_headers(token),
        json={"customer_id": "1234567890", "days": 30},
    )
    assert revoked.status_code == 401
    assert revoked.json()["error"]["code"] == "google_auth_revoked"
    assert "refresh-SHOULD-NOT-LOG" not in revoked.text

    world.google.explode = GoogleFailure("authorization_error: USER_PERMISSION_DENIED")
    failed = world.client.post(
        "/v1/ads/campaign_report",
        headers=_headers(token),
        json={"customer_id": "1234567890", "days": 30},
    )
    assert failed.status_code == 502
    body = failed.json()["error"]
    assert body["code"] == "google_error"
    assert body["detail"] == "authorization_error: USER_PERMISSION_DENIED"
    assert "shoes" not in failed.text


def test_zero_clicks_keeps_real_zero_cost_and_null_average(world):
    token = register(world)["session_token"]
    world.google.report_rows = [
        SimpleNamespace(
            customer=SimpleNamespace(currency_code="EUR"),
            campaign=SimpleNamespace(
                id="7",
                name="Empty",
                status=SimpleNamespace(name="PAUSED"),
                advertising_channel_type=SimpleNamespace(name="SEARCH"),
                end_date_time="2026-12-31 23:59:59",
            ),
            campaign_budget=SimpleNamespace(amount_micros=1000),
            segments=SimpleNamespace(date="2026-12-25"),
            metrics=SimpleNamespace(cost_micros=0, clicks=0, impressions=0, average_cpc=0),
        )
    ]
    report = world.client.post(
        "/v1/ads/campaign_report",
        headers=_headers(token),
        json={"customer_id": "1234567890", "days": 1},
    )
    campaign = report.json()["campaigns"][0]
    assert campaign["cost_micros"] == 0
    assert campaign["clicks"] == 0
    assert campaign["impressions"] == 0
    assert campaign["avg_cpc_micros"] is None
    assert campaign["end_date"] == "2026-12-31"
