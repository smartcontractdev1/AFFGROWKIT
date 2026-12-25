export type Draft = {
  project_id: string;
  name: string;
  budget: string;
  country_code: string;
  language: string;
  keywords: { text: string; match: "EXACT" | "PHRASE" }[];
  final_url: string;
  headlines: string[];
  descriptions: string[];
};
export function validateDraft(d: Draft) {
  const errors: string[] = [];
  if (!d.project_id) errors.push("Choose a project.");
  if (!d.name.trim()) errors.push("Enter a campaign name.");
  if (!/^\d+(\.\d{1,6})?$/.test(d.budget) || Number(d.budget) <= 0)
    errors.push("Enter a positive daily budget with at most 6 decimal places.");
  if (
    !/^[A-Z]{2}$/.test(d.country_code) ||
    !/^[a-zA-Z-]{1,10}$/.test(d.language)
  )
    errors.push(
      "Use a two-letter country code and a language code, for example US and en.",
    );
  if (
    d.keywords.length < 1 ||
    d.keywords.some((k) => !k.text.trim() || Array.from(k.text).length > 80)
  )
    errors.push("Add at least one keyword, each up to 80 characters.");
  try {
    const u = new URL(d.final_url);
    if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
      throw Error();
  } catch {
    errors.push("Enter a valid HTTP or HTTPS final URL without credentials.");
  }
  if (
    d.headlines.length < 3 ||
    d.headlines.length > 15 ||
    d.headlines.some((h) => !h.trim() || Array.from(h).length > 30)
  )
    errors.push("Add 3–15 headlines, each 1–30 characters.");
  if (
    d.descriptions.length < 2 ||
    d.descriptions.length > 4 ||
    d.descriptions.some((h) => !h.trim() || Array.from(h).length > 90)
  )
    errors.push("Add 2–4 descriptions, each 1–90 characters.");
  return errors;
}
