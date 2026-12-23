/**
 * Unit tests for the exported `snippet()` helper from AtlasViewer.
 * It shows the text in its own case, marks every term, accents or not, and
 * centres on the spot where most of the terms stand together.
 */
import { describe, it, expect } from "vitest";
import { snippet, highlightMatch } from "../atlas/search/snippet";

describe("snippet()", () => {
  it("returns original-case text when a match is found", () => {
    const display = "The survivors founded the Great Cities of Thornhold long ago.";
    const result = snippet(display, "thornhold");
    expect(result).not.toBeNull();
    // The display slice must contain the original-case word
    expect(result).toContain("Thornhold");
    // And it must be wrapped in a <mark> element
    expect(result).toMatch(/<mark[^>]*>Thornhold<\/mark>/);
  });

  it("highlights are case-insensitive (mixed-case query still highlights)", () => {
    const display = "He found the ancient Ruins of Karath.";
    const result = snippet(display, "ruins of karath");
    expect(result).not.toBeNull();
    expect(result).toMatch(/<mark[^>]*>Ruins of Karath<\/mark>/);
  });

  it("returns null when no match exists", () => {
    const display = "Nothing relevant here.";
    expect(snippet(display, "thornhold")).toBeNull();
  });

  it("returns null when display is undefined", () => {
    expect(snippet(undefined, "text")).toBeNull();
  });

  it("returns null when query is empty", () => {
    const display = "Some text here.";
    expect(snippet(display, "")).toBeNull();
  });

  it("prepends a leading ellipsis when the match is deep in a long body", () => {
    // idx=70 → start = max(0, 70-50) = 20 > 0, so "…" should appear at front
    const prefix = "A".repeat(70);
    const display = prefix + "deep match here" + "B".repeat(20);
    const result = snippet(display, "deep match");
    expect(result).not.toBeNull();
    expect(result!.startsWith("…")).toBe(true);
  });

  it("appends a trailing ellipsis when the body extends far past the match", () => {
    // match at idx=0, tail=200 → end = 0 + "quick match".length + 90 = 101 < 216
    const display = "quick match here" + "Z".repeat(200);
    const result = snippet(display, "quick match");
    expect(result).not.toBeNull();
    expect(result!.endsWith("…")).toBe(true);
  });

  it("HTML-escapes & < > characters in the surrounding display text", () => {
    const display = "Armor & Weapons are < 10 gp or > 5 gp each.";
    const result = snippet(display, "weapons");
    expect(result).not.toBeNull();
    expect(result).toContain("&amp;");
    expect(result).toContain("&lt;");
    expect(result).toContain("&gt;");
    expect(result).toMatch(/<mark[^>]*>Weapons<\/mark>/);
  });
});

describe("several terms and accents", () => {
  it("marks every term, and picks the spot where they stand together", () => {
    const text = `The inn is old. ${"Rain falls. ".repeat(20)}Gilda keeps the crossroads inn.`;
    const result = snippet(text, ["inn", "crossroads"])!;
    expect(result.match(/<mark/g)).toHaveLength(2);
    expect(result).toMatch(/<mark[^>]*>crossroads<\/mark>/);
  });

  it("marks where a word begins, not inside other words, when it can", () => {
    expect(highlightMatch("The beginning of the inn", "inn")!.match(/<mark/g)).toHaveLength(1);
    expect(highlightMatch("Dinner", "inn")).toContain("inn</mark>");
  });

  it("finds an accented word typed without, and shows it as written", () => {
    expect(highlightMatch("The Café of Élodie", "elodie")).toMatch(/<mark[^>]*>Élodie<\/mark>/);
    expect(highlightMatch("Cafe\u0301", "cafe")).toMatch(/<mark[^>]*>Café<\/mark>/);
  });
});

describe("highlightMatch()", () => {
  it("wraps a matching substring in <mark>", () => {
    const result = highlightMatch("Thornhold Keep", "thornhold");
    expect(result).not.toBeNull();
    expect(result).toMatch(/<mark[^>]*>Thornhold<\/mark>/);
    expect(result).toContain(" Keep");
  });

  it("is case-insensitive and preserves original casing in output", () => {
    const result = highlightMatch("Ruins of KARATH", "ruins of karath");
    expect(result).not.toBeNull();
    expect(result).toMatch(/<mark[^>]*>Ruins of KARATH<\/mark>/);
  });

  it("returns null when there is no match", () => {
    expect(highlightMatch("Thornhold Keep", "goblin")).toBeNull();
  });

  it("returns null when query is empty", () => {
    expect(highlightMatch("Thornhold Keep", "")).toBeNull();
  });

  it("returns null when text is empty", () => {
    expect(highlightMatch("", "thornhold")).toBeNull();
  });

  it("HTML-escapes special characters in the title text", () => {
    const result = highlightMatch("Armor & Blades", "blades");
    expect(result).not.toBeNull();
    expect(result).toContain("&amp;");
    expect(result).toMatch(/<mark[^>]*>Blades<\/mark>/);
  });

  it("highlights multiple occurrences", () => {
    const result = highlightMatch("Port of Port Karath", "port");
    expect(result).not.toBeNull();
    const matches = result!.match(/<mark[^>]*>/g) ?? [];
    expect(matches.length).toBe(2);
  });
});
