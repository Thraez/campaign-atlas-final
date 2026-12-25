// @vitest-environment node
/**
 * R-84: the scans take short cuts on a big atlas. `decodeForSearch` leaves
 * plain text alone, the JSON strings are decoded once each, and a name whose
 * words aren't in a text isn't searched for. None of that may lose a finding.
 *
 * Here the scan's own code and a plain, slow copy without any short cut
 * (`helpers/plainScan.ts`) read the same hostile texts and must agree. Each
 * run is seeded, and says how many texts really had a name in them, so a run
 * that tries nothing fails. FAST_WAY_TIMES=10 tries ten times as many texts,
 * as `npm run gate` does (R-94).
 */
import os from "node:os";
import path from "node:path";
import { scanDir, scanFile } from "../../scripts/check-no-secrets";
import { scanArtifactForSecrets } from "../../scripts/check-derived-secrets";
import { describe, expect, it } from "vitest";
import {
  decodeForSearch,
  findSecretsInText,
  textFindings,
  type SecretEntry,
} from "../../scripts/atlas/secretSearch";
import { plainDecode, plainFindings, plainHas } from "./helpers/plainScan";

const TIMES = Number(process.env.FAST_WAY_TIMES ?? 1);
/** The runner must hear from a long test now and then. */
const breathe = () => new Promise((r) => setImmediate(r));

/** A small seeded random (mulberry32). */
function dice(seed: number) {
  let a = seed;
  const random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const upTo = (n: number) => Math.floor(random() * n);
  return {
    chance: (p: number) => random() < p,
    upTo,
    pick: <T>(l: readonly T[]) => l[upTo(l.length)],
  };
}
type Dice = ReturnType<typeof dice>;

const name = (n: string): SecretEntry => ({ name: n, source: "t", field: "title" });
const file = (n: string): SecretEntry => ({ name: n, source: "t", field: "path" });

/** Names that are hard on a decoder, a folder of case or a splitter of words. */
const SECRETS: SecretEntry[] = [
  ...[
    "Hookhaven",
    "Gloomharbour Vault",
    "gloomharbour-vault",
    "Ser Alder",
    "Vex'ahlia",
    'The "Red" Door',
    "Salt & Iron",
    "Half % Moon",
    "A\\B Gate",
    "Up/Down Mill",
    "Straße der Könige",
    "ſilent Kelp",
    "Δόξας Θάλασσα",
    "ΟΔΟΣ Πύλη",
    "İzmir Kapısı",
    "Ærøskøbing",
    "Ma\u0301laga Nights",
    "Q\u0301uill Order",
    "Дом Теней",
    "影の城壁",
    "𝔊ate of 𝟜",
    "🗝 Keyhold",
    "Room 101",
    "amp",
    "x41y",
    "(Lost) Ones?",
    "Dr. Who+",
    "Two  Spaces",
    "Khal\u00a0Azum",
    "Black\u00adwater Pact",
    "Salt &amp; Bone",
    "&amp;&amp;",
    "span",
    "u0041bc",
  ].map(name),
  ...["images/secret-map.png", "maps/höhle.webp", "a/b & c.png"].map(file),
];

const cp = (c: string) => c.codePointAt(0)!;
const hex = (n: number, w: number) => n.toString(16).padStart(w, "0");
const units = (c: string) => Array.from({ length: c.length }, (_, i) => c.charCodeAt(i));
const NAMED: Record<string, string> = {
  "&": "amp",
  "<": "lt",
  '"': "quot",
  "'": "apos",
  " ": "nbsp",
};

/** Ways to write one character so that a reader still sees it. */
const WRITE: ((c: string) => string)[] = [
  (c) =>
    units(c)
      .map((u) => `\\u${hex(u, 4)}`)
      .join(""),
  (c) => `\\u{${hex(cp(c), 1)}}`,
  (c) => (cp(c) < 256 ? `\\x${hex(cp(c), 2)}` : c),
  (c) => `&#${cp(c)};`,
  (c) => `&#x${hex(cp(c), 1).toUpperCase()};`,
  (c) => `&#${cp(c)}`,
  (c) => (NAMED[c] ? `&${NAMED[c]};` : c),
  (c) => encodeURIComponent(c),
  (c) => [...Buffer.from(c)].map((b) => `%${hex(b, 2)}`).join(""),
  (c) => c.normalize("NFD"),
  (c) => c.toUpperCase(),
  (c) => c.toLowerCase(),
  (c) => (c === "'" ? "\u2019" : c === "-" ? "\u2013" : c === "/" ? "\\/" : c),
  (c) => (c === " " ? "\n" : c === "\\" ? "\\\\" : c === "/" ? "\\" : c),
];
/** What can stand inside a name and not be seen, or break it. */
const BETWEEN = [
  "<em>", "</em>", "<b class='x'>", "<wbr>", "<\\/i>", "&lt;i&gt;", "%3Cb%3E", "\u00ad", "\u200b",
  "\ufeff", "&shy;", "%C2%AD", "\\u00ad", "&amp;shy;", "<p>", "<br>", " ", "  ", "\t", "\\n",
  "\u00a0", "\0", "x", "%", "%zz", "%E0%A4", "&", "&unknown;", "\\", "\\u12", "\\u{110000}",
  "&#99999999;", "\ud800", "\u0301", "\u0345", "<", ">",
]; // prettier-ignore
const AROUND = [
  "", " ", " the ", "x", "9", "_", "-", ".", "/", '"', "'", "(", "<b>", "</p>", "&quot;", "%20",
  "%22", "\\n", "\n", "\u0001", "é", "\u0301", "&", "\\", "x/", "?v=1", "ſ", "影",
]; // prettier-ignore
/** The whole text put in one more wrapping. More than four of them is past what the scan undoes. */
const WRAP: ((s: string) => string)[] = [
  (s) => JSON.stringify(s),
  (s) => encodeURIComponent(s.replace(/[\ud800-\udfff]/g, "")),
  (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"),
  (s) => s.replace(/%/g, "%25"),
  (s) => s.replace(/\\/g, "\\\\"),
  (s) => `<a title="${s}">more</a>`,
  (s) => s.normalize("NFD"),
];

/** A text with a name in it, written in some hostile way, or nearly a name. */
function hostile(d: Dice): string {
  const chars = [...d.pick(SECRETS).name];
  const encode = d.pick([0, 0, 0.1, 0.5, 1]);
  const split = d.pick([0, 0, 0.1, 0.4]);
  if (d.chance(0.1)) chars.splice(d.upTo(chars.length), 1);
  const way = d.pick(WRITE);
  let text = chars
    .map((c, i) => {
      const w = d.chance(encode) ? (d.chance(0.6) ? way : d.pick(WRITE))(c) : c;
      return i > 0 && d.chance(split) ? d.pick(BETWEEN) + w : w;
    })
    .join("");
  text = d.pick(AROUND) + text + d.pick(AROUND);
  while (d.chance(0.35)) text = d.pick(WRAP)(text);
  return text;
}

/** A JSON file with such texts as values and keys, some many times over, some cut in two. */
function hostileJson(d: Dice): string {
  const texts = Array.from({ length: 1 + d.upTo(3) }, () => hostile(d));
  const parts: unknown[] = texts.flatMap((t): unknown[] => {
    const cut = d.upTo(t.length + 1);
    return [
      d.pick<unknown>([
        t,
        Array(1 + d.upTo(6)).fill(t),
        [t.slice(0, cut), t.slice(cut)],
        { [t]: 1 },
        { [t]: t, again: { [t]: [t] } },
        { [t.slice(0, cut)]: t.slice(cut) },
        { "": "", __proto__x: [null, true, 3, [t]] },
        JSON.stringify({ note: t }),
      ]),
      "Plain words of a note.",
    ];
  });
  const json = JSON.stringify(parts, null, d.pick([0, 0, 2]));
  // Now and then every letter as an escape, or a file that isn't JSON after all.
  if (d.chance(0.15)) {
    return json.replace(/[a-z]/gi, (c, at: number) =>
      json[at - 1] === "\\" || /\\u[0-9a-f]{0,3}$/.test(json.slice(Math.max(0, at - 5), at))
        ? c
        : `\\u${hex(cp(c), 4)}`,
    );
  }
  return d.chance(0.05) ? json.slice(0, -1) : json;
}

/**
 * Tried before the random texts, which reach these short cuts so seldom that a short run can
 * miss them (R-94): a name as JSON writes it, a tag in a plain name, an entity in a plain name.
 */
const SELDOM = [String.raw`The \"Red\" Door`, "Hook<em>haven</em>", "Hook&shy;haven"];

const names = (l: SecretEntry[]) => l.map((s) => s.name).sort();
const all = (f: ReturnType<typeof plainFindings>) =>
  SECRETS.filter(
    (s) => f.asWritten.includes(s) || f.decoded.includes(s) || f.inStrings.includes(s),
  );

describe("the scans' short cuts find what the plain way finds (R-84)", () => {
  it("decodes every short plain text, and every character between plain ones, the same", async () => {
    const wrong: string[] = [];
    const same = (t: string) => {
      for (const strip of [true, false]) {
        if (decodeForSearch(t, strip) !== plainDecode(t, strip)) wrong.push(JSON.stringify(t));
      }
    };
    const ascii = Array.from({ length: 128 }, (_, i) => String.fromCharCode(i));
    for (const a of ascii) for (const b of ascii) for (const t of [a + b, `x${a}${b}1`]) same(t);
    // What an escape, an entity or a tag is made of, up to four long.
    const parts = ["\\", "u", "x", "&", "#", "4", "1", ";", "%", "<", "b", ">", "/", " ", "{", "n"];
    for (const a of parts)
      for (const b of parts) for (const c of parts) for (const e of parts) same(a + b + c + e);
    for (let c = 0; c < 0x10000; c++) same(`x ${String.fromCharCode(c)}y`);
    for (let c = 0x10000; c < 0x110000; c += 97) same(`x${String.fromCodePoint(c)} y`);
    expect(wrong.slice(0, 5)).toEqual([]);
  }, 120_000);

  it("finds a name typed with odd spacing in plain words, and no name in nothing (R-103)", () => {
    const text =
      "They seek Khal Azum, the Two Spaces and the Blackwater Pact of Salt & Bone && more.";
    const want = ["Two  Spaces", "Khal\u00a0Azum", "Black\u00adwater Pact", "Salt &amp; Bone"];
    for (const [t, json] of [
      [text, false],
      [JSON.stringify({ body: text }), true],
    ] as const) {
      expect(names(textFindings(t, SECRETS, json))).toEqual(want.sort());
    }
    expect(
      names(
        textFindings(
          "&& and the nothing",
          [name("&amp;&amp;"), name("\u00ad"), name("The <Unknown>")],
          false,
        ),
      ),
    ).toEqual([]);
  });

  it("finds the same names in a thousand hostile texts", async () => {
    const d = dice(84);
    const seen = { hit: 0, miss: 0, onlyDecoded: 0 };
    for (let i = 0; i < SELDOM.length + 1_000 * TIMES; i++) {
      if (i % 200 === 0) await breathe();
      const text = SELDOM[i] ?? hostile(d);
      const plain = plainFindings(text, SECRETS, false);
      expect(names(textFindings(text, SECRETS, false)), JSON.stringify(text)).toEqual(
        names(all(plain)),
      );
      expect(names(findSecretsInText(text, SECRETS)), JSON.stringify(text)).toEqual(
        names(plain.asWritten),
      );
      if (all(plain).length > 0) seen.hit++;
      else seen.miss++;
      if (plain.decoded.some((s) => !plain.asWritten.includes(s))) seen.onlyDecoded++;
    }
    expect(seen.hit).toBeGreaterThan(325 * TIMES);
    expect(seen.miss).toBeGreaterThan(160 * TIMES);
    expect(seen.onlyDecoded).toBeGreaterThan(160 * TIMES);
  }, 240_000);

  it("finds the same names in JSON files, in values, keys, repeats and halves", async () => {
    const d = dice(1784);
    const seen = { hit: 0, miss: 0, onlyInStrings: 0 };
    for (let i = 0; i < SELDOM.length + 600 * TIMES; i++) {
      if (i % 100 === 0) await breathe();
      const json = i < SELDOM.length ? JSON.stringify([SELDOM[i]]) : hostileJson(d);
      const plain = plainFindings(json, SECRETS, true);
      expect(names(textFindings(json, SECRETS, true)), json).toEqual(names(all(plain)));
      if (all(plain).length > 0) seen.hit++;
      else seen.miss++;
      const elsewhere = [...plain.asWritten, ...plain.decoded];
      if (plain.inStrings.some((s) => !elsewhere.includes(s))) seen.onlyInStrings++;
    }
    expect(seen.hit).toBeGreaterThan(200 * TIMES);
    expect(seen.miss).toBeGreaterThan(40 * TIMES);
    expect(seen.onlyInStrings).toBeGreaterThan(8 * TIMES);
  }, 240_000);

  it("finds a name in every letter case of every letter there is", async () => {
    const cased: string[] = [];
    for (let c = 0; c < 0x110000; c++) {
      const s = String.fromCodePoint(c);
      if (/[\p{CWCM}\p{CWCF}]/u.test(s)) cased.push(s);
    }
    const every = cased.join(" ");
    const wrong: string[] = [];
    let pairs = 0;
    for (const [i, a] of cased.entries()) {
      if (i % 100 === 0) await breathe();
      // The letters a case-blind search takes for this one: `k`, `K` and the Kelvin sign.
      for (const [b] of every.matchAll(new RegExp(a, "giu"))) {
        if (b !== a) pairs++;
        const s = name(`Qu${a}rt ${a}`);
        const t = `the qu${b}RT ${b},`;
        if (findSecretsInText(t, [s]).length > 0 !== plainHas(t, s)) wrong.push(`${s.name}: ${t}`);
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(pairs).toBeGreaterThan(2_500);
  }, 120_000);
});

it("a file or folder that can't be read is never clean (R-103)", () => {
  const gone = path.join(os.tmpdir(), "no-such-folder-r103");
  expect(() => scanFile(path.join(gone, "x.txt"))).toThrow();
  expect(() => scanDir(gone)).toThrow(/can't read/);
  expect(() => scanArtifactForSecrets(gone, [name("Hookhaven")])).toThrow(/can't read/);
});
