/**
 * DM markup: the one owner of every syntax that hides text from players
 * (eval-2026-10/02). The build strips with these functions and the safety
 * scans detect with `findDmMarkup`, so a syntax the build strips is always
 * one the scans look for.
 *
 *   %% ... %%            DM block: Obsidian comment, inline or multi-line
 *   :::dm ... :::        DM block: the project's own callout, paragraph-level
 *   <!-- ... -->         HTML comment: no reader shows it, so players must not get it
 *   <? ... ?>, <!X ... > the other HTML that no reader shows
 *   [//]: # (...)        Markdown comment: a link definition that leads nowhere
 *   {{secret:id}}        secret marker; players get a sealed box or nothing
 *
 * `:::dm` matches in any case, with a title, in a quote, with a space before
 * `dm` or with more colons: an author who typed it meant it.
 */
import { findCodeRanges } from "./codeRegions";

// Patterns. Keep each one here; callers use the functions below.
const OBSIDIAN_COMMENT_G = /%%[\s\S]*?%%/g;
const HTML_COMMENT_G = /<!--[\s\S]*?-->/g;
const HTML_COMMENT_OPEN = "<!--";
/** `<?note ... ?>`, `<![CDATA[ ... ]]>` and `<!NOTE ...>`. */
const HTML_HIDDEN_G = /<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<![a-z][^>]*>/gi;
const HTML_HIDDEN_OPEN = /<\?|<!\[CDATA\[|<![a-z]/i;
/** Spaces, with at most one new line among them (in a quote too). */
const MD_GAP = String.raw`[ \t]*(?:\r?\n[ \t>]*)?`;
/** Any one character, but not the start of a blank line: a paragraph ends there. */
const MD_NOT_BLANK = String.raw`(?!\n[ \t]*(?:\r?\n|$(?![\s\S])))`;
/** The hidden text of a Markdown comment. One that isn't closed goes on to the blank line. */
const MD_HIDDEN_TEXT =
  String.raw`\((?:${MD_NOT_BLANK}(?:\\[^\n]|\((?:${MD_NOT_BLANK}[^()])*\)|[^)]))*\)?` +
  String.raw`|"(?:${MD_NOT_BLANK}(?:\\[^\n]|[^"]))*"?` +
  String.raw`|'(?:${MD_NOT_BLANK}(?:\\[^\n]|[^']))*'?`;
/**
 * A link definition named `//` or `comment`, wherever it leads, or one that
 * leads nowhere (`#` or `<>`), with the text after it in brackets or quotes.
 */
const MD_COMMENT = new RegExp(
  String.raw`^[ \t]*(?:(?:>|[-*+]|\d+[.)])[ \t]*)*(?:` +
    String.raw`\[(?:\/\/|comment)\]:(?:${MD_GAP}<[^>\n]*>|[ \t]*[^\s<("'][^\s(]*)?` +
    String.raw`|\[(?!\^)[^\]\n]+\]:(?:[ \t]*#|${MD_GAP}<>)(?=[ \t\r\n(]|$))` +
    String.raw`(?:${MD_GAP}(?:${MD_HIDDEN_TEXT}))?[^\n]*`,
  "im",
);
const MD_COMMENT_G = new RegExp(MD_COMMENT.source + String.raw`\n?`, "gim");
const PCT_DELIMITER = /%%/;
const PCT_DELIMITER_G = /%%/g;
/** A line that opens a `:::dm` callout, any other `:::name` callout, or closes one. */
const DM_CALLOUT_OPEN_LINE = /^[ \t]*(?:>[ \t]*)*:{3,}[ \t]*dm(?![\w-])/i;
const CALLOUT_OPEN_LINE = /^[ \t]*(?:>[ \t]*)*:{3,}[ \t]*[^:\s]/;
const CALLOUT_CLOSE_LINE = /^[ \t]*(?:>[ \t]*)*:{3,}\s*$/;
/** A `:::dm` callout squeezed into a single shipping string: on one line, or over more. */
const DM_CALLOUT_ONE_LINE_G = /(^|[^:])(:{3,})(?:dm|[ \t]+dm(?![\w-]))[^\n]*?\2:*/gi;
const DM_CALLOUT_INLINE_G = /(^|[^:])(:{3,})(?:dm|[ \t]+dm(?![\w-]))[\s\S]*?\2:*/gi;
const DM_CALLOUT_OPEN = /:::dm|:::[ \t]+dm(?![\w-])/i;
const FENCED_CODE_G = /```[\s\S]*?```/g;
const SECRET_MARKER = /\{\{secret:([^}]+)\}\}/;
const SECRET_MARKER_G = new RegExp(SECRET_MARKER.source, "g");

export type DmSyntax = "%%" | ":::dm" | "<!--" | "<?" | "[//]: #" | "{{secret:";

/**
 * The first DM syntax left in `s`, or null when none is. Any `%%` counts,
 * paired or not: a lone one means the rest of a note may have leaked.
 */
export function findDmMarkup(s: string): DmSyntax | null {
  if (PCT_DELIMITER.test(s)) return "%%";
  if (DM_CALLOUT_OPEN.test(s)) return ":::dm";
  if (SECRET_MARKER.test(s)) return "{{secret:";
  if (s.includes(HTML_COMMENT_OPEN)) return "<!--";
  if (HTML_HIDDEN_OPEN.test(s)) return "<?";
  if (MD_COMMENT.test(s)) return "[//]: #";
  return null;
}

/** True when `s` holds at least one {{secret:id}} marker. */
export function hasSecretMarker(s: string): boolean {
  return SECRET_MARKER.test(s);
}

/** Removes {{secret:id}} markers from body text before it ships to players. */
export function stripSecretMarkers(s: string): string {
  return s.replace(SECRET_MARKER_G, "");
}

/** Replaces each {{secret:id}} marker with `fn(id)` (the raw id, untrimmed). */
export function replaceSecretMarkers(s: string, fn: (id: string) => string): string {
  return s.replace(SECRET_MARKER_G, (_m, id: string) => fn(id));
}

/** The raw ids of every {{secret:id}} marker in `s`, in order. */
export function secretMarkerIds(s: string): string[] {
  return [...s.matchAll(SECRET_MARKER_G)].map((m) => m[1]);
}

/** How many colons a line that opens or closes a callout has. */
const colons = (line: string) => /:{3,}/.exec(line)?.[0].length ?? 0;

/**
 * Takes out `:::dm` callouts line by line, so a callout inside one doesn't end
 * it. A closing line needs at least the colons of the line it closes.
 * `unsure`: one never closes, and took the rest of the text with it, or a
 * closing line after one closes nothing, so it may have ended too soon.
 */
function stripDmCallouts(input: string): { text: string; count: number; unsure: boolean } {
  const kept: string[] = [];
  /** The colons of each open callout, the outermost first. */
  const open: number[] = [];
  let count = 0;
  /** The place in `open` of the DM callout we are in, or -1. */
  let dm = -1;
  let stray = false;
  for (const line of input.split("\n")) {
    const inDm = dm >= 0;
    if (CALLOUT_CLOSE_LINE.test(line)) {
      if (open.length > 0 && colons(line) >= open[open.length - 1]) {
        open.pop();
        if (open.length === dm) dm = -1;
      } else if (!inDm && count > 0) stray = true;
    } else if (CALLOUT_OPEN_LINE.test(line)) {
      if (!inDm && DM_CALLOUT_OPEN_LINE.test(line)) {
        count += 1;
        dm = open.length;
      }
      open.push(colons(line));
    }
    if (!inDm && dm < 0) kept.push(line);
  }
  return { text: count === 0 ? input : kept.join("\n"), count, unsure: dm >= 0 || stray };
}

/**
 * Does a `%%` in code pair with one outside it, or in other code? The reader
 * sees the pairs another way than the strip does, so hidden text could stay.
 */
function pctPairsCrossCode(text: string): boolean {
  if (!PCT_DELIMITER.test(text)) return false;
  const code = findCodeRanges(text);
  const codeAt = (i: number) => code.findIndex((r) => i >= r.start && i < r.end);
  return [...text.matchAll(OBSIDIAN_COMMENT_G)].some(
    (m) => codeAt(m.index) !== codeAt(m.index + m[0].length - 2),
  );
}

// Strip the DM block syntaxes from a body: `%%`, `:::dm`, HTML and Markdown comments.
//
// Returns cleaned text, the number of blocks removed, and whether the input
// had an unbalanced `%%` delimiter outside fenced code, or a `:::dm` callout
// that isn't closed or may have closed too soon — both are hard build errors,
// since an unclosed block can leak everything after it.
export function stripDmBlocks(input: string): {
  text: string;
  count: number;
  unbalanced: boolean;
} {
  // Callouts first, so a `%%` inside one goes with it.
  const callouts = stripDmCallouts(input);
  let count = callouts.count;
  const countIt = () => {
    count += 1;
    return "";
  };
  const crossed = pctPairsCrossCode(callouts.text);
  const text = callouts.text
    .replace(OBSIDIAN_COMMENT_G, countIt)
    .replace(HTML_COMMENT_G, countIt)
    .replace(HTML_HIDDEN_G, countIt)
    .replace(MD_COMMENT_G, countIt);

  // Count delimiters with fenced code removed, so a literal %% inside
  // ``` ... ``` is excluded. Inline code spans are NOT excluded — a DM who
  // writes `%%` in single backticks gets a false positive, rare enough in
  // fantasy prose to be acceptable.
  const withoutFences = input.replace(FENCED_CODE_G, "");
  const pctUnbalanced = (withoutFences.match(PCT_DELIMITER_G) ?? []).length % 2 !== 0;

  // Collapse runs of >2 blank lines left behind by stripping.
  return {
    text: text.replace(/\n{3,}/g, "\n\n"),
    count,
    unbalanced:
      pctUnbalanced ||
      crossed ||
      callouts.unsure ||
      text.includes(HTML_COMMENT_OPEN) ||
      // Shown as written in code; outside it, what follows is hidden.
      HTML_HIDDEN_OPEN.test(withoutCode(text)),
  };
}

function withoutCode(text: string): string {
  let out = "";
  let from = 0;
  for (const r of findCodeRanges(text)) {
    if (r.start > from) out += text.slice(from, r.start);
    from = Math.max(from, r.end);
  }
  return out + text.slice(from);
}

// Strip the DM block syntaxes from a single shipping string (summary, alias,
// tag, label, region/route name, profile freeform value). Whitespace is
// collapsed because removing an inline block leaves extra spaces. A lone `%%`
// is left in place for the shape scan to catch, and so is the whole text when
// it isn't sure where a `:::dm` callout ends.
export function stripDmFromShippingString(s: string | undefined): string | undefined {
  if (typeof s !== "string") return s;
  if (findDmMarkup(stripSecretMarkers(s)) === null) return s;
  const callouts = stripDmCallouts(s.replace(DM_CALLOUT_ONE_LINE_G, "$1"));
  const text = callouts.text
    .replace(DM_CALLOUT_INLINE_G, "$1")
    .replace(OBSIDIAN_COMMENT_G, "")
    .replace(HTML_COMMENT_G, "")
    .replace(HTML_HIDDEN_G, "");
  if (DM_CALLOUT_OPEN.test(s) && (callouts.unsure || text.includes(":::"))) return s;
  return text.replace(/[ \t]+/g, " ").trim();
}
