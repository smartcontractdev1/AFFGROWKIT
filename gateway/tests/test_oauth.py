from urllib.parse import parse_qs, urlparse

from tests.conftest import PASSWORD, auth, register


def _begin(world, token: str) -> dict:
    response = world.client.post("/v1/google/connect/begin", headers=auth(token))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["expires_in"] == 300
    parsed = urlparse(body["auth_url"])
    query = parse_qs(parsed.query)
    assert query["scope"] == ["https://www.googleapis.com/auth/adwords"]
    assert query["access_type"] == ["offline"]
    assert query["prompt"] == ["consent"]
    assert query["code_challenge_method"] == ["S256"]
    assert query["redirect_uri"] == ["http://127.0.0.1:8787/v1/google/callback"]
    assert query["state"][0]
    assert query["code_challenge"][0]
    body["state"] = query["state"][0]
    return body


def test_handoff_pending_then_done_once_then_erased(world):
    token = register(world)["session_token"]
    started = _begin(world, token)
    pending = world.client.post(
        "/v1/google/connect/claim", headers=auth(token), json={"handle": started["handle"]}
    )
    assert pending.json() == {"status": "pending"}

    callback = world.client.get("/v1/google/callback", params={"code": "auth-code", "state": started["state"]})
    assert callback.status_code == 200
    assert "Connected — return to AffGrowKit" in callback.text
    assert world.http.refresh_token not in callback.text
    exchange = world.http.calls[0]
    assert exchange["url"].endswith("/token")
    assert exchange["data"]["code"] == "auth-code"
    assert exchange["data"]["code_verifier"]
    assert "code_challenge" not in exchange["data"]

    done = world.client.post(
        "/v1/google/connect/claim", headers=auth(token), json={"handle": started["handle"]}
    )
    assert done.status_code == 200
    assert done.json()["status"] == "done"
    assert done.json()["refresh_token"] == world.http.refresh_token
    assert done.json()["google_email"] == "owner@gmail.com"

    again = world.client.post(
        "/v1/google/connect/claim", headers=auth(token), json={"handle": started["handle"]}
    )
    assert again.status_code == 404
    assert again.json()["error"]["code"] == "not_found"
    assert "refresh_token" not in again.json()


def test_state_is_single_use_and_denied_callback(world):
    token = register(world)["session_token"]
    started = _begin(world, token)
    first = world.client.get("/v1/google/callback", params={"code": "auth-code", "state": started["state"]})
    assert "Connected" in first.text
    second = world.client.get("/v1/google/callback", params={"code": "other", "state": started["state"]})
    assert "no longer valid" in second.text
    done = world.client.post(
        "/v1/google/connect/claim", headers=auth(token), json={"handle": started["handle"]}
    )
    assert done.json()["refresh_token"] == world.http.refresh_token

    started = _begin(world, token)
    denied = world.client.get(
        "/v1/google/callback", params={"error": "access_denied", "state": started["state"]}
    )
    assert "not connected" in denied.text
    claim = world.client.post(
        "/v1/google/connect/claim", headers=auth(token), json={"handle": started["handle"]}
    )
    assert claim.json() == {"status": "denied"}


def test_expired_handle_and_wrong_user(world):
    owner = register(world)["session_token"]
    other = register(world, "other@example.com")["session_token"]
    started = _begin(world, owner)
    stolen = world.client.post(
        "/v1/google/connect/claim", headers=auth(other), json={"handle": started["handle"]}
    )
    assert stolen.status_code == 404
    assert world.http.refresh_token not in stolen.text

    world.clock.advance(seconds=301)
    expired = world.client.post(
        "/v1/google/connect/claim", headers=auth(owner), json={"handle": started["handle"]}
    )
    assert expired.json() == {"status": "expired"}


def test_exchange_failure_is_denied_and_disconnect_revokes(world, caplog):
    token = register(world)["session_token"]
    started = _begin(world, token)
    world.http.fail_exchange = True
    failed = world.client.get("/v1/google/callback", params={"code": "auth-code", "state": started["state"]})
    assert "not connected" in failed.text
    claim = world.client.post(
        "/v1/google/connect/claim", headers=auth(token), json={"handle": started["handle"]}
    )
    assert claim.json() == {"status": "denied"}

    world.http.fail_exchange = False
    caplog.set_level("DEBUG")
    secret = "refresh-SHOULD-NOT-LOG-9f3a"
    response = world.client.post(
        "/v1/google/disconnect", headers=auth(token), json={"refresh_token": secret}
    )
    assert response.status_code == 200
    assert response.json() == {}
    revoke = world.http.calls[-1]
    assert revoke["url"].endswith("/revoke")
    assert revoke["data"]["token"] == secret
    assert secret not in caplog.text
