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
 *
 * Every syntax is looked for in the text as written, never in what another one
 * left behind. Hidden parts inside each other go as one. When two overlap, or one
 * has no sure end, the build stops: `unbalanced`, or a short text left as it is.
 */
import { findCodeRanges } from "./codeRegions";

// Patterns. Keep each one here; callers use the functions below.
/** Any space on the same line, a non-breaking one too. */
const SP = String.raw`[^\S\n]`;
const PCT = "%%";
const OBSIDIAN_COMMENT_G = /%%[\s\S]*?%%/g;
const HTML_COMMENT_OPEN = "<!--";
/** HTML that no reader shows: how each kind opens, and the first thing that ends it. */
const HTML_HIDDEN: readonly (readonly [open: RegExp, close: string])[] = [
  [/<!--/g, "-->"],
  [/<\?/g, "?>"],
  [/<!\[CDATA\[/gi, "]]>"],
  [/<![a-z]/gi, ">"],
];
const HTML_HIDDEN_OPEN = /<\?|<!\[CDATA\[|<![a-z]/i;
/** What may stand before a block on its line: quote and list marks. */
const LINE_PREFIX = String.raw`^${SP}*(?:(?:>|[-*+]|\d+[.)])${SP}*)*`;
/** A link definition named `//` or `comment`: a Markdown comment, wherever it leads. */
const MD_COMMENT_NAMED = new RegExp(
  String.raw`${LINE_PREFIX}\[${SP}*(?:\/\/|comment)${SP}*\]:`,
  "i",
);
/** Any other link definition. It is a comment when it leads nowhere. */
const MD_DEFINITION = new RegExp(String.raw`${LINE_PREFIX}\[(?!\^)[^\]]+\]:`);
const MD_NOWHERE = /^\s*(?:#(?=[\s(]|$)|<#?>)/;
const MD_NOWHERE_NEXT_LINE = /^\s*<#?>/;
const HEADING = /^\s*#{1,6}\s/;
/** A line that opens a `:::dm` callout, any other `:::name` callout, or closes one. */
const DM_CALLOUT_OPEN_LINE = new RegExp(
  String.raw`^${SP}*(?:>${SP}*)*:{3,}${SP}*dm(?![\w-])`,
  "i",
);
const CALLOUT_OPEN_LINE = new RegExp(String.raw`^${SP}*(?:>${SP}*)*:{3,}${SP}*[^:\s]`);
const CALLOUT_CLOSE_LINE = new RegExp(String.raw`^${SP}*(?:>${SP}*)*:{3,}\s*$`);
const DM_CALLOUT_OPEN = new RegExp(String.raw`:::dm|:::${SP}+dm(?![\w-])`, "i");
/** Colons in a single shipping string, with what stands before them when they start a line. */
const COLONS_G = new RegExp(String.raw`(?:^${SP}*(?:>${SP}*)*)?(:{3,})`, "gm");
const DM_AFTER_COLONS = new RegExp(String.raw`dm|${SP}+dm(?![\w-])`, "iy");
const WORD_AFTER_COLONS = /[\p{L}\p{N}_]/uy;
const REST_OF_LINE_BLANK = new RegExp(String.raw`${SP}*$`, "my");
const FENCED_CODE_G = /```[\s\S]*?```/g;
/** The spaces a line starts with, after its quote and list marks. */
const INDENT = /^(?: {0,3}(?:>|[-*+]|\d{1,9}[.)]) ?)*([ \t]*)/;
const SECRET_OPEN = "{{secret:";

export type DmSyntax = "%%" | ":::dm" | "<!--" | "<?" | "[//]: #" | "{{secret:";

/** A hidden part of a text: from `start` up to `end`. */
export interface Span {
  start: number;
  end: number;
}

/** Hidden parts, and whether one of them has no sure end. */
interface Found {
  spans: Span[];
  unsure: boolean;
}

/**
 * The first DM syntax left in `s`, or null when none is. Any `%%` counts,
 * paired or not: a lone one means the rest of a note may have leaked.
 */
export function findDmMarkup(s: string): DmSyntax | null {
  if (s.includes(PCT)) return "%%";
  if (DM_CALLOUT_OPEN.test(s)) return ":::dm";
  if (hasSecretMarker(s)) return "{{secret:";
  if (s.includes(HTML_COMMENT_OPEN)) return "<!--";
  if (HTML_HIDDEN_OPEN.test(s)) return "<?";
  if (findMarkdownComments(s).spans.length > 0) return "[//]: #";
  return null;
}

/** Every {{secret:id}} marker in `s`, in order. */
function secretMarkers(s: string): (Span & { id: string })[] {
  const found: (Span & { id: string })[] = [];
  let from = 0;
  for (;;) {
    const start = s.indexOf(SECRET_OPEN, from);
    const close = start < 0 ? -1 : s.indexOf("}", start);
    if (close < 0) return found;
    const id = s.slice(start + SECRET_OPEN.length, close);
    from = close + 1;
    if (id && s[from] === "}") {
      from += 1;
      found.push({ start, end: from, id });
    }
  }
}

/** True when `s` holds at least one {{secret:id}} marker. */
export function hasSecretMarker(s: string): boolean {
  return secretMarkers(s).length > 0;
}

/** Removes {{secret:id}} markers from body text before it ships to players. */
export function stripSecretMarkers(s: string): string {
  return replaceSecretMarkers(s, () => "");
}

/** Replaces each {{secret:id}} marker with `fn(id)` (the raw id, untrimmed). */
export function replaceSecretMarkers(s: string, fn: (id: string) => string): string {
  return replaceSpans(s, secretMarkers(s), (m) => fn(m.id));
}

/** The raw ids of every {{secret:id}} marker in `s`, in order. */
export function secretMarkerIds(s: string): string[] {
  return secretMarkers(s).map((m) => m.id);
}

/** `s` with each span, in order and apart from each other, replaced. */
function replaceSpans<T extends Span>(s: string, spans: T[], fn: (span: T) => string): string {
  let out = "";
  let from = 0;
  for (const span of spans) {
    out += s.slice(from, span.start) + fn(span);
    from = span.end;
  }
  return out + s.slice(from);
}

/** The lines of `text`, and where each starts. */
function linesOf(text: string): { lines: string[]; starts: number[] } {
  const lines = text.split("\n");
  const starts = [0];
  for (const line of lines) starts.push(starts[starts.length - 1] + line.length + 1);
  return { lines, starts };
}

/** `%%` pairs, first with second and so on. */
function findPctPairs(text: string): Found {
  const spans = [...text.matchAll(OBSIDIAN_COMMENT_G)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
  }));
  return { spans, unsure: text.includes(PCT, spans.at(-1)?.end ?? 0) };
}

/** HTML that no reader shows, each kind on its own. */
function findHiddenHtml(text: string): Found {
  const spans: Span[] = [];
  let unsure = false;
  for (const [open, close] of HTML_HIDDEN) {
    let from = 0;
    for (const m of text.matchAll(open)) {
      if (m.index < from) continue;
      const at = text.indexOf(close, m.index + m[0].length);
      if (at < 0) {
        unsure = true;
        break;
      }
      from = at + close.length;
      spans.push({ start: m.index, end: from });
    }
  }
  return { spans, unsure };
}

/** How many colons a line that opens or closes a callout has. */
const colons = (line: string) => /:{3,}/.exec(line)?.[0].length ?? 0;

/**
 * `:::dm` callouts line by line, so a callout inside one doesn't end it. A
 * closing line needs at least the colons of the line it closes.
 * `unsure`: one never closes, and takes the rest of the text with it, or a
 * closing line after one closes nothing, so it may have ended too soon.
 */
function findDmCallouts(text: string): Found {
  const { lines, starts } = linesOf(text);
  const spans: Span[] = [];
  /** The colons of each open callout, the outermost first. */
  const open: number[] = [];
  /** The place in `open` of the DM callout we are in, or -1. */
  let dm = -1;
  let start = 0;
  let stray = false;
  lines.forEach((line, i) => {
    if (CALLOUT_CLOSE_LINE.test(line)) {
      if (open.length > 0 && colons(line) >= open[open.length - 1]) {
        open.pop();
        if (open.length === dm) {
          dm = -1;
          spans.push({ start, end: Math.min(starts[i + 1], text.length) });
        }
      } else if (dm < 0 && spans.length > 0) stray = true;
    } else if (CALLOUT_OPEN_LINE.test(line)) {
      if (dm < 0 && DM_CALLOUT_OPEN_LINE.test(line)) {
        dm = open.length;
        start = starts[i];
      }
      open.push(colons(line));
    }
  });
  if (dm >= 0) spans.push({ start, end: text.length });
  return { spans, unsure: dm >= 0 || stray };
}

/**
 * `:::dm` callouts squeezed into a single shipping string: on one line, or over
 * more. One that starts a line is a block: it ends on a line of its own, or on
 * the line it began. `unsure`: one has no sure end.
 */
function findInlineDmCallouts(s: string): Found {
  const spans: Span[] = [];
  const at = (re: RegExp, i: number) => {
    re.lastIndex = i;
    return re.test(s);
  };
  /** The colons of the DM callout we are in and of each one inside it. */
  let open: number[] = [];
  let start = 0;
  let isBlock = false;
  for (const m of s.matchAll(COLONS_G)) {
    const startsLine = m.index === 0 || s[m.index - 1] === "\n";
    const end = m.index + m[0].length;
    const size = m[1].length;
    const isDm = at(DM_AFTER_COLONS, end);
    if (open.length === 0) {
      if (!isDm) continue;
      start = m.index;
      isBlock = startsLine;
      open = [size];
    } else if (
      isDm ||
      at(WORD_AFTER_COLONS, end) ||
      (isBlock && startsLine && !at(REST_OF_LINE_BLANK, end))
    ) {
      if (!startsLine) return { spans, unsure: true };
      open.push(size);
    } else {
      if (isBlock && !startsLine && s.slice(start, end).includes("\n")) {
        return { spans, unsure: true };
      }
      if (size >= open[open.length - 1]) open.pop();
      if (open.length === 0) spans.push({ start, end });
    }
  }
  return { spans, unsure: open.length > 0 };
}

/** The address a definition leads to, taken off the front of `s`. */
function withoutAddress(s: string): string {
  const text = s.trimStart();
  if (/^["'(]/.test(text)) return text;
  const angled = /^<[^>]*>/.exec(text);
  if (angled) return text.slice(angled[0].length).trimStart();
  const address = /^\S*/.exec(text)![0];
  // Brackets may be part of an address, but one that stays open begins the text.
  const isOpen = address.startsWith("#(") || bracketDepth(address) > 0;
  return text.slice(isOpen ? address.indexOf("(") : address.length).trimStart();
}

/** How many round brackets are open after `s`, with `depth` open before it. */
function bracketDepth(s: string, depth = 0): number {
  for (const [mark] of s.matchAll(/\\.|[()]/g)) {
    if (mark === "(") depth += 1;
    else if (mark === ")" && depth > 0) depth -= 1;
  }
  return depth;
}

/** How many `mark` quotes `s` has, without escaped ones and apostrophes in a word. */
function quoteCount(s: string, mark: string): number {
  const found = s.matchAll(/\\.|"|(?<![\p{L}\p{N}])'|'(?![\p{L}\p{N}])/gu);
  return [...found].filter((m) => m[0] === mark).length;
}

/**
 * Markdown comments. The text in brackets or quotes ends at a closing mark that
 * is the last thing on its line, with every mark before it paired. `unsure`: it
 * never does, and goes on to the blank line that ends the paragraph.
 */
function findMarkdownComments(text: string): Found {
  if (!text.includes("]:")) return { spans: [], unsure: false };
  const { lines, starts } = linesOf(text);
  const spans: Span[] = [];
  let unsure = false;
  /** Line `i` without quote marks; empty when it ends the paragraph. */
  const line = (i: number) => (lines[i] ?? "").replace(/^[\s>]+/, "").trimEnd();

  for (let i = 0; i < lines.length; i++) {
    const named = MD_COMMENT_NAMED.exec(lines[i]);
    const head = named ?? MD_DEFINITION.exec(lines[i]);
    if (!head) continue;
    const first = i;
    let rest = lines[i].slice(head[0].length).trim();
    if (!rest && (named ? !HEADING.test(line(i + 1)) : MD_NOWHERE_NEXT_LINE.test(line(i + 1)))) {
      if (line(i + 1)) rest = line(++i);
    }
    if (!named && !MD_NOWHERE.test(rest)) {
      i = first;
      continue;
    }
    rest = withoutAddress(rest);
    if (!rest && /^["'(]/.test(line(i + 1))) rest = line(++i);

    // Words with no mark before them are one line, unless a bracket stays open in it.
    const isMarked = /^["'(]/.test(rest);
    const mark = isMarked && rest[0] !== "(" ? rest[0] : "(";
    const close = mark === "(" ? ")" : mark;
    /** Brackets still open, or quotes without a partner. */
    const openAfter = (s: string, open: number) =>
      mark === "(" ? bracketDepth(s, open) : (open + quoteCount(s, mark)) % 2;
    let open = openAfter(rest, 0);
    const isClosed = () => open === 0 && (!isMarked || rest.endsWith(close));
    while (!isClosed()) {
      if (!line(i + 1)) {
        unsure = true;
        break;
      }
      rest = line(++i);
      open = openAfter(rest, open);
    }
    spans.push({ start: starts[first], end: Math.min(starts[i + 1], text.length) });
  }
  return { spans, unsure };
}

/** Joins hidden parts that lie in each other. `unsure`: two overlap, or one has no sure end. */
function joinSpans(all: Found[]): Found {
  const spans: Span[] = [];
  let unsure = all.some((f) => f.unsure);
  const sorted = all.flatMap((f) => f.spans).sort((a, b) => a.start - b.start || b.end - a.end);
  for (const span of sorted) {
    const outer = spans.at(-1);
    if (!outer || span.start >= outer.end) spans.push({ ...span });
    else if (span.end > outer.end) {
      unsure = true;
      outer.end = span.end;
    }
  }
  return { spans, unsure };
}

/**
 * Does a `%%` in code pair with one outside it, or in other code? The reader
 * sees the pairs another way than the strip does, so hidden text could stay.
 * `shown` are the pairs that no other hidden part holds.
 */
function pctPairsCrossCode(text: string, shown: Span[]): boolean {
  if (shown.length === 0) return false;
  const code = findCodeRanges(text);
  let next = 0;
  const codeAt = (i: number) => {
    while (next < code.length && code[next].end <= i) next += 1;
    return next < code.length && code[next].start <= i ? next : -1;
  };
  return shown.some(({ start, end }) => {
    const range = codeAt(start);
    if (codeAt(end - PCT.length) !== range) return true;
    return range < 0 && crossesIndent(text, start, end);
  });
}

/**
 * Four spaces make a line code, or belong to a list: which one isn't certain
 * here. A pair over more lines with an end on such a line is sure only when
 * both ends stand equally deep and nothing less deep lies between them.
 */
function crossesIndent(text: string, start: number, end: number): boolean {
  if (!text.slice(start, end).includes("\n")) return false;
  const lines = text.slice(text.lastIndexOf("\n", start) + 1, end).split("\n");
  const indents = lines.filter((l) => l.trim()).map((l) => INDENT.exec(l)![1]);
  const isDeep = (indent: string) => / {4}|\t/.test(indent);
  const [first, last] = [indents[0], indents[indents.length - 1]];
  if (!isDeep(first) && !isDeep(last)) return false;
  return first !== last || !indents.every(isDeep);
}

/** Every hidden part of a body, those inside each other as one. */
const hiddenSpans = (input: string): Found =>
  joinSpans([
    findDmCallouts(input),
    findPctPairs(input),
    findHiddenHtml(input),
    findMarkdownComments(input),
  ]);

/** Where the parts are that `stripDmBlocks` takes out. */
export const hiddenRanges = (input: string): Span[] => hiddenSpans(input).spans;

// Strip the DM block syntaxes from a body: `%%`, `:::dm`, HTML and Markdown comments.
//
// Returns cleaned text, the number of blocks removed, and whether it is unsure
// where a block ends: an unbalanced `%%`, a `:::dm` callout or a comment that
// isn't closed or may have closed too soon, or two that overlap. That is a hard
// build error, since an unclosed block can leak everything after it. So is any
// DM markup left over: the publish scans would stop on it, code or not.
export function stripDmBlocks(input: string): {
  text: string;
  count: number;
  unbalanced: boolean;
} {
  const pct = findPctPairs(input);
  const { spans, unsure } = hiddenSpans(input);
  const text = replaceSpans(input, spans, () => "");

  // Fenced code is counted apart, so a `%%` in it can't close one outside it.
  const withoutFences = input.replace(FENCED_CODE_G, "");
  const pctUnbalanced = (withoutFences.split(PCT).length - 1) % 2 !== 0;
  const outer = new Set(spans.map((s) => `${s.start}-${s.end}`));
  const shownPct = pct.spans.filter((s) => outer.has(`${s.start}-${s.end}`));

  return {
    // Collapse runs of >2 blank lines left behind by stripping.
    text: text.replace(/\n{3,}/g, "\n\n"),
    count: spans.length,
    unbalanced:
      unsure ||
      pctUnbalanced ||
      pctPairsCrossCode(input, shownPct) ||
      findDmMarkup(stripSecretMarkers(text)) !== null,
  };
}

/** The line of a last `%%` without an end, when that is all that is wrong with `input`; else null. */
export function unclosedPctLine(input: string): number | null {
  if (!stripDmBlocks(input).unbalanced || stripDmBlocks(`${input}\n%%`).unbalanced) return null;
  return input.slice(0, input.lastIndexOf(PCT)).split("\n").length;
}

// Strip the DM block syntaxes from a single shipping string (summary, alias,
// tag, label, region/route name, profile freeform value). Whitespace is
// collapsed because removing an inline block leaves extra spaces. When it isn't
// sure where a block ends, the whole text is left as written, for the shape
// scan to catch.
export function stripDmFromShippingString(s: string | undefined): string | undefined {
  if (typeof s !== "string") return s;
  if (findDmMarkup(stripSecretMarkers(s)) === null) return s;
  const { spans, unsure } = joinSpans([
    findInlineDmCallouts(s),
    findPctPairs(s),
    findHiddenHtml(s),
  ]);
  const text = replaceSpans(s, spans, () => "");
  if (unsure || (DM_CALLOUT_OPEN.test(s) && text.includes(":::"))) return s;
  return text.replace(/[ \t]+/g, " ").trim();
}

/** Why a `%%` part can't be shown to players, whatever the DM chose. */
export type PctDoubt =
  /** Some hidden part of the text has no sure end, so it isn't sure where this one ends. */
  | "unclosed"
  /** It stands in code, or may. */
  | "code"
  /** It lies in another hidden part, or crosses one. */
  | "inside"
  /** Other DM markup is in it. */
  | "marks";

/** One `%%` part of a text: `text` is what stands between the marks. */
export interface PctPart extends Span {
  text: string;
  doubt: PctDoubt | null;
}

/** Every `%%` part of a body, in order. One that isn't closed goes on to the end. Empty ones are left out. */
export function findPctParts(input: string): PctPart[] {
  const { spans } = findPctPairs(input);
  if (!input.includes(PCT)) return [];
  const sure = !stripDmBlocks(input).unbalanced;
  const outer = new Set(hiddenSpans(input).spans.map((s) => `${s.start}-${s.end}`));
  const code = findCodeRanges(input);
  const maybeCode = linesThatMayBeCode(input);
  const doubtOf = ({ start, end }: Span, text: string): PctDoubt | null => {
    if (!sure) return "unclosed";
    if (!outer.has(`${start}-${end}`)) return "inside";
    const inCode = [...code, ...maybeCode].some((c) => start < c.end && end > c.start);
    if (inCode) return "code";
    return findDmMarkup(text) === null ? null : "marks";
  };
  const parts = spans.map((s): PctPart => {
    const text = input.slice(s.start + PCT.length, s.end - PCT.length);
    return { ...s, text, doubt: doubtOf(s, text) };
  });
  const lone = input.indexOf(PCT, spans.at(-1)?.end ?? 0);
  if (lone >= 0) {
    const text = input.slice(lone + PCT.length);
    parts.push({ start: lone, end: input.length, text, doubt: "unclosed" });
  }
  return parts.filter((p) => p.text.trim() !== "");
}

const LIST_LINE = /^\s*(?:>\s*)*(?:[-*+]|\d{1,9}[.)])\s+\S/;

/** Lines that stand deep enough to be code, but for one that goes on right under a list item. */
function linesThatMayBeCode(text: string): Span[] {
  const { lines, starts } = linesOf(text);
  let before = false;
  return lines.flatMap((line, i) => {
    const isDeep = / {4}|\t/.test(INDENT.exec(line)![1]) && line.trim() !== "";
    const inList = i > 0 && !before && LIST_LINE.test(lines[i - 1]);
    before = isDeep && !inList;
    return before ? [{ start: starts[i], end: starts[i] + line.length }] : [];
  });
}

/**
 * `input` with each of `shown` replaced, marks and all, by its new text. Null when taking the marks
 * away would make the rest read in another way: then nothing may be shown.
 */
export function replacePctParts(input: string, shown: (Span & { by: string })[]): string | null {
  const by = new Map(shown.map((s) => [s.start, s.by]));
  const text = replaceSpans(input, shown, (s) => s.by);
  const wanted = replaceSpans(input, hiddenSpans(input).spans, (s) => by.get(s.start) ?? "");
  const got = stripDmBlocks(text);
  return !got.unbalanced && got.text === wanted.replace(/\n{3,}/g, "\n\n") ? text : null;
}
