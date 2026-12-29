import pytest

from gateway.errors import ApiError
from gateway.requests import parse_command

LONG_ID = "24676229957"  # real 11-digit campaign ID from production


@pytest.mark.parametrize(
    "command,extra",
    [
        ("set_daily_budget", {"daily_budget_micros": 20_000_000_000}),
        ("set_campaign_status", {"status": "PAUSED"}),
        ("set_end_date", {"end_date": "2026-12-31"}),
    ],
)
def test_campaign_commands_accept_11_digit_campaign_ids(command, extra):
    parsed = parse_command(command, {"customer_id": "8503359219", "campaign_id": LONG_ID, **extra})
    assert parsed["campaign_id"] == LONG_ID


def test_campaign_id_still_rejects_non_digits_and_overflow():
    for bad in ["", "12a", "1" * 20, 123]:
        with pytest.raises(ApiError):
            parse_command("set_campaign_status", {"customer_id": "1", "campaign_id": bad, "status": "PAUSED"})


def test_customer_id_stays_10_digits():
    with pytest.raises(ApiError):
        parse_command("set_campaign_status", {"customer_id": "1" * 11, "campaign_id": "1", "status": "PAUSED"})
