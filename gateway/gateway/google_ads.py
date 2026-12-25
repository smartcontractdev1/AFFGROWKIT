"""Google Ads commands. Copied patterns from the owner's client, not imported.

Missing numbers stay None. A Google 0 on Keyword Planner is treated as missing,
because Planner returns 0 when it has no data. Campaign metrics keep a real 0.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from gateway.errors import invalid_request

_NO_END = "2037-12-30"
_PLANNER_EMPTY = {None, 0}


def _enum(client, enum_name: str, member: str):
    return getattr(getattr(client.enums, enum_name), member)


def _enum_name(value) -> str | None:
    name = getattr(value, "name", value)
    if not isinstance(name, str) or name in {"", "UNSPECIFIED", "UNKNOWN"}:
        return None
    return name


def _missing_number(value) -> int | None:
    if value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _planner_number(value) -> int | None:
    number = _missing_number(value)
    if number in _PLANNER_EMPTY:
        return None
    return number


def _id_from_resource(resource_name: str) -> str:
    return str(resource_name).rstrip("/").split("/")[-1]


def _search(client, customer_id: str, query: str):
    service = client.get_service("GoogleAdsService")
    return service.search(customer_id=customer_id, query=query)


def _geo_id(client, customer_id: str, country_code: str) -> str:
    code = country_code.upper()
    query = f"""
        SELECT geo_target_constant.id, geo_target_constant.country_code
        FROM geo_target_constant
        WHERE geo_target_constant.country_code = '{code}'
          AND geo_target_constant.target_type = 'Country'
          AND geo_target_constant.status = 'ENABLED'
    """
    for row in _search(client, customer_id, query):
        geo = row.geo_target_constant
        if str(getattr(geo, "country_code", "")).upper() == code:
            return str(geo.id)
    raise invalid_request(f"Unknown country_code {country_code}.")


def _language_id(client, customer_id: str, language: str) -> str:
    code = language.lower()
    query = f"""
        SELECT language_constant.id, language_constant.code
        FROM language_constant
        WHERE language_constant.code = '{code}'
    """
    for row in _search(client, customer_id, query):
        lang = row.language_constant
        if str(getattr(lang, "code", "")).lower() == code:
            return str(lang.id)
    raise invalid_request(f"Unknown language {language}.")


def list_accounts(client) -> dict:
    customer_service = client.get_service("CustomerService")
    accessible = customer_service.list_accessible_customers()
    accounts: list[dict] = []
    seen: set[str] = set()

    def add(row: dict) -> None:
        cid = row["customer_id"]
        if cid in seen:
            return
        seen.add(cid)
        accounts.append(row)

    for resource in getattr(accessible, "resource_names", []) or []:
        customer_id = _id_from_resource(resource)
        query = """
            SELECT customer.id, customer.descriptive_name, customer.currency_code,
                   customer.time_zone, customer.manager
            FROM customer
        """
        for row in _search(client, customer_id, query):
            customer = row.customer
            is_manager = bool(customer.manager)
            add(
                {
                    "customer_id": str(customer.id),
                    "name": customer.descriptive_name or None,
                    "currency": customer.currency_code or None,
                    "time_zone": customer.time_zone or None,
                    "is_manager": is_manager,
                    "parent_manager_id": None,
                }
            )
            if not is_manager:
                continue
            child_query = """
                SELECT customer_client.id, customer_client.descriptive_name,
                       customer_client.currency_code, customer_client.time_zone,
                       customer_client.manager, customer_client.level
                FROM customer_client
                WHERE customer_client.level <= 1
            """
            for child in _search(client, customer_id, child_query):
                client_row = child.customer_client
                if int(getattr(client_row, "level", 0) or 0) == 0:
                    continue
                add(
                    {
                        "customer_id": str(client_row.id),
                        "name": client_row.descriptive_name or None,
                        "currency": client_row.currency_code or None,
                        "time_zone": client_row.time_zone or None,
                        "is_manager": bool(client_row.manager),
                        "parent_manager_id": customer_id,
                    }
                )
    return {"accounts": accounts}


def _end_date(value) -> str | None:
    text = str(value or "").strip()
    if not text or text == _NO_END:
        return None
    return text


def campaign_report(client, customer_id: str, days: int, today: datetime) -> dict:
    end = today.date()
    start = end - timedelta(days=days - 1)
    query = f"""
        SELECT customer.currency_code, campaign.id, campaign.name, campaign.status,
               campaign.advertising_channel_type, campaign.end_date,
               campaign_budget.amount_micros, segments.date,
               metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.average_cpc
        FROM campaign
        WHERE segments.date BETWEEN '{start.isoformat()}' AND '{end.isoformat()}'
          AND campaign.status != 'REMOVED'
    """
    grouped: dict[str, dict] = {}
    currency = None
    for row in _search(client, customer_id, query):
        campaign = row.campaign
        metrics = row.metrics
        cid = str(campaign.id)
        bucket = grouped.get(cid)
        if bucket is None:
            bucket = {
                "campaign_id": cid,
                "name": campaign.name or None,
                "status": _enum_name(campaign.status),
                "channel": _enum_name(campaign.advertising_channel_type),
                "daily_budget_micros": _missing_number(getattr(row.campaign_budget, "amount_micros", None)),
                "end_date": _end_date(getattr(campaign, "end_date", None)),
                "daily": [],
            }
            grouped[cid] = bucket
        row_currency = getattr(getattr(row, "customer", None), "currency_code", None)
        if row_currency:
            currency = row_currency
        bucket["daily"].append(
            {
                "date": str(row.segments.date),
                "cost_micros": _missing_number(getattr(metrics, "cost_micros", None)),
                "clicks": _missing_number(getattr(metrics, "clicks", None)),
                "impressions": _missing_number(getattr(metrics, "impressions", None)),
            }
        )
    campaigns = []
    for bucket in grouped.values():
        bucket["daily"].sort(key=lambda item: item["date"])
        bucket["cost_micros"] = _sum_metric(bucket["daily"], "cost_micros")
        bucket["clicks"] = _sum_metric(bucket["daily"], "clicks")
        bucket["impressions"] = _sum_metric(bucket["daily"], "impressions")
        clicks = bucket["clicks"]
        cost = bucket["cost_micros"]
        if clicks and cost is not None and clicks > 0:
            bucket["avg_cpc_micros"] = int(round(cost / clicks))
        else:
            bucket["avg_cpc_micros"] = None
        campaigns.append(bucket)
    campaigns.sort(key=lambda item: item["campaign_id"])
    return {"currency": currency, "campaigns": campaigns}


def _sum_metric(rows: list[dict], key: str) -> int | None:
    if any(row[key] is None for row in rows):
        return None
    return sum(int(row[key]) for row in rows)


def keyword_metrics(client, customer_id: str, keywords: list[str], country_code: str, language: str) -> dict:
    geo = _geo_id(client, customer_id, country_code)
    language_id = _language_id(client, customer_id, language)
    service = client.get_service("KeywordPlanIdeaService")
    request = client.get_type("GenerateKeywordHistoricalMetricsRequest")
    request.customer_id = customer_id
    request.keywords.extend(keywords)
    request.language = f"languageConstants/{language_id}"
    request.geo_target_constants.append(f"geoTargetConstants/{geo}")
    request.keyword_plan_network = _enum(client, "KeywordPlanNetworkEnum", "GOOGLE_SEARCH")
    response = service.generate_keyword_historical_metrics(request=request)
    found: dict[str, dict] = {}
    for result in getattr(response, "results", []) or []:
        metrics = result.keyword_metrics
        text = " ".join(str(result.text).lower().split())
        found[text] = {
            "text": result.text,
            "avg_monthly_searches": _planner_number(getattr(metrics, "avg_monthly_searches", None)),
            "low_bid_micros": _planner_number(getattr(metrics, "low_top_of_page_bid_micros", None)),
            "high_bid_micros": _planner_number(getattr(metrics, "high_top_of_page_bid_micros", None)),
            "competition": _enum_name(getattr(metrics, "competition", None)),
        }
    rows = []
    for keyword in keywords:
        key = " ".join(keyword.lower().split())
        rows.append(
            found.get(
                key,
                {
                    "text": keyword,
                    "avg_monthly_searches": None,
                    "low_bid_micros": None,
                    "high_bid_micros": None,
                    "competition": None,
                },
            )
        )
    return {"keywords": rows}


def _set_presence(client, campaign) -> None:
    if hasattr(client.enums, "PositiveGeoTargetTypeEnum"):
        campaign.geo_target_type_setting.positive_geo_target_type = _enum(
            client, "PositiveGeoTargetTypeEnum", "PRESENCE"
        )
    if hasattr(client.enums, "NegativeGeoTargetTypeEnum"):
        campaign.geo_target_type_setting.negative_geo_target_type = _enum(
            client, "NegativeGeoTargetTypeEnum", "PRESENCE"
        )
    if hasattr(client.enums, "EuPoliticalAdvertisingStatusEnum"):
        campaign.contains_eu_political_advertising = _enum(
            client,
            "EuPoliticalAdvertisingStatusEnum",
            "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
        )


def create_search_campaign(client, customer_id: str, body: dict) -> dict:
    geo = _geo_id(client, customer_id, body["country_code"])
    language_id = _language_id(client, customer_id, body["language"])

    budget_service = client.get_service("CampaignBudgetService")
    budget_op = client.get_type("CampaignBudgetOperation")
    budget = budget_op.create
    budget.name = f"{body['name']} budget"
    budget.delivery_method = _enum(client, "BudgetDeliveryMethodEnum", "STANDARD")
    budget.amount_micros = int(body["daily_budget_micros"])
    budget.explicitly_shared = False
    budget_response = budget_service.mutate_campaign_budgets(
        customer_id=customer_id, operations=[budget_op]
    )
    budget_resource = budget_response.results[0].resource_name

    campaign_service = client.get_service("CampaignService")
    campaign_op = client.get_type("CampaignOperation")
    campaign = campaign_op.create
    campaign.name = body["name"]
    campaign.advertising_channel_type = _enum(client, "AdvertisingChannelTypeEnum", "SEARCH")
    campaign.status = _enum(client, "CampaignStatusEnum", "PAUSED")
    campaign.campaign_budget = budget_resource
    campaign.end_date = body["end_date"]
    campaign.manual_cpc.enhanced_cpc_enabled = False
    campaign.network_settings.target_google_search = True
    campaign.network_settings.target_search_network = False
    campaign.network_settings.target_content_network = False
    campaign.network_settings.target_partner_search_network = False
    _set_presence(client, campaign)
    campaign_response = campaign_service.mutate_campaigns(
        customer_id=customer_id, operations=[campaign_op]
    )
    campaign_resource = campaign_response.results[0].resource_name
    campaign_id = _id_from_resource(campaign_resource)

    criterion_service = client.get_service("CampaignCriterionService")
    geo_op = client.get_type("CampaignCriterionOperation")
    geo_criterion = geo_op.create
    geo_criterion.campaign = campaign_resource
    geo_criterion.negative = False
    geo_criterion.location.geo_target_constant = f"geoTargetConstants/{geo}"
    criterion_service.mutate_campaign_criteria(customer_id=customer_id, operations=[geo_op])
    lang_op = client.get_type("CampaignCriterionOperation")
    lang_criterion = lang_op.create
    lang_criterion.campaign = campaign_resource
    lang_criterion.language.language_constant = f"languageConstants/{language_id}"
    criterion_service.mutate_campaign_criteria(customer_id=customer_id, operations=[lang_op])

    ad_group_service = client.get_service("AdGroupService")
    ad_group_op = client.get_type("AdGroupOperation")
    ad_group = ad_group_op.create
    ad_group.name = body["name"]
    ad_group.campaign = campaign_resource
    ad_group.type_ = _enum(client, "AdGroupTypeEnum", "SEARCH_STANDARD")
    ad_group.status = _enum(client, "AdGroupStatusEnum", "PAUSED")
    if body.get("max_cpc_micros"):
        ad_group.cpc_bid_micros = int(body["max_cpc_micros"])
    ad_group_response = ad_group_service.mutate_ad_groups(
        customer_id=customer_id, operations=[ad_group_op]
    )
    ad_group_resource = ad_group_response.results[0].resource_name
    ad_group_id = _id_from_resource(ad_group_resource)

    keyword_service = client.get_service("AdGroupCriterionService")
    keyword_ops = []
    for item in body["keywords"]:
        op = client.get_type("AdGroupCriterionOperation")
        criterion = op.create
        criterion.ad_group = ad_group_resource
        criterion.status = _enum(client, "AdGroupCriterionStatusEnum", "ENABLED")
        criterion.keyword.text = item["text"].strip()
        criterion.keyword.match_type = _enum(client, "KeywordMatchTypeEnum", item["match"])
        keyword_ops.append(op)
    keyword_service.mutate_ad_group_criteria(customer_id=customer_id, operations=keyword_ops)

    ad_service = client.get_service("AdGroupAdService")
    ad_op = client.get_type("AdGroupAdOperation")
    ad_group_ad = ad_op.create
    ad_group_ad.ad_group = ad_group_resource
    ad_group_ad.status = _enum(client, "AdGroupAdStatusEnum", "PAUSED")
    ad = ad_group_ad.ad
    ad.final_urls.append(body["ad"]["final_url"])
    for text in body["ad"]["headlines"]:
        asset = client.get_type("AdTextAsset")
        asset.text = text
        ad.responsive_search_ad.headlines.append(asset)
    for text in body["ad"]["descriptions"]:
        asset = client.get_type("AdTextAsset")
        asset.text = text
        ad.responsive_search_ad.descriptions.append(asset)
    ad_service.mutate_ad_group_ads(customer_id=customer_id, operations=[ad_op])
    return {"campaign_id": campaign_id, "ad_group_id": ad_group_id, "status": "PAUSED"}


def set_campaign_status(client, customer_id: str, campaign_id: str, status: str) -> dict:
    service = client.get_service("CampaignService")
    operation = client.get_type("CampaignOperation")
    campaign = operation.update
    campaign.resource_name = service.campaign_path(customer_id, campaign_id)
    campaign.status = _enum(client, "CampaignStatusEnum", status)
    operation.update_mask.paths.append("status")
    service.mutate_campaigns(customer_id=customer_id, operations=[operation])
    return {"campaign_id": campaign_id, "status": status}


def set_daily_budget(client, customer_id: str, campaign_id: str, daily_budget_micros: int) -> dict:
    query = f"""
        SELECT campaign.id, campaign_budget.resource_name
        FROM campaign
        WHERE campaign.id = {int(campaign_id)}
    """
    budget_resource = None
    for row in _search(client, customer_id, query):
        budget_resource = row.campaign_budget.resource_name
        break
    if not budget_resource:
        raise invalid_request("Campaign budget was not found.")
    service = client.get_service("CampaignBudgetService")
    operation = client.get_type("CampaignBudgetOperation")
    budget = operation.update
    budget.resource_name = budget_resource
    budget.amount_micros = int(daily_budget_micros)
    operation.update_mask.paths.append("amount_micros")
    service.mutate_campaign_budgets(customer_id=customer_id, operations=[operation])
    return {"campaign_id": campaign_id, "daily_budget_micros": int(daily_budget_micros)}


def set_end_date(client, customer_id: str, campaign_id: str, end_date: str) -> dict:
    service = client.get_service("CampaignService")
    operation = client.get_type("CampaignOperation")
    campaign = operation.update
    campaign.resource_name = service.campaign_path(customer_id, campaign_id)
    campaign.end_date = end_date
    operation.update_mask.paths.append("end_date")
    service.mutate_campaigns(customer_id=customer_id, operations=[operation])
    return {"campaign_id": campaign_id, "end_date": end_date}


def run_command(client, command: str, body: dict, today: datetime) -> dict:
    customer_id = body.get("customer_id")
    if command == "list_accounts":
        return list_accounts(client)
    if command == "campaign_report":
        return campaign_report(client, customer_id, int(body["days"]), today)
    if command == "keyword_metrics":
        return keyword_metrics(
            client,
            customer_id,
            [item["text"] if isinstance(item, dict) else item for item in body["keywords"]],
            body["country_code"],
            body["language"],
        )
    if command == "create_search_campaign":
        return create_search_campaign(client, customer_id, body)
    if command == "set_campaign_status":
        return set_campaign_status(client, customer_id, str(body["campaign_id"]), body["status"])
    if command == "set_daily_budget":
        return set_daily_budget(
            client, customer_id, str(body["campaign_id"]), int(body["daily_budget_micros"])
        )
    if command == "set_end_date":
        return set_end_date(client, customer_id, str(body["campaign_id"]), body["end_date"])
    raise invalid_request("Unknown command.")
