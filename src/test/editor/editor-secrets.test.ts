/** Secrets in a note (R-72): what the editor writes, and that it says the same of them as the build does. */
import { describe, expect, it } from "vitest";
import { buildEntitySecrets } from "../../../scripts/atlas/buildSecrets";
import { parseSecrets } from "../../../scripts/atlas/parseFrontmatter";
import { isInText, noteSecrets, secretProblem } from "@/atlas/content/noteSecrets";
import { readNote } from "@/atlas/content/readNote";
import { dmHtml, playerHtml } from "@/editor/model/noteLinks";
import { noteBody, patchNote, withNoteBody } from "@/editor/model/noteText";
import { addSecret, changeSecret, placeSecret, removeSecret } from "@/editor/model/secrets";
import { editorNote } from "@/test/helpers/editorNote";

const NOTE = `---
title: Mira Voss # the map seller
atlas:
  type: npc
  visibility: player
  tags: [guild]
---

First line.

Last line.
`;
const only = (raw: string) => noteSecrets(raw)[0];

describe("changing secrets", () => {
  it("adds one with a place after the line of the caret and an id that says nothing", () => {
    const { raw, id } = addSecret(NOTE, "character", 3);
    expect(id).toMatch(/^s-[0-9a-f]{8}$/);
    expect(noteBody(raw)).toBe(`First line.\n\n{{secret:${id}}}\n\nLast line.`);
    expect(raw).toContain("title: Mira Voss # the map seller\n");
    expect(only(raw)).toMatchObject({ id, lock: "character", who: "", reveal: "" });
  });

  it("puts it at the end when the caret is in a DM-only part, where no player would get it", () => {
    const raw = withNoteBody(NOTE, ":::dm\nMine.\n\nMine too.\n:::\n\nAfter.\n");
    const { raw: next, id } = addSecret(raw, "password", noteBody(raw).indexOf("Mine."));
    expect(noteBody(next).trimEnd().endsWith(`{{secret:${id}}}`)).toBe(true);
    expect(isInText(next, id)).toBe(true);
    expect(isInText(withNoteBody(next, `%%{{secret:${id}}}%%`), id)).toBe(false);
  });

  it("keeps the hidden text as typed: headings, blank lines, marks and quotes", () => {
    const texts = [
      "# Top\n\nText\n\n## Last heading",
      "one: two\n- list\n---\n'quoted' \"too\"",
      "  starts with spaces\n\ttab",
      "ends with a break\n\n",
      "# Only a heading",
      "yes",
    ];
    let { raw } = addSecret(NOTE, "character", null);
    raw = patchNote(changeSecret(raw, 0, { who: "Ada" }), { type: "villain" });
    for (const reveal of texts) {
      raw = changeSecret(raw, 0, { reveal });
      expect(only(raw)).toMatchObject({ who: "Ada", reveal });
      expect(readNote(raw, "x.md")).toMatchObject({ type: "villain", visibility: "player" });
      // Nothing of the text before stays behind, as a comment or otherwise.
      for (const old of texts) if (old !== reveal) expect(raw).not.toContain(old.split("\n")[0]);
    }
  });

  it.each(["\n", "\r\n"])("typing blank lines keeps every other line of the note (%j)", (eol) => {
    // Comments, an inline list and a property after the secret, as the DM wrote them.
    const start = `---
# keep me
tags: [a,   b]
atlas:
  type: npc
  visibility: player # why
  secrets:
    - id: s-1
      for: Ada
      reveal: Old.

  # about the summary
  summary: Short

mood: odd # last
---

Text.
`.replace(/\n/g, eol);
    const [head, tail] = start.split(/ {2}secrets:[^]*Old\.\r?\n/);
    const typed = "One.\n\n\n Two. \n\n "
      .split("")
      .map((_, i, all) => all.slice(0, i + 1).join(""));
    const odd = ["\n", "\n\n", " \n ", "a\n  \n\n", "ends in: |+\n\n", "a\n\t\n", "Done."];
    let raw = start;
    for (const reveal of [...typed, ...typed.toReversed(), ...odd]) {
      raw = changeSecret(raw, 0, { reveal });
      expect(only(raw)).toMatchObject({ who: "Ada", reveal });
      expect(raw.startsWith(head)).toBe(true);
      expect(raw.trimEnd().endsWith(tail.trim())).toBe(true);
      // Another property goes in without harm to the text above it.
      const other = patchNote(raw, { id: "mira" });
      expect(only(other).reveal).toBe(reveal);
      expect(other).toContain("visibility: player # why");
    }
    expect(raw.split(eol).filter((l) => !l.trim()).length).toBeLessThanOrEqual(
      start.split(eol).filter((l) => !l.trim()).length,
    );
  });

  it("the same when the secret is the last property", () => {
    const start =
      "---\n# keep me\ntitle: X\natlas:\n  visibility: player # why\n  secrets:\n    - id: s-1\n      for: Ada\n      reveal: Old.\n---\nText.\n";
    let raw = start;
    for (const reveal of ["One.\n", "One.\n\n", "One.\n\n ", "One.\n\n\n", "One.\n\nTwo."]) {
      raw = changeSecret(raw, 0, { reveal });
      expect(only(raw).reveal).toBe(reveal);
      expect(raw).toContain("---\n# keep me\ntitle: X\natlas:\n  visibility: player # why\n");
      expect(only(patchNote(raw, { id: "mira" })).reveal).toBe(reveal);
      expect(patchNote(raw, { id: "mira" })).toContain("# keep me");
    }
    expect(raw).not.toMatch(/\n\s*\n---/);
  });

  it("is for a character or behind a password, never both", () => {
    let { raw } = addSecret(NOTE, "character", null);
    raw = changeSecret(raw, 0, { who: "Ada", reveal: "Hidden." });
    raw = changeSecret(raw, 0, { password: "" });
    expect(only(raw)).toMatchObject({ lock: "password", who: "", reveal: "Hidden." });
    raw = changeSecret(changeSecret(raw, 0, { password: "tin bridge" }), 0, { teaser: "Knock." });
    expect(raw).not.toContain("Ada");
    raw = changeSecret(raw, 0, { who: "Nib" });
    expect(only(raw)).toMatchObject({ lock: "character", who: "Nib", reveal: "Hidden." });
    expect(raw).not.toMatch(/tin bridge|Knock/);
  });

  it("removing takes its place out of the text, and nothing else", () => {
    const one = addSecret(NOTE, "character", 3);
    const two = addSecret(one.raw, "password", null);
    const left = removeSecret(two.raw, 0);
    expect(noteSecrets(left).map((s) => s.id)).toEqual([two.id]);
    expect(noteBody(left)).toBe(`First line.\n\nLast line.\n\n{{secret:${two.id}}}`);
    const none = removeSecret(left, 0);
    expect(none).not.toContain("secret");
    expect(noteBody(none).trimEnd()).toBe("First line.\n\nLast line.");
  });

  it("a place in the middle of a line goes without the line", () => {
    const { raw, id } = addSecret(NOTE, "character", null);
    const inline = withNoteBody(raw, `Before {{secret: ${id} }}after.`);
    expect(noteBody(removeSecret(inline, 0)).trim()).toBe("Before after.");
  });

  it("puts a lost place back", () => {
    expect(placeSecret("A.\n", "s-1", 0).value).toBe("A.\n\n{{secret:s-1}}");
  });
});

describe("what the editor says of a secret is what the build does", () => {
  const cases: [string, Record<string, unknown>, boolean][] = [
    ["for a character", { id: "a", for: "Ada", reveal: "x" }, true],
    ["for a character, with a password left empty", { id: "a", for: "Ada", password: "", reveal: "x" }, true], // prettier-ignore
    ["a password", { id: "a", password: "p", teaser: "t", reveal: "x" }, true],
    ["a password of one space", { id: "a", password: " ", reveal: "x" }, true],
    ["a teaser with a closed DM part", { id: "a", password: "p", teaser: "t %%m%%", reveal: "x" }, true], // prettier-ignore
    ["no id", { password: "p", reveal: "x" }, false],
    ["both", { id: "a", for: "Ada", password: "p", reveal: "x" }, false],
    ["neither", { id: "a", reveal: "x" }, false],
    ["no text", { id: "a", for: "Ada", reveal: "" }, false],
    ["blank text", { id: "a", for: "Ada", reveal: " \n" }, false],
    ["only DM text", { id: "a", for: "Ada", reveal: "%%mine%%" }, false],
    ["an open DM part", { id: "a", for: "Ada", reveal: "x %%mine" }, false],
    ["an open DM part in the teaser", { id: "a", password: "p", teaser: "t %%m", reveal: "x" }, false], // prettier-ignore
    ["no key", { id: "a", for: "Nib", reveal: "x" }, false],
    ["a number for a password", { id: "a", password: 1234, reveal: "x" }, false],
  ];
  const keys = new Map([["Ada", "ada-key-11"]]);
  const shipped = async (entries: unknown[]) =>
    (await buildEntitySecrets("n", parseSecrets(entries, "n.md", []) ?? [], keys)).secrets;

  it.each(cases)("%s", async (_name, entry, ships) => {
    const raw = patchNote(NOTE, { secrets: [entry] });
    const all = noteSecrets(raw);
    expect(await shipped([entry])).toHaveLength(ships ? 1 : 0);
    expect(secretProblem(all[0], all, ["Ada"]) === null).toBe(ships);
  });

  it("the second of two with one id is left out", async () => {
    const entries = [
      { id: "a", for: "Ada", reveal: "one" },
      { id: "a", password: "p", reveal: "two" },
    ];
    const all = noteSecrets(patchNote(NOTE, { secrets: entries }));
    expect(all.map((s) => secretProblem(s, all, ["Ada"]) === null)).toEqual([true, false]);
    expect(await shipped(entries)).toMatchObject([{ lockType: "character" }]);
  });
});

describe("the preview", () => {
  const raw = withNoteBody(
    patchNote(NOTE, {
      secrets: [
        { id: "c", for: "Ada", reveal: "Ada's **uncle** %%he lies%%" },
        {
          id: "p",
          password: "tin bridge",
          teaser: "Knock <b>twice</b>",
          reveal: "The door opens.",
        },
        { id: "k", for: "Nib", reveal: "Nib has no key." },
      ],
    }),
    "Seen.\n\n{{secret:c}}\n\n{{secret:p}}\n\n{{secret:k}}\n",
  );
  const mira = editorNote({ id: "mira", title: "Mira" });

  it("opens every secret for the DM, and says who gets it", () => {
    const html = dmHtml(mira, raw);
    expect(html).toContain("Only Ada sees this");
    expect(html).toContain("<strong>uncle</strong>");
    expect(html).toContain("The door opens.");
    expect(html).toContain("Knock &lt;b&gt;twice&lt;/b&gt;");
    expect(html).not.toMatch(/he lies|\{\{secret/);
  });

  it("shows a player the closed box and the hint, never the password or its text", () => {
    const html = playerHtml(mira, raw, [mira], () => false, ["Ada"]);
    expect(html).toContain("Knock &lt;b&gt;twice&lt;/b&gt;");
    expect(html).toContain("Closed until a player types the password");
    expect(html).not.toMatch(/The door opens|tin bridge|Nib|\{\{secret/);
  });
});
