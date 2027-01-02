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
  if (!d.project_id) errors.push("wizard.project");
  if (!d.name.trim()) errors.push("wizard.name");
  if (!/^\d+(\.\d{1,6})?$/.test(d.budget) || Number(d.budget) <= 0)
    errors.push("wizard.budget");
  if (
    !/^[A-Z]{2}$/.test(d.country_code) ||
    !/^[a-zA-Z-]{1,10}$/.test(d.language)
  )
    errors.push("wizard.country");
  if (
    d.keywords.length < 1 ||
    d.keywords.some((k) => !k.text.trim() || Array.from(k.text).length > 80)
  )
    errors.push("wizard.keyword");
  try {
    const u = new URL(d.final_url);
    if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
      throw Error();
  } catch {
    errors.push("wizard.url");
  }
  if (
    d.headlines.length < 3 ||
    d.headlines.length > 15 ||
    d.headlines.some((h) => !h.trim() || Array.from(h).length > 30)
  )
    errors.push("wizard.headlines");
  if (
    d.descriptions.length < 2 ||
    d.descriptions.length > 4 ||
    d.descriptions.some((h) => !h.trim() || Array.from(h).length > 90)
  )
    errors.push("wizard.descriptions");
  return errors;
}
