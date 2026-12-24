// @vitest-environment node
/** Keep mine, and notes read again, never lose an edit made meanwhile or show more than before. */
import { afterEach, beforeEach, expect, it } from "vitest";
import * as c from "@/editor/model/commands";
import { withNoteBody } from "@/editor/model/noteText";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { EditorStore } from "@/editor/store";
import { editorServer } from "@/test/helpers/editorServer";

const HASKEL = "quessaly/npcs/haskel-thimbleby.md";
const MARRA = "quessaly/npcs/marra-quillon.md";
const WORLD = "quessaly/_atlas/world.yaml";

let server: ReturnType<typeof editorServer>;
let store: EditorStore;
const ready = () => {
  const s = store.getState();
  if (s.status !== "ready") throw new Error(JSON.stringify(s));
  return s;
};
const rename = (id: string, name: string) =>
  expect(store.run("Rename", c.updateMap(id, { name }))).toBeNull();

beforeEach(async () => {
  server = editorServer();
  store = new EditorStore(server.api, async () => "");
  await store.load();
});
afterEach(() => server.close());

it("Keep mine keeps an edit made while it reads the disk", async () => {
  await store.openNote(HASKEL);
  rename("oskmark", "Osk");
  server.put(WORLD, `${server.read(WORLD)}\n# From outside.\n`);
  await store.flush();
  expect(ready().save.kind).toBe("conflict");
  const kept = store.keepMine();
  rename("tallowford", "Tallow");
  expect(await kept).toBeNull();
  await store.flush();
  expect(c.findMap(ready().set, "oskmark")!.map.name).toBe("Osk");
  expect(c.findMap(ready().set, "tallowford")!.map.name).toBe("Tallow");
  expect(server.read(WORLD)).toContain("name: Tallow\n");
});

it("Keep mine: what another program shows to every campaign isn't for one made here", async () => {
  // Written out per campaign already, so making a campaign leaves this file alone.
  server.put(WORLD, server.read(WORLD).replaceAll("visibility: player", "visibility: { main: player, sandbox: player }")); // prettier-ignore
  await store.reload();
  store.run("Add", c.addCampaign("third", "Third", null));
  store.run("Found", c.setMapState("third", "quessaly-world", "open"));
  server.put(WORLD, server.read(WORLD).replace("visibility: { main: player, sandbox: player }", "visibility: player")); // prettier-ignore
  server.put("_atlas/atlas.yaml", `${server.read("_atlas/atlas.yaml")}\n# From outside.\n`);
  await store.flush();
  expect(ready().save.kind).toBe("conflict");
  expect(await store.keepMine()).toBeNull();
  const { set, notes } = ready();
  expect(campaignVerdicts(set, notes, "main").map("quessaly-world")).toBeNull();
  expect(campaignVerdicts(set, notes, "third").map("quessaly-world")).not.toBeNull();
});

it("undoing what was typed in one note leaves another one as it is on disk", async () => {
  await store.openNote(HASKEL);
  await store.openNote(MARRA);
  store.typeNote(HASKEL, withNoteBody(ready().texts.get(HASKEL)!, "Mine."));
  await store.flush();
  const outside = withNoteBody(server.read(MARRA), "From outside.");
  server.put(MARRA, outside);
  await store.refresh();
  await store.undo();
  await store.flush();
  expect(server.read(MARRA)).toBe(outside);
});
