/**
 * The one search for hidden words in what players get. `check-derived-secrets`,
 * `check-campaign-isolation`, `check-player-secrets`, the build's own check and
 * the server all use it, so a name one of them finds, all of them find (R-88).
 *
 * `textFindings` looks at a text as written and as a reader sees it: a name
 * after a line break, a tab or a tag is found too. In a JSON file a line break
 * is written `\n`, and that `n` stands right before the next word.
 *
 * Imports nothing: the editor's page searches with it too (R-118).
 */
/**
 * Text and names are compared in one form: NFC, so a decomposed `é` matches,
 * and plain quotes and hyphens, since a phone or Word types `’` and `–` where
 * the hidden note's title has `'` and `-`.
 */
export const comparable = (s: string) =>
  s
    .normalize("NFC")
    .replace(/[\u2018\u2019\u201B\u02BC]/g, "'")
    .replace(/[\u201C\u201D\u201F]/g, '"')
    .replace(/[\u2010-\u2015]/g, "-");

export interface SecretEntry {
  /** The literal string that must not appear. */
  name: string;
  /** Source file that produced this entry. Used for the offender report. */
  source: string;
  /** Field that produced this entry (title/alias/id; path from a must-not-ship file). */
  field: "title" | "alias" | "id" | "path";
  /**
   * Search only what the atlas says, not the site's own code or JSON keys: a
   * vault's DM notes have names like "Timeline", which are words of the app.
   */
  textOnly?: true;
}

/**
 * The entries of `secrets` found in `text`. Any letter case, but whole words
 * only: "isle de marque" is a hit for "Isle De Marque", while a name inside a
 * longer word ("Mira" in "miracle") is not. Paths match on the text read as a
 * path (`pathPattern`): `\` (JSON-escaped or not) as `/`, `//` collapsed,
 * lower case, as `normalizePath` reads one.
 */
export function findSecretsInText(text: string, secrets: SecretEntry[]): SecretEntry[] {
  return findWith(text, secretPatterns(secrets));
}

/** `words`: the name's runs of letters and digits, folded (`wordsOf`); none for a path. */
type SecretPattern = { s: SecretEntry; name: string; words: string[] };

/**
 * The runs of letters and digits in `text`, folded so that two runs a
 * case-blind pattern reads as equal are equal. `wholeWordPattern` matches a
 * name only where each of its runs is a whole run of the text, so a name with
 * a run the text lacks can't be in it. That spares a search of the whole text
 * for nearly every name; a name that passes still gets its pattern.
 */
function wordsOf(text: string): Set<string> {
  // The runs as written first: a big atlas has a million, and few different ones.
  const runs = new Set(text.match(/[\p{L}\p{N}]+/giu));
  // Lower case first, then upper: `ẞ`, `ß`, `ſ`, `ς` and the Kelvin sign fold with their kin.
  return new Set([...runs].map((run) => run.toLowerCase().toUpperCase()));
}

/** Names below this length are skipped to avoid noisy generic matches. */
const MIN_NAME_LENGTH = 4;

/** Common English words / very generic short strings that are not useful as
 *  secret names — if a DM uses one, the static sentinel test still applies. */
const GENERIC_NAMES = new Set([
  "the",
  "and",
  "for",
  "from",
  "into",
  "with",
  "this",
  "that",
  "north",
  "south",
  "east",
  "west",
  "city",
  "town",
  "lake",
  "river",
  "wood",
  "hill",
  "mountain",
  "road",
  "path",
  "door",
  "gate",
  "tower",
  "keep",
  "ruin",
  "ruins",
  "temple",
  "shrine",
  "cave",
  "caves",
  "draft",
  "dm",
  // eslint-disable-next-line no-restricted-syntax -- English words too common to flag, not a visibility list
  "hidden",
  "secret",
  "note",
  "notes",
]);

/** Should the candidate name be included in the must-not-appear list? */
export function isReportableName(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.length < MIN_NAME_LENGTH) return false;
  if (GENERIC_NAMES.has(trimmed.toLowerCase())) return false;
  return true;
}

/** Names to look for, without those that say too little. */
export const secretNames = (
  names: readonly string[],
  source: string,
  field: SecretEntry["field"] = "title",
): SecretEntry[] => names.filter(isReportableName).map((name) => ({ name, source, field }));

/**
 * A name as written, and as a reader sees it: the text is searched that way too, so a name
 * typed with two spaces, a non-breaking one, a soft hyphen or `&amp;` is found in plain
 * words (R-103). A reading that leaves too short or common a word is left out, as such a name is.
 */
function namesOf(written: string): string[] {
  const read = [decodeForSearch(written, false), decodeForSearch(written)].map((n) => n.trim());
  const enough = read.filter((n) => isReportableName(n) && /[\p{L}\p{N}]/u.test(n));
  return [...new Set([written, ...enough].map(comparable))];
}

/**
 * One pattern per form of an entry's name (`namesOf`), and for one holding `"` or `\`
 * a second one for its JSON-escaped form, as it reads inside a JSON string.
 */
function secretPatterns(secrets: SecretEntry[]): SecretPattern[] {
  return secrets.flatMap((s) => {
    if (s.field === "path") return [{ s, name: comparable(s.name), words: [] }];
    const names = namesOf(s.name).flatMap((n) => [n, JSON.stringify(n).slice(1, -1)]);
    return [...new Set(names)].map((n) => ({ s, name: n, words: [...wordsOf(n)] }));
  });
}

function findWith(raw: string, patterns: SecretPattern[]): SecretEntry[] {
  const text = comparable(raw);
  const asPath = text
    .replace(/\\\\/g, "/")
    .replace(/\\/g, "/")
    .replace(/\/{2,}/g, "/")
    .toLowerCase();
  const words = wordsOf(text);
  const found = ({ s, name, words: own }: SecretPattern) =>
    s.field === "path"
      ? asPath.includes(name) && pathPattern(name).test(asPath)
      : own.every((w) => words.has(w)) && wholeWordPattern(name).test(text);
  return [...new Set(patterns.filter(found).map((p) => p.s))];
}

function wholeWordPattern(name: string): RegExp {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "iu");
}

/**
 * A normalised path, whole: not inside a longer name (no letter, digit, `.`,
 * `_` or `-` on either side), but after anything else (a quote, space, `/`,
 * `(`, `=`, `<`, `>`, `;` of an HTML entity, `:`, `,`, `[`), so a longer
 * path ending in it is a hit too.
 */
function pathPattern(normalized: string): RegExp {
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}._-])${escaped}(?![\\p{L}\\p{N}._-])`, "u");
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  shy: "",
  zwsp: "",
  zwj: "",
  zwnj: "",
  ZeroWidthSpace: "",
};

/** Phrasing tags: removed with no gap (`Hook<em>haven</em>` reads `Hookhaven`). Any other tag is a word break. */
const INLINE_TAGS = new Set(
  "a abbr b bdi bdo cite code data del dfn em i ins kbd mark q s samp small span strong sub sup time u var wbr font".split(
    " ",
  ),
);

const fromCode = (n: number) => {
  try {
    return String.fromCodePoint(n);
  } catch {
    return "";
  }
};

/**
 * What `decodeOnce` may change: anything but plain ASCII, `\`, `&`, `%`, `<`,
 * and two spaces in a row. Most strings of an atlas have none of it, and a big
 * one has a hundred thousand strings.
 */
const TO_DECODE = /[^\x20-\x7e]|[\\&%<]| {2}/;

function decodeOnce(text: string, stripTags: boolean): string {
  const decoded = text
    // JSON and JS escapes.
    .replace(/\\u\{([0-9a-f]{1,6})\}/gi, (_, h: string) => fromCode(parseInt(h, 16)))
    .replace(/\\u([0-9a-f]{4})/gi, (_, h: string) => fromCode(parseInt(h, 16)))
    .replace(/\\x([0-9a-f]{2})/gi, (_, h: string) => fromCode(parseInt(h, 16)))
    .replace(/\\[nrt]/g, " ")
    .replace(/\\\//g, "/")
    // HTML entities.
    .replace(/&#x([0-9a-f]+);?/gi, (_, h: string) => fromCode(parseInt(h, 16)))
    .replace(/&#(\d+);?/g, (_, d: string) => fromCode(parseInt(d, 10)))
    .replace(
      /&([a-z]+);/gi,
      (m, n: string) => NAMED_ENTITIES[n] ?? NAMED_ENTITIES[n.toLowerCase()] ?? m,
    )
    // Percent-encoding, a run at a time (one bad run leaves only itself).
    .replace(/(?:%[0-9a-f]{2})+/gi, (m) => {
      try {
        return decodeURIComponent(m);
      } catch {
        return m;
      }
    })
    // Invisible characters; a non-breaking space and any whitespace run as one space.
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/[\s\u00A0]+/g, " ")
    // One Unicode form (NFC): a decomposed accented letter reads as the composed one.
    .normalize("NFC");
  if (!stripTags) return decoded;
  // Markup: an inline tag goes with no gap, any other is a word break.
  return decoded.replace(/<\\?\/?([a-z][a-z0-9]*)\b[^<>]*>/gi, (_, tag: string) =>
    INLINE_TAGS.has(tag.toLowerCase()) ? "" : " ",
  );
}

/**
 * `text` as a reader sees it, for the name search: escapes, entities and
 * percent-encoding decoded (repeatedly, for double encoding), invisible
 * characters removed, whitespace runs as one space, and (unless
 * `stripTags` is false, which keeps attribute values such as a link's
 * `href`) markup removed.
 */
export function decodeForSearch(text: string, stripTags = true): string {
  if (!TO_DECODE.test(text)) return text;
  let cur = text;
  for (let i = 0; i < 4; i++) {
    const next = decodeOnce(cur, stripTags);
    if (next === cur) break;
    cur = next;
  }
  return cur;
}

/** What a file holds: a site's own code says nothing of the atlas in its own words. */
export type TextKind = "json" | "code" | "text";

export function kindOf(file: string): TextKind {
  if (file.endsWith(".json")) return "json";
  return /\.(?:[mc]?js|css|map)$/i.test(file) ? "code" : "text";
}

/** The string values of a JSON text and its keys, each listed once; null when it doesn't parse. */
function jsonStrings(text: string): { values: Set<string>; keys: Set<string> } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const values = new Set<string>();
  const keys = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === "string") values.add(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      for (const [k, child] of Object.entries(v)) {
        keys.add(k);
        walk(child);
      }
    }
  };
  walk(parsed);
  return { values, keys };
}

/** A text as written, and decoded with and without its tags. */
const readings = (text: string) => [text, decodeForSearch(text, false), decodeForSearch(text)];

/** Strings decoded, kept apart: no name runs over from one to the next. */
const joined = (strings: Iterable<string>) => [...new Set(strings)].join("\n\u0001\n");

/** A search for `secrets`, to use on many texts: the patterns are made once. */
export function textSearch(
  secrets: SecretEntry[],
): (text: string, kind: TextKind) => SecretEntry[] {
  const patterns = secretPatterns(secrets.filter((s) => !s.textOnly));
  const textPatterns = secretPatterns(secrets.filter((s) => s.textOnly));
  return (text, kind) => {
    const written = readings(text);
    const json = kind === "json" ? jsonStrings(text) : null;
    const values = json && [...json.values].flatMap((v) => readings(v).slice(1));
    const all = json
      ? [...written, joined([...[...json.keys].map((k) => decodeForSearch(k)), ...values!])]
      : written;
    const said = kind === "code" ? [] : values ? [joined([...json!.values, ...values])] : written;
    const find = (texts: string[], wanted: SecretPattern[]) =>
      wanted.length === 0 ? [] : [...new Set(texts)].flatMap((t) => findWith(t, wanted));
    return [...new Set([...find(all, patterns), ...find(said, textPatterns)])];
  };
}

/** The entries found in one text, as written and decoded. */
export const textFindings = (
  text: string,
  secrets: SecretEntry[],
  isJson: boolean,
): SecretEntry[] => textSearch(secrets)(text, isJson ? "json" : "text");
