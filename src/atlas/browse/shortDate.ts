/**
 * A date under its year's heading, without the year: "9 Highlamp" under
 * "212 LR". Empty when the date is only that year. A label of another shape
 * stays as it is.
 */
export function shortDate(label: string | undefined, year: string): string {
  if (!label || label === year) return "";
  if (label.endsWith(`, ${year}`)) return label.slice(0, -year.length - 2);
  // No named months: "1247, month 3, day 15".
  if (label.startsWith(`${year}, `)) {
    const rest = label.slice(year.length + 2);
    return rest.charAt(0).toUpperCase() + rest.slice(1);
  }
  return label;
}
