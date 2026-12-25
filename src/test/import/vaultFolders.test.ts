/** The one rule for who gets a vault folder's notes (R-118): when unsure, nobody. */
import { describe, expect, it } from "vitest";
import { lostSkips } from "@/atlas/import/ignoreRules";
import {
  chosenFor,
  firstFolderChoices,
  lostHidingChoices,
  pictureFolder,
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

describe("while a hiding choice names a folder that is gone", () => {
  const saved = { Lore: "players", "Lore/Plans": "dm", "Lore/Own": "players", "Lore/Own/In": "dm" };
  const now = { folders: ["Lore", "Lore/Own"], shown: ["Lore/Old/A.md", "Lore/Own/Deep/B.md"] };
  const rule = vaultFolderRule(saved, now);

  it("shows the notes of folders that have a choice or were for players before, and no others", () => {
    for (const p of ["Lore/A.md", "Lore/Old/C.md", "Lore/Own/C.md", "Lore/Own/Deep/C.md"])
      expect(rule(p)).toBe("players");
    for (const p of ["Lore/Schemes/A.md", "Lore/Old/Schemes/A.md", "Lore/Own/Schemes/A.md"])
      expect(rule(p)).toBe("dm");
    expect(vaultFolderRule({ Lore: "players", "Lore/In/Own": "players", X: "dm" }, { folders: ["Lore"], shown: ["Lore/In/Own/A.md"] })("Lore/In/B.md")).toBe("dm"); // prettier-ignore
    expect(lostHidingChoices(saved, now.folders)).toEqual(["Lore/Plans", "Lore/Own/In"]);
  });

  it("copies no picture out of the others", () => {
    expect(pictureFolder(saved, now)("Lore/Schemes/lair.png")).toBe("unsure");
    expect(pictureFolder(saved, now)("Lore/oath.png")).toBe("players");
  });

  it("does the same for a lost folder under Never read", () => {
    const at = (lostSkips: string[]) =>
      vaultFolderRule({ Lore: "players" }, { folders: ["Lore"], shown: [], lostSkips });
    expect(at(["Lore/Plots"])("Lore/Schemes/A.md")).toBe("dm");
    expect(at([])("Lore/Schemes/A.md")).toBe("players");
    const paths = ["Lore", "Lore/Old Plans", "Lore/Raid.md"];
    const there = ["lore/old plans/", "Old Plans", "raid", "Lore/**", "**/Old Plans/**"];
    const never = ["*draft*.md", "Gone.md", "gone.png", "*/x/**", " "];
    expect(lostSkips([...there, ...never], paths)).toEqual([]);
    const gone = ["Lore/Plots", "Lore\\Plots\\", "Plots/**", "Lore/Plots/*.md", "Mr.Vane"];
    expect(lostSkips(gone, paths)).toEqual(gone);
  });

  it("is as before once every hidden folder is there", () => {
    const all = { folders: ["lore", "LORE/plans", "Lore/Own", "Lore/Own/In"], shown: [] };
    expect(vaultFolderRule(saved, all)("Lore/New/A.md")).toBe("players");
  });
});

it("copies no picture out of a folder that isn't read or that nobody chose for", () => {
  const folder = pictureFolder({ "03_Entities": "dm", Art: "skip" });
  expect(folder("03_Entities/pip.png")).toBe("dm");
  for (const p of ["Art/x.png", "Plans/lair.png", "x.png"]) expect(folder(p)).toBe("skip");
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
    // What the world's own notes remember goes before the ticks, which may be another world's.
    const synced = { "01_lore": "dm", Sketches: "players" } as const;
    expect(firstFolderChoices(folders, (f) => f === "03_Entities", synced)).toEqual({
      "01_Lore": "dm",
      "03_Entities": "dm",
      Sketches: "players",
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
