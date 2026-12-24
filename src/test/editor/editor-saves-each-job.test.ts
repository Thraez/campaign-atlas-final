// @vitest-environment node
/**
 * Every job on the map, saved through the real routes and read back: a second
 * window, and the build, get just what the first one has.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { loadAtlasModel } from "../../../scripts/atlas/loadAtlasModel";
import { resolveCampaign } from "@/atlas/content/resolveCampaign";
import * as c from "@/editor/model/commands";
import { setNoteSeen } from "@/editor/model/noteCommands";
import { addSound } from "@/editor/model/sound";
import { renameWorld, setCalendar } from "@/editor/model/world";
import { EditorStore } from "@/editor/store";
import { editorServer } from "@/test/helpers/editorServer";
import config from "../../../atlas.next.config.json";

let server: ReturnType<typeof editorServer>;
beforeEach(() => {
  server = editorServer();
});
afterEach(() => server.close());

async function open() {
  const store = new EditorStore(server.api, async () => "");
  await store.load();
  return store;
}
const ready = (store: EditorStore) => {
  const s = store.getState();
  if (s.status !== "ready") throw new Error(JSON.stringify(s));
  return s;
};
/** For the build: who gets what, from the files. */
const onDisk = (campaign: string) => {
  const root = server.root;
  const { model, notes } = loadAtlasModel(path.join(root, "content-next"), config, { root });
  return resolveCampaign(model, notes, campaign);
};

const SQUARE: [number, number][] = [[10, 10], [110, 10], [110, 110], [10, 110]]; // prettier-ignore
const EVERYONE = new Set(["main", "sandbox"]);
const newMap = (where: c.NewMap["where"]): c.NewMap => ({
  id: "new-cove",
  name: "New Cove",
  image: { src: "images/oskmark.png", width: 600, height: 400 },
  scale: { unitsPerPixel: 0.5, unitLabel: "km" },
  where,
});
const inside = c.addMap(newMap({ kind: "inside", parent: "oskmark", at: [300, 200] }));
const fogged = c.setMapState("sandbox", "tallowford", "fogged");
const route = { name: "Cove Road", mode: "foot" } as c.RouteFields;

/** Each job, and the campaigns' own things its result must not have. */
const JOBS: [string, ...c.Command[]][] = [
  ["add a map inside another", inside],
  ["add a map on the ocean", c.addMap(newMap({ kind: "ocean", world: { id: "quessaly" } }))],
  ["add a map in a new world", c.addMap(newMap({ kind: "ocean", world: { id: "far", newName: "Far" } }))], // prettier-ignore
  ["place a map", c.setFrame("mirefold", { x: 40, y: 30, width: 90, height: 60, rotation: 30 })],
  ["delete a map", c.deleteMap("mirefold")],
  ["hide an area", c.addRegion("oskmark", "area-new", "Cove", SQUARE, EVERYONE)],
  ["hide an area from one campaign", c.addRegion("oskmark", "area-new", "Cove", SQUARE, new Set(["sandbox"]))], // prettier-ignore
  ["fog a map", fogged],
  ["reveal fog", fogged, c.paintFog("sandbox", "tallowford", [SQUARE], "reveal")],
  ["reveal fog with a hole", fogged, c.paintFog("sandbox", "tallowford", [SQUARE], "reveal"), c.paintFog("sandbox", "tallowford", [[[40, 40], [60, 40], [60, 60], [40, 60]]], "cover")], // prettier-ignore
  ["place a pin", c.addPin("oskmark", "haskel-thimbleby", [12.5, 40])],
  ["draw a route", c.addRoute("oskmark", "route-new", route, [[1, 2], [30.5, 40]])], // prettier-ignore
  ["put down a sound", addSound("oskmark", "sound-new", "audio/frog-chorus.ogg", SQUARE)],
  ["say who sees a map", c.setVisibility({ kind: "map", mapId: "tallowford" }, "sandbox", "player")], // prettier-ignore
  ["add a campaign", c.addCampaign("third", "Third", null)],
  ["add a campaign like another", c.addCampaign("third", "Third", "main")],
  ["delete a campaign", c.deleteCampaign("sandbox")],
  ["rename a world and give it a calendar", renameWorld("quessaly", "Quess: #1"), setCalendar("quessaly", { name: "Tides", months: [{ name: "Ebb", days: 30 }] } as never)], // prettier-ignore
];

it.each(JOBS.map(([name, ...commands]) => ({ name, commands })))(
  "$name",
  async ({ name, commands }) => {
    const store = await open();
    for (const command of commands) expect(store.run(name, command)).toBeNull();
    const far = server.at("far/_atlas/images");
    if (ready(store).set.worlds.has("far")) {
      fs.mkdirSync(far, { recursive: true });
      fs.copyFileSync(server.at("quessaly/_atlas/images/oskmark.png"), `${far}/oskmark.png`);
    }
    await store.flush();
    expect(ready(store).save).toEqual({ kind: "saved" });
    const { set } = ready(store);
    expect(ready(await open()).set).toEqual(set);
    for (const campaign of set.atlas.campaigns) {
      const got = onDisk(campaign);
      // Nothing new reaches a player unless this job chose so.
      expect(got.maps.filter((m) => m.ships).map((m) => m.id)).not.toContain("new-cove");
      if (campaign === "sandbox" || name === "hide an area") {
        expect(got.regions.filter((r) => r.ships).map((r) => r.id)).not.toContain("area-new");
      }
      expect(got.routes.filter((r) => r.ships).map((r) => r.id)).not.toContain("route-new");
    }

    // And Undo, saved, puts the files back to what they say.
    for (const _ of commands) expect(await store.undo()).toBeNull();
    await store.flush();
    expect(ready(await open()).set).toEqual(ready(store).set);
  },
);

it("who a note is shown to", async () => {
  const store = await open();
  const note = ready(store).notes.find((n) => n.id === "haskel-thimbleby")!;
  expect(store.run("Hide", setNoteSeen(note, "main", false))).toBeNull();
  await store.flush();
  expect(ready(await open()).set).toEqual(ready(store).set);
  expect(onDisk("main").notes.find((n) => n.id === note.id)!.ships).toBe(false);
});
