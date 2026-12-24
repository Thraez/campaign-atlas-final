/**
 * eval-2026-10/02: one module owns each DM syntax, and offers both "strip it"
 * and "is any left?". One table drives both, so a syntax the build strips is
 * a syntax the scans look for.
 */
import { describe, it, expect } from "vitest";
import {
  findDmMarkup,
  replaceSecretMarkers,
  secretMarkerIds,
  stripDmBlocks,
  stripDmFromShippingString,
  stripSecretMarkers,
} from "@/atlas/content/dmMarkup";
import { scanArtifactShape } from "../../../scripts/check-artifact-shape";
import { quickest } from "@/test/helpers/quickest";

const CASES = [
  { syntax: "%%", text: "Seen. %% the king is dead %% Also seen." },
  { syntax: "%%", text: "Seen.\n\n%%\nmulti\nline\n%%\n\nAlso seen." },
  { syntax: ":::dm", text: "Seen.\n\n:::dm\nthe king is dead\n:::\n\nAlso seen." },
  { syntax: ":::dm", text: "Seen.\n\n:::DM\nthe king is dead\n:::\n\nAlso seen." },
  { syntax: "<!--", text: "Seen. <!-- the king\nis dead --> Also seen." },
  { syntax: ":::dm", text: "Seen.\n\n::: dm The king\nis dead\n:::\n\nAlso seen." },
  { syntax: ":::dm", text: "Seen.\n\n:::dm\n:::note\nx\n:::\nthe king is dead\n:::\n\nAlso seen." },
  { syntax: "<?", text: "Seen. <?note the king is dead ?> Also seen." },
  { syntax: "<?", text: "Seen. <!NOTE the king is dead> Also seen." },
  { syntax: "[//]: #", text: "Seen.\n\n[//]: # (the king\nis dead)\n\nAlso seen." },
  { syntax: "[//]: #", text: "Seen.\n\n[comment]: <> (the king is dead)\n\nAlso seen." },
  { syntax: "{{secret:", text: "Seen. {{secret:signet}} Also seen." },
] as const;

const strip = (s: string) => stripSecretMarkers(stripDmBlocks(s).text);

describe("DM markup: strip and detect agree", () => {
  it.each(CASES)("finds $syntax before stripping", ({ syntax, text }) => {
    expect(findDmMarkup(text)).toBe(syntax);
  });

  it.each(CASES)("finds nothing after stripping $syntax", ({ text }) => {
    const out = strip(text);
    expect(findDmMarkup(out)).toBeNull();
    expect(out).toContain("Seen.");
    expect(out).toContain("Also seen.");
    expect(out).not.toMatch(/king|dead|signet|multi/);
  });

  // The whole result, so half a comment can't stay behind.
  it.each(
    ["[//]: #", "[//]:", "[//]: <>", "[//]: /x", "[comment]: <>", "[comment]: #", "[x]: #"].flatMap(
      (start) =>
        [
          "(a\nb)",
          '"a\nb"',
          "'a\nb'",
          "(a \\) b\nc)",
          "(a (b) c\nd)",
          "(never\nclosed",
          "\n(a\nb)",
          "(a\r\nb)",
        ].map((text) => `${start} ${text}`),
    ),
  )("a Markdown comment over more lines goes whole: %j", (comment) => {
    expect(stripDmBlocks(`Seen.\n\n${comment}\n\nAlso.`).text).toBe("Seen.\n\nAlso.");
    expect(stripDmBlocks(`Seen.\n\n${comment}`).text.trim()).toBe("Seen.");
  });

  it("the line after a Markdown comment stays, and so does one in a quote's next paragraph", () => {
    expect(stripDmBlocks("[//]: # (a)\nAlso.").text).toBe("Also.");
    expect(stripDmBlocks("[//]: # a\nAlso (b).").text).toBe("Also (b).");
    expect(stripDmBlocks("> [//]: # (a\n> b)\n>\n> Also.").text).toBe(">\n> Also.");
  });

  it.each([
    ["fewer colons inside", "::::dm\nA\n:::\nB\n::::"],
    ["more colons at the end", ":::dm\nA\n:::::"],
    ["a longer callout inside", ":::dm\n::::note\nA\n:::\nB\n::::\nC\n:::"],
    ["spaces after the end", ":::dm\nA\n::: \t"],
  ])("a :::dm callout ends at its own closing line: %s", (_name, block) => {
    expect(stripDmBlocks(`Seen.\n\n${block}\n\nAlso.`)).toEqual({
      text: "Seen.\n\nAlso.",
      count: 1,
      unbalanced: false,
    });
  });

  // R-85, last review.
  it.each([
    "[comment]: # 'The king's brother\nSECRET'",
    '[//]: # "He said "run" and\nSECRET"',
    '[//]: # "He said "run"\nSECRET"',
    "[//]: # (The heir (see vault (locked)) is\nSECRET)",
    "[//]: # (The heir (see vault)\nSECRET)",
    "[//]: https://e.test/Crown_(item) (one\nSECRET)",
    "[//]: # (one\n%%x%%\nSECRET)",
    "[//]: # (one\n<!-- x -->\nSECRET)",
    "[//]:\n/x (SECRET)",
    "[//]: # words (one\nSECRET)",
    "[x]: <#> (SECRET)",
    ":::\u00a0dm\nSECRET\n:::",
  ])("goes whole, whatever is in it: %j", (hidden) => {
    expect(findDmMarkup(hidden)).not.toBeNull();
    expect(stripDmBlocks(`Seen.\n\n${hidden}\n\nAlso.`)).toEqual({
      text: "Seen.\n\nAlso.",
      count: 1,
      unbalanced: false,
    });
  });

  it.each([
    ":::dm\n<!-- old plan\n:::\nSECRET -->",
    ":::dm\nA %%\n:::\nSECRET\n:::dm\nB %%\n:::",
    ":::dm\n<?x\n:::\nSECRET ?>",
    ":::dm\n[//]: # (\n:::\nSECRET)",
    "%% <!-- %% SECRET -->",
    "<? <!-- ?> SECRET -->",
    ":::dm\n<!-- never closed\n:::\nSECRET",
    "[//]: # (never closed\n\nSECRET",
    "Type it so:\n\n    %%\n\n%% SECRET %%\n\nand close it so:\n\n    %%",
    "    %%\n\n- a\n\n    %% SECRET %%\n\nb\n\n    %%",
    "%<!-- x -->% SECRET",
    "```php\n<?php echo 1;\n```",
  ])("stops the build when a hidden part has no sure end: %j", (text) => {
    expect(stripDmBlocks(text).unbalanced).toBe(true);
  });

  it("hidden parts inside each other, and a comment in a list, are sure", () => {
    for (const hidden of [
      ":::dm\n<!-- a -->\n%% b %%\n[//]: # (c)\n:::",
      "%%\n:::dm\na\n:::\n%%",
      "<!-- %% a %% -->",
    ]) {
      expect(stripDmBlocks(`Seen.\n\n${hidden}`)).toMatchObject({ count: 1, unbalanced: false });
      expect(stripDmBlocks(`Seen.\n\n${hidden}`).text.trim()).toBe("Seen.");
    }
    const list = "- a\n\n    %%\n    hidden\n    %%\n\n    - b %% c %%";
    expect(stripDmBlocks(list)).toMatchObject({ count: 2, unbalanced: false });
  });

  it("a closing line that closes nothing, after a :::dm callout, stops the build", () => {
    expect(stripDmBlocks(":::dm\nA\n::::\nB\n:::").unbalanced).toBe(true);
    expect(stripDmBlocks("::::note\n:::dm\nA\n:::\nB\n:::\n::::").unbalanced).toBe(true);
    const inCallout = ":::note\nSeen.\n:::dm\nA\n:::\nAlso.\n:::";
    expect(stripDmBlocks(inCallout)).toEqual({
      text: ":::note\nSeen.\nAlso.\n:::",
      count: 1,
      unbalanced: false,
    });
  });

  it("Windows line endings change nothing", () => {
    const text = "Seen.\r\n\r\n:::dm\r\n:::note\r\nx\r\n:::\r\ny\r\n:::\r\n\r\nAlso.\r\n";
    const out = stripDmBlocks(text);
    expect(out).toMatchObject({ count: 1, unbalanced: false });
    expect(out.text.split(/\s+/)).toEqual(["Seen.", "Also.", ""]);
  });

  it("a link definition that leads somewhere, a footnote and other callouts stay", () => {
    const text = "See [the site][s].[^1]\n\n:::note\nx\n:::\n\n[s]: https://example.test\n[^1]: A note.";
    expect(stripDmBlocks(text)).toEqual({ text, count: 0, unbalanced: false });
  });

  // A Markdown comment is one only in a body: in one line of plain text players see it.
  it.each(CASES.filter((c) => c.syntax !== "[//]: #"))("a shipping string loses $syntax too", ({ text }) => {
    const out = stripSecretMarkers(stripDmFromShippingString(text) ?? "");
    expect(findDmMarkup(out)).toBeNull();
  });

  it("in a shipping string a callout inside a :::dm block doesn't end it", () => {
    const text = "Ale.\n:::dm\n:::note\nx\n:::\nSECRET\n:::\nBeer.";
    for (const s of [text, text.replace(/\n/g, "\r\n")]) {
      expect(stripDmFromShippingString(s)?.split(/\s+/)).toEqual(["Ale.", "Beer."]);
    }
    expect(stripDmFromShippingString("a ::::dm x ::: y :::: b")).toBe("a b");
    expect(stripDmFromShippingString("a\n:::dm x ::: b\nc")).toBe("a\n b\nc");
    expect(stripDmFromShippingString("a :::dm\nx\n::: b")).toBe("a b");
  });

  it.each([
    "Ale. :::dm :::note x ::: SECRET :::", // the same text folded to one line
    "Ale. ::::dm x ::: SECRET",
    "Ale.\n:::dm\nx\n::::\nSECRET\n:::",
    "Ale.\n:::dm\nSECRET",
    "Ale. :::dm :::note SECRET",
    "A :::dm x :::dm SECRET",
    "Ale. :::dm <!-- a ::: SECRET -->",
    "Ale.\n:::dm\nx ::: SECRET",
  ])("a shipping string whose :::dm block has no sure end is left for the scans: %j", (s) => {
    expect(findDmMarkup(stripDmFromShippingString(s) ?? "")).toBe(":::dm");
  });

  it("a non-breaking space before dm changes nothing in a shipping string", () => {
    expect(stripDmFromShippingString("Ale. :::\u00a0dm SECRET ::: Beer.")).toBe("Ale. Beer.");
  });

  it.each(["`", "<!a", "<!--", "<?", "{{secret:", "%%", "[//]: # (\n", ":::dm "])(
    "100 KB of %j is read at once",
    (piece) => {
      const text = piece.repeat(100_000 / piece.length);
      const ms = quickest(400, () => {
        stripDmBlocks(text);
        stripDmFromShippingString(text);
        findDmMarkup(text);
      });
      expect(ms).toBeLessThan(400);
    },
  );

  it("an unclosed HTML comment stops the build, as an unclosed %% does", () => {
    expect(stripDmBlocks("Seen. <!-- the king is dead").unbalanced).toBe(true);
    expect(stripDmBlocks("Seen. <!-- the king is dead -->").unbalanced).toBe(false);
  });

  it("plain prose and other {{...}} patterns are not DM markup", () => {
    expect(findDmMarkup("100% sure, {{other:thing}}, ::: alone")).toBeNull();
  });

  it("a lone %% is flagged: stripping can't close it, so the scans must catch it", () => {
    const shipped = "Name %% the king is dead";
    expect(stripDmBlocks(shipped).unbalanced).toBe(true);
    expect(findDmMarkup(stripDmFromShippingString(shipped) ?? "")).toBe("%%");
  });
});

describe("secret markers", () => {
  it("lists ids and replaces each marker", () => {
    const body = "a {{secret:x}} b {{secret: y }} c";
    expect(secretMarkerIds(body)).toEqual(["x", " y "]);
    expect(replaceSecretMarkers(body, (id) => `[${id.trim()}]`)).toBe("a [x] b [y] c");
  });
});

describe("check-artifact-shape sees every DM syntax", () => {
  const atlasWithSummary = (summary: string) => ({
    version: "1",
    publishedAt: "",
    worlds: [],
    maps: [],
    placements: [],
    assets: [],
    entities: [{ id: "e1", title: "E", type: "npc", visibility: "player", summary }],
  });

  it.each(CASES)("flags a leftover $syntax in a shipped field", ({ syntax, text }) => {
    const r = scanArtifactShape(atlasWithSummary(text));
    expect(r.violations.some((v) => v.message.includes(`unstripped ${syntax}`))).toBe(true);
  });

  it("flags it in a field no other check names (a credit, a calendar, a unit)", () => {
    const atlas = atlasWithSummary("Nothing hidden here.");
    for (const extra of [
      { worlds: [{ id: "w", name: "W", assetCredits: { "a.png": { credit: "By A %%x%%" } } }] },
      { calendar: { months: [{ name: "Ebb %%x%%", days: 30 }] } },
      { entities: [{ ...atlas.entities[0], credit: "By A {{secret:x}}" }] },
    ]) {
      const r = scanArtifactShape({ ...atlas, ...extra });
      expect(
        r.violations.some((v) => v.message.includes("unstripped")),
        JSON.stringify(extra),
      ).toBe(true);
    }
  });

  it("passes a clean field", () => {
    const r = scanArtifactShape(atlasWithSummary("Nothing hidden here."));
    expect(r.violations.filter((v) => v.message.includes("unstripped"))).toHaveLength(0);
  });
});
