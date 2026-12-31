/**
 * A source file's new text that keeps the old text's comments, and leaves every
 * part that didn't change as it was, letter for letter.
 *
 * js-yaml drops comments, so the old text is cut into entries (a key or a list
 * item with the comment lines above it) with the places the `yaml` package
 * finds. Entries follow their id, deleted ones take their comment along, and
 * only what changed is written anew, the way `sourceText` writes it.
 *
 * The comments never decide what is saved: the result is read back with
 * js-yaml, as the build does, and must hold exactly what `sourceText` would
 * have written. A part that can't be followed is written anew by itself; if the
 * whole still isn't right, that plain text is used.
 *
 * Editor only: `yaml` must not reach the player's site.
 */
import yaml from "js-yaml";
import { Composer, isMap, isPair, isScalar, isSeq, Parser, type Node } from "yaml";
import { parseSourceText, readSourcePath, sourceText } from "@/atlas/content/v2SourceSet";

type Obj = Record<string, unknown>;
/** A mark such as a dash or a colon, with its place. */
type Mark = { type: string; offset: number };
type MarkedItems = { items: { start: Mark[]; sep?: Mark[] }[] };

/** How deep a new part goes on one line: as `sourceText` does it. Only looks hang on it. */
const FLOW_LEVEL = { atlas: 2, world: 5, campaign: 4 };

/** A key or list item in the old text. */
interface Entry {
  /** The key; null for a list item. */
  key: string | null;
  value: Node | null;
  /** From its key or dash. */
  start: number;
  /** Just past its colon or dash. */
  headEnd: number;
  /** Its first line, the last one with something of its value, and the one after all that is its own. */
  first: number;
  last: number;
  end: number;
  /** The first of the comment and blank lines above it. */
  leadFrom: number;
}
interface Collection {
  entries: Entry[];
  column: number;
  /** Comment lines after the last entry: from here to the end of the collection. */
  tailFrom: number;
  end: number;
}
/** `lead`: whole lines above it. `body` starts at its own column. */
interface Piece {
  lead: string;
  body: string;
}

class CantKeep extends Error {}

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Equal as data. `ordered`: with the keys in the same order. */
function same(a: unknown, b: unknown, ordered = false): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((x, i) => same(x, b[i], ordered));
  }
  if (!isObj(a) || !isObj(b) || a instanceof Date || b instanceof Date) return false;
  const [ka, kb] = [Object.keys(a), Object.keys(b)];
  return (
    ka.length === kb.length &&
    ka.every(
      (k, i) => Object.hasOwn(b, k) && (!ordered || kb[i] === k) && same(a[k], b[k], ordered),
    )
  );
}

/** What a list item is called, so it is found again in another place. */
function nameOf(v: unknown): string | null {
  if (!isObj(v)) return Array.isArray(v) ? null : JSON.stringify(v);
  const key = ["id", "map", "note", "name"].find((k) => typeof v[k] === "string");
  return key ? `${key} ${v[key] as string}` : null;
}

/** The same thing under another name: most of it is as it was. */
function alike(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return true;
  if (!isObj(a) || !isObj(b)) return false;
  if (["id", "map"].some((k) => typeof a[k] === "string")) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => same(a[k], b[k])).length * 2 > keys.size;
}

/** For each new item the old one it was, or -1. */
export function matchItems(old: readonly unknown[], next: readonly unknown[]): number[] {
  const from = next.map(() => -1);
  const free = new Set(old.keys());
  const take = (fits: (a: unknown, b: unknown) => boolean) =>
    next.forEach((b, j) => {
      if (from[j] >= 0) return;
      for (const i of free) {
        if (!fits(old[i], b)) continue;
        from[j] = i;
        free.delete(i);
        return;
      }
    });
  const oldNames = old.map(nameOf);
  const nextNames = next.map(nameOf);
  // Where it was, before another one that is the same: a pin moved onto its note's other pin.
  next.forEach((b, i) => {
    if (i >= old.length || !same(old[i], b)) return;
    from[i] = i;
    free.delete(i);
  });
  take((a, b) => same(a, b));
  // Renamed, before a new one with its old id can take its place.
  next.forEach((b, j) => {
    if (from[j] >= 0 || !isObj(b) || !Array.isArray(b.formerIds)) return;
    if (oldNames.includes(nextNames[j])) return;
    const was = b.formerIds.map((id) => [...free].find((i) => oldNames[i] === `id ${id}`));
    const i = was.filter((x) => x !== undefined).at(-1);
    if (i === undefined) return;
    from[j] = i;
    free.delete(i);
  });
  // By name, the first with the first: one note can have two pins.
  nextNames.forEach((name, j) => {
    if (from[j] >= 0 || name === null) return;
    const i = [...free].find((x) => oldNames[x] === name);
    if (i === undefined) return;
    from[j] = i;
    free.delete(i);
  });
  // What is left between the same two neighbours, as many as there were.
  for (let j = 0; j < next.length; j++) {
    if (from[j] >= 0) continue;
    let end = j;
    while (end < next.length && from[end] < 0) end++;
    const at = j === 0 ? 0 : from[j - 1] + 1;
    const size = end - j;
    const run = old.slice(at, at + size).map((_, i) => at + i);
    const closed = at + size === old.length || !free.has(at + size);
    if (run.length === size && closed && run.every((i) => free.has(i))) {
      run.forEach((i, n) => {
        if (!alike(old[i], next[j + n])) return;
        from[j + n] = i;
        free.delete(i);
      });
    }
    j = end;
  }
  return from;
}

/** Each item of the lists that aren't the same any more, with the one it was. `twins`: two of that list have one name. */
function eachItem(
  old: unknown,
  next: unknown,
  see: (was: object | undefined, now: object, twins: boolean) => void,
): void {
  if (old === next) return;
  if (isObj(old) && isObj(next)) {
    for (const k of Object.keys(next)) if (Object.hasOwn(old, k)) eachItem(old[k], next[k], see);
  }
  if (!Array.isArray(old) || !Array.isArray(next) || !next.some(isObj)) return;
  const twins = [old, next].some((list) => new Set(list.map(nameOf)).size < list.length);
  matchItems(old, next).forEach((i, j) => {
    if (!isObj(next[j])) return;
    see(isObj(old[i]) ? old[i] : undefined, next[j], twins);
    if (i >= 0) eachItem(old[i], next[j], see);
  });
}

/**
 * `values` are one file's states, each made from the one before; the first has its text. Which of the
 * others must be written, in turn, so that each comment stays with its item? Mostly only the last: ids
 * say what is what. Two pins of one note have one name, and only the steps between say which is which.
 */
export function statesToWrite<T>(values: readonly T[]): T[] {
  /** What an item was when it was first seen. */
  const first = new Map<object, object>();
  const firstOf = (item: object) => first.get(item) ?? item;
  /** Items that stood beside another of their name, now or before. */
  const twin = new Set<object>();
  const out: T[] = [];
  let from = values[0];
  for (let n = 1; n < values.length; n++) {
    const [was, now] = [values[n - 1], values[n]];
    eachItem(was, now, (a, b, twins) => {
      if (a && a !== b) first.set(b, firstOf(a));
      if (twins || (a && twin.has(a))) twin.add(b);
    });
    let mixed = false;
    if (from !== was) {
      eachItem(from, now, (a, b) => {
        if (a && twin.has(b) && firstOf(a) !== firstOf(b)) mixed = true;
      });
    }
    if (!mixed) continue;
    out.push(was);
    from = was;
  }
  return values.length > 1 ? [...out, values[values.length - 1]] : out;
}

/** The places of every comment (a `#` in a text is none), and of every anchor and alias. */
function placesIn(token: unknown, comments: Map<number, string>, links: number[]): void {
  if (Array.isArray(token)) for (const t of token) placesIn(t, comments, links);
  else if (isObj(token)) {
    if (token.type === "comment") comments.set(token.offset as number, token.source as string);
    if (token.type === "anchor" || token.type === "alias") links.push(token.offset as number);
    for (const v of Object.values(token)) {
      if (typeof v === "object") placesIn(v, comments, links);
    }
  }
}

class Rewriter {
  private readonly lineAt: number[] = [0];
  private readonly comments = new Map<number, string>();
  private readonly commentLines = new Set<number>();
  private readonly links: number[] = [];
  private readonly root: Node;

  /**
   * `text` ends in a line break and has no others than \n. `ordered`: put keys in the new order too.
   * `spellOut`: write every anchor and alias as the data it stands for.
   */
  constructor(
    private readonly text: string,
    private readonly flowLevel: number,
    private readonly ordered: boolean,
    private readonly spellOut: boolean,
  ) {
    for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) this.lineAt.push(i + 1);
    const tokens = [...new Parser().parse(text)];
    placesIn(tokens, this.comments, this.links);
    for (const at of this.comments.keys()) {
      const line = this.lineOf(at);
      if (text.slice(this.lineAt[line], at).trim() === "") this.commentLines.add(line);
    }
    const docs = [...new Composer({ keepSourceTokens: true }).compose(tokens)];
    const root = docs[0]?.contents;
    if (docs.length !== 1 || docs[0].errors.length > 0 || !root) throw new CantKeep();
    this.root = root as Node;
  }

  rewrite(old: unknown, next: unknown): string {
    if (!isMap(this.root) || this.root.flow || !isObj(old) || !isObj(next)) throw new CantKeep();
    const all = this.read(this.root, 0, this.lineAt.length - 1);
    const top = all.entries[0].first;
    // The head of the file stays there, whatever the first key is.
    all.entries[0].leadFrom = top;
    return this.lines(0, top) + this.write(all, old, next, 0, false).text;
  }

  private lineOf(offset: number): number {
    let [lo, hi] = [0, this.lineAt.length - 1];
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.lineAt[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  private lines(from: number, to: number): string {
    return this.text.slice(this.lineAt[from], this.lineAt[to]);
  }

  private isBlank(line: number): boolean {
    return this.lines(line, line + 1).trim() === "";
  }

  private indentOf(line: number): number {
    return this.lines(line, line + 1).search(/\S/);
  }

  /** Cut a block collection into entries. `leadFrom` to `end`: the lines that can be its own. */
  private read(node: Node, leadFrom: number, end: number): Collection {
    if (!isMap(node) && !isSeq(node)) throw new CantKeep();
    const token = node.srcToken as MarkedItems | undefined;
    if (!token || node.items.length === 0 || node.anchor || node.tag) throw new CantKeep();
    const mark = (marks: Mark[] | undefined, type: string) => {
      const m = marks?.find((t) => t.type === type);
      if (!m) throw new CantKeep();
      return m.offset;
    };
    // A collection can have an entry more in its token: comments at its end.
    const entries = (node.items as unknown[]).map((item, i): Entry => {
      const marks = token.items[i];
      const base = { first: 0, last: 0, end: 0, leadFrom: 0 };
      if (isPair(item)) {
        const key = item.key;
        if (!isScalar(key) || !key.range || key.anchor || key.tag) throw new CantKeep();
        if (marks.start.some((t) => t.type === "explicit-key-ind")) throw new CantKeep();
        const start = key.range[0];
        const headEnd = mark(marks.sep, "map-value-ind") + 1;
        return {
          ...base,
          key: String(key.value),
          value: item.value as Node | null,
          start,
          headEnd,
        };
      }
      const start = mark(marks.start, "seq-item-ind");
      return { ...base, key: null, value: item as Node | null, start, headEnd: start + 1 };
    });
    const column = entries[0].start - this.lineAt[this.lineOf(entries[0].start)];
    for (const [i, e] of entries.entries()) {
      e.first = this.lineOf(e.start);
      e.last = this.lineOf(this.contentEnd(e) - 1);
      if (i > 0 && e.first <= entries[i - 1].last) throw new CantKeep();
    }
    let from = leadFrom;
    for (const [i, e] of entries.entries()) {
      e.leadFrom = Math.min(from, e.first);
      const until = entries[i + 1]?.first ?? end;
      // Comments further in than this entry are about something inside it.
      e.end = e.last + 1;
      for (let l = e.end; l < until; l++) {
        if (this.commentLines.has(l) && this.indentOf(l) > column) e.end = l + 1;
        else if (!this.isBlank(l)) break;
      }
      for (let l = e.end; l < until; l++) {
        if (i + 1 < entries.length && !this.commentLines.has(l) && !this.isBlank(l)) {
          throw new CantKeep();
        }
      }
      from = e.end;
    }
    return { entries, column, tailFrom: from, end };
  }

  private contentEnd(e: Entry): number {
    const v = e.value;
    if (!v?.range) return e.headEnd;
    if ((isMap(v) || isSeq(v)) && !v.flow && v.items.length > 0) {
      const last = v.items.at(-1) as unknown;
      const token = v.srcToken as MarkedItems;
      const marks = token.items[v.items.length - 1];
      const head = [...marks.start, ...(marks.sep ?? [])]
        .filter((t) => t.type === "map-value-ind" || t.type === "seq-item-ind")
        .at(-1);
      const value = (isPair(last) ? last.value : last) as Node | null;
      return this.contentEnd({ ...e, value, headEnd: (head?.offset ?? e.headEnd) + 1 });
    }
    // Nothing after the colon: its place can be past the comments that follow.
    return v.range[1] > v.range[0] ? v.range[1] : e.headEnd;
  }

  /** `inline`: its first entry stands behind a dash, so nothing can be put above it there. */
  private write(
    c: Collection,
    old: unknown,
    next: unknown,
    level: number,
    inline: boolean,
  ): { text: string; hoist: string } {
    const { entries } = c;
    const from = Array.isArray(next)
      ? matchItems(old as unknown[], next)
      : this.matchKeys(entries, old as Obj, next as Obj);
    const keys = Array.isArray(next) ? from.map(() => null) : this.keyOrder(entries, next as Obj);
    const kept = new Set(from);
    const leads = new Map<number, string>();
    let loose = "";
    entries.forEach((e, i) => {
      const lead = this.lines(e.leadFrom, e.first);
      if (kept.has(i)) {
        leads.set(i, loose + lead);
        loose = "";
      } else {
        // The comment right above a deleted entry goes with it. One before an empty line isn't its own.
        const apart = lead.replace(/(?:[^\n]*\S[^\n]*\n)+$/, "");
        if (apart.trim()) loose += apart;
      }
    });
    const pieces = from.map((i, n): Piece => {
      const key = keys[n];
      const value = key === null ? (next as unknown[])[n] : (next as Obj)[key];
      if (i < 0) return { lead: "", body: this.fresh(key, value, c.column, level) };
      const was = key === null ? (old as unknown[])[i] : (old as Obj)[key];
      const p = this.entry(entries[i], was, value, c.column, level);
      return { lead: leads.get(i)! + p.lead, body: p.body };
    });
    const pad = " ".repeat(c.column);
    const hoist = inline ? pieces[0].lead : "";
    const text = pieces
      .map((p, n) => (n === 0 && inline ? p.body : p.lead + pad + p.body))
      .join("");
    return { text: text + loose + this.lines(c.tailFrom, c.end), hoist };
  }

  /** The keys in the order they are written: the file's own, a new one behind the key it follows. */
  private keyOrder(entries: readonly Entry[], next: Obj): string[] {
    const wanted = Object.keys(next);
    if (this.ordered) return wanted;
    const out = entries.flatMap((e) => (Object.hasOwn(next, e.key!) ? [e.key!] : []));
    wanted.forEach((k, i) => {
      if (!out.includes(k)) out.splice(i === 0 ? 0 : out.indexOf(wanted[i - 1]) + 1, 0, k);
    });
    return out;
  }

  private matchKeys(entries: readonly Entry[], old: Obj, next: Obj): number[] {
    const at = new Map(entries.map((e, i) => [e.key!, i]));
    // Not the same keys as js-yaml reads, such as a merge (`<<`).
    if (at.size !== Object.keys(old).length || [...at.keys()].some((k) => !Object.hasOwn(old, k))) {
      throw new CantKeep();
    }
    return this.keyOrder(entries, next).map((k) => at.get(k) ?? -1);
  }

  /** An entry of the old text with its value now. */
  private entry(e: Entry, old: unknown, next: unknown, column: number, level: number): Piece {
    const linked = this.links.some((at) => at >= e.start && at < this.lineAt[e.end]);
    if (same(old, next, this.ordered) && !(linked && this.spellOut)) {
      return { lead: "", body: this.text.slice(e.start, this.lineAt[e.end]) };
    }
    const { value: v } = e;
    const pad = " ".repeat(column);
    const isBlock = (isMap(v) || isSeq(v)) && !v.flow;
    /** Read by itself it is what it should be. One with an alias can't be read by itself. */
    const holds = (body: string) => {
      if (linked && !this.spellOut) return true;
      try {
        return same(yaml.load(pad + body), e.key === null ? [next] : { [e.key]: next });
      } catch {
        return false;
      }
    };
    if (
      isBlock &&
      ((isSeq(v) && Array.isArray(old) && Array.isArray(next) && next.length > 0) ||
        (isMap(v) && isObj(old) && isObj(next) && Object.keys(next).length > 0))
    ) {
      try {
        const inside = this.read(v, e.first + 1, e.end);
        const start = inside.entries[0];
        const inline = start.first === e.first;
        const { text, hoist } = this.write(inside, old, next, level + 1, inline);
        const head = this.text.slice(e.start, inline ? start.start : this.lineAt[e.first + 1]);
        if (holds(head + text)) {
          return { lead: hoist.replace(/^[ \t]*(?=#)/gm, pad), body: head + text };
        }
      } catch (err) {
        if (!(err instanceof CantKeep)) throw err;
      }
      // Only this part anew.
    }

    // Written anew. Its own comments stay: behind it on the line, or else above it.
    let behind = "";
    let lead = "";
    const lineBehind = !v?.range || isBlock || this.isBlockText(v) ? e.first : e.last;
    const wentAway = this.goneFrom(v, old, next);
    for (const [at, source] of this.comments) {
      const line = this.lineOf(at);
      if (at < e.headEnd || line > e.last || wentAway(at)) continue;
      const after = !v?.range || lineBehind === e.first || at >= v.range[1];
      if (line === lineBehind && after && !this.commentLines.has(line)) {
        const space = /[ \t]*$/.exec(this.text.slice(e.start, at))![0];
        behind = `${space || " "}${source}`;
      } else if (!isBlock) lead += `${pad}${source}\n`;
    }
    const [first, ...rest] = this.fresh(e.key, next, column, level, true).split("\n");
    const head = this.text.slice(e.start, e.headEnd);
    const after = isBlock ? "" : this.lines(e.last + 1, e.end);
    const body = [head + first + behind, ...rest].join("\n");
    if (holds(body + after)) return { lead, body: body + after };
    // Behind a text of more lines it would be read as part of it.
    return { lead: lead + after.replace(/^[ \t]*(?=#)/gm, pad), body };
  }

  /** Whether a comment inside a list on one line (`[a, b]`) is about an item that is gone. */
  private goneFrom(v: Node | null, old: unknown, next: unknown): (at: number) => boolean {
    if (!isSeq(v) || !v.flow || !v.range || !Array.isArray(old) || !Array.isArray(next)) {
      return () => false;
    }
    const kept = new Set(matchItems(old, next));
    const starts = (v.items as Node[]).map((n) => n.range?.[0] ?? 0);
    const end = v.range[1];
    return (at) => {
      if (at >= end) return false;
      // On a line of its own it is about the next item, else about the one before it.
      const before = starts.filter((s) => s < at).length - 1;
      const i = this.commentLines.has(this.lineOf(at)) ? before + 1 : before;
      return i >= 0 && i < starts.length && !kept.has(i);
    };
  }

  private isBlockText(v: Node): boolean {
    return isScalar(v) && (v.type === "BLOCK_LITERAL" || v.type === "BLOCK_FOLDED");
  }

  /** A key or list item as `sourceText` writes it. `valueOnly`: from behind the colon or dash. */
  private fresh(
    key: string | null,
    value: unknown,
    column: number,
    level: number,
    valueOnly = false,
  ): string {
    const name = valueOnly ? "k" : key!;
    const text = yaml.dump(key === null ? [value] : { [name]: value }, {
      lineWidth: 100,
      noRefs: true,
      // Inside a part the DM wrote out line by line, new things are lines too.
      flowLevel: Math.max(1, this.flowLevel - level),
    });
    const cut = valueOnly ? (key === null ? 1 : 2) : 0;
    return text.slice(cut).replace(/\n(?=[^\n])/g, `\n${" ".repeat(column)}`);
  }
}

/**
 * `sourceText`, with the comments of `existing` and its layout where nothing
 * changed. The same text when nothing changed at all.
 */
export function sourceTextWithComments(
  path: string,
  value: Parameters<typeof sourceText>[1],
  existing: string | null,
): string {
  const plain = sourceText(path, value, existing);
  const kind = readSourcePath(path)?.kind;
  if (existing === null || !kind) return plain;
  try {
    const want = yaml.load(plain);
    const read = JSON.stringify(parseSourceText(path, plain));
    // What every reader gets: the data, and the order of its keys once it is read.
    const isRight = (text: string) =>
      same(yaml.load(text), want) && JSON.stringify(parseSourceText(path, text)) === read;
    if (isRight(existing)) return existing;
    const old = yaml.load(existing);
    const crlf = /\r\n/.test(existing) && !/(^|[^\r])\n/.test(existing);
    const text = `${existing.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")}\n`.replace(
      /\n\n$/,
      "\n",
    );
    for (const [ordered, spellOut] of [
      [false, false],
      [false, true],
      [true, false],
      [true, true],
    ]) {
      try {
        const lines = new Rewriter(text, FLOW_LEVEL[kind], ordered, spellOut).rewrite(old, want);
        const out = crlf ? lines.replace(/\n/g, "\r\n") : lines;
        if (isRight(out)) return out;
      } catch {
        // The next way, such as for a deleted anchor that is used elsewhere.
      }
    }
  } catch {
    // The plain text is right too, only without the comments.
  }
  return plain;
}
