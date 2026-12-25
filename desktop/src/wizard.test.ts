import { describe, it, expect } from "vitest";
import { validateDraft, type Draft } from "./wizard";
const valid: Draft = {
  project_id: "1",
  name: "Search campaign",
  budget: "10.25",
  country_code: "US",
  language: "en",
  keywords: [{ text: "workspace tools", match: "EXACT" }],
  final_url: "https://example.com",
  headlines: ["Explore Tools", "Find a Plan", "Work Better"],
  descriptions: [
    "Explore tools for your workflow.",
    "Find the plan that fits your needs.",
  ],
};
describe("campaign draft validation", () => {
  it("allows a complete draft and rejects a missing project or keywords", () => {
    expect(validateDraft(valid)).toEqual([]);
    expect(validateDraft({ ...valid, project_id: "" }).length).toBeGreaterThan(
      0,
    );
    expect(validateDraft({ ...valid, keywords: [] }).length).toBeGreaterThan(0);
    expect(
      validateDraft({ ...valid, keywords: Array(21).fill(valid.keywords[0]) }),
    ).toEqual([]);
  });
  it("enforces RSA limits and HTTPS/HTTP final URLs", () => {
    expect(
      validateDraft({ ...valid, headlines: ["a".repeat(31), "b", "c"] }).length,
    ).toBeGreaterThan(0);
    expect(
      validateDraft({ ...valid, descriptions: ["x"] }).length,
    ).toBeGreaterThan(0);
    expect(
      validateDraft({ ...valid, final_url: "javascript:alert(1)" }).length,
    ).toBeGreaterThan(0);
    expect(validateDraft({ ...valid, budget: "0" }).length).toBeGreaterThan(0);
  });
});
