"""Fixed names for anonymous diagnostics. Add an event here and in desktop/src-tauri/src/telemetry.rs."""

from __future__ import annotations

EVENT_NAMES = frozenset(
    {
        "app_open",
        "sign_in",
        "ads_connect",
        "campaign_sync",
        "keyword_lookup",
        "campaign_create",
        "campaign_status",
        "budget_change",
        "commission_import",
        "export",
        "language_vi",
        "language_en",
        "update_install",
    }
)

# Desktop actions, Ads commands, plus ui and panic. Not a user id and not a free-text field.
COMMANDS = frozenset(
    {
        "account_web",
        "accounts",
        "bootstrap",
        "brake_days",
        "campaign_budget",
        "campaign_report",
        "campaign_status",
        "commission_add",
        "commission_delete",
        "create_campaign",
        "create_search_campaign",
        "csv_inspect",
        "delete_project",
        "desktop_begin",
        "desktop_cancel",
        "desktop_poll",
        "disconnect",
        "export",
        "gateway",
        "get_setting",
        "google_begin",
        "google_cancel",
        "google_poll",
        "import_commit",
        "import_preview",
        "install_update",
        "keyword_metrics",
        "link_brake",
        "list_accounts",
        "logout",
        "mock_scenario",
        "panic",
        "refresh_account",
        "remove_local_data",
        "save_project",
        "select_account",
        "set_campaign_status",
        "set_daily_budget",
        "set_end_date",
        "set_setting",
        "snapshot",
        "sync",
        "telemetry_consent",
        "ui",
    }
)
