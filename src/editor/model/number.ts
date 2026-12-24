/**
 * A number as a person types it: `3,000` and `1 200` are thousands, `2,5` is
 * two and a half, `1.234,5` is a thousand and some. NaN when it isn't one.
 */
export function readNumber(text: string): number {
  const t = text.trim().replace(/(\d)[ \u00a0\u202f'](?=\d{3}(?!\d))/g, "$1");
  if (t === "") return NaN;
  // A group of three after a comma is thousands, but `0,125` can only be a decimal.
  if (/^[-+]?[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(t)) return Number(t.replace(/,/g, ""));
  if (/^[-+]?[1-9]\d{0,2}(\.\d{3})+,\d*$/.test(t)) {
    return Number(t.replace(/\./g, "").replace(",", "."));
  }
  return Number(t.replace(",", "."));
}
