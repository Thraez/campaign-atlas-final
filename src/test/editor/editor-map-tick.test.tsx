// The tick that shows or hides a city on a map, for one campaign.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MapState } from "@/atlas/content/schemaV2";
import { checkSourceTexts, type SourceSet } from "@/atlas/content/v2SourceSet";
import { Toaster } from "@/components/ui/sonner";
import EditorPage from "@/editor/EditorPage";
import * as c from "@/editor/model/commands";
import {
  comesAlone,
  hiddenWords,
  mapSetting,
  planHideMap,
  planShowMap,
  whatHides,
} from "@/editor/model/showMap";
import { setBelongsTo } from "@/editor/model/noteCommands";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { runCommand, TEST_NOTES, testSet } from "../helpers/editorSet";

vi.mock("@/atlas/canvas/AtlasCanvas", () => ({ AtlasCanvas: () => null }));

const B = "brindlecross";
const Q = "quessaly-world";
const hideMap = (set: SourceSet, campaign: string, map: string) =>
  planHideMap({ set, notes: TEST_NOTES }, campaign, map).command;
const why = (set: SourceSet, campaign: string, map: string) =>
  campaignVerdicts(set, TEST_NOTES, campaign).map(map);
const plan = (set: SourceSet, campaign: string, map: string, notes = TEST_NOTES) => {
  const p = planShowMap({ set, notes, isPublic: false }, campaign, map);
  if ("why" in p) throw new Error(p.why);
  return p;
};

describe("hiding a map", () => {
  const start = (level: "player" | "rumor", state: MapState) =>
    runCommand(
      runCommand(testSet(), c.setVisibility({ kind: "map", mapId: B }, "main", level)),
      c.setMapState("main", B, state),
    );

  it("comes back as it was: a rumour, fog and its shapes, and no other campaign changes", () => {
    const shape: [number, number][] = [
      [0, 0],
      [50, 0],
      [50, 50],
    ];
    const painted = (set: SourceSet) => runCommand(set, c.paintFog("main", B, [shape], "reveal"));
    for (const was of [
      start("player", "open"),
      start("rumor", "open"),
      // Fog over all of it, with no shape to say so.
      start("player", "fogged"),
      painted(start("player", "fogged")),
      painted(start("rumor", "fogged")),
    ]) {
      const off = runCommand(was, hideMap(was, "main", B));
      expect(why(off, "main", B)).not.toBeNull();
      expect(mapSetting(off, "sandbox", B)).toEqual(mapSetting(was, "sandbox", B));
      expect(off.campaigns.get("sandbox")).toBe(was.campaigns.get("sandbox"));
      expect(c.findMap(off, B)!.map.pins).toBe(c.findMap(was, B)!.map.pins);
      const back = runCommand(off, plan(off, "main", B).command);
      expect(mapSetting(back, "main", B)).toEqual(mapSetting(was, "main", B));
      expect(back.campaigns.get("main")!.maps[B]).toEqual(was.campaigns.get("main")!.maps[B]);
    }
  });

  it("keeps a rumour under fog that has no shape yet", () => {
    const was = start("rumor", "fogged");
    const back = runCommand(
      runCommand(was, hideMap(was, "main", B)),
      plan(runCommand(was, hideMap(was, "main", B)), "main", B).command,
    );
    expect(mapSetting(back, "main", B)).toEqual({ on: true, fogged: true, rumor: true });
    expect(back.campaigns.get("main")!.maps[B]).toEqual({ state: "fogged", reveals: [] });
  });

  it("says when the rumour is lost: an open map with fog shapes from before", () => {
    const was = runCommand(
      runCommand(
        start("rumor", "fogged"),
        c.paintFog(
          "main",
          B,
          [
            [
              [0, 0],
              [50, 0],
              [50, 50],
            ],
          ],
          "reveal",
        ),
      ),
      c.setMapState("main", B, "open"),
    );
    const p = planHideMap({ set: was, notes: TEST_NOTES }, "main", B);
    expect(p.forgetsRumor).toBe(true);
    expect(hiddenWords(p)).toContain("comes back as plain Players, not as a rumour");
    const off = runCommand(was, p.command);
    const back = runCommand(off, plan(off, "main", B).command);
    expect(mapSetting(back, "main", B)).toEqual({ on: true, fogged: false, rumor: false });
  });

  it("names the notes still found, also of a map inside it, and not one seen elsewhere", () => {
    const set = testSet();
    const found = (s: SourceSet, map: string, notes = TEST_NOTES) =>
      planHideMap({ set: s, notes }, "main", map).found;
    expect(found(set, B)).toEqual(["gilda-moth"]);
    expect(found(set, "oskmark")).toEqual(
      expect.arrayContaining(["gilda-moth", "haskel-thimbleby"]),
    );
    const pinned = runCommand(
      runCommand(set, c.addPin(Q, "gilda-moth", [20, 20])),
      c.setVisibility(
        { kind: "pin", mapId: Q, index: c.findMap(set, Q)!.map.pins!.length },
        "main",
        "player",
      ),
    );
    expect(found(pinned, B)).toEqual([]);
    const hidden = TEST_NOTES.map((n) => ({ ...n, visibility: "dm" as const, secret: true }));
    expect(found(set, B, hidden)).toEqual([]);
    // The note of an area on it is found just as well.
    const area = runCommand(
      set,
      c.addRegion(
        B,
        "docks",
        "The Docks",
        [
          [10, 10],
          [90, 10],
          [90, 90],
        ],
        new Set(),
      ),
    );
    const tied = runCommand(area, c.updateRegion(B, "docks", { entityId: "mossbeck-well" }));
    expect(found(tied, B)).toEqual(["gilda-moth", "mossbeck-well"]);
  });

  it("names a note that only belongs to a map inside it", () => {
    const set = testSet();
    const loose = { ...TEST_NOTES[0], id: "old-tale", title: "Old tale", path: "quessaly/old.md" };
    const notes = [...TEST_NOTES, loose];
    const found = (s: SourceSet, all = notes) =>
      planHideMap({ set: s, notes: all }, "main", "oskmark").found;
    expect(found(set)).not.toContain("Old tale");
    const tied = runCommand(set, setBelongsTo(loose, [B]));
    expect(found(tied)).toContain("Old tale");
    const secret = { ...loose, visibility: "dm" as const, secret: true };
    expect(found(tied, [...TEST_NOTES, secret])).not.toContain("Old tale");
  });

  it("keeps a rumour on an open map with an empty list of fog shapes", () => {
    const was = runCommand(testSet(), (s) =>
      c.withCampaignMap(
        c.setVisibility({ kind: "map", mapId: B }, "main", "rumor")(s),
        "main",
        B,
        () => ({ state: "open", reveals: [] }),
      ),
    );
    const p = planHideMap({ set: was, notes: TEST_NOTES }, "main", B);
    expect(p.forgetsRumor).toBe(false);
    const off = runCommand(was, p.command);
    const back = runCommand(off, plan(off, "main", B).command);
    expect(mapSetting(back, "main", B)).toEqual({ on: true, fogged: false, rumor: true });
    expect(back.campaigns.get("main")!.maps[B]).toEqual({ state: "open" });
  });

  it("names a clash it makes with something players still see", () => {
    const notes = [
      ...TEST_NOTES,
      { ...TEST_NOTES[0], id: "old-tale", title: "Brindlecross", path: "quessaly/old-tale.md" },
    ];
    const p = planHideMap({ set: testSet(), notes }, "main", B);
    expect(p.clashes).toEqual(["brindlecross"]);
    expect(hiddenWords(p)).toContain('also called "brindlecross". Publishing stops');
    expect(planHideMap({ set: testSet(), notes: TEST_NOTES }, "main", B).clashes).toEqual([]);
  });
});

it("says of maps judged together what each says alone", () => {
  const set = testSet();
  for (const campaign of set.atlas.campaigns) {
    const inside = c.allMaps(set).flatMap(({ map }) => (map.parent === "oskmark" ? [map.id] : []));
    const all = whatHides(set, TEST_NOTES, campaign, inside);
    expect(all.size).toBe(3);
    for (const id of inside) {
      const p = planShowMap({ set, notes: TEST_NOTES, isPublic: false }, campaign, id);
      expect(all.get(id)).toBe("why" in p ? p.why : null);
    }
  }
});

/** The live atlas as it was when its towns came in (R-125), but smaller: towns on a land, hidden, without pins. */
const town = (id: string, x: number) => `  - id: ${id}
    name: ${id}
    width: 2048
    height: 1536
    visibility: dm
    parent: edoran
    frame: { x: ${x}, y: 353, width: 76, height: 57, rotation: 0 }
    enterZoom: 3.81
    layers:
      - { id: base, src: images/${id}.jpg, x: 0, y: 0, width: 2048, height: 1536 }
    scale: { unitsPerPixel: 0.07, unitLabel: mi }
    zoom: { min: -1.5, max: 2 }
`;
const TOWNS = new Map([
  [
    "_atlas/atlas.yaml",
    `schemaVersion: 2
ocean: { width: 20000, height: 15000, sea: default }
worlds: [deep]
campaigns: [main]
onOcean:
  - { map: edoran, x: 100, y: 100, scale: 3.8, rotation: 0 }
`,
  ],
  [
    "_atlas/campaigns/main.yaml",
    "id: main\nname: Deep\nnotes: vault\nmaps:\n  edoran:\n    state: open\n",
  ],
  [
    "deep/_atlas/world.yaml",
    `schemaVersion: 2
world:
  id: deep
  name: Deep
maps:
  - id: edoran
    name: Edoran
    width: 1448
    height: 1086
    visibility: { main: player }
    layers:
      - { id: base, src: images/edoran.jpg, x: 0, y: 0, width: 1448, height: 1086 }
    scale: { unitsPerPixel: 1.9, unitLabel: mi }
    zoom: { min: -2, max: 4 }
${town("xhalteah", 481)}${town("dustbank", 700)}`,
  ],
]);

it("shows a town like Xhalteah with one tick, and the other stays hidden", () => {
  const read = checkSourceTexts(TOWNS);
  if (read.ok === false) throw new Error(JSON.stringify(read.issues));
  const p = plan(read.set, "main", "xhalteah", []);
  expect(comesAlone(p)).toBe(true);
  const after = runCommand(read.set, p.command);
  const v = campaignVerdicts(after, [], "main");
  expect(v.map("xhalteah")).toBeNull();
  expect(v.map("dustbank")).not.toBeNull();
  expect(whatHides(after, [], "main", ["dustbank"]).get("dustbank")).toBeNull();
  expect(hiddenWords(planHideMap({ set: after, notes: [] }, "main", "xhalteah"))).toBe("");
});

describe("in the editor", () => {
  const FILES = [
    "_atlas/atlas.yaml",
    "_atlas/campaigns/main.yaml",
    "_atlas/campaigns/sandbox.yaml",
    "quessaly/_atlas/world.yaml",
    "skerrow/_atlas/world.yaml",
  ];
  /** `change` rewrites a file before the editor reads it. */
  const start = async (map: string, change = (_file: string, text: string) => text) => {
    const one = !change("_atlas/atlas.yaml", "  - sandbox\n");
    const files = FILES.filter((f) => !one || !f.endsWith("sandbox.yaml"));
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("/source")) {
        return Response.json({
          hosting: "private",
          folders: [],
          files: files.map((p) => {
            const text = change(p, fs.readFileSync(path.join("content-next", p), "utf8"));
            return { path: p, text, hash: createHash("sha256").update(text).digest("hex") };
          }),
        });
      }
      if (url.includes("/notes")) return Response.json({ notes: TEST_NOTES });
      return Response.json({ images: [], audio: [], unusableAudio: [] });
    });
    render(
      <>
        <EditorPage />
        <Toaster />
      </>,
    );
    await screen.findByRole("navigation", { name: "Tasks" });
    await goTo(map);
  };
  const goTo = async (map: string) => {
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const box = await screen.findByRole("combobox", { name: /^Find a map/ });
    fireEvent.change(box, { target: { value: map } });
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter" });
    });
    await screen.findByRole("region", { name: map });
  };
  afterEach(() => {
    toast.dismiss();
    vi.unstubAllGlobals();
    localStorage.clear();
  });
  const box = (name: string) => screen.getByRole<HTMLInputElement>("checkbox", { name });
  const is = (name: string, on: boolean) => waitFor(() => expect(box(name).checked).toBe(on));
  const click = async (el: HTMLElement) => {
    await act(async () => {
      fireEvent.click(el);
    });
  };
  /** Without its pin nothing comes out with Brindlecross. */
  const noPin = (_file: string, text: string) =>
    text.replace(/^ +pins:\n +- \{ note: gilda-moth.*\n/m, "");

  it("ticks and unticks a city for one campaign, each one step to undo", async () => {
    await start("Oskmark", noPin);
    await is("Lantern Road sees Brindlecross", true);
    expect(box("Sandbox sees Brindlecross").checked).toBe(false);

    await click(box("Sandbox sees Brindlecross"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await is("Sandbox sees Brindlecross", true);
    await is("Lantern Road sees Brindlecross", true);

    await click(box("Lantern Road sees Brindlecross"));
    await is("Lantern Road sees Brindlecross", false);
    await is("Sandbox sees Brindlecross", true);

    await click(screen.getByRole("button", { name: "Undo: Hide Brindlecross from Lantern Road" }));
    await is("Lantern Road sees Brindlecross", true);
    await click(screen.getByRole("button", { name: "Undo: Show Brindlecross to Sandbox" }));
    await is("Sandbox sees Brindlecross", false);
  });

  it("asks first when more comes out, and the city's own panel has the same tick", async () => {
    await start("Brindlecross");
    await click(box("Lantern Road sees Brindlecross"));
    await is("Lantern Road sees Brindlecross", false);
    await screen.findByText(
      "Brindlecross is hidden from Lantern Road. Players can still find by search or a link: gilda-moth. Set such a note to DM only if they shouldn't read it.",
    );
    await goTo("Oskmark");
    await is("Lantern Road sees Brindlecross", false);

    await click(box("Lantern Road sees Brindlecross"));
    const asks = await screen.findByRole("alertdialog", {
      name: "Show Brindlecross to Lantern Road?",
    });
    within(asks).getByText("gilda-moth");
    await click(within(asks).getByRole("button", { name: "Keep it hidden" }));
    expect(box("Lantern Road sees Brindlecross").checked).toBe(false);

    await click(box("Lantern Road sees Brindlecross"));
    await click(await screen.findByRole("button", { name: "Show it to Lantern Road" }));
    await is("Lantern Road sees Brindlecross", true);
    await click(screen.getByRole("button", { name: "Undo: Show Brindlecross to Lantern Road" }));
    await is("Lantern Road sees Brindlecross", false);
  });

  it("can't be ticked while something else hides it, and says what", async () => {
    await start("Oskmark");
    const tallowford = box("Sandbox sees Tallowford");
    expect(tallowford.checked).toBe(false);
    expect(tallowford).toBePartiallyChecked();
    expect(tallowford).toHaveAccessibleDescription(
      "Set to be seen, but still hidden. Fog covers its place on the map it sits in. Players get it once that is gone. Clear the box to keep it hidden.",
    );
    // Cleared, it stays hidden when the fog goes; until then it can't be ticked, but can be reached.
    await click(tallowford);
    await waitFor(() =>
      expect(box("Sandbox sees Tallowford")).toHaveAccessibleDescription(
        "Can't be shown yet. Fog covers its place on the map it sits in.",
      ),
    );
    const off = box("Sandbox sees Tallowford");
    expect(off).not.toBePartiallyChecked();
    expect(off).toHaveAttribute("aria-disabled", "true");
    expect(off.disabled).toBe(false);
    await click(off);
    expect(box("Sandbox sees Tallowford").checked).toBe(false);
    screen.getByRole("button", { name: "Undo: Hide Tallowford from Sandbox" });
    // The map round them goes: so do they, each with its own setting as it was.
    await click(box("Lantern Road sees Oskmark"));
    const b = () => box("Lantern Road sees Brindlecross");
    await waitFor(() => expect(b()).toBePartiallyChecked());
    expect(b().checked).toBe(false);
    expect(b()).toHaveAccessibleDescription(
      /^Set to be seen, but still hidden\. The map it sits in is hidden from this campaign\./,
    );
  });

  it("says fog and a rumour, and has one plain tick with a single campaign", async () => {
    await start("Quessaly", (file, text) => {
      if (file.endsWith("atlas.yaml")) return text.replace(/^.*- sandbox\n/m, "");
      if (file.endsWith("main.yaml"))
        return text.replace(/oskmark:\n +state: open/, "oskmark:\n    state: fogged");
      return text.replace(/, sandbox: \w+/g, "").replace(/\{ sandbox: player \}/g, "dm");
    });
    await is("Players see Oskmark", true);
    expect(box("Players see Oskmark")).toHaveAccessibleDescription("They see it with fog.");
    await goTo("Oskmark");
    fireEvent.change(screen.getByLabelText("Lantern Road: who sees it"), {
      target: { value: "rumor" },
    });
    await waitFor(() =>
      expect(box("Players see Oskmark")).toHaveAccessibleDescription(
        "They see it as a rumour, with fog.",
      ),
    );
  });
});
