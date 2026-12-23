// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { checkSourceTexts, type SourceSet } from "@/atlas/content/v2SourceSet";
import { ApiError, type EditorApi, type FileWrite } from "@/editor/api";
import * as c from "@/editor/model/commands";
import { buildEditorTree } from "@/editor/model/tree";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { EditorStore } from "@/editor/store";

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
    upload: async (world, file) => ({
      path: `${world}/_atlas/images/${file.name}`,
      src: `images/${file.name}`,
      hash: "img",
      width: 800,
      height: 400,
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

describe("maps", () => {
  it("adds a map inside another, hidden from every campaign, and undo trashes its image", async () => {
    await store.upload("skerrow", new File(["x"], "cove.png"));
    expect(store.run("Add map", c.addMap(newMap()))).toBeNull();
    await store.flush();
    const saved = diskSet().worlds.get("skerrow")!.maps[2];
    expect(saved).toMatchObject({ id: "cove", parent: "skerrow-isles", visibility: "dm" });
    // The child's proportions, inside the parent.
    expect(saved.frame!.width / saved.frame!.height).toBeCloseTo(2, 1);
    expect(campaignVerdicts(ready().set, [], "main").map("cove")).not.toBeNull();

    store.undo();
    await store.flush();
    expect(diskSet().worlds.get("skerrow")!.maps).toHaveLength(2);
    expect(server.calls.at(-1)).toBe("trash skerrow/_atlas/images/cove.png");

    store.redo();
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
    store.undo();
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
    store.undo();
    await store.flush();
    expect(ready().set).toBe(before);
    expect(diskSet()).toEqual(before);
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
  });
});

describe("pins, routes and who sees them", () => {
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
    const id = c.newRouteId(ready().set, "Gull Road");
    expect(id).toBe("gull-road-2");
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
    store.run("R", c.moveWaypoint("hookhaven", id, 1, [9, 9]));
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
