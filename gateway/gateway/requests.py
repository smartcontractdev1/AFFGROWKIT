"""Validate command bodies. Error text names the field and the rule, not the ad copy."""

from __future__ import annotations

import re
from datetime import datetime

from gateway.errors import invalid_request

_DIGITS = re.compile(r"^[0-9]{1,10}$")
# Google Ads customer IDs are 10 digits; campaign IDs are int64 and already exceed 10.
_ENTITY_ID = re.compile(r"^[0-9]{1,19}$")
_COUNTRY = re.compile(r"^[A-Za-z]{2}$")
_LANGUAGE = re.compile(r"^[A-Za-z]{2}([_-][A-Za-z]{2})?$")
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_COMMANDS = {
    "list_accounts",
    "campaign_report",
    "keyword_metrics",
    "create_search_campaign",
    "set_campaign_status",
    "set_daily_budget",
    "set_end_date",
}


def normalize_email(email: object) -> str:
    if not isinstance(email, str):
        raise invalid_request("email is required.")
    cleaned = email.strip().lower()
    if len(cleaned) > 320 or cleaned.count("@") != 1:
        raise invalid_request("email is not valid.")
    local, domain = cleaned.split("@")
    if not local or "." not in domain or any(ch.isspace() for ch in cleaned):
        raise invalid_request("email is not valid.")
    return cleaned


def require_password(password: object) -> str:
    if not isinstance(password, str) or len(password) < 10 or len(password) > 128:
        raise invalid_request("password must be 10 to 128 characters.")
    return password


def _object(body: object) -> dict:
    if not isinstance(body, dict):
        raise invalid_request("Body must be a JSON object.")
    return body


def _digits(value: object, field: str, pattern: re.Pattern = _DIGITS) -> str:
    if not isinstance(value, str) or not pattern.fullmatch(value):
        raise invalid_request(f"{field} must be digits only.")
    return value


def _date(value: object, field: str) -> str:
    if not isinstance(value, str) or not _DATE.fullmatch(value):
        raise invalid_request(f"{field} must be YYYY-MM-DD.")
    try:
        datetime.strptime(value, "%Y-%m-%d")
    except ValueError:
        raise invalid_request(f"{field} must be YYYY-MM-DD.") from None
    return value


def _positive_int(value: object, field: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < 1:
        raise invalid_request(f"{field} must be a positive integer.")
    return value


def _customer(body: dict) -> dict:
    parsed = {"customer_id": _digits(body.get("customer_id"), "customer_id")}
    login = body.get("login_customer_id", None)
    if login is not None:
        parsed["login_customer_id"] = _digits(login, "login_customer_id")
    return parsed


def parse_command(command: str, body: object) -> dict:
    if command not in _COMMANDS:
        raise invalid_request("Unknown command.")
    data = _object({} if body is None and command == "list_accounts" else body)
    if command == "list_accounts":
        return {}
    parsed = _customer(data)
    if command == "campaign_report":
        days = data.get("days")
        if isinstance(days, bool) or not isinstance(days, int) or not 1 <= days <= 90:
            raise invalid_request("days must be an integer from 1 to 90.")
        parsed["days"] = days
        return parsed
    if command == "keyword_metrics":
        keywords = data.get("keywords")
        if not isinstance(keywords, list) or not 1 <= len(keywords) <= 20:
            raise invalid_request("keywords must be a list of 1 to 20 strings.")
        cleaned = []
        for item in keywords:
            if not isinstance(item, str) or not item.strip() or len(item) > 80:
                raise invalid_request("each keyword must be a non-empty string.")
            cleaned.append(" ".join(item.split()))
        country = data.get("country_code")
        language = data.get("language")
        if not isinstance(country, str) or not _COUNTRY.fullmatch(country):
            raise invalid_request("country_code must be two letters.")
        if not isinstance(language, str) or not _LANGUAGE.fullmatch(language):
            raise invalid_request("language must be a language code such as en.")
        parsed["keywords"] = cleaned
        parsed["country_code"] = country.upper()
        parsed["language"] = language
        return parsed
    if command == "create_search_campaign":
        return {**parsed, **_campaign(data)}
    if command == "set_campaign_status":
        status = data.get("status")
        if status not in {"ENABLED", "PAUSED"}:
            raise invalid_request("status must be ENABLED or PAUSED.")
        parsed["campaign_id"] = _digits(data.get("campaign_id"), "campaign_id", _ENTITY_ID)
        parsed["status"] = status
        return parsed
    if command == "set_daily_budget":
        parsed["campaign_id"] = _digits(data.get("campaign_id"), "campaign_id", _ENTITY_ID)
        parsed["daily_budget_micros"] = _positive_int(data.get("daily_budget_micros"), "daily_budget_micros")
        return parsed
    parsed["campaign_id"] = _digits(data.get("campaign_id"), "campaign_id", _ENTITY_ID)
    parsed["end_date"] = _date(data.get("end_date"), "end_date")
    return parsed


def _campaign(data: dict) -> dict:
    if "status" in data and data["status"] != "PAUSED":
        raise invalid_request("create_search_campaign only creates PAUSED campaigns.")
    name = data.get("name")
    if not isinstance(name, str) or not name.strip() or len(name) > 255:
        raise invalid_request("name is required.")
    keywords = data.get("keywords")
    if not isinstance(keywords, list) or not keywords or len(keywords) > 50:
        raise invalid_request("keywords must be a list of 1 to 50 items.")
    cleaned_keywords = []
    for item in keywords:
        if not isinstance(item, dict):
            raise invalid_request("each keyword needs text and match.")
        text = item.get("text")
        match = item.get("match")
        if not isinstance(text, str) or not text.strip() or len(text) > 80:
            raise invalid_request("each keyword needs text and match.")
        if match not in {"EXACT", "PHRASE"}:
            raise invalid_request("keyword match must be EXACT or PHRASE.")
        cleaned_keywords.append({"text": " ".join(text.split()), "match": match})
    ad = data.get("ad")
    if not isinstance(ad, dict):
        raise invalid_request("ad is required.")
    final_url = ad.get("final_url")
    if not isinstance(final_url, str) or not (
        final_url.startswith("https://") or final_url.startswith("http://")
    ):
        raise invalid_request("ad.final_url must be an http(s) URL.")
    headlines = _texts(ad.get("headlines"), "headlines", 3, 15, 30)
    descriptions = _texts(ad.get("descriptions"), "descriptions", 2, 4, 90)
    country = data.get("country_code")
    language = data.get("language")
    if not isinstance(country, str) or not _COUNTRY.fullmatch(country):
        raise invalid_request("country_code must be two letters.")
    if not isinstance(language, str) or not _LANGUAGE.fullmatch(language):
        raise invalid_request("language must be a language code such as en.")
    max_cpc = data.get("max_cpc_micros", None)
    if max_cpc is not None:
        max_cpc = _positive_int(max_cpc, "max_cpc_micros")
    return {
        "name": name.strip(),
        "daily_budget_micros": _positive_int(data.get("daily_budget_micros"), "daily_budget_micros"),
        "country_code": country.upper(),
        "language": language,
        "keywords": cleaned_keywords,
        "ad": {"final_url": final_url, "headlines": headlines, "descriptions": descriptions},
        "max_cpc_micros": max_cpc,
        "end_date": _date(data.get("end_date"), "end_date"),
    }


def _texts(value: object, field: str, low: int, high: int, limit: int) -> list[str]:
    if not isinstance(value, list) or not low <= len(value) <= high:
        raise invalid_request(f"{field} must contain {low} to {high} items.")
    cleaned = []
    for item in value:
        if not isinstance(item, str) or not item.strip() or len(item.strip()) > limit:
            raise invalid_request(f"each {field} item must be 1 to {limit} characters.")
        cleaned.append(item.strip())
    return cleaned
