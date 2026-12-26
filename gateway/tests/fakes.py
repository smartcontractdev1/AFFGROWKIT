"""In-memory Google client and OAuth HTTP. No network."""

from __future__ import annotations

import base64
import json
from types import SimpleNamespace


class Node:
    _LISTS = {
        "paths",
        "headlines",
        "descriptions",
        "final_urls",
        "keywords",
        "geo_target_constants",
    }

    def __init__(self) -> None:
        object.__setattr__(self, "_values", {})

    def __getattr__(self, name: str):
        if name.startswith("_"):
            raise AttributeError(name)
        values = self._values
        if name not in values:
            values[name] = [] if name in self._LISTS else Node()
        return values[name]

    def __setattr__(self, name: str, value) -> None:
        if name == "_values":
            object.__setattr__(self, name, value)
        else:
            self._values[name] = value


class _Member:
    def __init__(self, name: str) -> None:
        self.name = name


class _Enum:
    def __getattr__(self, member: str) -> _Member:
        return _Member(member)


class _Enums:
    def __getattr__(self, name: str) -> _Enum:
        return _Enum()


def dig(node: Node, *path: str):
    current = node
    for part in path:
        current = current._values[part]
    return current


class FakeService:
    def __init__(self, client: "FakeGoogle", name: str) -> None:
        self.client = client
        self.name = name

    def search(self, customer_id: str | None = None, query: str | None = None, **_kwargs):
        self.client.record("search", query or "")
        text = " ".join((query or "").split()).lower()
        if "geo_target_constant" in text:
            return self.client.geo_rows
        if "language_constant" in text:
            return self.client.language_rows
        if "customer_client" in text:
            return self.client.child_rows
        if "campaign_budget.resource_name" in text:
            return self.client.budget_rows
        if "segments.date" in text:
            return self.client.report_rows
        if "from customer" in text:
            return self.client.customer_rows
        return []

    def list_accessible_customers(self):
        self.client.record("list_accessible_customers", "")
        return SimpleNamespace(resource_names=list(self.client.accessible))

    def _mutate(self, kind: str, customer_id: str, operations, resource: str):
        self.client.record(kind, operations)
        return SimpleNamespace(
            results=[SimpleNamespace(resource_name=f"customers/{customer_id}/{resource}")]
        )

    def mutate_campaign_budgets(self, customer_id: str | None = None, operations=None):
        return self._mutate("mutate_campaign_budgets", customer_id or "", operations, "campaignBudgets/99")

    def mutate_campaigns(self, customer_id: str | None = None, operations=None):
        return self._mutate("mutate_campaigns", customer_id or "", operations, "campaigns/55")

    def mutate_campaign_criteria(self, customer_id: str | None = None, operations=None):
        return self._mutate("mutate_campaign_criteria", customer_id or "", operations, "campaignCriteria/1")

    def mutate_ad_groups(self, customer_id: str | None = None, operations=None):
        return self._mutate("mutate_ad_groups", customer_id or "", operations, "adGroups/77")

    def mutate_ad_group_criteria(self, customer_id: str | None = None, operations=None):
        return self._mutate("mutate_ad_group_criteria", customer_id or "", operations, "adGroupCriteria/1")

    def mutate_ad_group_ads(self, customer_id: str | None = None, operations=None):
        return self._mutate("mutate_ad_group_ads", customer_id or "", operations, "adGroupAds/1")

    def generate_keyword_historical_metrics(self, request=None):
        self.client.record("keyword_historical", request)
        return SimpleNamespace(results=list(self.client.keyword_results))

    def campaign_path(self, customer_id: str, campaign_id: str) -> str:
        return f"customers/{customer_id}/campaigns/{campaign_id}"

    def campaign_budget_path(self, customer_id: str, budget_id: str) -> str:
        return f"customers/{customer_id}/campaignBudgets/{budget_id}"

    def ad_group_path(self, customer_id: str, ad_group_id: str) -> str:
        return f"customers/{customer_id}/adGroups/{ad_group_id}"

    def mutate(self, customer_id: str | None = None, mutate_operations=None, **_kwargs):
        self.client.record("mutate", mutate_operations or [])
        if self.client.mutate_error is not None:
            raise self.client.mutate_error
        responses = []
        for operation in mutate_operations or []:
            fields = operation._values
            if "campaign_operation" in fields:
                responses.append(
                    SimpleNamespace(
                        campaign_result=SimpleNamespace(
                            resource_name=f"customers/{customer_id}/campaigns/55"
                        )
                    )
                )
            elif "ad_group_operation" in fields:
                responses.append(
                    SimpleNamespace(
                        ad_group_result=SimpleNamespace(
                            resource_name=f"customers/{customer_id}/adGroups/77"
                        )
                    )
                )
            else:
                responses.append(SimpleNamespace())
        return SimpleNamespace(mutate_operation_responses=responses)


class FakeGoogle:
    def __init__(self) -> None:
        self.enums = _Enums()
        self.calls: list[tuple[str, object]] = []
        self.accessible = ["customers/1111111111"]
        self.customer_rows: list = []
        self.child_rows: list = []
        self.report_rows: list = []
        self.geo_rows: list = []
        self.language_rows: list = []
        self.budget_rows: list = []
        self.keyword_results: list = []
        self.mutate_error: Exception | None = None

    def record(self, kind: str, payload: object) -> None:
        self.calls.append((kind, payload))

    def get_service(self, name: str) -> FakeService:
        return FakeService(self, name)

    def get_type(self, name: str) -> Node:
        node = Node()
        node.kind = name
        return node

    def kinds(self) -> list[str]:
        return [kind for kind, _payload in self.calls]


class FakeHttp:
    def __init__(self) -> None:
        self.calls: list[dict] = []
        self.refresh_token = "refresh-SHOULD-NOT-LOG-9f3a"
        self.email = "owner@gmail.com"
        self.fail_exchange = False
        self.revoke_status = 200

    def post_form(self, url: str, data: dict[str, str]) -> tuple[int, dict]:
        self.calls.append({"url": url, "data": dict(data)})
        if url.endswith("/revoke"):
            return self.revoke_status, {}
        if self.fail_exchange:
            return 400, {}
        return 200, {
            "refresh_token": self.refresh_token,
            "access_token": "access-SHOULD-NOT-LOG-9f3a",
            "id_token": id_token(self.email),
        }


def id_token(email: str) -> str:
    payload = base64.urlsafe_b64encode(json.dumps({"email": email}).encode()).rstrip(b"=").decode()
    return f"header.{payload}.sig"


class ScriptedSignin:
    """Stands in for the Google token exchange and ID-token check. No network."""

    def __init__(self) -> None:
        self.claims: dict | None = None
        self.exchanged: list[dict] = []
        self.fail_exchange = False

    def exchange(self, settings, http, *, code: str, verifier: str) -> str:
        self.exchanged.append(
            {
                "code": code,
                "verifier": verifier,
                "client_id": settings.google_oauth_client_id,
            }
        )
        if self.fail_exchange:
            raise RuntimeError("exchange_failed")
        return "fake-id-token"

    def verify(self, token: str, client_id: str) -> dict:
        if token != "fake-id-token" or self.claims is None:
            raise ValueError("bad_token")
        return dict(self.claims)


class RefreshError(Exception):
    """Same class name the Google auth library uses."""


class GoogleFailure(Exception):
    def __init__(self, detail: str) -> None:
        super().__init__("google failed")
        self.failure = SimpleNamespace(
            errors=[SimpleNamespace(error_code=detail, message="hidden ad text shoes")]
        )
