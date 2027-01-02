import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ErrorBanner } from "../ui";
import { en } from "./en";
import { I18nProvider, leafKeys, translate, useT } from "./index";
import { vi as viCatalog } from "./vi";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => ({})) }));

describe("message catalogs", () => {
  it("uses the same keys in English and Vietnamese", () => {
    expect(leafKeys(viCatalog).sort()).toEqual(leafKeys(en).sort());
  });
  it("picks the English singular form from n", () => {
    expect(translate("en", "campaigns.lastN", { n: 1 })).toBe("Last 1 day");
    expect(translate("en", "campaigns.lastN", { n: 30 })).toBe("Last 30 days");
  });
});

function Switcher() {
  const { t, setLang } = useT();
  return (
    <>
      <h1>{t("campaigns.title")}</h1>
      <button type="button" onClick={() => void setLang("vi")}>
        vi
      </button>
    </>
  );
}

describe("language on screen", () => {
  it("changes visible copy when the language changes", () => {
    render(
      <I18nProvider initial="en">
        <Switcher />
      </I18nProvider>,
    );
    expect(
      screen.getByRole("heading", { name: "Your campaigns, in perspective." }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "vi" }));
    expect(
      screen.getByRole("heading", { name: "Camp của bạn, nhìn cho rõ." }),
    ).toBeInTheDocument();
  });
  it("shows the translation for a known error code and the original message otherwise", () => {
    const { unmount } = render(
      <I18nProvider initial="vi">
        <ErrorBanner error={{ code: "offline", message: "RAW MESSAGE" }} />
      </I18nProvider>,
    );
    expect(
      screen.getByText(
        "Không tới được gateway. App vẫn hiện dữ liệu đã lưu trên máy này.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("RAW MESSAGE")).toBeNull();
    unmount();
    render(
      <I18nProvider initial="vi">
        <ErrorBanner
          error={{ code: "invalid_request", message: "Enter a campaign name." }}
        />
      </I18nProvider>,
    );
    expect(screen.getByText("Enter a campaign name.")).toBeInTheDocument();
  });
});
