/** R-118: who gets a `%%` part of a note. Every case that isn't sure is nobody. */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  hiddenFromPlayers,
  hiddenParts,
  lostChoices,
  partsNotBeside,
  shownTo,
  withShownParts,
} from "@/atlas/content/hiddenParts";
import { stripDmBlocks } from "@/atlas/content/dmMarkup";
import { readNote } from "@/atlas/content/readNote";
import { sha256 } from "@/atlas/content/sha256";

const note = (body: string, id = "old-mill") =>
  readNote(`---\ntitle: Old Mill\natlas:\n  id: ${id}\n  visibility: player\n---\n${body}`, "m.md");
/** Every part of the note ticked for `to`, by its own fingerprint. */
const ticked = (n: ReturnType<typeof note>, to: unknown = "everyone") => ({
  [n.id]: Object.fromEntries(hiddenParts(n).map((p) => [p.print, to])),
});
/** What players read of the note with every part ticked. */
const read = (n: ReturnType<typeof note>, choices: unknown = ticked(n), isPublic = false) =>
  stripDmBlocks(withShownParts(n, choices, isPublic).body).text;

it("sha256 is SHA-256", () => {
  for (const text of ["", "abc", "Zoë 𝄞 %%", "x".repeat(55), "x".repeat(56), "é".repeat(500)]) {
    expect(sha256(text)).toBe(createHash("sha256").update(text).digest("hex"));
  }
});

it("a ticked part is shown and the one beside it is not", () => {
  const n = note("The mill. %%The miller owes money.%% It turns. %%He drowned her.%%\n");
  const [first] = hiddenParts(n);
  const choices = { "old-mill": { [first.print]: "everyone" } };
  expect(read(n, choices)).toBe("The mill. The miller owes money. It turns. \n");
  expect(read(n, null)).toBe("The mill.  It turns. \n");
});

it("says where the parts are that players don't get, by the build's own rule (R-131)", () => {
  const n = note("A %%one%% b <!-- two --> c %%three%%\n:::dm\nfour\n:::\nd\n");
  const hidden = (choices: unknown, isPublic = false) =>
    hiddenFromPlayers(n, choices, isPublic).map((s) => n.body.slice(s.start, s.end).trim());
  const [one, three] = hiddenParts(n).map((p) => p.print);
  const all = ["%%one%%", "<!-- two -->", "%%three%%", ":::dm\nfour\n:::"];
  expect(hidden(undefined)).toEqual(all);
  const choices = { "old-mill": { [one]: "everyone", [three]: { for: "pip" } } };
  // One character's part is still hidden from the others.
  expect(hidden(choices)).toEqual(all.slice(1));
});

describe("shown to nobody, though every part is ticked", () => {
  it.each([
    ["one that isn't closed", "Open. %%The first.%% More. %%The rest", "unclosed"],
    ["one in a line of code", "Open. `%%the key%%` more.", "code"],
    ["one in a code block", "Open.\n\n```\n%%the key%%\n```\n", "code"],
    ["one indented like code", "Open.\n\n    %%the key%%\n", "code"],
    ["one inside another hidden part", "Open.\n:::dm\nA %%the key%% b\n:::\n", "inside"],
    ["one with a comment in it", "Open. %%the <!-- real --> key%%", "marks"],
    ["one with a secret in it", "Open. %%the {{secret:s-1}} key%%", "marks"],
    ["two that say the same", "%%the key%% open %%the  key%%", "twin"],
    ["one with a DM tag in it", "Open. %%the key #dm-only%%", "dmWords"],
    ["one under a DM heading", "Open.\n%%\n## DM notes\nthe key\n%%\n", "dmWords"],
    ["one that makes a mark when it is open", "Open :%%::dm the key%%\n", "joins"],
  ])("%s", (_, body, doubt) => {
    const n = note(body);
    const parts = hiddenParts(n);
    expect(parts.map((p) => p.doubt)).toContain(doubt);
    expect(read(n)).toBe(stripDmBlocks(n.body).text);
    for (const p of parts) expect(shownTo(p, n.id, ticked(n), false)).toBeNull();
  });

  it("a part of the properties is listed, and can't be ticked", () => {
    const n = readNote("---\ntitle: Old Mill\nsummary: A mill. %%Hers.%%\n---\nText.\n", "m.md");
    expect(hiddenParts(n)).toEqual([{ text: "Hers.", print: "", doubt: "property" }]);
    expect(shownTo(hiddenParts(n)[0], n.id, { "old-mill": { "": "everyone" } }, false)).toBeNull();
  });

  const one = note("Open. %%the key%%");
  const { print } = hiddenParts(one)[0];
  it.each([
    ["no choices at all", null],
    ["a text", "everyone"],
    ["a list", ["everyone"]],
    ["a note's choice for all of it", { "old-mill": "everyone" }],
    ["a list in a note", { "old-mill": [print] }],
    ["another word", { "old-mill": { [print]: "players" } }],
    ["yes", { "old-mill": { [print]: true } }],
    ["nothing", { "old-mill": { [print]: null } }],
    ["a character without a name", { "old-mill": { [print]: { for: " " } } }],
    ["a character and more", { "old-mill": { [print]: { for: "Ada", also: 1 } } }],
    ["half a fingerprint", { "old-mill": { [print.slice(0, 20)]: "everyone" } }],
    ["another note's choice", { "new-mill": { [print]: "everyone" } }],
  ])("a choice that can't be read: %s", (_, choices) => {
    expect(read(one, choices)).toBe("Open. ");
  });

  it("the text changed, or the same text stands in another note", () => {
    const choices = ticked(one);
    expect(read(one, choices)).toBe("Open. the key");
    for (const body of ["Open. %%the Key%%", "Open. %%the key.%%", "Open. %% the key%%"]) {
      expect(read(note(body), choices)).toBe("Open. ");
    }
    const other = note("Open. %%the key%%", "new-mill");
    expect(read(other, { "new-mill": choices["old-mill"] })).toBe("Open. ");
    expect(lostChoices(choices, "old-mill", hiddenParts(note("%%new%%")))).toEqual([print]);
  });
});

it("the line ends of another computer change nothing", () => {
  const unix = note("Open.\n%%one\ntwo%%\n");
  const windows = note("Open.\r\n%%one\r\ntwo%%\r\n");
  expect(read(windows, ticked(unix))).toContain("one\r\ntwo");
});

it("a hidden part under a list item can be shown", () => {
  const n = note("- The mill\n\t- %%the key%%\n\t- the door\n");
  expect(read(n)).toBe("- The mill\n\t- the key\n\t- the door\n");
});

describe("a part for one character", () => {
  const n = note("Open. %%The key is wet.%% More. {{secret:hidden-part-1}}");
  it("leaves its place, with an id that says nothing of the text", () => {
    const { body, locked } = withShownParts(n, ticked(n, { for: "Ada Quill" }), false);
    expect(body).toBe("Open. {{secret:hidden-part-2}} More. {{secret:hidden-part-1}}");
    expect(locked).toEqual([
      { id: "hidden-part-2", for: "Ada Quill", reveal: "The key is wet." },
    ]);
  });
  it("is nobody's while the repository is public", () => {
    const shown = withShownParts(n, ticked(n, { for: "Ada Quill" }), true);
    expect(shown).toEqual({ body: n.body, locked: [] });
  });
});

describe("a public repository", () => {
  const n = note("Open. %%Bob%%");
  it("may hold a choice for a text that stands in the note beside it", () => {
    expect(partsNotBeside(ticked(n), [n])).toEqual([]);
    expect(partsNotBeside(undefined, [])).toEqual([]);
  });
  it.each([
    ["the text changed", ticked(n), [note("Open. %%Eve%%")]],
    ["the note is gone, or from the vault", ticked(n), []],
    ["for one character", ticked(n, { for: "Ada Quill" }), [n]],
    ["a choice that can't be read", { "old-mill": "Bob" }, [n]],
    ["choices that can't be read", "Bob", [n]],
  ])("may hold no other: %s", (_, choices, notes) => {
    const why = partsNotBeside(choices, notes);
    expect(why).toHaveLength(1);
    expect(why[0]).not.toMatch(/Bob|Ada|Eve/);
  });
});
