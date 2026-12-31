// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { oceanFitBox } from "@/atlas/canvas/canvasGeometry";
import { checkSourceTexts, type SourceSet } from "@/atlas/content/v2SourceSet";
import { ApiError, type EditorApi, type FileWrite } from "@/editor/api";
import * as c from "@/editor/model/commands";
import { setWaypoint } from "@/editor/model/mapEdits";
import { addLayer, replaceLayerImage } from "@/editor/model/layers";
import { readNumber } from "@/editor/model/number";
import { buildEditorTree } from "@/editor/model/tree";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { EditorStore } from "@/editor/store";
import { editorNote } from "@/test/helpers/editorNote";

const PATHS = [
  "_atlas/atlas.yaml",
  "_atlas/campaigns/main.yaml",
  "_atlas/campaigns/sandbox.yaml",
  "quessaly/_atlas/world.yaml",
  "skerrow/_atlas/world.yaml",
];
const WORLD = "skerrow/_atlas/world.yaml";
const hash = (t: string) => createHash("sha256").update(t).digest("hex");

/** A server that keeps its files in memory and checks hashes and content as the real one does. */
function fakeServer() {
  const disk = new Map(
    PATHS.map((p) => [p, fs.readFileSync(path.join("content-next", p), "utf8")]),
  );
  const calls: string[] = [];
  const api: EditorApi = {
    source: async () => ({
      hosting: "public",
      folders: ["quessaly", "skerrow"],
      files: [...disk].map(([p, text]) => ({ path: p, text, hash: hash(text) })),
    }),
    notes: async () => [],
    note: async (p) => ({ path: p, text: "", hash: "" }),
    images: async () => [],
    write: vi.fn(async (files: FileWrite[]) => {
      calls.push("write");
      const stale = files.filter((f) => {
        const now = disk.get(f.path);
        return (now === undefined ? null : hash(now)) !== f.baseHash;
      });
      if (stale.length)
        throw new ApiError(
          409,
          "changed",
          stale.map((f) => f.path),
        );
      const next = new Map(disk);
      for (const f of files) {
        if (f.text === null) next.delete(f.path);
        else next.set(f.path, f.text);
      }
      const check = checkSourceTexts(next);
      if (check.ok === false) throw new ApiError(422, check.issues[0].message);
      disk.clear();
      for (const [p, t] of next) disk.set(p, t);
      return files.map((f) => ({ path: f.path, hash: f.text === null ? null : hash(f.text) }));
    }),
    aside: async () => {},
    upload: async (world, file) => ({
      path: `${world}/_atlas/images/${file.name}`,
      src: `images/${file.name}`,
      hash: "img",
      width: 800,
      height: 400,
      bytes: 1000,
    }),
    trash: async (i, restore) => {
      calls.push(`${restore ? "restore" : "trash"} ${i.path}`);
    },
  };
  return { disk, calls, api };
}

let server: ReturnType<typeof fakeServer>;
let store: EditorStore;
const ready = () => {
  const s = store.getState();
  if (s.status !== "ready") throw new Error(JSON.stringify(s));
  return s;
};
const map = (id: string) => c.findMap(ready().set, id)?.map;
const diskSet = (): SourceSet => {
  const r = checkSourceTexts(server.disk);
  if (r.ok === false) throw new Error(r.issues[0].message);
  return r.set;
};

beforeEach(async () => {
  server = fakeServer();
  store = new EditorStore(server.api, async () => "old-img");
  await store.load();
});
afterEach(() => vi.restoreAllMocks());

const newMap = (over: Partial<c.NewMap> = {}): c.NewMap => ({
  id: "cove",
  name: "Cove",
  image: { src: "images/cove.png", width: 800, height: 400 },
  scale: { unitsPerPixel: 1, unitLabel: "mi" },
  where: { kind: "inside", parent: "skerrow-isles" },
  ...over,
});

describe("Keep mine when another window added a campaign", () => {
  it("a campaign that starts hidden there still sees nothing of ours", async () => {
    const other = new EditorStore(server.api, async () => "old-img");
    await other.load();
    other.run("Add", c.addCampaign("third", "Red Tide", null));
    for (const m of ["skerrow-isles", "hookhaven"]) {
      other.run("Find", c.setMapState("third", m, "open"));
    }
    await other.flush();
    const seen = (campaign: string) => {
      const v = campaignVerdicts(diskSet(), [], campaign);
      return ["skerrow-isles", "hookhaven"].filter((m) => v.map(m) === null);
    };
    expect(seen("third")).toEqual([]);

    store.run("Rename", c.updateMap("hookhaven", { name: "Hook" }));
    await store.flush();
    expect(ready().save.kind).toBe("conflict");
    expect(await store.keepMine()).toBeNull();
    expect(ready().save.kind).toBe("saved");
    expect(diskSet().worlds.get("skerrow")!.maps[1].name).toBe("Hook");
    expect(seen("third")).toEqual([]);
    expect(seen("main")).toEqual(["skerrow-isles", "hookhaven"]);
  });
});

describe("saving", () => {
  it("writes only the file a command changed, and keeps its opening comment", async () => {
    const before = new Map(server.disk);
    expect(store.run("Rename", c.updateMap("hookhaven", { name: "Hook" }))).toBeNull();
    expect(ready().save.kind).toBe("saving");
    await store.flush();
    expect(ready().save.kind).toBe("saved");
    expect(store.hasUnsaved()).toBe(false);
    for (const p of PATHS) {
      if (p !== WORLD) expect(server.disk.get(p)).toBe(before.get(p));
    }
    expect(server.disk.get(WORLD)).toMatch(/^# R-16 v2 test world, world 2/);
    expect(diskSet().worlds.get("skerrow")!.maps[1].name).toBe("Hook");
  });

  it("changes nothing else in the file: the same content reads back", async () => {
    store.run("Rename", c.updateMap("oskmark", { name: "X" }));
    store.run("Rename", c.updateMap("oskmark", { name: "Oskmark" }));
    const original = checkSourceTexts(new Map(server.disk));
    await store.flush();
    if (original.ok === false) throw new Error();
    expect(diskSet()).toEqual(original.set);
  });

  it("sends a change made during a save with the next one", async () => {
    store.run("A", c.updateMap("hookhaven", { name: "A" }));
    const first = store.flush();
    store.run("B", c.updateMap("hookhaven", { name: "B" }));
    await first;
    await store.flush();
    expect(diskSet().worlds.get("skerrow")!.maps[1].name).toBe("B");
    expect(ready().save.kind).toBe("saved");
  });

  it("says when a save fails, keeps the change and saves it on retry", async () => {
    vi.mocked(server.api.write).mockRejectedValueOnce(new ApiError(0, "offline"));
    store.run("A", c.updateMap("hookhaven", { name: "A" }));
    await store.flush();
    expect(ready().save).toEqual({ kind: "failed", message: "offline" });
    expect(store.hasUnsaved()).toBe(true);
    await store.flush();
    expect(ready().save.kind).toBe("saved");
    expect(diskSet().worlds.get("skerrow")!.maps[1].name).toBe("A");
  });

  it("refuses a command whose result would not build, and changes nothing", () => {
    const before = ready().set;
    expect(store.run("Bad", c.nestMap("skerrow-isles", "hookhaven"))).toMatch(/can't go inside/);
    expect(store.run("Bad", c.nestMap("hookhaven", "oskmark"))).toMatch(/same world/);
    expect(ready().set).toBe(before);
    expect(ready().undo).toBeNull();
  });
});

describe("a file changed on disk", () => {
  const outside = () => {
    const p = "_atlas/campaigns/main.yaml";
    server.disk.set(p, server.disk.get(p)!.replace("Lantern Road", "Lantern Way"));
    server.disk.set(WORLD, server.disk.get(WORLD)!.replace("name: Hookhaven", "name: Theirs"));
  };

  it("stops saving; Reload takes the disk's version", async () => {
    outside();
    store.run("A", c.updateMap("hookhaven", { name: "Mine" }));
    await store.flush();
    expect(ready().save).toEqual({ kind: "conflict", paths: [WORLD] });
    await store.reload();
    expect(map("hookhaven")!.name).toBe("Theirs");
    expect(ready().save.kind).toBe("saved");
  });

  it("Keep mine writes ours and leaves the other changed file as it is on disk", async () => {
    outside();
    store.run("A", c.updateMap("hookhaven", { name: "Mine" }));
    await store.flush();
    expect(await store.keepMine()).toBeNull();
    expect(ready().save.kind).toBe("saved");
    expect(diskSet().worlds.get("skerrow")!.maps[1].name).toBe("Mine");
    expect(diskSet().campaigns.get("main")!.name).toBe("Lantern Way");
    expect(ready().set.campaigns.get("main")!.name).toBe("Lantern Way");
  });

  it("Keep mine never deletes a file it doesn't know, even beside a broken one", async () => {
    server.disk.set(
      "_atlas/campaigns/extra.yaml",
      "id: extra\nname: Extra\nnotes: vault\nmaps: {}\n",
    );
    server.disk.set(WORLD, "maps: [");
    store.run("A", c.updateMap("hookhaven", { name: "Mine" }));
    await store.flush();
    await store.keepMine();
    expect(server.disk.has("_atlas/campaigns/extra.yaml")).toBe(true);
    expect(ready().save.kind).toBe("failed");
  });
});

describe("coming back to the window", () => {
  const p = "_atlas/campaigns/main.yaml";
  const outside = () =>
    server.disk.set(p, server.disk.get(p)!.replace("Lantern Road", "Lantern Way"));

  it("takes the notes as they are now, and leaves the rest alone when nothing changed", async () => {
    const before = ready().set;
    server.api.notes = async () => [editorNote({ id: "n", world: "skerrow" })];
    await store.refresh();
    expect(ready().notes).toHaveLength(1);
    expect(ready().set).toBe(before);
    expect(ready().save.kind).toBe("saved");
    // A note that can't be read just now doesn't empty the list.
    server.api.notes = async () => Promise.reject(new ApiError(500, "bad note"));
    await store.refresh();
    expect(ready().notes).toHaveLength(1);
  });

  /** So there is a step to undo, which what is on disk would take away. */
  const change = async () => {
    store.run("A", c.updateMap("hookhaven", { name: "A" }));
    await store.flush();
  };

  it("says a file changed on disk; Reload takes it", async () => {
    await change();
    outside();
    await store.refresh();
    expect(ready().save).toEqual({ kind: "conflict", paths: [p] });
    await store.reload();
    expect(ready().set.campaigns.get("main")!.name).toBe("Lantern Way");
  });

  it("Keep mine puts our version back", async () => {
    await change();
    outside();
    await store.refresh();
    expect(await store.keepMine()).toBeNull();
    expect(ready().save.kind).toBe("saved");
    expect(diskSet().campaigns.get("main")!.name).toBe("Lantern Road");
  });

  it("isn't fooled by our own save", async () => {
    store.run("A", c.updateMap("hookhaven", { name: "A" }));
    await Promise.all([store.refresh(), store.flush()]);
    expect(ready().save.kind).toBe("saved");
    await store.refresh();
    expect(ready().save.kind).toBe("saved");
  });
});

describe("maps", () => {
  it("dropping a map on the map it is already in changes nothing", () => {
    const before = ready().set;
    expect(store.run("Move", c.nestMap("hookhaven", "skerrow-isles"))).toBeNull();
    expect(ready().set).toBe(before);
    expect(ready().undo).toBeNull();
  });

  it("adds a map inside another, hidden from every campaign, and undo trashes its image", async () => {
    await store.upload("skerrow", new File(["x"], "cove.png"));
    expect(store.run("Add map", c.addMap(newMap()))).toBeNull();
    await store.flush();
    const saved = diskSet().worlds.get("skerrow")!.maps[2];
    expect(saved).toMatchObject({ id: "cove", parent: "skerrow-isles", visibility: "dm" });
    // The child's proportions, inside the parent.
    expect(saved.frame!.width / saved.frame!.height).toBeCloseTo(2, 1);
    expect(campaignVerdicts(ready().set, [], "main").map("cove")).not.toBeNull();

    void store.undo();
    await store.flush();
    expect(diskSet().worlds.get("skerrow")!.maps).toHaveLength(2);
    expect(server.calls.at(-1)).toBe("trash skerrow/_atlas/images/cove.png");

    void store.redo();
    await store.flush();
    expect(server.calls.slice(-2)).toEqual(["restore skerrow/_atlas/images/cove.png", "write"]);
    expect(map("cove")).toBeDefined();
  });

  it("keeps the zoom a map opens at in step with its frame, unless the DM set it", () => {
    store.run("Add map", c.addMap(newMap()));
    const half = () => {
      const f = map("cove")!.frame!;
      return c.setFrame("cove", { ...f, width: f.width / 2, height: f.height / 2 });
    };
    const first = map("cove")!.enterZoom!;
    store.run("Resize", half());
    expect(map("cove")!.enterZoom).toBeCloseTo(first + 1, 1);
    store.run("Set", c.updateMap("cove", { enterZoom: 1 }));
    store.run("Resize", half());
    expect(map("cove")!.enterZoom).toBe(1);
  });

  it("adds a new world with its first map, and undo removes its file", async () => {
    const where = { kind: "ocean", world: { id: "farrow", newName: "Farrow" } } as const;
    expect(store.run("Add map", c.addMap(newMap({ where })))).toBeNull();
    await store.flush();
    expect(diskSet().atlas.worlds).toContain("farrow");
    expect(diskSet().atlas.onOcean.map((p) => p.map)).toContain("cove");
    void store.undo();
    await store.flush();
    expect(server.disk.has("farrow/_atlas/world.yaml")).toBe(false);
    expect(ready().save.kind).toBe("saved");
  });

  it("deletes a map with everything inside it and every mention, and undo brings it back", async () => {
    const before = ready().set;
    expect(store.run("Delete", c.deleteMap("quessaly-world"))).toBeNull();
    await store.flush();
    expect(ready().save.kind).toBe("saved");
    expect(diskSet().worlds.get("quessaly")!.maps).toEqual([]);
    expect(Object.keys(diskSet().campaigns.get("main")!.maps)).toEqual([
      "skerrow-isles",
      "hookhaven",
    ]);
    void store.undo();
    await store.flush();
    expect(ready().set).toBe(before);
    expect(diskSet()).toEqual(before);
  });

  it("puts a map's name at one side: saved, shown on the canvas, and undone", async () => {
    const before = server.disk.get(WORLD)!;
    expect(store.run("Move the name", c.updateMap("hookhaven", { nameSide: "left" }))).toBeNull();
    const tree = buildEditorTree(ready().set, (p) => p);
    expect(tree.byId.get("hookhaven")!.map.nameSide).toBe("left");
    await store.flush();
    expect(server.disk.get(WORLD)).toContain("nameSide: left");
    void store.undo();
    await store.flush();
    expect(server.disk.get(WORLD)).toBe(before);
    // It went by what is painted on the map round it.
    store.run("Move the name", c.updateMap("hookhaven", { nameSide: "left" }));
    expect(store.run("Out", c.moveToOcean("hookhaven"))).toBeNull();
    expect(map("hookhaven")).not.toHaveProperty("nameSide");
    // The same for a move to another map.
    store.run("Add map", c.addMap(newMap()));
    store.run("In", c.nestMap("hookhaven", "skerrow-isles"));
    store.run("Move the name", c.updateMap("hookhaven", { nameSide: "left" }));
    expect(store.run("Over", c.nestMap("hookhaven", "cove"))).toBeNull();
    expect(map("hookhaven")).toMatchObject({ parent: "cove" });
    expect(map("hookhaven")).not.toHaveProperty("nameSide");
  });

  it("moves a map out to the ocean and back in", async () => {
    expect(store.run("Out", c.moveToOcean("hookhaven"))).toBeNull();
    expect(map("hookhaven")).not.toHaveProperty("frame");
    expect(store.run("In", c.nestMap("hookhaven", "skerrow-isles"))).toBeNull();
    expect(ready().set.atlas.onOcean.map((p) => p.map)).not.toContain("hookhaven");
    await store.flush();
    expect(ready().save.kind).toBe("saved");
  });

  it("gives the canvas every map, hidden or not, and can leave one out", () => {
    store.run("Hide", c.setVisibility({ kind: "map", mapId: "skerrow-isles" }, "main", "dm"));
    const url = (p: string) => `/img/${p}`;
    const tree = buildEditorTree(ready().set, url);
    expect(tree.byId.size).toBe(8);
    expect(tree.byId.get("hookhaven")!.map.layers[0].src).toBe(
      "/img/skerrow/_atlas/images/hookhaven.png",
    );
    const without = buildEditorTree(ready().set, url, { omit: "skerrow-isles" });
    expect(without.byId.has("skerrow-isles")).toBe(false);
    expect(without.byId.has("hookhaven")).toBe(false);
    // R-96: a map being placed is not drawn, yet the ocean still zooms out as far as it.
    expect(oceanFitBox(without)).toEqual(oceanFitBox(tree));
  });
});

describe("numbers as people type them", () => {
  it.each([
    ["3,000", 3000],
    ["1,234,567.5", 1234567.5],
    ["1.234,5", 1234.5],
    ["12 000", 12000],
    ["2,5", 2.5],
    ["0,125", 0.125],
    ["-4.25", -4.25],
    ["300", 300],
  ])("%s is %d", (text, n) => expect(readNumber(text)).toBe(n));
  it.each(["", "wide", "3 miles", "1,2,3"])("%j is not one", (t) =>
    expect(readNumber(t)).toBeNaN(),
  );
});

describe("pins, routes and who sees them", () => {
  it("refuses a pin label the build would refuse, so saving never gets stuck", async () => {
    const before = ready().set;
    expect(store.run("Name", c.setPinLabel("hookhaven", 0, "The 50%% Inn"))).toMatch(/label/);
    expect(ready().set).toBe(before);
    expect(store.run("Name", c.setPinLabel("hookhaven", 0, "The Inn"))).toBeNull();
    await store.flush();
    expect(ready().save.kind).toBe("saved");
  });

  it("deleting a pin a route stops at keeps the line, for the DM only", () => {
    const pin = map("hookhaven")!.pins![0];
    store.run("Other", c.addPin("hookhaven", pin.note, [7, 8]));
    store.run(
      "R",
      c.addRoute("hookhaven", "walk", { name: "Walk" }, [
        [1, 1],
        [2, 2],
      ]),
    );
    const set = ready().set;
    const world = set.worlds.get("skerrow")!;
    const withStop = {
      ...set,
      worlds: new Map(set.worlds).set("skerrow", {
        ...world,
        maps: world.maps.map((m) =>
          m.id !== "hookhaven"
            ? m
            : {
                ...m,
                routes: m.routes!.map((r) => ({
                  ...r,
                  visibility: "player",
                  waypoints: [[1, 1] as [number, number], { entityId: pin.note }],
                })),
              },
        ),
      }),
    };
    const after = (index: number) =>
      c.findMap(c.deletePin("hookhaven", index)(withStop), "hookhaven")!.map.routes!.at(-1)!;
    expect(after(0)).toMatchObject({
      visibility: "dm",
      waypoints: [
        [1, 1],
        [pin.x, pin.y],
      ],
    });
    // The second pin of the same note isn't the one the route stops at.
    expect(after(1)).toMatchObject({ visibility: "player" });
  });

  it("adds, moves and deletes a pin", () => {
    store.run("Pin", c.addPin("hookhaven", "gilda-moth", [10.04, 20.06]));
    expect(map("hookhaven")!.pins![1]).toEqual({
      note: "gilda-moth",
      x: 10,
      y: 20.1,
      visibility: "dm",
    });
    store.run("Move", c.movePin("hookhaven", 1, [5, 6]));
    expect(map("hookhaven")!.pins![1]).toMatchObject({ x: 5, y: 6 });
    store.run("Delete", c.deletePin("hookhaven", 1));
    expect(map("hookhaven")!.pins).toHaveLength(1);
  });

  it("adds a route with a free id and edits it", async () => {
    const id = c.newRouteId(ready().set);
    expect(id).toBe("route-1");
    expect(store.run("R", c.addRoute("hookhaven", id, { name: "x" }, [[1, 1]]))).toMatch(
      /2 points/,
    );
    store.run(
      "R",
      c.addRoute("hookhaven", id, { name: "Gull Road", mode: "foot" }, [
        [1, 1],
        [2, 2],
      ]),
    );
    store.run("R", setWaypoint("hookhaven", id, 1, [9, 9]));
    store.run("R", c.updateRoute("hookhaven", id, { speed: undefined, color: "#ff0000" }));
    await store.flush();
    expect(ready().save.kind).toBe("saved");
    expect(diskSet().worlds.get("skerrow")!.maps[1].routes![0]).toMatchObject({
      waypoints: [
        [1, 1],
        [9, 9],
      ],
      color: "#ff0000",
      visibility: "dm",
    });
  });

  it("changes one campaign's visibility and leaves the others as they were", () => {
    const at = { kind: "map", mapId: "hookhaven" } as const;
    store.run("Hide", c.setVisibility(at, "main", "dm"));
    // It was one value, `player`, for every campaign.
    expect(map("hookhaven")!.visibility).toEqual({ main: "dm", sandbox: "player" });
    expect(campaignVerdicts(ready().set, [], "main").map("hookhaven")).toMatch(/DM only/);
  });

  it("opens an unfound map for a campaign, and keeps a map's fog shapes", () => {
    expect(campaignVerdicts(ready().set, [], "sandbox").map("skerrow-isles")).toMatch(
      /hasn't found/,
    );
    store.run("Open", c.setMapState("sandbox", "skerrow-isles", "open"));
    expect(campaignVerdicts(ready().set, [], "sandbox").map("skerrow-isles")).toBeNull();
    store.run("Open", c.setMapState("sandbox", "oskmark", "open"));
    store.run("Fog", c.setMapState("sandbox", "oskmark", "fogged"));
    expect(ready().set.campaigns.get("sandbox")!.maps.oskmark.reveals).toHaveLength(1);
  });
});

describe("a map's pictures", () => {
  const BASE = "quessaly/_atlas/images/oskmark.png";
  const upload = (name: string) => store.upload("quessaly", { name } as File);

  it("a replaced picture goes to the trash, and undo brings it back first", async () => {
    const { width, height, layers } = map("oskmark")!;
    const image = { ...(await upload("osk-sharp.png")), width: width * 3, height: height * 3 };
    expect(store.run("Replace", replaceLayerImage("oskmark", layers[0].id, image))).toBeNull();
    await store.flush();
    expect(server.calls).toEqual(["write", `trash ${BASE}`]);
    server.calls.length = 0;
    store.undo();
    await store.flush();
    expect(server.calls).toEqual([
      `restore ${BASE}`,
      "write",
      "trash quessaly/_atlas/images/osk-sharp.png",
    ]);
    expect(
      diskSet()
        .worlds.get("quessaly")!
        .maps.find((m) => m.id === "oskmark"),
    ).toEqual(map("oskmark"));
  });

  it("an added picture follows undo and redo", async () => {
    const image = await upload("roads.png");
    store.run("Add", addLayer("oskmark", "roads", image));
    await store.flush();
    store.undo();
    await store.flush();
    store.redo();
    await store.flush();
    expect(server.calls).toEqual([
      "write",
      "write",
      `trash ${image.path}`,
      `restore ${image.path}`,
      "write",
    ]);
  });
});
