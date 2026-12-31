// @vitest-environment node
/** Bringing an earlier version back, through the store and the real routes. */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { oceanSoundShips } from "@/atlas/content/resolveCampaign";
import { checkSourceTexts } from "@/atlas/content/v2SourceSet";
import type { HistoryApi } from "@/editor/history/api";
import { bringBack } from "@/editor/history/bringBack";
import { differsInWords } from "@/editor/history/differs";
import { outcomeOf, readVersion, type Outcome } from "@/editor/history/restore";
import { shownBy } from "@/editor/history/shown";
import * as c from "@/editor/model/commands";
import { setOceanSound } from "@/editor/model/sound";
import { forgetNote } from "@/editor/model/noteCommands";
import { deleteWorld, renameWorld } from "@/editor/model/world";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { EditorStore } from "@/editor/store";
import { hashOf } from "../../../scripts/atlas/editor-routes/contentRoot";
import { editorServer } from "../helpers/editorServer";
import { ATLAS_FILES, campaignText, FERRY, HARBOUR, historyApiOf, MILLER, noteText, WORLD } from "../helpers/historyAtlas"; // prettier-ignore

const RED = "_atlas/campaigns/red.yaml";
const ATLAS = "_atlas/atlas.yaml";
const MOOR = "moor/_atlas/world.yaml";

let server: ReturnType<typeof editorServer>;
let api: HistoryApi;
let store: EditorStore;
const ready = () => {
  const s = store.getState();
  if (s.status !== "ready") throw new Error(JSON.stringify(s));
  return s;
};
const start = async (files = ATLAS_FILES) => {
  await server?.close();
  server = editorServer(files);
  api = historyApiOf(server);
  store = await opened();
  await api.keep();
};
const opened = async () => {
  const s = new EditorStore(server.api, async (p) => hashOf(fs.readFileSync(server.at(p))));
  await s.load();
  return s;
};
const run = (command: c.Command, notes?: Map<string, string | null>) =>
  expect(store.run("Edit", command, notes)).toBeNull();
/** The oldest version, beside the atlas as it is now. */
const look = async () => {
  await store.flush();
  expect(ready().save).toEqual({ kind: "saved" });
  const now = { set: ready().set, notes: ready().notes };
  const version = readVersion(await api.open((await api.list()).at(-1)!.id), now);
  const what = (...ticked: string[]) => outcomeOf(now, version, new Set(ticked));
  return { now, version, what, line: (p: string) => version.lines.find((l) => l.path === p) };
};
const bring = async (...ticked: string[]) => {
  const { now, what } = await look();
  const out = what(...ticked);
  expect(out).toMatchObject({ problem: null, needs: [] });
  expect(await bringBack(store, api, now, out, "Bring back")).toBeNull();
  expect(ready().save).toEqual({ kind: "saved" });
  return out;
};
const sees = (campaign: string, out: Pick<Outcome, "set" | "notes"> = ready()) =>
  campaignVerdicts(out.set, out.notes, campaign);
/** A second world with one map on the ocean. The miller's pin opens it. */
const withMoor = (heath = "") => ({
  ...ATLAS_FILES,
  [ATLAS]: String(ATLAS_FILES[ATLAS])
    .replace("[vale]", "[vale, moor]")
    .concat("  - { map: heath, x: 500, y: 100, scale: 1, rotation: 0 }\n"),
  [RED]: String(ATLAS_FILES[RED]).replace("maps:\n", "maps:\n  heath: { state: open }\n"),
  [WORLD]: String(ATLAS_FILES[WORLD]).replace(
    "note: miller, x: 10, y: 10,",
    "note: miller, x: 10, y: 10, opensMap: heath,",
  ),
  [MOOR]: `schemaVersion: 2
world: { id: moor, name: The Moor }
maps:
  - { id: heath, name: Heath, width: 10, height: 10, layers: [], scale: { unitsPerPixel: 1, unitLabel: mi }, zoom: { min: -2, max: 3 }${heath} }
`,
});
const pins = (id: string) => c.findMap(ready().set, id)?.map.pins;

beforeEach(() => start());
afterEach(() => server.close());

describe("a note, a pin and a deleted map", () => {
  const edit = async () => {
    await store.openNote(MILLER);
    run((s) => s, new Map([[MILLER, noteText("The Miller", "Changed.")]]));
    run(c.movePin("valley", 0, [90, 90]));
    run(c.deleteMap("harbour"));
    await store.flush();
    expect(server.has(HARBOUR)).toBe(false);
  };

  it("come back in one step after a reload, and Undo takes them away again", async () => {
    await edit();
    store = await opened();
    const { version } = await look();
    expect(version.lines.map((l) => [l.label, l.how])).toEqual([
      ["What Blue Table sees, and its fog", "changed"],
      ["What Red Table sees, and its fog", "changed"],
      ["The Vale: maps, pins, areas and routes", "changed"],
      ["The Miller", "changed"],
    ].sort((a, b) => version.lines.findIndex((l) => l.label === a[0]) - version.lines.findIndex((l) => l.label === b[0]))); // prettier-ignore

    await bring(...version.lines.map((l) => l.path));
    expect((await look()).version.lines).toEqual([]);
    expect(fs.readFileSync(server.at(HARBOUR), "utf8")).toBe("harbour picture");
    expect(server.read(MILLER)).toBe(ATLAS_FILES[MILLER]);
    expect(pins("valley")![0]).toMatchObject({ x: 10, y: 10 });
    expect(sees("red").pin("harbour", 0)).toBeNull();

    expect(await store.undo()).toBeNull();
    await store.flush();
    expect(ready().undo).toBeNull();
    expect(server.has(HARBOUR)).toBe(false);
    expect(server.read(MILLER)).toContain("Changed.");
    expect(pins("valley")![0]).toMatchObject({ x: 90, y: 90 });
    await store.redo();
    await store.flush();
    expect(server.has(HARBOUR)).toBe(true);
  });

  it("also when the map was deleted in this session", async () => {
    await edit();
    await bring(WORLD);
    expect(server.has(HARBOUR)).toBe(true);
    // Its campaigns weren't ticked: they haven't found it.
    expect(sees("red").map("harbour")).not.toBeNull();
  });

  it("says that a map comes back unfound when what a campaign sees doesn't come too", async () => {
    await edit();
    const { what } = await look();
    const alone = what(WORLD);
    expect(alone.tell).toContainEqual(expect.stringMatching(/^Blue Table and Red Table had found/));
    expect([...alone.also].sort()).toEqual(["_atlas/campaigns/blue.yaml", RED]);
    expect(sees("red", alone).map("harbour")).not.toBeNull();
    const files = ["red", "blue"].map((id) => `_atlas/campaigns/${id}.yaml`);
    const all = what(WORLD, ...files);
    expect(all.tell).toEqual([]);
    expect(sees("red", all).map("harbour")).toBeNull();
  });

  it("a pin that opened a map gone since comes back plain (R-83)", async () => {
    await start(withMoor());
    expect(pins("valley")![0].opensMap).toBe("heath");
    run(c.movePin("valley", 0, [90, 90]));
    run(c.deleteMap("heath"));
    expect(pins("valley")![0]).not.toHaveProperty("opensMap");
    const out = await bring(WORLD);
    expect(out.tell).toContain("Some pins open a map that won't be there. They become plain pins.");
    expect(pins("valley")![0]).toMatchObject({ x: 10, y: 10 });
    expect(pins("valley")![0]).not.toHaveProperty("opensMap");
  });

  it("a deleted world comes back with its place, what was found, and the pins that open it", async () => {
    await start(withMoor());
    const before = ready().set;
    run(c.deleteMap("heath"));
    run(deleteWorld("moor", ready().notes));
    const { version } = await look();
    const out = await bring(...version.lines.map((l) => l.path));
    expect(out.tell).toEqual([]);
    expect(ready().set).toEqual(before);
    expect((await look()).version.lines).toEqual([]);
  });

  it("a deleted world comes back alone, and its pin to a map gone since is plain", async () => {
    await start(withMoor(", pins: [{ note: miller, x: 5, y: 5, opensMap: harbour }]"));
    run(c.deleteMap("heath"));
    run(deleteWorld("moor", ready().notes));
    run(c.deleteMap("harbour"));
    const out = await bring(MOOR);
    expect(out.tell).toContain("Some pins open a map that won't be there. They become plain pins.");
    expect(ready().set.atlas.worlds).toEqual(["vale", "moor"]);
    expect(ready().set.atlas.onOcean).toContainEqual(
      expect.objectContaining({ map: "heath", x: 500 }),
    );
    expect(pins("heath")).toHaveLength(1);
    expect(pins("heath")![0]).not.toHaveProperty("opensMap");
  });

  it("the atlas as it was before is an earlier version too", async () => {
    await edit();
    const before = (await api.list()).length;
    await bring(MILLER);
    const versions = await api.list();
    expect(versions).toHaveLength(before + 1);
    const { files } = await api.open(versions[0].id);
    expect(files).toMatchObject([{ path: MILLER, text: noteText("The Miller", "Changed.") }]);
  });

  it("a map whose picture is gone for good comes back without one, and says so", async () => {
    await edit();
    // The trash keeps it for 30 days.
    fs.rmSync(path.join(server.root, ".local-atlas"), { recursive: true });
    store = await opened();
    const { line, what } = await look();
    expect(line(WORLD)).toMatchObject({ blocked: null, bare: ["Harbour"] });
    expect(what(MILLER).tell).toEqual([]);
    const out = await bring(WORLD, RED);
    expect(out.tell.join()).toContain("The picture of Harbour is gone for good.");
    expect(pins("harbour")).toHaveLength(1);
    expect(server.has(HARBOUR)).toBe(false);
  });

  it("nothing happens when the atlas changed after the DM looked", async () => {
    await edit();
    const { now, what } = await look();
    const out = what(WORLD);
    run(c.updateMap("valley", { name: "Other" }));
    expect(await bringBack(store, api, now, out, "Bring back")).toContain("changed");
    expect(server.has(HARBOUR)).toBe(false);
    expect(ready().undo).toBe("Edit");
  });
});

describe("files that belong together", () => {
  it("a deleted note comes back without its pin, or both do", async () => {
    await store.openNote(FERRY);
    const ferry = ready().notes.find((n) => n.path === FERRY)!;
    run(forgetNote(ferry), new Map([[FERRY, null]]));
    const { what, line } = await look();
    expect(line(FERRY)).toMatchObject({ label: "The Ferry", how: "deleted", blocked: null });
    // Its pin would point at nothing.
    expect(what(WORLD).needs).toEqual([FERRY]);
    await bring(WORLD, FERRY);
    expect(server.read(FERRY)).toBe(ATLAS_FILES[FERRY]);
    expect(pins("harbour")).toHaveLength(1);
    expect(server.has("vale/archive/ferry.md")).toBe(false);
  });

  it("a note added since goes to the archive, and its pins go too", async () => {
    const path = "vale/npcs/new.md";
    run(c.addPin("valley", "new", [5, 5]), new Map([[path, noteText("New", "Hello.")]]));
    const out = (await look()).what(path);
    expect(out.tell).toEqual(['The pins of "New" go too.']);
    expect(out.removes).toEqual(["New"]);
    await bring(path);
    expect(server.has(path)).toBe(false);
    expect(server.has("vale/archive/new.md")).toBe(true);
    expect(pins("valley")!.map((p) => p.note)).toEqual(["miller"]);
  });

  it("a note that moved to another folder comes back only without its new place", async () => {
    fs.renameSync(server.at(MILLER), server.at("vale/places/miller.md"));
    store = await opened();
    const { what } = await look();
    expect(what(MILLER).needs).toEqual(["vale/places/miller.md"]);
    await bring(MILLER, "vale/places/miller.md");
    expect(
      ready()
        .notes.filter((n) => n.id === "miller")
        .map((n) => n.path),
    ).toEqual([MILLER]);
  });

  it("a world made since goes with its place on the ocean", async () => {
    const image = { src: "images/isle.png", width: 50, height: 50 };
    server.put("isles/_atlas/images/isle.png", "isle");
    run(
      c.addMap({
        id: "isle",
        name: "Isle",
        image,
        scale: { unitsPerPixel: 1, unitLabel: "mi" },
        where: { kind: "ocean", world: { id: "isles", newName: "Isles" } },
      }),
    );
    await bring("isles/_atlas/world.yaml");
    expect(ready().set.atlas.worlds).toEqual(["vale"]);
    expect(ready().set.atlas.onOcean.map((p) => p.map)).toEqual(["valley"]);
    expect(server.has("isles/_atlas/world.yaml")).toBe(false);
  });

  it("a synced note can't be ticked", async () => {
    server.put(MILLER, noteText("The Miller", "New.").replace("atlas:\n", "atlas:\n  source: vault\n")); // prettier-ignore
    store = await opened();
    expect((await look()).line(MILLER)!.blocked).toBe("From your vault: bring it back in Obsidian");
  });
});

describe("who sees it", () => {
  it("names what players see again, and what they see as it was", async () => {
    run(c.setVisibility({ kind: "pin", mapId: "valley", index: 0 }, "red", "dm"));
    await store.openNote(FERRY);
    run((s) => s, new Map([[FERRY, noteText("The Ferry", "A secret taken out.")]]));
    const { now, what } = await look();
    expect(shownBy(now, what(WORLD))).toEqual([
      { campaign: "red", name: "Red Table", fresh: ["The Miller"], older: [] },
    ]);
    expect(shownBy(now, what(FERRY)).map((s) => [s.campaign, s.fresh, s.older])).toEqual([
      ["red", [], ['the note "The Ferry"']],
      ["blue", [], ['the note "The Ferry"']],
    ]);
  });

  it("names an old world name, only for a campaign that gets the world", async () => {
    await start({
      ...ATLAS_FILES,
      [WORLD]: String(ATLAS_FILES[WORLD]).replace("The Vale", "Vale of the Hidden Lich"),
      "_atlas/campaigns/blue.yaml": "id: blue\nname: Blue Table\nnotes: vault\nmaps: {}\n",
    });
    run(renameWorld("vale", "The Vale"));
    const { now, what } = await look();
    expect(shownBy(now, what(WORLD))).toEqual([
      { campaign: "red", name: "Red Table", fresh: [], older: ['the world name "Vale of the Hidden Lich"'] }, // prettier-ignore
    ]);
  });

  it("names an old campaign name, also of a campaign that comes back", async () => {
    await start({ ...ATLAS_FILES, [RED]: campaignText("red", "Slaves of the Lich") });
    run(c.updateCampaign("red", { name: "Red Table" }));
    const { now, what } = await look();
    const name = 'the campaign name "Slaves of the Lich"';
    expect(shownBy(now, what(RED))).toEqual([
      { campaign: "red", name: "Slaves of the Lich", fresh: [], older: [name] },
    ]);
    run(c.deleteCampaign("red"));
    const later = await look();
    expect(shownBy(later.now, later.what(RED))[0].fresh).toContain(name);
  });

  it("names the calendar, credits, water and ocean that go back", async () => {
    const extra = `calendar: { name: Lich Reckoning, months: [{ name: Frost, days: 30 }] }
credits: { badges: true, page: true }
assetCredits:
  images/valley.png: { credit: The Lich, enabled: true }
water: { intensity: 0.9 }
`;
    await start({ ...ATLAS_FILES, [WORLD]: `${ATLAS_FILES[WORLD]}${extra}` });
    run((s) => {
      const w = { ...s.worlds.get("vale")! };
      w.calendar = { name: "Common Reckoning", months: [{ name: "Frost", days: 30 }] };
      w.credits = { badges: true, page: false };
      w.assetCredits = { "images/valley.png": { credit: "The Lich", enabled: false } };
      w.water = { intensity: 0.1 };
      const ocean = { ...s.atlas.ocean, width: 2000 };
      const onOcean = s.atlas.onOcean.map((p) => ({ ...p, x: 5 }));
      return { ...s, atlas: { ...s.atlas, ocean, onOcean }, worlds: new Map([["vale", w]]) };
    });
    const { now, what } = await look();
    const [red] = shownBy(now, what(WORLD));
    expect(red.fresh).toEqual(["the picture credits of The Vale"]);
    expect(red.older).toEqual([
      "the calendar of The Vale",
      "the water of The Vale",
      "how the picture credits of The Vale are shown",
    ]);
    expect(shownBy(now, what(ATLAS))[0]).toMatchObject({
      fresh: [],
      older: ["the size and look of the ocean", "the place of Valley on the ocean"],
    });
  });

  it("names the sound of the sea apart, for those who heard it, and not for a campaign made since", async () => {
    const sound =
      "sound: { world: vale, visibility: { red: player }, bed: { src: audio/sea.ogg } }";
    const heard = (visibility: string) => {
      const text = String(ATLAS_FILES[ATLAS]).replace(/(ocean: \{[^}]*) \}/, `$1, ${sound} }`);
      expect(text).toContain(sound);
      return { ...ATLAS_FILES, [ATLAS]: text.replace("{ red: player }", visibility) };
    };
    await start(heard("{ red: player }"));
    run(setOceanSound(null));
    const { now, version, what } = await look();
    const file = version.detail.files.find((f) => f.path === ATLAS)!;
    expect(differsInWords(file, version, now)).toEqual(["The sea had a sound then."]);
    expect(what(ATLAS).brings).toEqual(["the sound of the sea"]);
    expect(shownBy(now, what(ATLAS))).toMatchObject([
      { campaign: "red", fresh: ["the sound of the sea"], older: [] },
    ]);

    await start(heard("player"));
    run(setOceanSound(null));
    run(c.addCampaign("green", "Green", null));
    await bring(ATLAS);
    const back = ready().set;
    expect(oceanSoundShips(back.atlas.ocean, "red")).toBe(true);
    expect(oceanSoundShips(back.atlas.ocean, "green")).toBe(false);
  });

  it("names a picture and a fog that go back", async () => {
    run(c.setMapState("red", "harbour", "fogged"));
    const { now, what } = await look();
    const [red, ...others] = shownBy(now, what(RED));
    expect(others).toEqual([]);
    expect(red.fresh).toEqual(["The Ferry"]);
    expect(red.older).toEqual(["the fog of Harbour"]);
  });

  it("a campaign made since sees nothing of an old world, and keeps the notes it has", async () => {
    run(c.addCampaign("green", "Green Table", "red"));
    await store.openNote(MILLER);
    run((s) => s, new Map([[MILLER, noteText("The Miller", "A secret.", "dm")]]));
    const { now, what } = await look();
    const out = what(WORLD, MILLER);
    expect(sees("red", out).pin("valley", 0)).toBeNull();
    expect(sees("green", out).map("valley")).not.toBeNull();
    expect(sees("green", out).pin("valley", 0)).not.toBeNull();
    expect(sees("green", out).note("miller")).not.toBeNull();
    expect(shownBy(now, out).map((s) => s.campaign)).not.toContain("green");
    expect(out.tell[0]).toContain("Green Table didn't exist then.");
    // The note alone: the maps stay as they are, and it stays hidden from them.
    const note = what(MILLER);
    expect(sees("green", note).map("valley")).toBeNull();
    expect(sees("green", note).note("miller")).not.toBeNull();
    await bring(WORLD, MILLER);
    expect(sees("green").note("miller")).not.toBeNull();
  });

  it("a campaign that comes back sees nothing it didn't see then", async () => {
    run(c.deleteCampaign("red"));
    run(c.addPin("valley", "ferry", [5, 5]));
    run(c.setVisibility({ kind: "pin", mapId: "valley", index: 1 }, "blue", "player"));
    await store.flush();
    // "player" written once, by hand, after it was deleted.
    server.put(WORLD, server.read(WORLD).replace("visibility: {blue: player}", "visibility: player")); // prettier-ignore
    store = await opened();
    const { what } = await look();
    const out = what(RED);
    expect(out).toMatchObject({ problem: null, needs: [] });
    expect(out.set.atlas.campaigns).toEqual(["blue", "red"]);
    expect(sees("red", out).pin("valley", 1)).not.toBeNull();
    expect(out.tell.join()).toContain("The players of Red Table see nothing on the maps");
    expect(out.also).toEqual([WORLD]);
    expect(what(RED, WORLD).also).toEqual([]);
    const both = what(RED, WORLD, ATLAS);
    expect(both.set.atlas.campaigns).toEqual(["red", "blue"]);
    expect(sees("red", both).pin("harbour", 0)).toBeNull();
    expect(checkSourceTexts(new Map()).ok).toBe(false);
    await bring(RED, WORLD);
    expect(server.read(RED)).toContain("Red Table");
  });

  it("a campaign that comes back gets no note that couldn't be read then", async () => {
    await server.close();
    server = editorServer({ ...ATLAS_FILES, [MILLER]: Buffer.from([0xff, 0xfe, 0x41]) });
    api = historyApiOf(server);
    await api.keep();
    server.put(MILLER, String(ATLAS_FILES[MILLER]));
    store = await opened();
    run(c.deleteCampaign("red"));
    const out = (await look()).what(RED, WORLD);
    expect(sees("red", out).note("miller")).not.toBeNull();
    expect(sees("red", out).note("ferry")).toBeNull();
    expect(sees("blue", out).note("miller")).toBeNull();
  });

  it("a campaign that hides its notes isn't shown one by an old setting", async () => {
    await start({
      ...ATLAS_FILES,
      [RED]: campaignText("red", "Red Table").replace("notes: vault", "notes: hidden"),
      [WORLD]: `${ATLAS_FILES[WORLD]}notes:\n  miller: { visibility: player, basedOn: player }\n`,
    });
    run(c.addCampaign("green", "Green Table", null));
    run(c.updateMap("valley", { name: "Dale" }));
    const out = (await look()).what(WORLD);
    expect(sees("red", out).note("miller")).not.toBeNull();
    expect(sees("blue", out).note("miller")).toBeNull();
    expect(sees("green", out).note("miller")).not.toBeNull();
  });
});
