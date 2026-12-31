/**
 * The atlas's one search: query parsing, matching and ranking for the search
 * palette, Browse and Timeline, plus the note text all of them search. Every
 * page that filters entities by a typed query goes through `compileQuery` and
 * `searchMatches` / `searchEntries`, so `"quoted phrases"` and note-text
 * matching behave the same everywhere.
 *
 * Player safety: this module only reads the fields it is handed. Browse and
 * Timeline pass atlas.json entities (the player build already stripped DM
 * content from `body`); the palette passes search-index.json entries, which the
 * build derives from the same bodies via `searchBodyText`. No editor imports.
 */
import type { Entity } from "@/atlas/content/schema";
import { playerTypeLabel } from "../content/typeLabel";

/** The fields search reads. */
export interface SearchDoc {
  title: string;
  aliases: string[];
  tags: string[];
  /** The raw type ("npc"); its label ("Person") is found too. */
  type?: string;
  summary?: string;
  /** What its pins are called where that isn't its title (`pinNamesOf`). */
  pinNames?: readonly string[];
  /** Where the entry is, in words ("Brindlecross, Oskmark"). */
  where?: string | null;
  /** Lowercased plain-text note body (`toSearchText(searchBodyText(markdown))`), not markdown. */
  searchText?: string;
}

export interface ParsedQuery {
  phrases: string[]; // lowercased, trimmed, non-empty quoted spans
  rest: string; // text outside quotes, trimmed
}

/** Longest stretch of a note body that search looks at. */
const SEARCH_BODY_MAX_CHARS = 4000;

/**
 * Markdown without its `![[pictures]]`: their file names say nothing to a player,
 * and a v2 build ships others than the DM wrote.
 */
export function withoutPictures(markdown: string): string {
  return markdown.replace(
    /!\[\[[^[\]\n|]+\.(?:png|jpe?g|gif|webp|svg|avif)\s*(?:\|[^[\]\n]*)?]]/gi,
    " ",
  );
}

/**
 * Markdown body -> the plain text search matches and snippets show (original
 * case). The build stores this as `bodyText` in search-index.json; Browse and
 * Timeline derive it from atlas.json bodies, so all pages search the same text.
 */
export function searchBodyText(markdown: string): string {
  return withoutPictures(markdown)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?]]/g, (_m, t, d) => d || t)
    .replace(/\[([^\]]*)]\([^)]*\)/g, "$1")
    .replace(/[*_`>#~]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SEARCH_BODY_MAX_CHARS);
}

/** Plain body text (`bodyText`) -> the `searchText` matching runs on. The one place it is made. */
export function toSearchText(plainBody: string): string {
  return plainBody.toLowerCase();
}

/**
 * Parse a raw search string into quoted exact phrases and unquoted remainder.
 * An unbalanced trailing `"` degrades gracefully: treated as a literal character
 * in `rest` rather than opening a phrase span.
 */
export function parseSearchQuery(raw: string): ParsedQuery {
  const phrases: string[] = [];
  const restParts: string[] = [];
  let i = 0;
  while (i < raw.length) {
    if (raw[i] === '"') {
      const closeIdx = raw.indexOf('"', i + 1);
      if (closeIdx === -1) {
        // Unbalanced: absorb everything remaining into rest as-is
        restParts.push(raw.slice(i));
        break;
      }
      const phrase = raw
        .slice(i + 1, closeIdx)
        .trim()
        .toLowerCase();
      if (phrase) phrases.push(phrase);
      i = closeIdx + 1;
    } else {
      restParts.push(raw[i]);
      i++;
    }
  }
  return { phrases, rest: restParts.join("").trim() };
}

/**
 * Lower case, accents off, curly apostrophes straight. Every character stays one
 * character (`foldable` text only), so an offset in the result is an offset in it.
 */
export function fold(text: string): string {
  // eslint-disable-next-line no-control-regex -- plain ASCII needs no more
  if (/^[\x00-\x7f]*$/.test(text)) return text.toLowerCase();
  // eslint-disable-next-line no-control-regex
  return foldable(text).replace(/[A-Z]|[^\x00-\x7f]/g, foldChar);
}

/** The composed form `fold` keeps offsets against. */
export const foldable = (text: string) => text.normalize("NFC");

function foldChar(c: string): string {
  if (c === "\u2019" || c === "\u2018") return "'";
  const bare = c.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  return bare.length === c.length ? bare : c;
}

interface Folded {
  title: string;
  pinNames: string[];
  aliases: string[];
  tags: string[];
  type: string;
  where: string;
  summary: string;
  body: string;
}

const foldedDocs = new WeakMap<SearchDoc, Folded>();

function foldDoc(e: SearchDoc): Folded {
  let f = foldedDocs.get(e);
  if (!f) {
    f = {
      title: fold(e.title),
      pinNames: (e.pinNames ?? []).map(fold),
      aliases: e.aliases.map(fold),
      tags: e.tags.map(fold),
      type: fold(`${playerTypeLabel(e.type)} ${e.type ?? ""}`),
      where: fold(e.where ?? ""),
      summary: fold(e.summary ?? ""),
      body: fold(e.searchText ?? ""),
    };
    foldedDocs.set(e, f);
  }
  return f;
}

/**
 * Returns true when every phrase appears as an exact contiguous case- and
 * accent-insensitive substring somewhere in the doc's title, its pins' names, aliases, summary,
 * tags, or note text.
 */
export function matchesPhrases(e: SearchDoc, phrases: string[]): boolean {
  if (phrases.length === 0) return true;
  const d = foldDoc(e);
  const haystack = [d.title, ...d.pinNames, ...d.aliases, d.summary, ...d.tags, d.body].join(" ");
  return phrases.every((p) => haystack.includes(fold(p)));
}

/** A parsed query ready to match. Compile once per filter pass, not per entity. */
export interface CompiledQuery {
  /** Lowercased quoted phrases; all must be present. */
  phrases: string[];
  /** Folded unquoted remainder; empty when the query is phrases only. */
  term: string;
  /** The remainder's words, small words left out; all must be present, in any order. */
  words: string[];
  /** No phrase and no term (blank, or only empty quotes): everything matches. */
  isEmpty: boolean;
}

/** Words that say nothing about an entry: "who was that innkeeper" looks for "innkeeper". */
const SMALL_WORDS = new Set(
  "a an and are at by did does for from he her his in is it of on or our she that the their they this to was we were what when where which who whose with you".split(
    " ",
  ),
);

export function compileQuery(raw: string): CompiledQuery {
  const { phrases, rest } = parseSearchQuery(raw.trim());
  const term = fold(rest);
  const all = term
    .split(/\s+/)
    // "innkeeper?" is "innkeeper"; a word that is nothing but marks stays.
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "") || w)
    .filter(Boolean);
  const telling = all.filter((w) => !SMALL_WORDS.has(w));
  const words = [...new Set(telling.length > 0 || phrases.length > 0 ? telling : all)];
  return { phrases, term, words, isEmpty: phrases.length === 0 && !term };
}

/** What snippets and title highlights mark. */
export function highlightTerms(q: CompiledQuery): string[] {
  return [...q.phrases.map(fold), ...q.words];
}

const isWordChar = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);

/** Where `word` begins a word in folded `text`, or -1. */
export function wordStart(text: string, word: string, from = 0): number {
  for (let i = text.indexOf(word, from); i >= 0; i = text.indexOf(word, i + 1)) {
    if (!isWordChar(text[i - 1])) return i;
  }
  return -1;
}

/** `start` when the word begins a word of the text, `inside` when it is only in it, else 0. */
function hit(text: string, word: string, start: number, inside: number): number {
  if (!text.includes(word)) return 0;
  return wordStart(text, word) >= 0 ? start : inside;
}

const best = (texts: string[], word: string, start: number, inside: number) =>
  texts.reduce((m, t) => Math.max(m, hit(t, word, start, inside)), 0);

/** Ranking weight of one folded word in a doc; 0 means it is nowhere in it. */
function scoreWord(d: Folded, w: string): number {
  return (
    // On the map a pin's name is what the entry is called.
    best([d.title, ...d.pinNames], w, 24, 14) +
    best(d.aliases, w, 12, 7) +
    hit(d.type, w, 6, 0) +
    best(d.tags, w, 5, 3) +
    hit(d.summary, w, 4, 2) +
    hit(d.where, w, 3, 1) +
    hit(d.body, w, 2, 1)
  );
}

/** Ranking weight of the words, all of them; 0 when one is missing. */
function scoreDoc(e: SearchDoc, words: string[], term: string): number {
  const d = foldDoc(e);
  let s = 0;
  for (const w of words) {
    const one = scoreWord(d, w);
    if (one === 0) return 0;
    s += one;
  }
  const names = [d.title, ...d.pinNames];
  if (term && names.includes(term)) s += 60;
  else if (term && names.some((n) => n.startsWith(term))) s += 20;
  return s;
}

/**
 * The match rule every page shares: every quoted phrase is present, and every
 * unquoted word is somewhere in the title, a pin's name, an alias, a tag, the kind of entry,
 * its place, the summary or the note text. An empty query matches everything.
 */
export function searchMatches(e: SearchDoc, q: CompiledQuery): boolean {
  if (q.isEmpty) return true;
  if (q.phrases.length > 0 && !matchesPhrases(e, q.phrases)) return false;
  return q.words.length === 0 || scoreDoc(e, q.words, q.term) > 0;
}

/**
 * Matching docs, best first (stable for ties). Used by the palette. Same rule
 * as `searchMatches`, scoring each doc once: ranked by the words, or by the
 * first phrase when the query is phrases only.
 */
export function searchEntries<T extends SearchDoc>(pool: T[], q: CompiledQuery): T[] {
  if (q.isEmpty) return pool;
  const rankBy = q.words.length > 0 ? q.words : [fold(q.phrases[0] ?? "")];
  const term = q.words.length > 0 ? q.term : rankBy[0];
  const scored: { e: T; s: number }[] = [];
  for (const e of pool) {
    if (q.phrases.length > 0 && !matchesPhrases(e, q.phrases)) continue;
    const s = scoreDoc(e, rankBy, term);
    if (q.words.length > 0 && s === 0) continue;
    scored.push({ e, s });
  }
  return scored.sort((a, b) => b.s - a.s).map(({ e }) => e);
}

/** How many letters may be wrong in a typed name of this length. */
const slips = (length: number) => (length >= 8 ? 2 : length >= 4 ? 1 : 0);

/**
 * Letters to change, add, drop or swap to turn `typed` into the start of `name`
 * (so a name still being typed counts), or `max + 1` when it takes more.
 */
function slipsTo(typed: string, name: string, max: number): number {
  if (typed.length - name.length > max) return max + 1;
  const n = Math.min(name.length, typed.length + max);
  let before: number[] = [];
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= typed.length; i++) {
    const row = [i];
    for (let j = 1; j <= n; j++) {
      const same = typed[i - 1] === name[j - 1];
      let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && typed[i - 1] === name[j - 2] && typed[i - 2] === name[j - 1]) {
        v = Math.min(v, before[j - 2] + 1);
      }
      row.push(v);
    }
    if (Math.min(...row) > max) return max + 1;
    before = prev;
    prev = row;
  }
  return Math.min(...prev);
}

/** The word of `text` that `w` was formed from ("inn" for "innkeeper", "keeps" for "keeping"), or null. */
function kin(text: string, w: string): string | null {
  for (let len = w.length - 1; len >= 3; len--) {
    const stem = w.slice(0, len);
    if (SMALL_WORDS.has(stem)) continue;
    for (let i = wordStart(text, stem); i >= 0; i = wordStart(text, stem, i + 1)) {
      let end = i + len;
      while (isWordChar(text[end])) end++;
      const rest = end - i - len;
      if (rest === 0 || (len >= 4 && len >= w.length * 0.6 && rest <= 3)) return text.slice(i, end);
    }
  }
  return null;
}

export interface CloseMatch<T> {
  e: T;
  /** The folded words found, to mark in the row. */
  marks: string[];
}

/** The best reading of one typed word in a doc that may not hold it as typed. */
function nearWord(d: Folded, names: string[], w: string): { s: number; mark: string } | null {
  const exact = scoreWord(d, w);
  if (exact > 0) return { s: exact, mark: w };
  const max = slips(w.length);
  let near = max + 1;
  let mark = "";
  // The first letter is nearly always right, and asking for it keeps chance likenesses out.
  for (const n of max > 0 ? names : []) {
    if (n[0] !== w[0]) continue;
    const by = slipsTo(w, n, Math.min(max, near - 1));
    if (by < near) [near, mark] = [by, n];
  }
  if (near <= max) return { s: 12 - 3 * near, mark };
  for (const [text, s] of [
    [d.title, 8],
    [d.summary, 4],
    [d.body, 3],
  ] as const) {
    const found = kin(text, w);
    if (found) return { s, mark: found };
  }
  return null;
}

/**
 * Docs that come close to what was typed, best first: a name with a slip in it,
 * a word of the same root, or most of the words. For when `searchEntries` finds
 * little; `all` asks for every word to be found in some such way.
 */
export function closeEntries<T extends SearchDoc>(
  pool: T[],
  q: CompiledQuery,
  { all = false, limit = 8 }: { all?: boolean; limit?: number } = {},
): CloseMatch<T>[] {
  const words = q.words.filter((w) => w.length >= 3);
  if (words.length === 0) return [];
  const need = all ? words.length : Math.ceil(words.length / 2);
  const found: (CloseMatch<T> & { n: number; s: number })[] = [];
  for (const e of pool) {
    if (q.phrases.length > 0 && !matchesPhrases(e, q.phrases)) continue;
    const d = foldDoc(e);
    const names = [d.title, ...d.pinNames, ...d.aliases].flatMap((name) => {
      const parts = name.split(/[^\p{L}\p{N}']+/u).filter(Boolean);
      return parts.length > 1 ? [...parts, parts.join("")] : parts;
    });
    const got = words.map((w) => nearWord(d, names, w)).filter((g) => g !== null);
    if (got.length < need) continue;
    found.push({
      e,
      marks: got.map((g) => g.mark),
      n: got.length,
      s: got.reduce((sum, g) => sum + g.s, 0),
    });
  }
  return found
    .sort((a, b) => b.n - a.n || b.s - a.s)
    .slice(0, limit)
    .map(({ e, marks }) => ({ e, marks }));
}

const entityDocs = new WeakMap<Entity, SearchDoc>();

/**
 * An atlas.json entity as search sees it: same fields and note text as its index
 * entry. `where` (from `whereIs`) lets a page find entries by their place, `pinNames` (from
 * `pinNamesOf`) by what the map calls them.
 */
export function entitySearchDoc(
  entity: Entity,
  { where, pinNames }: Pick<SearchDoc, "where" | "pinNames"> = {},
): SearchDoc {
  let doc = entityDocs.get(entity);
  if (!doc || doc.where !== where || doc.pinNames !== pinNames) {
    doc = {
      title: entity.title,
      aliases: entity.aliases,
      tags: entity.tags,
      type: entity.type,
      summary: entity.summary,
      where,
      pinNames,
      searchText: toSearchText(searchBodyText(entity.body ?? "")),
    };
    entityDocs.set(entity, doc);
  }
  return doc;
}

/** Convenience for a single entity; pages compile once and call `searchMatches`. */
export function entityMatchesQuery(entity: Entity, query: string): boolean {
  return searchMatches(entitySearchDoc(entity), compileQuery(query));
}
