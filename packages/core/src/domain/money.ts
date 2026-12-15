/** Format an integer amount in minor units (paise, cents) for display. */
export function formatMoney(minor: number, currency: string): string {
  const value = minor / 100;
  const hasFraction = Math.abs(minor % 100) !== 0;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      minimumFractionDigits: hasFraction ? 2 : 0,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(hasFraction ? 2 : 0)}`;
  }
}
