"""A closed or suspended Ads account must not hide the user's other accounts."""

from types import SimpleNamespace as NS

import pytest

from gateway.google_ads import list_accounts


class FakeAdsError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.failure = NS(errors=[NS(error_code=f"authorization_error: {code}")])


def _client(per_customer):
    class Ads:
        def search(self, customer_id, query):
            outcome = per_customer[customer_id]
            if isinstance(outcome, Exception):
                raise outcome
            return outcome

    class Customers:
        def list_accessible_customers(self):
            return NS(resource_names=[f"customers/{cid}" for cid in per_customer])

    services = {"GoogleAdsService": Ads(), "CustomerService": Customers()}
    return NS(get_service=lambda name: services[name])


def _row(cid, name):
    return NS(customer=NS(id=int(cid), descriptive_name=name, currency_code="USD",
                          time_zone="UTC", manager=False))


def test_skips_not_enabled_account():
    client = _client({"111": FakeAdsError("CUSTOMER_NOT_ENABLED"), "222": [_row("222", "Live")]})
    assert [a["customer_id"] for a in list_accounts(client)["accounts"]] == ["222"]


def test_all_unusable_raises():
    client = _client({"111": FakeAdsError("CUSTOMER_NOT_ENABLED")})
    with pytest.raises(FakeAdsError):
        list_accounts(client)


def test_other_errors_still_raise():
    client = _client({"111": FakeAdsError("SOMETHING_ELSE"), "222": [_row("222", "Live")]})
    with pytest.raises(FakeAdsError):
        list_accounts(client)
