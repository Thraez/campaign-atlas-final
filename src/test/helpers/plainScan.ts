/**
 * The text search of the campaign isolation scan written the plain, slow way:
 * every string decoded, nothing skipped, nothing listed once, every name
 * searched for in the whole text. `scan-fast-way.test.ts` holds the real scan
 * to it (R-84).
 *
 * A copy on purpose. When what a scan must find changes, change it here by
 * hand too; never import the scan's own code to make the two agree.
 */
import type { SecretEntry } from "../../../scripts/atlas/secretSearch";

const NAMED: Record<string, string> = {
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
const INLINE =
  "a abbr b bdi bdo cite code data del dfn em i ins kbd mark q s samp small span strong sub sup time u var wbr font".split(
    " ",
  );

const char = (digits: string, base: number) => {
  const n = parseInt(digits, base);
  return n <= 0x10ffff ? String.fromCodePoint(n) : "";
};

function plainDecodeOnce(text: string, stripTags: boolean): string {
  let t = text;
  t = t.replace(/\\u\{([0-9a-f]{1,6})\}/gi, (_, h: string) => char(h, 16));
  t = t.replace(/\\u([0-9a-f]{4})/gi, (_, h: string) => char(h, 16));
  t = t.replace(/\\x([0-9a-f]{2})/gi, (_, h: string) => char(h, 16));
  t = t.replace(/\\[nrt]/g, " ");
  t = t.replace(/\\\//g, "/");
  t = t.replace(/&#x([0-9a-f]+);?/gi, (_, h: string) => char(h, 16));
  t = t.replace(/&#(\d+);?/g, (_, d: string) => char(d, 10));
  t = t.replace(/&([a-z]+);/gi, (m, n: string) => NAMED[n] ?? NAMED[n.toLowerCase()] ?? m);
  t = t.replace(/(?:%[0-9a-f]{2})+/gi, (m) => {
    try {
      return decodeURIComponent(m);
    } catch {
      return m;
    }
  });
  t = t.replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, "");
  t = t.replace(/[\s\u00A0]+/g, " ");
  t = t.normalize("NFC");
  if (!stripTags) return t;
  return t.replace(/<\\?\/?([a-z][a-z0-9]*)\b[^<>]*>/gi, (_, tag: string) =>
    INLINE.includes(tag.toLowerCase()) ? "" : " ",
  );
}

/** Four times over, whatever the text is. */
export function plainDecode(text: string, stripTags = true): string {
  let t = text;
  for (let i = 0; i < 4; i++) t = plainDecodeOnce(t, stripTags);
  return t;
}

/** Every string and every key of a JSON text, decoded, as many times as it is there. */
function plainStrings(json: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") out.push(plainDecode(v, false), plainDecode(v));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      for (const [k, child] of Object.entries(v)) {
        out.push(plainDecode(k));
        walk(child);
      }
    }
  };
  walk(parsed);
  return out;
}

const oneForm = (s: string) =>
  s
    .normalize("NFC")
    .replace(/[\u2018\u2019\u201B\u02BC]/g, "'")
    .replace(/[\u201C\u201D\u201F]/g, '"')
    .replace(/[\u2010-\u2015]/g, "-");
const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether `text` has the entry: its pattern on the whole text, with no look at its words first. */
export function plainHas(raw: string, s: SecretEntry): boolean {
  const text = oneForm(raw);
  const name = oneForm(s.name);
  if (s.field === "path") {
    const asPath = text
      .replace(/\\\\/g, "/")
      .replace(/\\/g, "/")
      .replace(/\/{2,}/g, "/");
    return new RegExp(`(?<![\\p{L}\\p{N}._-])${literal(name)}(?![\\p{L}\\p{N}._-])`, "u").test(
      asPath.toLowerCase(),
    );
  }
  const read = [plainDecode(s.name, false), plainDecode(s.name)]
    .map((n) => oneForm(n.trim()))
    .filter((n) => [...n].filter((c) => /[\p{L}\p{N}]/u.test(c)).length >= 3);
  const names = [name, ...read];
  return [...names, ...names.map((n) => JSON.stringify(n).slice(1, -1))].some((n) =>
    new RegExp(`(?<![\\p{L}\\p{N}])${literal(n)}(?![\\p{L}\\p{N}])`, "iu").test(text),
  );
}

/** The four ways a file is read, apart: what each finds says which one a case tries. */
export function plainFindings(text: string, secrets: SecretEntry[], isJson: boolean) {
  const find = (texts: string[]) => secrets.filter((s) => texts.some((t) => plainHas(t, s)));
  return {
    asWritten: find([text]),
    decoded: find([plainDecode(text, false), plainDecode(text)]),
    inStrings: isJson ? find(plainStrings(text)) : [],
  };
}
