/**
 * The comments typed by hand into a file that no longer reads as YAML, put into the text the
 * editor has (R-129). **Keep mine** writes over such a file, and `keepComments.ts` can't follow
 * one it can't read.
 *
 * It goes by lines: each line of the broken file is found again in ours, and the comments above it
 * and behind it go with it. A line that isn't in ours, such as a new entry, takes its comment
 * along. Only comments are ever taken: the result must hold the same data as before, or that
 * comment is left out. The whole broken file is under Earlier versions.
 */
import yaml from "js-yaml";

/** A line with something on it. `above`: the comment and blank lines before it. */
interface Line {
  /** Without its place on the line and the comment behind it. */
  text: string;
  raw: string;
  indent: string;
  above: string[];
  /** The comment behind it, with the space before it. */
  behind: string;
}

// Up to a space and a `#` that is in no quotes. Quotes count at the start of a value only.
const CONTENT = /^(?:(?<=^|[\s,[{])(?:"(?:\\.|[^"\\])*"|'(?:''|[^'])*')|(?!\s+#).)*/;
const isComment = (line: string) => /^\s*#/.test(line);
const indentOf = (line: string) => /^\s*/.exec(line)![0];

/** The last one stands for the end of the file. */
function linesOf(text: string): Line[] {
  const out: Line[] = [];
  let above: string[] = [];
  for (const raw of text
    .replace(/^\uFEFF/, "")
    .replace(/\r?\n$/, "")
    .split(/\r?\n/)) {
    if (isComment(raw) || raw.trim() === "") {
      above.push(raw);
      continue;
    }
    const content = CONTENT.exec(raw)![0];
    const behind = raw.slice(content.length);
    out.push({ text: content.trim(), raw: content, indent: indentOf(raw), above, behind });
    above = [];
  }
  return [...out, { text: "", raw: "", indent: "", above, behind: "" }];
}

const MOST_CHANGES = 2000;

/** Myers' shortest way from `a` to `b`: the pairs that are equal. None when they differ too much. */
function equalPairs(a: readonly string[], b: readonly string[]): [number, number][] {
  const far = new Map([[1, 0]]);
  const trail: Map<number, number>[] = [];
  const most = Math.min(a.length + b.length, MOST_CHANGES);
  for (let d = 0; d <= most; d++) {
    // Only what this round can change is kept.
    trail.push(new Map([...far].filter(([k]) => Math.abs(k) <= d + 1)));
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && far.get(k - 1)! < far.get(k + 1)!);
      let x = down ? far.get(k + 1)! : far.get(k - 1)! + 1;
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++;
      far.set(k, x);
      if (x < a.length || x - k < b.length) continue;
      const pairs: [number, number][] = [];
      let [i, j] = [a.length, b.length];
      for (let e = d; e >= 0; e--) {
        const was = trail[e];
        const at = i - j;
        const from = at === -e || (at !== e && was.get(at - 1)! < was.get(at + 1)!) ? at + 1 : at - 1; // prettier-ignore
        const [pi, pj] = [was.get(from)!, was.get(from)! - from];
        while (i > pi && j > pj && i > 0 && j > 0) pairs.push([--i, --j]);
        [i, j] = [pi, pj];
      }
      return pairs.reverse();
    }
  }
  return [];
}

/** How much of two lines is the same at their start and end, from 0 to 1. */
function likeness(a: string, b: string): number {
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  let start = 0;
  while (start < short.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < short.length - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  const key = /^[^-:\s][^:]*:/.exec(a)?.[0];
  return Math.max((start + end) / long.length, key && b.startsWith(key) ? 0.5 : 0);
}

/** For each line of `theirs` the one of `ours` it is, in the same order. */
function pair(ours: readonly Line[], theirs: readonly Line[]): Map<number, number> {
  const same = equalPairs(theirs.map((l) => l.text), ours.map((l) => l.text)); // prettier-ignore
  const out = new Map(same);
  const close = (t0: number, t1: number, o0: number, o1: number): void => {
    if ((t1 - t0) * (o1 - o0) > MOST_CHANGES) return;
    let best = { like: 0.5, t: -1, o: -1 };
    for (let i = t0; i < t1; i++) {
      for (let j = o0; j < o1; j++) {
        const like = likeness(theirs[i].text, ours[j].text);
        if (like > best.like || (like === best.like && best.t < 0)) best = { like, t: i, o: j };
      }
    }
    if (best.t < 0) return;
    out.set(best.t, best.o);
    close(t0, best.t, o0, best.o);
    close(best.t + 1, t1, best.o + 1, o1);
  };
  // Between two that are the same: the line that was changed, or broken.
  let [t, o] = [0, 0];
  for (const [nextT, nextO] of same) {
    close(t, nextT, o, nextO);
    [t, o] = [nextT + 1, nextO + 1];
  }
  return out;
}

interface Change {
  at: number;
  above?: string[];
  behind?: string;
}

function textWith(lines: readonly Line[], changes: readonly Change[], eol: string): string {
  const out = lines.map((l) => ({ ...l }));
  for (const { at, ...change } of changes) Object.assign(out[at], change);
  const end = out.pop()!.above;
  return [...out.flatMap((l) => [...l.above, l.raw + l.behind]), ...end].join(eol) + eol;
}

/** `ours`, with the comments that only `broken` has. */
export function withTypedComments(ours: string, broken: string): string {
  const mine = linesOf(ours);
  const theirs = linesOf(broken);
  const known = new Set(theirs.flatMap((l) => l.above.map((c) => c.trim())));
  const paired = pair(mine, theirs);
  const changes: Change[] = [];
  /** Comments that aren't about the line below them, when that one isn't in ours. */
  let loose: string[] = [];
  theirs.forEach((line, t) => {
    const above = [...loose, ...line.above];
    const at = paired.get(t);
    if (at === undefined) {
      const apart = (c: string) => c.trim() === "" || indentOf(c).length > line.indent.length;
      loose = above.slice(0, above.findLastIndex(apart) + 1);
      return;
    }
    loose = [];
    const own = mine[at];
    if (line.behind && line.behind.trim() !== own.behind.trim()) {
      changes.push({ at, behind: line.behind });
    }
    const has = new Set(own.above.map((c) => c.trim()));
    if (!above.some((c) => isComment(c) && !has.has(c.trim()))) return;
    const typed = new Set(above.map((c) => c.trim()));
    // One of ours that is nowhere in the file any more was changed into another.
    const left = own.above.filter(
      (c) => isComment(c) && !typed.has(c.trim()) && known.has(c.trim()),
    );
    const placed = above.map((c) =>
      isComment(c) && indentOf(c) === line.indent ? own.indent + c.trim() : c,
    );
    changes.push({ at, above: [...left, ...placed] });
  });
  if (changes.length === 0) return ours;

  const eol = /\r\n/.test(ours) ? "\r\n" : "\n";
  const data = JSON.stringify(yaml.load(ours));
  const right = (some: readonly Change[]) => {
    try {
      return JSON.stringify(yaml.load(textWith(mine, some, eol))) === data;
    } catch {
      return false;
    }
  };
  let good = changes;
  if (!right(changes)) {
    // Such as a `#` line in a text of more lines: that one is no comment.
    good = [];
    for (const c of changes) if (right([...good, c])) good.push(c);
  }
  for (const c of movedFrom(mine, theirs, paired, good)) if (right([...good, c])) good.push(c);
  return good.length > 0 ? textWith(mine, good, eol) : ours;
}

const commentsOf = (l: Pick<Line, "above" | "behind">) =>
  [...l.above, l.behind].map((c) => c.trim()).filter((c) => c.startsWith("#"));

/**
 * A comment that now stands with another line goes from where it was. Only when it is sure: it is once
 * in each file, `placed` has it, and both lines are there letter for letter. Else it stays at both, as
 * the one place may be a wrong guess.
 */
function movedFrom(
  mine: readonly Line[],
  theirs: readonly Line[],
  paired: ReadonlyMap<number, number>,
  placed: readonly Change[],
): Change[] {
  const once = (lines: readonly Line[]) => {
    const all = lines.flatMap((l, at) => commentsOf(l).map((c) => [c, at] as const));
    const count = new Map<string, number>();
    for (const [c] of all) count.set(c, (count.get(c) ?? 0) + 1);
    return new Map(all.filter(([c]) => count.get(c) === 1));
  };
  const theirSpots = once(theirs);
  const exact = new Set([...paired].flatMap(([t, o]) => (theirs[t].text === mine[o].text ? [o] : []))); // prettier-ignore
  /** Each line as it is with `placed`. */
  const now = mine.map((l) => ({ above: l.above, behind: l.behind }));
  for (const { at, ...change } of placed) Object.assign(now[at], change);
  const out = new Map<number, Change>();
  for (const [comment, was] of once(mine)) {
    const t = theirSpots.get(comment);
    const at = t === undefined ? undefined : paired.get(t);
    if (at === undefined || at === was || !exact.has(at) || !exact.has(was)) continue;
    if (!commentsOf(now[at]).includes(comment)) continue;
    const { above, behind } = now[was];
    now[was] = {
      above: above.filter((c) => c.trim() !== comment),
      behind: behind.trim() === comment ? "" : behind,
    };
    out.set(was, { at: was, ...now[was] });
  }
  return [...out.values()];
}
