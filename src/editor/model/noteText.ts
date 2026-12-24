/**
 * Changing a note's text without touching the rest of it (R-63): one property
 * at a time in the lines at the top, or the body, everything else byte for
 * byte as it was. The DM's vault tools and git see only what changed.
 */
import yaml from "js-yaml";
import { parseFrontmatter, stringifyFrontmatter } from "@/atlas/content/frontmatter";
import type { EntityVisibility } from "@/atlas/content/schema";

export interface NotePatch {
  title?: string;
  id?: string;
  type?: string;
  visibility?: EntityVisibility;
  /** "" takes it away; so does an empty list. */
  summary?: string;
  /** When it happened, for the timeline. "" takes it away. */
  date?: string;
  aliases?: string[];
  tags?: string[];
  images?: string[];
  /** `atlas.secrets`, whole (`secrets.ts`). */
  secrets?: unknown[];
}

type Data = Record<string, unknown>;

const isRecord = (v: unknown): v is Data =>
  typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Date);
const isEmpty = (v: unknown) => v === "" || (Array.isArray(v) && v.length === 0);

const dump = (v: Data, flowLevel = -1, forceQuotes = false) =>
  yaml.dump(v, { lineWidth: -1, noRefs: true, quotingType: '"', flowLevel, forceQuotes });
const same = (a: Data, b: Data) =>
  yaml.dump(a, { sortKeys: true, noRefs: true }) === yaml.dump(b, { sortKeys: true, noRefs: true });

/** The text of a new note. It starts hidden from players. */
export function newNoteText(n: { id: string; title: string; type: string }): string {
  return stringifyFrontmatter("\n", {
    title: n.title,
    atlas: { id: n.id, type: n.type, visibility: "dm" },
  });
}

// ── Properties ─────────────────────────────────────────────────────────────

/** One property to set, or to take away when `value` is undefined. */
interface Change {
  inAtlas: boolean;
  key: string;
  value: unknown;
}

/** Each property where the note already has it; a new one goes in `atlas:`. */
function changesOf(data: Data, patch: NotePatch): Change[] {
  const atlas = isRecord(data.atlas) ? data.atlas : {};
  const out: Change[] = [];
  for (const [key, value] of Object.entries(patch) as [keyof NotePatch, unknown][]) {
    if (value === undefined) continue;
    if (key === "title") {
      out.push({ inAtlas: false, key, value });
      continue;
    }
    // `readNote` also reads these at the top level, where vault notes have them.
    const shared = key === "type" || key === "summary" || key === "aliases" || key === "tags";
    const inAtlas = !shared || !Object.hasOwn(data, key) || Object.hasOwn(atlas, key);
    if (isEmpty(value)) {
      out.push({ inAtlas: true, key, value: undefined });
      if (shared) out.push({ inAtlas: false, key, value: undefined });
    } else out.push({ inAtlas, key, value });
    // The old way of saying who sees it would overrule or contradict the new one.
    if (key === "visibility") out.push({ inAtlas: true, key: "publish", value: undefined });
  }
  return out;
}

function applied(data: Data, c: Change): Data {
  const now = c.inAtlas ? data.atlas : data;
  if (c.value === undefined && !(isRecord(now) && Object.hasOwn(now, c.key))) return data;
  const set = (o: Data): Data => {
    const next = { ...o };
    if (c.value === undefined) delete next[c.key];
    else next[c.key] = c.value;
    return next;
  };
  if (c.inAtlas) return { ...data, atlas: set(isRecord(data.atlas) ? data.atlas : {}) };
  return c.key === "title" && !Object.hasOwn(data, "title")
    ? { title: c.value, ...data }
    : set(data);
}

const indentOf = (line: string) => line.length - line.trimStart().length;
const isFiller = (line: string) => /^\s*(#|$)/.test(line);
const isKey = (line: string, key: string, indent: number) =>
  indentOf(line) === indent && new RegExp(`^(["']?)${key}\\1\\s*:(\\s|$)`).test(line.slice(indent));

/** The first line of a text whose blank lines at the end count: `reveal: |+`. */
const KEEPS_BLANKS = /[:-]\s+[|>]\d?\+\d?\s*(#.*)?$/;

/**
 * Where the block that starts at `start` ends: the lines under it, less trailing
 * comments, and less trailing blanks unless they are part of a text.
 */
function blockEnd(lines: string[], start: number, indent: number, limit: number): number {
  let end = start + 1;
  for (let i = start + 1; i < limit; i++) {
    const d = indentOf(lines[i]);
    // A `# heading` in a text of several lines is part of it, not a comment.
    if (isFiller(lines[i]) && !(d > indent + 2 && lines[i].trim())) continue;
    if (d < indent || (d === indent && !/^\s*-\s/.test(lines[i]))) break;
    end = i + 1;
  }
  if (lines.slice(start, end).some((l) => KEEPS_BLANKS.test(l))) {
    while (end < limit && !lines[end].trim()) end++;
  }
  return end;
}

/**
 * The lines of the properties with one changed in place, or null when they
 * aren't plain enough. Every line keeps its own line break; new ones get `eol`.
 */
function editLines(lines: string[], c: Change, eol: string): string[] | null {
  const dumpLines = (v: Data) => {
    const level = c.key === "secrets" ? -1 : Object.hasOwn(v, "atlas") ? 2 : 1;
    const linesOf = (quoted: boolean) => dump(v, level, quoted).replace(/\n$/, "").split("\n");
    let out = linesOf(false);
    // A text that ends in blank lines goes in quotes: as a block, a blank line the DM left
    // under the property would count as one more of its own.
    if (out.some((l) => KEEPS_BLANKS.test(l)) || !out.at(-1)!.trim()) out = linesOf(true);
    return out.map((l) => l + eol);
  };
  let from = 0;
  let to = lines.length;
  let indent = 0;
  if (c.inAtlas) {
    const at = lines.findIndex((l) => isKey(l, "atlas", 0));
    if (at < 0) {
      return c.value === undefined ? lines : [...lines, ...dumpLines({ atlas: one(c) })];
    }
    if (!/:\s*(#.*)?$/.test(lines[at].trimEnd())) return null;
    from = at + 1;
    to = blockEnd(lines, at, 0, lines.length);
    const first = lines.slice(from, to).find((l) => !isFiller(l));
    indent = first === undefined ? 2 : indentOf(first);
    if (indent === 0) return null;
  }
  const at = lines.findIndex((l, i) => i >= from && i < to && isKey(l, c.key, indent));
  const now = c.value === undefined ? [] : dumpLines(one(c)).map((l) => " ".repeat(indent) + l);
  if (at >= 0) {
    return [...lines.slice(0, at), ...now, ...lines.slice(blockEnd(lines, at, indent, to))];
  }
  const where = c.key === "title" ? 0 : to;
  return [...lines.slice(0, where), ...now, ...lines.slice(where)];
}

const one = (c: Change): Data => ({ [c.key]: c.value });

/** A note's text with some of its properties changed. */
export function patchNote(raw: string, patch: NotePatch): string {
  const { data, content } = parseFrontmatter(raw);
  const bom = raw.startsWith("\uFEFF") ? "\uFEFF" : "";
  const head = raw.slice(bom.length, raw.length - content.length);
  const eol = head.includes("\r\n") || (!head && content.includes("\r\n")) ? "\r\n" : "\n";
  // The opening `---`, the properties and the closing one, each with its line break.
  const all = head.match(/[^\n]*\n|[^\n]+$/g) ?? [`---${eol}`, `---${eol}`];
  let lines: string[] | null = all.slice(1, -1);
  let want = data;
  for (const c of changesOf(data, patch)) {
    want = applied(want, c);
    lines = lines && editLines(lines, c, eol);
  }
  const build = (ls: string[]) => bom + all[0] + ls.join("") + all.at(-1)! + content;
  if (lines) {
    const text = build(lines);
    try {
      const got = parseFrontmatter(text);
      if (got.content === content && same(got.data, want)) return text;
    } catch {
      // Not plain enough to edit in place.
    }
  }
  return build([dump(want).replace(/\n/g, eol)]);
}

// ── The body ───────────────────────────────────────────────────────────────

/** The body in three: the blank line before the text, the text, and the last line break. */
function splitBody(raw: string) {
  const { content } = parseFrontmatter(raw);
  const lead = /^(?:[ \t]*(?:\r\n|\r|\n))?/.exec(content)![0];
  const rest = content.slice(lead.length);
  const tail = /(?:\r\n|\r|\n)?$/.exec(rest)![0];
  return {
    head: raw.slice(0, raw.length - content.length),
    lead,
    text: rest.slice(0, rest.length - tail.length),
    tail,
  };
}

const toLf = (s: string) => s.replace(/\r\n?/g, "\n");

/** The text of a note as a text box shows it. */
export const noteBody = (raw: string): string => toLf(splitBody(raw).text);

/** The note with its text replaced. Lines the DM didn't change keep their own line breaks. */
export function withNoteBody(raw: string, body: string): string {
  const { head, lead, text, tail } = splitBody(raw);
  const next = toLf(body);
  if (next === toLf(text)) return raw;
  const lines = text.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? [];
  const eol = /\r\n/.test(raw) ? "\r\n" : "\n";
  const nextLines = next.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let a = 0;
  while (a < lines.length && a < nextLines.length && toLf(lines[a]) === nextLines[a]) a++;
  let b = 0;
  while (
    b < lines.length - a &&
    b < nextLines.length - a &&
    toLf(lines[lines.length - 1 - b]) === nextLines[nextLines.length - 1 - b]
  )
    b++;
  const middle = nextLines.slice(a, nextLines.length - b).map((l) => l.replace(/\n$/, eol));
  const out = [...lines.slice(0, a), ...middle, ...lines.slice(lines.length - b)].join("");
  // Without a blank line first, one the DM starts with would be taken for it,
  // and a line across the page (---) at the very top for the note's properties.
  const taken = /^[ \t]*\n|^[ \t]+$/.test(next) || (!head && next.startsWith("---"));
  const first = lead || (taken ? eol : "");
  // Properties that end the file, with no line break after their last ---.
  const gap = head && !/[\r\n]$/.test(head) ? eol : "";
  return head + gap + first + out + (tail || eol);
}
