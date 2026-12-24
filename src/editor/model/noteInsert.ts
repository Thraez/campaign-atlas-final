/** What the buttons above a note's text put in it (R-72), as pure text changes. */
import { wrapInline, type InsertResult } from "@/atlas/editor/textareaInsert";

/**
 * A block of its own after the line of `at`, with a blank line on both sides.
 * `select`: the first piece of it that is selected, to be typed over; without
 * one the caret goes after it.
 */
export function insertSection(
  value: string,
  at: number,
  block: string,
  select?: string,
): InsertResult {
  const nl = value.indexOf("\n", at);
  const end = nl < 0 ? value.length : nl;
  const head = value.slice(0, end).replace(/[ \t\n]+$/, "");
  const tail = value.slice(end).replace(/^(?:[ \t]*\n)+/, "");
  const start = head ? head.length + 2 : 0;
  const from = select === undefined ? -1 : block.indexOf(select);
  const caret = start + block.length;
  return {
    value: `${head ? `${head}\n\n` : ""}${block}${tail.trim() ? `\n\n${tail}` : ""}`,
    selStart: from < 0 ? caret : start + from,
    selEnd: from < 0 ? caret : start + from + select!.length,
  };
}

/** Put marks around the selected text, or take them off when they are there. */
export function toggleMark(
  value: string,
  start: number,
  end: number,
  mark: "**" | "*" | "==",
): InsertResult {
  const run = (from: number, step: 1 | -1) => {
    let n = 0;
    while (value[from + n * step] === mark[0]) n++;
    return n;
  };
  const around = Math.min(run(start - 1, -1), run(end, 1));
  // One star is italic, two are bold, three are both.
  const on = mark === "*" ? around === 1 || around === 3 : around >= 2;
  if (start === end || !on) return wrapInline(value, start, end, mark, mark);
  const m = mark.length;
  return {
    value: value.slice(0, start - m) + value.slice(start, end) + value.slice(end + m),
    selStart: start - m,
    selEnd: end - m,
  };
}

/** A number after the selection, and its note at the end of the text, ready to be written. */
export function insertFootnote(value: string, _start: number, end: number): InsertResult {
  const used = [...value.matchAll(/\[\^(\d+)\]/g)].map((m) => Number(m[1]));
  const n = Math.max(0, ...used) + 1;
  const withRef = `${value.slice(0, end)}[^${n}]${value.slice(end)}`;
  return insertSection(withRef, withRef.length, `[^${n}]: The footnote`, "The footnote");
}

/** Code in the line, or a block of its own when nothing or more than one line is selected. */
export function insertCode(value: string, start: number, end: number): InsertResult {
  const picked = value.slice(start, end);
  if (picked && !picked.includes("\n")) return wrapInline(value, start, end, "`", "`");
  if (picked) return wrapInline(value, start, end, "```\n", "\n```");
  return insertSection(value, start, "```\ncode\n```", "code");
}

export const CALLOUTS = [
  ["note", "Note"],
  ["info", "Info"],
  ["tip", "Tip"],
  ["success", "Success"],
  ["question", "Question"],
  ["warning", "Warning"],
  ["danger", "Danger"],
  ["example", "Example"],
  ["quote", "Quote"],
] as const;

export const insertCallout = (value: string, at: number, type: string): InsertResult =>
  insertSection(value, at, `> [!${type}] Title\n> Text`, "Title");

export const insertTable = (value: string, at: number): InsertResult =>
  insertSection(value, at, "| Column | Column |\n| --- | --- |\n| Cell | Cell |", "Column");

/** What a template keeps for the DM is in a DM-only part, so it is safe in a note players get. */
const forDm = (...lines: string[]) => [":::dm", ...lines, ":::"];

export const TEMPLATES = [
  {
    name: "Person",
    select: "What you notice first",
    lines: [
      "**Looks:** What you notice first",
      "",
      "**Manner:** ",
      "",
      "**Wants:** ",
      "",
      ...forDm("**Secret:** ", "", "**At the table:** "),
    ],
  },
  {
    name: "Place",
    select: "What you see on arrival",
    lines: [
      "**At first sight:** What you see on arrival",
      "",
      "**Mood:** ",
      "",
      "**What stands out:**",
      "",
      "- ",
      "",
      "**Who is here:** ",
      "",
      ...forDm("**Hidden here:** "),
    ],
  },
  {
    name: "Secrets and clues",
    select: "The first secret",
    lines: forDm(
      "**Secrets and clues**",
      "",
      "1. The first secret",
      ...Array.from({ length: 9 }, (_, i) => `${i + 2}. `),
    ),
  },
  {
    name: "Read aloud",
    select: "What you say to the players",
    lines: ["> [!quote] Read aloud", "> What you say to the players"],
  },
] as const;

export const insertTemplate = (
  value: string,
  at: number,
  t: (typeof TEMPLATES)[number],
): InsertResult => insertSection(value, at, t.lines.join("\n"), t.select);
