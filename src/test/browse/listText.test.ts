import { describe, expect, it } from "vitest";
import { firstSentence, noteStart } from "@/atlas/browse/leadLine";
import { shortDate } from "@/atlas/browse/shortDate";

describe("firstSentence", () => {
  it("skips headings, pictures and callout titles", () => {
    expect(
      firstSentence(
        "# The Arch\n![[arch.png|At dusk]]\n> [!note] Read me\n\nIt **stands**. It glows.",
      ),
    ).toBe("It stands.");
  });
  it("keeps an abbreviation's sentence whole", () => {
    expect(firstSentence("St. Orrin's bell rings twice. Then once.")).toBe(
      "St. Orrin's bell rings twice.",
    );
  });
  it("cuts a long one between words", () => {
    const cut = firstSentence("word ".repeat(80));
    expect(cut.endsWith("word…")).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(161);
  });
  it("has nothing to say about an empty note", () => {
    expect(firstSentence("# Only a heading")).toBe("");
    expect(noteStart(" a\n b ")).toBe("a b");
  });
});

describe("shortDate", () => {
  it("leaves the year to the heading", () => {
    expect(shortDate("9 Highlamp, 212 LR", "212 LR")).toBe("9 Highlamp");
    expect(shortDate("Thaw, 212 LR", "212 LR")).toBe("Thaw");
    expect(shortDate("212 LR", "212 LR")).toBe("");
    expect(shortDate("1247, month 3, day 15", "1247")).toBe("Month 3, day 15");
    expect(shortDate("Year of the Flood", "Undated")).toBe("Year of the Flood");
  });
});
