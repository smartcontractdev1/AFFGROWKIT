import inspect
from pathlib import Path

import pytest

from gateway.config import load_settings
from gateway.errors import ConfigError
from gateway.google_client import ADS_API_VERSION, build_ads_client
from tests.conftest import write_env


def test_missing_secret_refuses_start_and_ignores_process_env(tmp_path, monkeypatch):
    env = tmp_path / ".env"
    env.write_text("GOOGLE_OAUTH_CLIENT_ID=only-this\n", encoding="utf-8")
    monkeypatch.setenv("SESSION_PEPPER", "this-should-not-be-read")
    monkeypatch.setenv("GOOGLE_OAUTH_CLIENT_SECRET", "also-ignored")
    with pytest.raises(ConfigError) as raised:
        load_settings(env)
    message = str(raised.value)
    assert "SESSION_PEPPER" in message
    assert "GOOGLE_OAUTH_CLIENT_SECRET" in message
    assert "this-should-not-be-read" not in message
    assert "also-ignored" not in message

    missing = tmp_path / "absent.env"
    with pytest.raises(ConfigError) as raised:
        load_settings(missing)
    assert "absent.env" in str(raised.value)


def test_web_app_url_must_be_an_origin(tmp_path):
    env = tmp_path / ".env"
    write_env(env, GATEWAY_DB_PATH=str(tmp_path / "x.db"), WEB_APP_URL="http://127.0.0.1:5174/app")
    with pytest.raises(ConfigError) as raised:
        load_settings(env)
    assert "WEB_APP_URL" in str(raised.value)
    write_env(env, GATEWAY_DB_PATH=str(tmp_path / "x.db"), WEB_APP_URL="http://127.0.0.1:5174/")
    settings = load_settings(env)
    assert settings.web_app_url == "http://127.0.0.1:5174"
    assert settings.google_signin_redirect_uri == "http://127.0.0.1:8787/v1/auth/google/callback"


def test_short_pepper_is_refused(tmp_path):
    env = tmp_path / ".env"
    write_env(env, GATEWAY_DB_PATH=str(tmp_path / "x.db"), SESSION_PEPPER="too-short")
    with pytest.raises(ConfigError) as raised:
        load_settings(env)
    assert "SESSION_PEPPER" in str(raised.value)


def test_build_client_omits_developer_token(tmp_path, monkeypatch):
    env = tmp_path / ".env"
    write_env(env, GATEWAY_DB_PATH=str(tmp_path / "x.db"))
    settings = load_settings(env)
    captured = {}

    def fake_load(config, version=None):
        captured["config"] = dict(config)
        captured["version"] = version
        return type("Client", (), {"developer_token": config.get("developer_token")})()

    monkeypatch.setattr("gateway.google_client.GoogleAdsClient.load_from_dict", fake_load)
    client = build_ads_client(settings, "refresh-token", "123")
    assert "developer_token" not in captured["config"]
    assert captured["config"]["refresh_token"] == "refresh-token"
    assert captured["config"]["use_proto_plus"] is True
    assert captured["config"]["login_customer_id"] == "0000000123"
    assert captured["version"] == ADS_API_VERSION == "v26"
    assert client.developer_token is None


def test_installed_library_accepts_config_without_developer_token(monkeypatch):
    """google-ads 35.2.0: developer_token is optional. Refresh is stubbed so this does not call Google."""
    from google.ads.googleads import config as ads_config
    from google.ads.googleads.client import GoogleAdsClient
    from google.ads.googleads.interceptors.metadata_interceptor import MetadataInterceptor
    from google.oauth2.credentials import Credentials

    loaded = ads_config.load_from_dict(
        {
            "client_id": "client.apps.googleusercontent.com",
            "client_secret": "client-secret",
            "refresh_token": "refresh-token",
            "use_proto_plus": True,
        }
    )
    assert "developer_token" not in loaded
    assert "developer_token" in ads_config._OPTIONAL_KEYS
    assert "developer_token" not in ads_config._REQUIRED_KEYS

    monkeypatch.setattr(Credentials, "refresh", lambda self, request: None)
    client = GoogleAdsClient.load_from_dict(loaded, version="v26")
    assert client.developer_token is None

    source = inspect.getsource(MetadataInterceptor.__init__)
    assert "if developer_token" in source


def test_token_never_appears_in_logs(world, caplog):
    from tests.conftest import auth, register

    caplog.set_level("DEBUG")
    created = register(world)
    secret = "refresh-SHOULD-NOT-LOG-9f3a"
    headers = {**auth(created["session_token"]), "X-Google-Refresh-Token": secret}
    response = world.client.post("/v1/ads/list_accounts", headers=headers, json={})
    assert response.status_code == 200
    assert secret not in caplog.text
    assert created["session_token"] not in caplog.text
    assert "test-client-secret" not in caplog.text
    blob = Path(world.db_path).read_bytes()
    assert secret.encode() not in blob
    assert created["session_token"].encode() not in blob
