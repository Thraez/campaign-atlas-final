// @vitest-environment node
/** Showing several pins at once (R-93): players get what the DM ticked, and nothing else. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PinV2 } from "@/atlas/content/schemaV2";
import * as c from "@/editor/model/commands";
import { planShow, type ShowPlan } from "@/editor/model/showMany";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { EditorStore } from "@/editor/store";
import { editorServer } from "@/test/helpers/editorServer";

const O = "oskmark";
let server: ReturnType<typeof editorServer>;
let store: EditorStore;
const ready = () => {
  const s = store.getState();
  if (s.status !== "ready") throw new Error(JSON.stringify(s));
  return s;
};
const load = async () => {
  store = new EditorStore(server.api, async () => "");
  await store.load();
};
beforeEach(async () => {
  server = editorServer();
  await load();
});
afterEach(() => server.close());

const run = (...commands: c.Command[]) => {
  for (const command of commands) expect(store.run("Edit", command)).toBeNull();
};
/** A note of this kind on disk, before the store reads it. */
const write = (id: string, atlas: string, body = "Text.") =>
  server.put(
    `quessaly/npcs/${id}.md`,
    `---\ntitle: ${id.toUpperCase()}\natlas:\n  type: npc\n${atlas}---\n\n${body}\n`,
  );
const pinsOf = (mapId: string) => c.findMap(ready().set, mapId)!.map.pins ?? [];
const pinOf = (note: string, mapId = O) => pinsOf(mapId).find((p) => p.note === note)!;
const plan = async (
  campaign: string,
  pins: PinV2[],
  letAlong: string[] = [],
  mapId = O,
): Promise<ShowPlan> => {
  for (const p of pins) {
    const note = ready().notes.find((n) => n.id === p.note);
    if (note) await store.openNote(note.path);
  }
  const made = planShow(ready(), campaign, mapId, pins, new Set(letAlong));
  expect(made).not.toBeNull();
  return made!;
};
const names = (xs: { name: string }[]) => xs.map((x) => x.name).sort();

/** All a campaign's players get, by the build's own resolver. */
function seen(campaign: string): string[] {
  const { set, notes } = ready();
  const v = campaignVerdicts(set, notes, campaign);
  return [
    ...c
      .allMaps(set)
      .flatMap(({ map: m }) => [
        ...(v.map(m.id) === null ? [`map ${m.id}`] : []),
        ...(m.pins ?? []).flatMap((p, i) =>
          v.pin(m.id, i) === null ? [`pin ${m.id} ${p.note}`] : [],
        ),
        ...(m.regions ?? []).flatMap((r) =>
          v.region(m.id, r.id) === null ? [`area ${r.id}`] : [],
        ),
        ...(m.routes ?? []).flatMap((r) => (v.route(m.id, r.id) === null ? [`route ${r.id}`] : [])),
        ...(m.sound ?? []).flatMap((s) => (v.sound(m.id, s.id) === null ? [`sound ${s.id}`] : [])),
      ]),
    ...notes.flatMap((n) => (v.note(n.id) === null ? [`note ${n.id}`] : [])),
  ];
}
/** Carries the plan out; what each campaign newly gets. */
function carryOut(p: ShowPlan) {
  const before = { main: seen("main"), sandbox: seen("sandbox") };
  expect(store.run("Show", p.command, p.texts)).toBeNull();
  const more = (id: "main" | "sandbox") =>
    seen(id)
      .filter((x) => !before[id].includes(x))
      .sort();
  return { main: more("main"), sandbox: more("sandbox") };
}

describe("what players newly get", () => {
  beforeEach(async () => {
    write("ada", "  visibility: dm\n");
    write("bo", "  visibility: dm\n", "Seen. %%Bo is the thief.%% More.");
    write("cy", "  visibility: dm\n");
    await load();
    run(c.addPin(O, "ada", [30, 100]), c.addPin(O, "bo", [40, 100]), c.addPin(O, "cy", [50, 100]));
  });

  it("is the ticked pins and their notes, for one campaign, in one undo step", async () => {
    // It reads every note as it is marked itself: the trap when a note stops being DM only.
    run(c.updateCampaign("sandbox", { notes: "vault" }));
    const was = { main: seen("main"), sandbox: seen("sandbox") };
    const p = await plan("main", [pinOf("ada"), pinOf("bo")]);
    expect(names(p.shows)).toEqual(["ADA", "BO"]);
    expect(p.shows.map((x) => [x.noteIsNew, x.dmParts])).toEqual([
      [true, false],
      [true, true],
    ]);
    expect([p.stays, p.along, p.clashes]).toEqual([[], [], []]);
    expect(carryOut(p)).toEqual({
      main: ["note ada", "note bo", "pin oskmark ada", "pin oskmark bo"],
      sandbox: [],
    });
    expect(ready().texts.get("quessaly/npcs/bo.md")).toContain("%%Bo is the thief.%%");
    await store.undo();
    expect({ main: seen("main"), sandbox: seen("sandbox") }).toEqual(was);
    expect(ready().texts.get("quessaly/npcs/ada.md")).toContain("visibility: dm");
    await store.redo();
    expect(seen("main")).toContain("note bo");
    expect(seen("main")).not.toContain("note cy");
  });

  it("is still that after it is saved and read again", async () => {
    carryOut(await plan("main", [pinOf("ada")]));
    await store.flush();
    await load();
    expect(seen("main")).toContain("pin oskmark ada");
    expect(seen("sandbox")).not.toContain("note ada");
    expect(seen("main")).not.toContain("note bo");
  });

  it("isn't another pin of the same note, unless the DM lets it", async () => {
    run(c.addPin("brindlecross", "ada", [5, 5]));
    const other = { kind: "pin" as const, mapId: "brindlecross", index: 1 };
    run(c.setVisibility(other, "main", "player"));
    const p = await plan("main", [pinOf("ada")]);
    expect(p.along).toEqual([
      { key: "pin brindlecross 1", name: "ADA", what: "pin", on: "Brindlecross", comes: false },
    ]);
    expect(carryOut(p).main).toEqual(["note ada", "pin oskmark ada"]);
    await store.undo();
    const both = await plan("main", [pinOf("ada")], ["pin brindlecross 1"]);
    expect(carryOut(both).main).toEqual(["note ada", "pin brindlecross ada", "pin oskmark ada"]);
  });

  it("isn't the area of the note, nor what that area hid", async () => {
    // Hidden only because its note is. Mirefold, Eel Path and more are set to be seen, under it.
    run(c.updateRegion(O, "the-murkwater", { entityId: "ada" }));
    for (const x of ["main", "sandbox"])
      run(c.setVisibility({ kind: "region", mapId: O, regionId: "the-murkwater" }, x, "player"));
    const p = await plan("main", [pinOf("ada")]);
    expect(names(p.along)).toEqual(["The Murkwater"]);
    expect(carryOut(p)).toEqual({ main: ["note ada", "pin oskmark ada"], sandbox: [] });
    await store.undo();

    // Let the area come: what was under it is still held, by name.
    const more = await plan("main", [pinOf("ada")], ["area oskmark the-murkwater"]);
    expect(names(more.along)).toEqual(
      expect.arrayContaining(["The Murkwater", "Mirefold", "Eel Path", "Sunken Bell", "Frog Chorus"]), // prettier-ignore
    );
    expect(carryOut(more).main).toEqual(["area the-murkwater", "note ada", "pin oskmark ada"]);
  });

  it("a pin inside its own hidden area waits for the DM to let the area come", async () => {
    run(c.movePin(O, pinsOf(O).indexOf(pinOf("ada")), [200, 300]));
    run(c.updateRegion(O, "the-murkwater", { entityId: "ada" }));
    run(c.setVisibility({ kind: "region", mapId: O, regionId: "the-murkwater" }, "main", "player"));
    const p = await plan("main", [pinOf("ada"), pinOf("bo")]);
    expect(names(p.shows)).toEqual(["BO"]);
    expect(p.stays).toEqual([
      { pin: pinOf("ada"), name: "ADA", why: expect.stringMatching(/in an area hidden/) },
    ]);
    expect(names(p.along)).toEqual(["The Murkwater"]);
    const both = await plan("main", [pinOf("ada")], ["area oskmark the-murkwater"]);
    expect(names(both.shows)).toEqual(["ADA"]);
  });

  it("isn't a route that only waited for the pin", async () => {
    const at = pinsOf(O).indexOf(pinOf("ada"));
    run(
      c.addRoute(O, "path", { name: "Smugglers' path", mode: "foot", speed: 1 }, [
        [30, 100],
        [60, 100],
      ]),
      c.setVisibility({ kind: "route", mapId: O, routeId: "path" }, "main", "player"),
      (set) =>
        c.withMap(set, O, (m) => ({
          ...m,
          routes: m.routes!.map((r) =>
            r.id === "path"
              ? { ...r, waypoints: [{ entityId: m.pins![at].note }, r.waypoints[1]] }
              : r,
          ),
        })),
    );
    expect(seen("main")).not.toContain("route path");
    const p = await plan("main", [pinOf("ada")]);
    expect(names(p.along)).toEqual(["Smugglers' path"]);
    expect(carryOut(p).main).toEqual(["note ada", "pin oskmark ada"]);
  });
});

describe("what stays hidden, and why", () => {
  const why = async (campaign: string, note: string, mapId = O) => {
    const p = await plan(campaign, [pinOf(note, mapId)], [], mapId);
    expect(p.shows).toEqual([]);
    expect(carryOut(p)).toEqual({ main: [], sandbox: [] });
    return p.stays[0].why;
  };

  it("under fog, on a map not found, or seen already", async () => {
    expect(await why("sandbox", "haskel-thimbleby")).toMatch(/under fog/);
    expect(await why("main", "haskel-thimbleby")).toMatch(/see it already/);
    run(c.setMapState("main", O, "unknown"));
    expect(await why("main", "marra-quillon")).toMatch(
      /^Oskmark is hidden from .*Show Oskmark first\.$/,
    );
  });

  it("names the hidden map around this one, to show that first", async () => {
    run(c.setVisibility({ kind: "map", mapId: "quessaly-world" }, "main", "dm"));
    const p = await plan("main", [pinOf("marra-quillon", O)], [], O);
    expect(p.shows).toEqual([]);
    expect(p.stays[0].first?.id).toBe("quessaly-world");
    expect(p.stays[0].why).toMatch(/, the map around Oskmark, is hidden from .* first\.$/);
  });

  it("a note whose DM only part isn't closed, or with an out-of-date choice", async () => {
    write("dot", "  visibility: dm\n", "Seen. %%Never closed.");
    await load();
    run(c.addPin(O, "dot", [30, 100]), c.addPin(O, "wexley-tarn", [40, 100]));
    expect(await why("main", "dot")).toMatch(/isn't closed/);
    expect(await why("main", "wexley-tarn")).toMatch(/choose again/);
  });

  it("a note that is DM only in the vault, one that wasn't read, and a pin that changed", async () => {
    write("eve", "  visibility: dm\n");
    await load();
    run(c.addPin(O, "eve", [30, 100]));
    const pin = pinOf("eve");
    expect(planShow(ready(), "main", O, [pin])!.stays[0].why).toMatch(/can't be read/);
    await store.openNote("quessaly/npcs/eve.md");
    const notes = ready().notes.map((n) => (n.id === "eve" ? { ...n, synced: true } : n));
    expect(planShow({ ...ready(), notes }, "main", O, [pin])!.stays[0].why).toMatch(/Obsidian/);
    run(c.movePin(O, pinsOf(O).indexOf(pin), [31, 100]));
    expect(planShow(ready(), "main", O, [pin])!.stays[0].why).toMatch(/Tick it again/);
  });
});

it("says which secrets come locked, by what players see of them, never the hidden text", async () => {
  write(
    "fay",
    "  visibility: dm\n  secrets:\n    - { id: s-1, password: oak, teaser: A sealed letter, reveal: She is the queen }\n    - { id: s-2, for: Nib, reveal: She knows you }\n",
    "Hello.\n\n{{secret:s-1}}\n\n{{secret:s-2}}",
  );
  await load();
  run(c.addPin(O, "fay", [30, 100]));
  const p = await plan("main", [pinOf("fay")]);
  expect(p.shows[0].secrets).toEqual(["A sealed letter", ""]);
  const listed = ready().notes.find((n) => n.id === "fay")!;
  expect(listed.secrets).toEqual([
    { index: 0, who: "", teaser: "A sealed letter" },
    { index: 1, who: "Nib", teaser: "" },
  ]);
  expect(JSON.stringify([listed, { ...p, texts: null }])).not.toMatch(/queen|knows you|oak/);
});

it("warns when something hidden has the same name", async () => {
  write("gus", "  visibility: dm\n  aliases: [The Murkwater]\n");
  await load();
  run(c.addPin(O, "gus", [30, 100]));
  expect((await plan("main", [pinOf("gus")])).clashes).toHaveLength(1);
});

it("holds for any mix of settings: nothing comes out that isn't in the plan", async () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (const id of ["ada", "bo", "cy", "dot"])
    write(id, `  visibility: ${random(2) ? "dm" : "player"}\n`);
  await load();
  const ids = ["ada", "bo", "cy", "dot"];
  for (const id of ids)
    for (const m of [O, "brindlecross", "quessaly-world"])
      run(c.addPin(m, id, [random(500), random(300)]));
  let shown = 0;
  for (let round = 0; round < 40; round++) {
    const levels = ["dm", "player", "rumor"] as const;
    for (const { map: m } of c.allMaps(ready().set)) {
      for (const x of ["main", "sandbox"]) {
        for (const i of (m.pins ?? []).keys())
          run(c.setVisibility({ kind: "pin", mapId: m.id, index: i }, x, levels[random(3)]));
        for (const r of m.regions ?? []) {
          run(c.setVisibility({ kind: "region", mapId: m.id, regionId: r.id }, x, levels[random(3)])); // prettier-ignore
        }
      }
      for (const r of m.regions ?? [])
        run(c.updateRegion(m.id, r.id, { entityId: random(2) ? ids[random(4)] : undefined }));
    }
    const mapId = [O, "brindlecross", "quessaly-world"][random(3)];
    const campaign = random(2) ? "main" : "sandbox";
    const ticked = pinsOf(mapId).filter(() => random(2));
    const p = await plan(campaign, ticked, [], mapId);
    const allowed = p.shows.flatMap((x) => [`note ${x.note.id}`, `pin ${mapId} ${x.pin.note}`]);
    shown += p.shows.length;
    const more = carryOut(p);
    for (const x of more[campaign]) expect(allowed).toContain(x);
    expect(more[campaign === "main" ? "sandbox" : "main"]).toEqual([]);
    for (const x of allowed) expect(seen(campaign)).toContain(x);
  }
  expect(shown).toBeGreaterThan(10);
});
