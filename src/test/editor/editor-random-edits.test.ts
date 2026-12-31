// @vitest-environment node
/**
 * Random edits: after each, what the editor says a campaign's players get is
 * what the build makes of the files on disk; what an edit shows by the way is
 * named; and new things start hidden.
 */
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { loadAtlasModel } from "../../../scripts/atlas/loadAtlasModel";
import { resolveCampaign, type CampaignResolution } from "@/atlas/content/resolveCampaign";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "@/editor/api";
import * as c from "@/editor/model/commands";
import { copyRegion, copyRoute, insertWaypoint, keepingHidden, removeWaypoint, setWaypoint } from "@/editor/model/mapEdits"; // prettier-ignore
import { shapeAround } from "@/editor/model/fogAround";
import { newlyShown } from "@/editor/model/newlyShown";
import * as n from "@/editor/model/noteCommands";
import { patchNote, withNoteBody } from "@/editor/model/noteText";
import { addSound, deleteSound, moveSound, setSoundVisibility } from "@/editor/model/sound";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { EditorStore } from "@/editor/store";
import { editorServer } from "@/test/helpers/editorServer";
import config from "../../../atlas.next.config.json";

const SEEDS = Number(process.env.SEEDS ?? 3);
const STEPS = Number(process.env.STEPS ?? 60);

let server: ReturnType<typeof editorServer>;
let store: EditorStore;
beforeEach(async () => {
  server = editorServer();
  store = new EditorStore(server.api, async () => "");
  await store.load();
});
afterEach(() => server.close());

const ready = () => {
  const s = store.getState();
  if (s.status !== "ready") throw new Error(JSON.stringify(s));
  return s;
};

/** mulberry32: the same edits for the same seed. */
function dice(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (max: number) => Math.floor(next() * max);
  return { int, pick: <T>(xs: readonly T[]): T => xs[int(xs.length)] };
}

/** What ships, by the build's resolver; a pin by its place among those of its note. */
function shipped(set: SourceSet, r: CampaignResolution): Set<string> {
  const pins = new Map<string, string>();
  for (const { map } of c.allMaps(set)) {
    const count = new Map<string, number>();
    map.pins?.forEach((p, i) => {
      count.set(p.note, (count.get(p.note) ?? 0) + 1);
      pins.set(`${map.id} ${i}`, `pin ${map.id} ${p.note} ${count.get(p.note)}`);
    });
  }
  return new Set([
    ...r.maps.flatMap((v) => (v.ships ? [`map ${v.id}`] : [])),
    ...r.pins.flatMap((v) => (v.ships ? [pins.get(`${v.map} ${v.index}`)!] : [])),
    ...r.regions.flatMap((v) => (v.ships ? [`region ${v.map} ${v.id}`] : [])),
    ...r.routes.flatMap((v) => (v.ships ? [`route ${v.map} ${v.id}`] : [])),
    ...r.sound.flatMap((v) => (v.ships ? [`sound ${v.map} ${v.id}`] : [])),
    ...r.notes.flatMap((v) => (v.ships ? [`note ${v.id}`] : [])),
  ]);
}

/** The same, as the editor's own words have it. */
function said(set: SourceSet, notes: readonly EditorNote[], campaign: string): Set<string> {
  const v = campaignVerdicts(set, notes, campaign);
  const out: string[] = [];
  for (const { map: m } of c.allMaps(set)) {
    if (!v.map(m.id)) out.push(`map ${m.id}`);
    const count = new Map<string, number>();
    m.pins?.forEach((p, i) => {
      count.set(p.note, (count.get(p.note) ?? 0) + 1);
      if (!v.pin(m.id, i)) out.push(`pin ${m.id} ${p.note} ${count.get(p.note)}`);
    });
    for (const x of m.regions ?? []) if (!v.region(m.id, x.id)) out.push(`region ${m.id} ${x.id}`);
    for (const x of m.routes ?? []) if (!v.route(m.id, x.id)) out.push(`route ${m.id} ${x.id}`);
    for (const x of m.sound ?? []) if (!v.sound(m.id, x.id)) out.push(`sound ${m.id} ${x.id}`);
  }
  for (const x of notes) if (!v.note(x.id)) out.push(`note ${x.id}`);
  return new Set(out);
}

function onDisk() {
  const root = server.root;
  const { model, notes } = loadAtlasModel(path.join(root, "content-next"), config, { root });
  return (campaign: string) => resolveCampaign(model, notes, campaign);
}

/** One random edit. `hides`: it adds something, which nobody may see yet. */
async function edit({ int, pick }: ReturnType<typeof dice>) {
  const { set, notes } = ready();
  const campaign = pick(set.atlas.campaigns);
  const { map } = pick(c.allMaps(set));
  const note = pick(notes);
  const visibility = pick(["player", "player", "rumor", "dm"] as const);
  const at = (): [number, number] => [int(map.width), int(map.height)];
  const box = () => {
    const [x, y] = at();
    const [w, h] = [20 + int(map.width / 2), 20 + int(map.height / 2)];
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] as [number, number][]; // prettier-ignore
  };
  const pin = map.pins?.length ? int(map.pins.length) : null;
  const region = map.regions?.length ? pick(map.regions) : null;
  const route = map.routes?.length ? pick(map.routes) : null;
  const sound = map.sound?.length ? pick(map.sound) : null;
  const make =
    (command: c.Command, hides = false, texts?: Map<string, string | null>) =>
    () => ({
      problem: store.run("Edit", command, texts),
      hides,
    });
  const same: c.Command = (s) => s;
  const kinds: (() => { problem: string | null; hides: boolean } | Promise<unknown>)[] = [
    make(c.addPin(map.id, note.id, at()), true),
    make(c.addRoute(map.id, c.newRouteId(set), { name: "R", mode: "foot" } as c.RouteFields, [at(), at()]), true), // prettier-ignore
    make(c.addRegion(map.id, c.newRegionId(set), "A", box(), new Set(set.atlas.campaigns))),
    make(c.addRegion(map.id, c.newRegionId(set), "B", box(), new Set([campaign]))),
    make(addSound(map.id, `sound-${int(1e6)}`, "audio/frog-chorus.ogg", box()), true),
    make(c.setVisibility({ kind: "map", mapId: map.id }, campaign, visibility)),
    make(c.setMapState(campaign, map.id, pick(["open", "open", "fogged", "unknown"] as const))),
    make(n.setNoteSeen(note, campaign, int(3) > 0)),
    make(n.renewNoteEntry(note)),
    make(n.setBelongsTo(note, [map.id])),
    () => store.undo(),
    () => store.undo(),
    () => store.redo(),
    async () => {
      await store.openNote(note.path);
      const text = ready().texts.get(note.path);
      if (typeof text !== "string" || note.synced) return;
      const now = pick(["player", "rumor", "dm"] as const);
      store.run("Note", n.followNote(note, now), new Map([[note.path, patchNote(text, { visibility: now })]])); // prettier-ignore
    },
    async () => {
      await store.openNote(note.path);
      const text = ready().texts.get(note.path);
      if (typeof text === "string" && !note.synced) {
        store.typeNote(
          note.path,
          withNoteBody(text, "Seen. %%Not seen.%%\n\n:::dm\nNor this.\n:::"),
        );
      }
    },
    () => {
      const made = n.newNote(set, notes, {
        world: note.world,
        title: `New ${int(1e6)}`,
        type: "npc",
      });
      return make(same, true, new Map([[made.path, made.text]]))();
    },
    async () => {
      if (int(3) || note.synced || notes.length < 6) return;
      await store.openNote(note.path);
      store.run("Delete", n.forgetNote(note), new Map([[note.path, null]]));
    },
  ];
  if (set.atlas.campaigns.length < 4) {
    const id = c.newCampaignId(set, `C${int(1e6)}`);
    kinds.push(make(c.addCampaign(id, id, null), true), make(c.addCampaign(id, id, campaign)));
  } else kinds.push(make(c.deleteCampaign(campaign)));
  if (map.parent !== undefined) {
    const [x, y] = [int(500), int(350)];
    kinds.push(make(c.setFrame(map.id, { x, y, width: 60, height: 45, rotation: pick([0, 30]) })));
    if (!int(4)) kinds.push(make(c.moveToOcean(map.id)));
  }
  if (int(8) === 0 && c.allMaps(set).length > 5) kinds.push(make(c.deleteMap(map.id)));
  if (pin !== null) {
    kinds.push(
      make(c.movePin(map.id, pin, at())),
      make(c.setVisibility({ kind: "pin", mapId: map.id, index: pin }, campaign, visibility)),
      make(c.deletePin(map.id, pin)),
    );
  }
  if (region) {
    kinds.push(
      make(c.updateRegion(map.id, region.id, { points: box() })),
      make(c.updateRegion(map.id, region.id, { entityId: note.id })),
      make(c.updateRegion(map.id, region.id, { entityId: undefined })),
      make(c.setVisibility({ kind: "region", mapId: map.id, regionId: region.id }, campaign, visibility)), // prettier-ignore
      make(c.deleteRegion(map.id, region.id)),
      make(copyRegion(map.id, region.id, c.newRegionId(set)), true),
    );
  }
  if (route) {
    kinds.push(
      make(c.setVisibility({ kind: "route", mapId: map.id, routeId: route.id }, campaign, visibility)), // prettier-ignore
      make(copyRoute(map.id, route.id, c.newRouteId(set)), true),
    );
    const where = int(route.waypoints.length);
    for (const change of [
      setWaypoint(map.id, route.id, where, int(2) ? at() : { entityId: note.id }),
      insertWaypoint(map.id, route.id, where, { entityId: note.id }),
      removeWaypoint(map.id, route.id, where),
    ])
      kinds.push(make(keepingHidden(notes, map.id, route.id, change)));
  }
  if (sound) {
    kinds.push(
      make(moveSound(map.id, sound.id, region?.id ?? null)),
      make(deleteSound(map.id, sound.id)),
    );
    if (sound.points) kinds.push(make(setSoundVisibility(map.id, sound.id, campaign, visibility)));
  }
  const state = set.campaigns.get(campaign)!.maps[map.id]?.state;
  if (state === "fogged") {
    const how = pick(["reveal", "reveal", "cover"] as const);
    kinds.push(make(c.paintFog(campaign, map.id, [box()], how)));
    if (region) {
      const shape = shapeAround(map, { kind: "region", id: region.id }, 5);
      kinds.push(make(c.paintFog(campaign, map.id, shape, how)));
    }
  }
  return pick(kinds)();
}

/** What an edit shows that neither it nor the campaign was set to show, and that isn't named. */
function untold(
  before: ReturnType<typeof ready>,
  now: ReturnType<typeof ready>,
  campaign: string,
): string[] {
  if (before.set.campaigns !== now.set.campaigns) return [];
  const byId = (notes: readonly EditorNote[]) => new Map(notes.map((x) => [x.id, x]));
  const [was, is] = [byId(before.notes), byId(now.notes)];
  const changed = (id: string) => {
    const [a, b] = [was.get(id), is.get(id)];
    return !!a && !!b && n.noteChoice(before.set, a, campaign) !== n.noteChoice(now.set, b, campaign); // prettier-ignore
  };
  const told = newlyShown(
    is,
    { set: before.set, verdicts: campaignVerdicts(before.set, before.notes, campaign) },
    { set: now.set, verdicts: campaignVerdicts(now.set, now.notes, campaign) },
    changed,
  );
  const [then, seen] = [said(before.set, before.notes, campaign), said(now.set, now.notes, campaign)]; // prettier-ignore
  const own = (set: SourceSet) => {
    const out = new Map<
      string,
      { name: string; visibility: unknown; note?: string; map: string }
    >();
    for (const { map: m } of c.allMaps(set)) {
      out.set(`map ${m.id}`, { name: m.name, visibility: m.visibility, map: m.id });
      const count = new Map<string, number>();
      m.pins?.forEach((p) => {
        count.set(p.note, (count.get(p.note) ?? 0) + 1);
        out.set(`pin ${m.id} ${p.note} ${count.get(p.note)}`, { name: p.label ?? is.get(p.note)?.title ?? p.note, visibility: p.visibility, note: p.note, map: m.id }); // prettier-ignore
      });
      for (const x of m.regions ?? []) out.set(`region ${m.id} ${x.id}`, { name: x.name, visibility: x.visibility, note: x.entityId, map: m.id }); // prettier-ignore
      for (const x of m.routes ?? []) out.set(`route ${m.id} ${x.id}`, { name: x.name, visibility: x.visibility, map: m.id }); // prettier-ignore
      for (const x of m.sound ?? []) out.set(`sound ${m.id} ${x.id}`, { name: x.name ?? "", visibility: x.visibility, map: m.id }); // prettier-ignore
    }
    return out;
  };
  const [a, b] = [own(before.set), own(now.set)];
  return [...seen].filter((key) => {
    if (then.has(key)) return false;
    if (key.startsWith("note ")) {
      const x = is.get(key.slice(5))!;
      const world = now.set.worlds.get(x.world)!.world.name;
      return was.has(x.id) && !changed(x.id) && !told.includes(x.title) && !told.includes(`the notes of ${world}`); // prettier-ignore
    }
    const [old, x] = [a.get(key), b.get(key)!];
    // New, or brought back by undo.
    if (!old) return false;
    if (x.visibility !== undefined && JSON.stringify(old.visibility) !== JSON.stringify(x.visibility)) return false; // prettier-ignore
    if (x.note !== undefined && old.note === x.note && changed(x.note)) return false;
    // A map that is new to them stands for what is on it.
    if (!then.has(`map ${x.map}`)) return false;
    return !told.some((t) => t === x.name || (key.startsWith("sound") && t !== ""));
  });
}

it.each(Array.from({ length: SEEDS }, (_, i) => i + 1))(
  "seed %i",
  async (seed) => {
    const rnd = dice(seed);
    for (let step = 0; step < STEPS; step++) {
      const before = ready();
      const done = (await edit(rnd)) as { problem: string | null; hides: boolean } | undefined;
      store.endTyping();
      const now = ready();
      const at = `seed ${seed}, step ${step}`;
      for (const x of now.set.atlas.campaigns) {
        if (done?.hides && !done.problem) {
          const old = before.set.campaigns.has(x) ? said(before.set, before.notes, x) : new Set();
          const more = [...said(now.set, now.notes, x)].filter((k) => !old.has(k));
          expect(more, `${at}: new things start hidden`).toEqual([]);
        }
        if (before.set.campaigns.has(x)) expect(untold(before, now, x), at).toEqual([]);
      }
      if (step % 4 === 3) {
        await store.flush();
        expect(ready().save, at).toEqual({ kind: "saved" });
        const resolve = onDisk();
        for (const x of ready().set.atlas.campaigns) {
          expect([...said(ready().set, ready().notes, x)].sort(), `${at}: ${x}`).toEqual(
            [...shipped(ready().set, resolve(x))].sort(),
          );
        }
      }
    }
  },
  120_000,
);
