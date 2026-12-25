"""Build a Google Ads client for one request.

Developer tokens were sunset on 2026-09-09. Access now belongs to the Cloud
project that owns the OAuth client. google-ads 35.2.0 treats developer_token
as optional and omits the header when it is absent, so this config never
sends one. The refresh token is used for this request only and is not stored.
"""

from __future__ import annotations

from google.ads.googleads.client import GoogleAdsClient

from gateway.config import Settings

# Library 35.2.0 default. Pin the API version the same way the package pins the client.
ADS_API_VERSION = "v26"


def build_ads_client(
    settings: Settings,
    refresh_token: str,
    login_customer_id: str | None = None,
) -> GoogleAdsClient:
    config = {
        "client_id": settings.google_oauth_client_id,
        "client_secret": settings.google_oauth_client_secret,
        "refresh_token": refresh_token,
        "use_proto_plus": True,
    }
    if login_customer_id:
        config["login_customer_id"] = login_customer_id.zfill(10)
    if "developer_token" in config:
        raise RuntimeError("developer_token must not be set")
    return GoogleAdsClient.load_from_dict(config, version=ADS_API_VERSION)
