import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { UpdateBanner } from "./update-banner";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => {}),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("shows the offered version and does not install until Update is clicked", async () => {
  vi.mocked(invoke).mockImplementation(async (command: string) => {
    if (command === "update_offer") return "0.2.0";
    return null;
  });
  render(<UpdateBanner />);
  expect(await screen.findByText("New version 0.2.0 is available.")).toBeInTheDocument();
  expect(invoke).not.toHaveBeenCalledWith("install_update");
  fireEvent.click(screen.getByRole("button", { name: "Update" }));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("install_update"));
});

it("hides the banner when Later is clicked", async () => {
  vi.mocked(invoke).mockResolvedValue("0.2.0");
  render(<UpdateBanner />);
  expect(await screen.findByRole("status")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Later" }));
  expect(screen.queryByRole("status")).toBeNull();
});

it("stays hidden when no update is offered", async () => {
  vi.mocked(invoke).mockResolvedValue(null);
  render(<UpdateBanner />);
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("update_offer"));
  expect(screen.queryByRole("status")).toBeNull();
});
