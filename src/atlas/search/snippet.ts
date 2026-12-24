import { fold, foldable, wordStart } from "./search";

export function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}

const MARK = `<mark class="bg-primary/30 text-foreground rounded-sm px-0.5">`;

type Terms = string | readonly string[];

/** Where to put marks: each term where it begins a word, or anywhere when it never does. */
function rangesOf(text: string, terms: Terms): [number, number][] {
  const lower = fold(text);
  const found: [number, number][] = [];
  for (const raw of typeof terms === "string" ? [terms] : terms) {
    const t = fold(raw);
    if (!t) continue;
    const anywhere = wordStart(lower, t) < 0;
    const next = (from: number) => (anywhere ? lower.indexOf(t, from) : wordStart(lower, t, from));
    for (let i = next(0); i >= 0; i = next(i + t.length)) found.push([i, i + t.length]);
  }
  found.sort((a, b) => a[0] - b[0]);
  // Overlapping marks become one.
  const out: [number, number][] = [];
  for (const [from, to] of found) {
    const last = out[out.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** Wrap every occurrence of the terms in `text` with a <mark>. Null when none is there. */
export function highlightMatch(text: string, terms: Terms): string | null {
  const shown = foldable(text);
  const ranges = rangesOf(shown, terms);
  if (ranges.length === 0) return null;
  let html = "";
  let at = 0;
  for (const [from, to] of ranges) {
    html += `${escapeHtml(shown.slice(at, from))}${MARK}${escapeHtml(shown.slice(from, to))}</mark>`;
    at = to;
  }
  return html + escapeHtml(shown.slice(at));
}

const BEFORE = 50;
const AFTER = 90;

/**
 * About 140 characters of `display` around the spot where the most of what was
 * found stands together, marked. Null when nothing is in it.
 */
export function snippet(display: string | undefined, terms: Terms): string | null {
  if (!display) return null;
  const text = foldable(display);
  const ranges = rangesOf(text, terms);
  if (ranges.length === 0) return null;
  let from = ranges[0];
  let most = 0;
  for (const r of ranges) {
    const near = ranges.filter((o) => o[0] >= r[0] && o[1] <= r[1] + AFTER);
    const kinds = new Set(near.map((o) => fold(text.slice(o[0], o[1])))).size;
    if (kinds > most) [from, most] = [r, kinds];
  }
  let start = Math.max(0, from[0] - BEFORE);
  let end = Math.min(text.length, from[1] + AFTER);
  // Begin and end on a whole word when one is near.
  const gap = text.indexOf(" ", start);
  if (start > 0 && gap >= 0 && gap < from[0] && gap - start < 20) start = gap + 1;
  const lastGap = text.lastIndexOf(" ", end);
  if (end < text.length && lastGap >= from[1] && end - lastGap < 20) end = lastGap;
  const marked = highlightMatch(text.slice(start, end), terms)!;
  return `${start > 0 ? "…" : ""}${marked}${end < text.length ? "…" : ""}`;
}
