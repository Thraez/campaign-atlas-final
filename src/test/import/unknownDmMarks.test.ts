import { describe, expect, it } from "vitest";
import { readNote } from "@/atlas/content/readNote";
import { unknownDmMarks } from "@/atlas/import/unknownDmMarks";

const marks = (body: string, settings = "") =>
  unknownDmMarks(readNote(`---\natlas:\n  visibility: player\n${settings}---\n${body}\n`, "a.md"));

describe("marks that look DM only but hide nothing (R-106)", () => {
  it.each([
    ["Known.\n\n#dm-only\nThe rest.", "#dm-only"],
    ["He lies #DM", "#DM"],
    ["(#gm/notes)", "#gm/notes"],
    ["#secret he lies", "#secret"],
    ["> [!DM-only] Me\n> x", "[!DM-only]"],
    ["> [!dm|red] Me\n> x", "[!dm|red]"],
    ["## DM Notes\r\nx", "## DM Notes"],
    ["## DM Notes (secret)", "## DM Notes (secret)"],
    ["### GM only:", "### GM only:"],
  ])("finds the one in %j", (body, mark) => expect(marks(body)).toEqual([mark]));

  it("finds one among the tags, in a list or not", () => {
    expect(marks("x", "tags: [sea, dm-only]\n")).toEqual(["dm-only"]);
    expect(marks("x", 'tags: "sea, #dm"\n')).toEqual(["#dm"]);
  });

  it.each([
    "#dmitri and #hidden-valley and #secretary",
    "## The Hidden Door\n\n## Secrets of the Deep\n\n# DMs",
    "> [!info] Secret",
    "a#dm b, https://example.com/#dm",
    "%%#dm-only he lies%%",
    ":::dm\n## DM notes\n:::",
  ])("leaves %j alone", (body) => expect(marks(body)).toEqual([]));

  it("says nothing of a note players don't get", () => {
    expect(unknownDmMarks(readNote("#dm-only", "a.md"))).toEqual([]);
  });
});
