export type UiLocale = "en" | "vi";

const intlLocale = (locale: UiLocale) => (locale === "vi" ? "vi-VN" : "en-US");

export const money = (
  micros: number | null | undefined,
  currency: string,
  locale: UiLocale = "en",
) =>
  micros == null
    ? "-"
    : new Intl.NumberFormat(intlLocale(locale), {
        style: "currency",
        currency,
      }).format(micros / 1_000_000);
export const integer = (
  value: number | null | undefined,
  locale: UiLocale = "en",
) =>
  value == null ? "-" : new Intl.NumberFormat(intlLocale(locale)).format(value);
export const decimal = (
  value: number | null | undefined,
  locale: UiLocale = "en",
) =>
  value == null || Number.isNaN(value)
    ? "-"
    : new Intl.NumberFormat(intlLocale(locale), {
        maximumFractionDigits: 2,
      }).format(value);
export const campaignProfit = (
  cost: number | null,
  commission: number | null,
) => (cost == null || commission == null ? null : commission - cost);
export const dateTime = (value: string, locale: UiLocale = "en") =>
  new Intl.DateTimeFormat(intlLocale(locale), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
export const dateOnly = (value: string, locale: UiLocale = "en") =>
  new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: "medium" }).format(
    new Date(value),
  );
export const recordedTotal = (values: (number | null)[]) => {
  const known = values.filter((v): v is number => v !== null);
  return known.length ? known.reduce((sum, value) => sum + value, 0) : null;
};
