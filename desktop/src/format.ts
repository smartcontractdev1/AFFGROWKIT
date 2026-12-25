export const money = (micros: number | null | undefined, currency: string) =>
  micros == null
    ? "-"
    : new Intl.NumberFormat("en-US", { style: "currency", currency }).format(
        micros / 1_000_000,
      );
export const integer = (value: number | null | undefined) =>
  value == null ? "-" : new Intl.NumberFormat("en-US").format(value);
export const campaignProfit = (
  cost: number | null,
  commission: number | null,
) => (cost == null || commission == null ? null : commission - cost);
export const dateLabel = (value: string | null) =>
  value ? new Date(value).toLocaleString() : "Not synced yet";
export const recordedTotal = (values: (number | null)[]) => {
  const known = values.filter((v): v is number => v !== null);
  return known.length ? known.reduce((sum, value) => sum + value, 0) : null;
};
