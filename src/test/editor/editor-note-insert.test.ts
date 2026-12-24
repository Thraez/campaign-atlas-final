/** The buttons above a note's text (R-72), as changes to the text. */
import { describe, expect, it } from "vitest";
import { stripDmBlocks } from "@/atlas/content/dmMarkup";
import {
  insertCallout,
  insertCode,
  insertFootnote,
  insertSection,
  insertTable,
  insertTemplate,
  TEMPLATES,
  toggleMark,
} from "@/editor/model/noteInsert";
import type { InsertResult } from "@/atlas/editor/textareaInsert";

const picked = (r: InsertResult) => r.value.slice(r.selStart, r.selEnd);

describe("marks", () => {
  it("go on and off again, and italic and bold don't mix up", () => {
    const on = toggleMark("a word b", 2, 6, "**");
    expect(on.value).toBe("a **word** b");
    expect(picked(on)).toBe("word");
    expect(toggleMark(on.value, on.selStart, on.selEnd, "**").value).toBe("a word b");
    const both = toggleMark(on.value, on.selStart, on.selEnd, "*");
    expect(both.value).toBe("a ***word*** b");
    expect(toggleMark(both.value, both.selStart, both.selEnd, "**").value).toBe("a *word* b");
    expect(toggleMark("==x==", 2, 3, "==").value).toBe("x");
  });
});

describe("blocks", () => {
  it("stand on their own, with one blank line on both sides", () => {
    expect(insertSection("", 0, "B").value).toBe("B");
    expect(insertSection("one\ntwo", 1, "B").value).toBe("one\n\nB\n\ntwo");
    expect(insertSection("one\n\n\n\ntwo\n", 5, "B").value).toBe("one\n\nB\n\ntwo\n");
  });

  it("select what is to be typed over", () => {
    expect(picked(insertTable("Text", 4))).toBe("Column");
    expect(picked(insertCallout("Text", 4, "tip"))).toBe("Title");
    for (const t of TEMPLATES) expect(picked(insertTemplate("Text", 4, t))).toBe(t.select);
  });

  it("a footnote takes the next number", () => {
    const r = insertFootnote("One[^2] two.\n\n[^2]: Old", 7, 11);
    expect(r.value).toBe("One[^2] two[^3].\n\n[^2]: Old\n\n[^3]: The footnote");
    expect(picked(r)).toBe("The footnote");
  });

  it("code in a line stays in the line", () => {
    expect(insertCode("a b c", 2, 3).value).toBe("a `b` c");
    expect(insertCode("a\nb", 0, 3).value).toBe("```\na\nb\n```");
    expect(picked(insertCode("", 0, 0))).toBe("code");
  });

  it("what a template keeps for the DM is closed, so players never get it", () => {
    for (const t of TEMPLATES) {
      const { text, unbalanced } = stripDmBlocks(insertTemplate("", 0, t).value);
      expect(unbalanced).toBe(false);
      expect(text).not.toMatch(/Secret:|At the table|Hidden here|first secret/);
    }
  });
});
