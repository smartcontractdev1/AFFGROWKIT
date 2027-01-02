import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { I18nProvider } from "./i18n";
import { CrashBoundary, TelemetryPrompt } from "./telemetry-ui";

const invoke = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@tauri-apps/api/core", () => ({
  invoke,
}));

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

it("asks once and reports the choice", () => {
  const onChoose = vi.fn();
  render(
    <I18nProvider initial="en">
      <TelemetryPrompt onChoose={onChoose} />
    </I18nProvider>,
  );
  expect(
    screen.getByRole("heading", { name: "Send anonymous diagnostics?" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "No" }));
  expect(onChoose).toHaveBeenCalledWith("no");
  fireEvent.click(screen.getByRole("button", { name: "Agree" }));
  expect(onChoose).toHaveBeenCalledWith("yes");
});

it("reports a ui crash without showing the error text", () => {
  const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  function Boom(): never {
    throw new Error("secret boom hidden@example.test");
  }
  render(
    <I18nProvider initial="vi">
      <CrashBoundary>
        <Boom />
      </CrashBoundary>
    </I18nProvider>,
  );
  expect(screen.getByRole("heading", { name: "Màn hình này gặp lỗi." })).toBeInTheDocument();
  expect(screen.queryByText(/secret boom/)).toBeNull();
  expect(invoke).toHaveBeenCalledWith("report_ui_crash");
  spy.mockRestore();
});
