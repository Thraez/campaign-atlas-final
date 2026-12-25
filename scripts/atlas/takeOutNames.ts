/**
 * Takes the names of DM-only vault notes out of a note's text (R-81). Sync does
 * it to what it writes, so the atlas's copy is safe on a computer that doesn't
 * have the list of those names (`vaultNames.ts`), GitHub above all.
 *
 * Only in a note for players, and only where they would read it: a link in a
 * DM block, a secret or a DM-only tie stays. The whole link goes, its own words
 * and an embed's `!` too, and "…" stands for it, as in what the build ships.
 */
import { stripDmBlocks, stripDmFromShippingString } from "../../src/atlas/content/dmMarkup";
import { parseFrontmatter, stringifyFrontmatter } from "../../src/atlas/content/frontmatter";
import { findWikilinks } from "../../src/atlas/content/parseWikilinks";
import type { ProjectionContext } from "../../src/atlas/content/projectEntityForPlayer";
import { readNote } from "../../src/atlas/content/readNote";
import type { ResolvedLink } from "../../src/atlas/content/schema";
import { isPlayerVisible, isValidVisibility } from "../../src/atlas/content/visibility";
import { isVaultOnly } from "./noteLinks";

export interface Taken {
  text: string;
  /** What the links taken out named, as written, one each. */
  targets: string[];
}
export type TakeOut = (text: string) => Taken;

/** The `atlas:` settings players never get, and Sync's own notes. */
const DM_SETTINGS = new Set(["source", "vault", "vaultName"]);
/** What the build also reads at the top level. */
const FLAT_SETTINGS = ["type", "summary", "race", "tags", "aliases"];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Links to a note only the vault has, and only for the DM. */
export const takeOutNames =
  (links: ProjectionContext): TakeOut =>
  (text) =>
    takeOutLinks(text, links, (l) => isVaultOnly(l.resolvedId));

/** The links players would read that `pick` picks, replaced with "…". */
export function takeOutLinks(
  text: string,
  links: ProjectionContext,
  pick: (link: ResolvedLink) => boolean,
): Taken {
  let note: ReturnType<typeof parseFrontmatter>;
  try {
    note = parseFrontmatter(text);
  } catch {
    return { text, targets: [] }; // Such a note is never written.
  }
  const targets: string[] = [];
  const ctx = { ...links, isSecret: (id: string) => links.secretIds.has(id) };

  /** `strip` takes out what only the DM reads: a link whose mark goes with it stays. */
  const clean = (s: string, strip: (s: string) => string): string => {
    const found = findWikilinks(s, ctx).filter((f) => pick(f.link));
    if (found.length === 0) return s;
    const parts: string[] = [];
    const cut: { was: string; target: string }[] = [];
    let from = 0;
    for (const { link, span } of found) {
      const start = s[span.start - 1] === "!" ? span.start - 1 : span.start;
      parts.push(s.slice(from, start));
      cut.push({ was: s.slice(start, span.end), target: link.target });
      from = span.end;
    }
    parts.push(s.slice(from));
    const mark = (i: number) => `\uE000${i}\uE001`;
    const read = strip(parts.map((p, i) => (i < cut.length ? p + mark(i) : p)).join(""));
    return parts
      .map((p, i) => {
        if (i >= cut.length) return p;
        if (!read.includes(mark(i))) return p + cut[i].was;
        targets.push(cut[i].target);
        return `${p}…`;
      })
      .join("");
  };
  const cleanValue = (v: unknown): unknown => {
    if (typeof v === "string") return clean(v, (s) => stripDmFromShippingString(s) ?? "");
    if (Array.isArray(v)) return v.map(cleanValue);
    if (!isRecord(v) || Object.getPrototypeOf(v) !== Object.prototype) return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleanValue(x)]));
  };
  /** Of a secret, players read the teaser; of a tie, what its own visibility says; of the profile, not the DM's half. */
  const cleanSetting = (key: string, v: unknown): unknown => {
    if (DM_SETTINGS.has(key)) return v;
    if (key === "secrets") {
      return Array.isArray(v)
        ? v.map((s: unknown) =>
            isRecord(s) && "teaser" in s ? { ...s, teaser: cleanValue(s.teaser) } : s,
          )
        : v;
    }
    if (key === "relationships" && Array.isArray(v)) {
      const shown = (t: unknown) =>
        isRecord(t) && isValidVisibility(t.visibility) && isPlayerVisible(t.visibility);
      return v.map((t: unknown) => (shown(t) ? cleanValue(t) : t));
    }
    if (key === "profile" && isRecord(v)) {
      const { dm, ...rest } = v;
      return { ...(cleanValue(rest) as object), ...(dm === undefined ? {} : { dm }) };
    }
    return cleanValue(v);
  };

  const content = clean(note.content, (s) => stripDmBlocks(s).text);
  const data = { ...note.data };
  for (const key of FLAT_SETTINGS) if (key in data) data[key] = cleanValue(data[key]);
  if (isRecord(data.atlas)) {
    data.atlas = Object.fromEntries(
      Object.entries(data.atlas).map(([k, v]) => [k, cleanSetting(k, v)]),
    );
  }
  return targets.length === 0
    ? { text, targets }
    : { text: stringifyFrontmatter(content, data), targets };
}

/** For a text about to be written: a note the DM keeps to themselves keeps its links. */
export const takeOutForPlayers =
  (takeOut: TakeOut) =>
  (text: string): string =>
    readNote(text, "").isSecret ? text : takeOut(text).text;
