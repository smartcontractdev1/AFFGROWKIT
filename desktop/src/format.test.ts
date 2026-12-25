import { describe, it, expect } from "vitest";
import { money, integer, campaignProfit, recordedTotal } from "./format";
describe("missing values and currency", () => {
  it("distinguishes a missing commission from recorded zero", () => {
    expect(campaignProfit(1_000_000, null)).toBeNull();
    expect(campaignProfit(1_000_000, 0)).toBe(-1_000_000);
    expect(money(null, "USD")).toBe("-");
    expect(money(0, "USD")).toBe("$0.00");
    expect(integer(null)).toBe("-");
    expect(money(1_000_000, "EUR")).toContain("€");
    expect(recordedTotal([null, 0])).toBe(0);
    expect(recordedTotal([null, 1_000_000])).toBe(1_000_000);
    expect(recordedTotal([null])).toBeNull();
  });
});
