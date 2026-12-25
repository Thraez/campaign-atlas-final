/** The one rule for who gets a vault folder's notes (R-118): when unsure, nobody. */
import { describe, expect, it } from "vitest";
import {
  chosenFor,
  firstFolderChoices,
  pictureSkipped,
  vaultFolderRule,
  withFolderChoice,
} from "@/atlas/import/vaultFolders";

describe("vaultFolderRule", () => {
  it("lets the closest folder that was chosen for decide", () => {
    const rule = vaultFolderRule({
      "01_Lore": "players",
      "01_Lore/Secret": "dm",
      "01_Lore/Secret/Known": "players",
      "03_Entities": "skip",
      "03_Entities/Known": "players",
    });
    expect(rule("01_Lore/A.md")).toBe("players");
    expect(rule("01_Lore/Old/Older/A.md")).toBe("players");
    expect(rule("01_Lore/Secret/A.md")).toBe("dm");
    expect(rule("01_Lore/Secret/Deep/A.md")).toBe("dm");
    expect(rule("01_Lore/Secret/Known/A.md")).toBe("players");
    expect(rule("03_Entities/A.md")).toBe("skip");
    expect(rule("03_Entities/Known/A.md")).toBe("players");
    // A folder is its whole name, and a note's own name is no folder.
    expect(rule("01_Lore Old/A.md")).toBe("dm");
    expect(vaultFolderRule({ "05_New/A.md": "players" })("05_New/A.md")).toBe("dm");
  });

  it("is DM only for a folder that is new, renamed, or was never chosen for", () => {
    const rule = vaultFolderRule({ Old_Name: "players" });
    for (const p of ["01_Lore/A.md", "02_Regions/A.md", "New_Name/A.md"])
      expect(rule(p)).toBe("dm");
    expect(rule("A.md")).toBe("skip");
  });

  it.each([undefined, null, "players", 7, ["01_Lore"], { "01_Lore": null }, { "01_Lore": true },
    { "01_Lore": "Players" }, { "01_Lore": "player" }, { "01_Lore": { sees: "players" } }, { "": "players" },
  ])("is DM only when the setting is missing or damaged, case %#", (saved) => {
    expect(vaultFolderRule(saved)("01_Lore/A.md")).toBe("dm");
  }); // prettier-ignore

  it("doesn't fall back to the folder above when the closest choice is damaged", () => {
    expect(vaultFolderRule({ a: "players", "a/b": "?" })("a/b/N.md")).toBe("dm");
  });

  it("reads one folder written in two ways, and takes what shows least", () => {
    const e = "Édric";
    expect(vaultFolderRule({ [`01_lore\\${e.normalize("NFD")}/`]: "players" })(`01_LORE/${e}/A.md`)).toBe("players"); // prettier-ignore
    for (const [a, b] of [["players", "dm"], ["dm", "players"]]) {
      expect(vaultFolderRule({ "01_Lore": a, "01_lore": b })("01_Lore/A.md")).toBe("dm");
    } // prettier-ignore
  });

  it("never reads the DM's own folders, whatever was chosen", () => {
    const rule = vaultFolderRule({ "10_DMNotesAndSecrets": "players", "01_Lore/_dm": "players", "01_Lore": "players" }); // prettier-ignore
    expect(rule("10_DMNotesAndSecrets/A.md")).toBe("skip");
    expect(rule("01_Lore/_dm/A.md")).toBe("skip");
  });
});

it("copies no picture out of a folder that isn't read or that nobody chose for", () => {
  const skipped = pictureSkipped({ "03_Entities": "dm", Art: "skip" });
  expect(skipped("03_Entities/pip.png")).toBe(false);
  for (const p of ["Art/x.png", "Plans/lair.png", "x.png"]) expect(skipped(p)).toBe(true);
});

describe("the choices", () => {
  it("start as Sync worked before there were any", () => {
    const folders = ["01_Lore", "03_Entities", "Sketches", "02_Regions"];
    expect(firstFolderChoices(folders, (f) => f !== "Sketches" && f !== "02_Regions")).toEqual({
      "01_Lore": "players",
      "03_Entities": "dm",
      Sketches: "skip",
      "02_Regions": "skip",
    });
  });

  it("change one folder, however it was written, and can be taken away", () => {
    const next = withFolderChoice({ "01_lore": "players", b: "dm" }, "01_Lore", "dm");
    expect(next).toEqual({ b: "dm", "01_Lore": "dm" });
    expect(chosenFor(next, "01_LORE")).toBe("dm");
    expect(withFolderChoice(next, "01_Lore", null)).toEqual({ b: "dm" });
  });
});
