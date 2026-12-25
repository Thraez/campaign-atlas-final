import { describe, expect, it } from "vitest";
import { noteEntry, noteProblem, readNotePath } from "@/atlas/content/noteSource";
import { readNote } from "@/atlas/content/readNote";
import { newNoteText, noteBody, patchNote, withNoteBody } from "@/editor/model/noteText";

const NOTE = `---
# Kept: a comment
title: "The Mill"   # and this one
mood:   { odd: spacing,  kept: yes }
atlas:
  type: npc
  visibility: dm # why
  images:
  - images/a.png
  - images/b.png

  # about the summary
  summary: >-
    Two lines
    folded.
  custom: 2024-01-02
tags: [one,   two]
---

First line.

Second line with [[A Link]].
`;

/** The lines that differ, old and new. */
function changed(a: string, b: string) {
  const [x, y] = [a.split("\n"), b.split("\n")];
  return { gone: x.filter((l) => !y.includes(l)), added: y.filter((l) => !x.includes(l)) };
}

describe("changing one property", () => {
  it.each([
    [{ title: "The Old Mill" }, ['title: "The Mill"   # and this one'], ["title: The Old Mill"]],
    [{ type: "monument" }, ["  type: npc"], ["  type: monument"]],
    [{ visibility: "player" }, ["  visibility: dm # why"], ["  visibility: player"]],
    [{ images: ["images/c.png"] }, ["  images:", "  - images/a.png", "  - images/b.png"], ["  images: [images/c.png]"]], // prettier-ignore
    [{ summary: "Short: and sweet" }, ["  summary: >-", "    Two lines", "    folded."], ['  summary: "Short: and sweet"']], // prettier-ignore
    [{ summary: "" }, ["  summary: >-", "    Two lines", "    folded."], []],
    [{ tags: ["one"] }, ["tags: [one,   two]"], ["tags: [one]"]],
    [{ aliases: ["Mill", "Yes"] }, [], ['  aliases: [Mill, "Yes"]']],
    [{ id: "mill" }, [], ["  id: mill"]],
  ] as const)("%j touches only its own lines", (patch, gone, added) => {
    const next = patchNote(NOTE, patch as Parameters<typeof patchNote>[1]);
    expect(changed(NOTE, next)).toEqual({ gone, added });
    expect(patchNote(NOTE, {})).toBe(NOTE);
  });

  it("leaves the blank lines at the end of a text that counts them", () => {
    const raw = "---\n# mine\natlas:\n  summary: |+\n    One.\n\n\ntitle: X\n---\nText\n";
    expect(patchNote(raw, { id: "x" })).toBe(raw.replace("title: X", "  id: x\ntitle: X"));
  });

  it("keeps Windows line breaks and a byte order mark", () => {
    const crlf = "\uFEFF" + NOTE.replace(/\n/g, "\r\n");
    const next = patchNote(crlf, { type: "city", id: "mill" });
    expect(next).toBe(
      crlf
        .replace("  type: npc", "  type: city")
        .replace("  custom: 2024-01-02\r\n", "  custom: 2024-01-02\r\n  id: mill\r\n"),
    );
  });

  it("reads back what was set, however the properties are written", () => {
    const patch = {
      title: 'A "quoted": title',
      type: "city",
      visibility: "rumor",
      summary: "- not a list",
      aliases: ["123", "true"],
      images: ["images/x.png"],
    } as const;
    for (const raw of [
      NOTE,
      "No properties at all.\n",
      "---\ntitle: X\natlas: { type: npc, visibility: dm, secrets: [{ id: a }] }\n---\nText",
      "---\ntype: npc\nsummary: flat\naliases: [a]\n---\nText",
      "---\n---\n",
      '---\n"title": X\n"atlas":\n    "type": npc\n---\nText\n',
    ]) {
      const next = patchNote(raw, { ...patch, aliases: [...patch.aliases], images: [...patch.images] }); // prettier-ignore
      const n = readNote(next, "w/f/x.md");
      expect(n).toMatchObject({
        title: patch.title,
        type: "city",
        visibility: "rumor",
        aliases: patch.aliases,
        body: readNote(raw, "x.md").body,
      });
      expect(n.parseError).toBeUndefined();
      expect(n.atlas.summary ?? n.data.summary).toBe(patch.summary);
    }
    const inline = "---\natlas: { type: npc, secrets: [{ id: a }] }\n---\nText";
    expect(readNote(patchNote(inline, { type: "city" }), "x.md").atlas.secrets).toEqual([
      { id: "a" },
    ]);
  });

  it("who sees it wins over the old publish mark", () => {
    const old = "---\ntitle: X\natlas:\n  publish: false\n  type: npc\n---\n";
    expect(readNote(old, "x.md").isSecret).toBe(true);
    const shown = readNote(patchNote(old, { visibility: "player" }), "x.md");
    expect(shown.isSecret).toBe(false);
    const wasShown = "---\ntitle: X\natlas:\n  publish: true\n---\n";
    expect(readNote(patchNote(wasShown, { visibility: "dm" }), "x.md").isSecret).toBe(true);
  });
});

describe("changing the text", () => {
  it("changes only the lines that were changed", () => {
    expect(noteBody(NOTE)).toBe("First line.\n\nSecond line with [[A Link]].");
    expect(withNoteBody(NOTE, noteBody(NOTE))).toBe(NOTE);
    const next = withNoteBody(NOTE, noteBody(NOTE).replace("First", "Changed"));
    expect(next).toBe(NOTE.replace("First", "Changed"));
  });

  it("keeps mixed line breaks where nothing changed", () => {
    const raw = "---\r\ntitle: X\r\n---\r\n\r\none\r\ntwo\nthree\r\nfour";
    expect(noteBody(raw)).toBe("one\ntwo\nthree\nfour");
    expect(withNoteBody(raw, noteBody(raw))).toBe(raw);
    expect(withNoteBody(raw, "one\ntwo\n3\nfour")).toBe(
      "---\r\ntitle: X\r\n---\r\n\r\none\r\ntwo\n3\r\nfour\r\n",
    );
  });

  it("shows what was typed, blank lines too", () => {
    const fresh = newNoteText({ id: "x", title: "X", type: "npc" });
    expect(noteBody(fresh)).toBe("");
    for (const raw of [
      fresh,
      NOTE,
      "---\ntitle: X\n---\nText",
      "---\ntitle: X\n---",
      "Bare text",
    ]) {
      let now = raw;
      for (const typed of [
        "a",
        "a\n",
        "a\n\n",
        "\na",
        "\n\na\n",
        "\n",
        "",
        "a  \n b",
        " \na",
        "--- a",
      ]) {
        now = withNoteBody(now, typed);
        expect(noteBody(now)).toBe(typed);
        expect(readNote(now, "x.md").data).toEqual(readNote(raw, "x.md").data);
      }
    }
  });
});

describe("a new note", () => {
  it("is hidden from players and builds", () => {
    const raw = newNoteText({ id: "the-50-inn", title: "The 50: Inn", type: "shop" });
    expect(noteProblem(raw, "w/places/the-50-inn.md")).toBeNull();
    expect(readNote(raw, "x.md")).toMatchObject({
      id: "the-50-inn",
      title: "The 50: Inn",
      type: "shop",
      visibility: "dm",
      isSecret: true,
    });
  });
});

describe("what the build would refuse", () => {
  const with_ = (top: string, body = "") => `---\ntitle: X\n${top}\n---\n${body}`;
  it.each([
    ["---\ntitle: [\n---\n", /can't be read/],
    ["---\ntitle: '%'\n---\n", /letter/],
    [with_("atlas: { visibility: plyer }"), /means nothing/],
    [
      with_("", "One.\n%% open"),
      /^A %% isn't closed \(line \d of the text\)\. Add a second %% where the hidden text ends\.$/,
    ],
    [with_("", ":::dm\nopen"), /isn't closed/],
    [with_("atlas: { summary: 50%% off }"), /DM-only mark/],
    [with_("aliases: ['{{secret:a}}']"), /DM-only mark/],
  ])("%j", (raw, why) => expect(noteProblem(raw, "w/f/x.md")).toMatch(why));

  it("takes a publish setting that hides the note", () => {
    expect(noteProblem("---\ntitle: A\natlas:\n  publish: no\n---\n", "x.md")).toBeNull();
  });

  it("takes a closed DM part", () => {
    expect(noteProblem(with_("summary: a %%b%% c", "%% x %%\n:::dm\ny\n:::\n"), "x.md")).toBeNull();
  });
});

describe("where a note may be", () => {
  it.each(["w/places/a.md", "w/a.md", "w/02 Regions/A Note.md"])("%s", (p) =>
    expect(readNotePath(p)).toEqual({ world: "w" }),
  );
  it.each([
    "a.md",
    "../a.md",
    "w/../a.md",
    "w/./a.md",
    "w//a.md",
    "/w/a.md",
    "w\\places\\a.md",
    "C:/w/a.md",
    "w/a.md:stream.md",
    "w/_atlas/a.md",
    "w/_ATLAS/a.md",
    "_atlas/campaigns/a.md",
    "archive/x/a.md",
    "w/.git/a.md",
    "w/places/a.yaml",
    "w/places /a.md",
    "w/con.md",
    "w/a\u0000.md",
  ])("never %s", (p) => expect(readNotePath(p)).toBeNull());
});

describe("what the editor lists of a note", () => {
  it("tells links and pictures, and which links players could see", () => {
    const raw = `---\ntitle: X\natlas:\n  images: [atlas/assets/images/a.png, https://e.org/b.png]\n---
[[One|1]] and [[One]] \`[[Code]]\` ![[c.png|A picture]] %% [[Secret]] %%\n[[#Here]]`;
    expect(noteEntry(readNote(raw, "w/f/x.md"), "w/f/x.md", false)).toMatchObject({
      world: "w",
      links: ["One", "Secret"],
      playerLinks: ["One", "Code", "c.png"],
      pictures: ["images/a.png", "images/c.png"],
    });
  });
});
