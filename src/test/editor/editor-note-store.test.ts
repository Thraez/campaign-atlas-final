// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as c from "@/editor/model/commands";
import * as n from "@/editor/model/noteCommands";
import { noteBody, patchNote, withNoteBody } from "@/editor/model/noteText";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { EditorStore } from "@/editor/store";
import { editorServer } from "@/test/helpers/editorServer";

const HASKEL = "quessaly/npcs/haskel-thimbleby.md";
const MIRA = "quessaly/npcs/mira.md";

let server: ReturnType<typeof editorServer>;
let store: EditorStore;
const ready = () => {
  const s = store.getState();
  if (s.status !== "ready") throw new Error(JSON.stringify(s));
  return s;
};
const text = (path: string) => ready().texts.get(path);
const note = (id: string) => ready().notes.find((x) => x.id === id)!;
const type = (path: string, body: string) => store.typeNote(path, withNoteBody(text(path)!, body));
/** The campaigns whose players get a note, by the build's resolver. */
const seenBy = (id: string) => {
  const { set, notes } = ready();
  return new Set(
    set.atlas.campaigns.filter((x) => campaignVerdicts(set, notes, x).note(id) === null),
  );
};
const same: c.Command = (s) => s;

beforeEach(async () => {
  server = editorServer();
  store = new EditorStore(server.api, async () => "");
  await store.load();
});
afterEach(async () => {
  vi.useRealTimers();
  await server.close();
});

describe("typing in a note", () => {
  beforeEach(async () => {
    expect(await store.openNote(HASKEL)).toBeNull();
  });

  it("is in the store at once, saved after a pause, and one undo step", async () => {
    vi.useFakeTimers();
    const before = server.read(HASKEL);
    for (const t of ["H", "He", "Hello"]) type(HASKEL, t);
    expect(noteBody(text(HASKEL)!)).toBe("Hello");
    expect(store.hasUnsaved()).toBe(true);
    expect(ready().undo).toBe("Edit note");
    vi.advanceTimersByTime(900);
    expect(server.writes).toEqual([]);
    vi.useRealTimers();
    await store.flush();
    expect(server.writes).toEqual([[HASKEL]]);
    expect(noteBody(server.read(HASKEL))).toBe("Hello");
    type(HASKEL, "Hello there");
    store.endTyping();
    store.undo();
    expect(ready().undo).toBeNull();
    await store.flush();
    expect(server.read(HASKEL)).toBe(before);
    store.redo();
    expect(noteBody(text(HASKEL)!)).toBe("Hello there");
  });

  it("starts a new undo step after a pause", () => {
    vi.useFakeTimers();
    type(HASKEL, "One");
    vi.advanceTimersByTime(4000);
    type(HASKEL, "One two");
    vi.useRealTimers();
    store.undo();
    expect(noteBody(text(HASKEL)!)).toBe("One");
    store.undo();
    expect(ready().undo).toBeNull();
  });

  it("keeps the text when something else is changed or undone meanwhile", () => {
    type(HASKEL, "Typed");
    expect(store.run("Rename", c.updateMap("oskmark", { name: "Osk" }))).toBeNull();
    expect(ready().undo).toBe("Rename");
    store.undo();
    expect(noteBody(text(HASKEL)!)).toBe("Typed");
    store.undo();
    expect(noteBody(text(HASKEL)!)).not.toBe("Typed");
  });

  it("lists the same notes while only words change", () => {
    const { notes } = ready();
    type(HASKEL, noteBody(text(HASKEL)!) + " More.");
    const once = ready().notes;
    type(HASKEL, noteBody(text(HASKEL)!) + " And more.");
    expect(ready().notes).toBe(once);
    expect(notes.map((x) => x.id)).toEqual(once.map((x) => x.id));
    type(HASKEL, "[[Oskmark]]");
    expect(note("haskel-thimbleby").links).toEqual(["Oskmark"]);
  });

  it("holds back a note the build would refuse, and saves the rest", async () => {
    const before = server.read(HASKEL);
    type(HASKEL, "%% open");
    store.run("Rename", c.updateMap("oskmark", { name: "Osk" }));
    await store.flush();
    expect(server.writes).toEqual([["quessaly/_atlas/world.yaml"]]);
    expect(server.read(HASKEL)).toBe(before);
    expect(ready().save).toMatchObject({ kind: "failed", message: expect.stringMatching(/isn't closed/) }); // prettier-ignore
    expect(store.hasUnsaved()).toBe(true);
    type(HASKEL, "%% closed %%");
    await store.flush();
    expect(ready().save.kind).toBe("saved");
  });

  it("holds back a note only the server can refuse", async () => {
    const twin = patchNote(text(HASKEL)!, { id: "oskmark" });
    expect(store.run("Edit note", c.updateMap("oskmark", { name: "Osk" }), new Map([[HASKEL, twin]]))).toBeNull(); // prettier-ignore
    await store.flush();
    expect(server.read("quessaly/_atlas/world.yaml")).toContain("name: Osk\n");
    expect(ready().save).toMatchObject({ kind: "failed", message: expect.stringMatching(/id/) });
    store.undo();
    await store.flush();
    expect(ready().save.kind).toBe("saved");
  });
});

describe("a new note", () => {
  const make = () =>
    n.newNote(ready().set, ready().notes, { world: "quessaly", title: "Mira", type: "npc" });

  it("is saved with its pin, and undone with it", async () => {
    const m = make();
    expect(m).toMatchObject({ id: "mira", path: MIRA });
    store.run("Write note", c.addPin("oskmark", m.id, [5, 5]), new Map([[m.path, m.text]]));
    expect(note("mira")).toMatchObject({ visibility: "dm", type: "npc" });
    await store.flush();
    expect(server.writes[0].sort()).toEqual(["quessaly/_atlas/world.yaml", MIRA]);
    expect(server.read(MIRA)).toBe(m.text);
    store.undo();
    expect(note("mira")).toBeUndefined();
    await store.flush();
    expect(server.has(MIRA)).toBe(false);
    // Kept in the trash: in the archive its name would count as a secret.
    expect(server.has("quessaly/archive")).toBe(false);
    const trash = path.join(server.root, ".local-atlas/editor-trash");
    expect(fs.readdirSync(trash)).toEqual([expect.stringMatching(/quessaly-npcs-mira\.md$/)]);
    store.redo();
    await store.flush();
    expect(server.read(MIRA)).toBe(m.text);
    // Deleting it is another matter.
    store.run("Delete note", n.forgetNote(note("mira")), new Map([[MIRA, null]]));
    await store.flush();
    expect(server.has("quessaly/archive/mira.md")).toBe(true);
  });

  it("goes with the others of its kind, under a free name", () => {
    const again = n.newNote(ready().set, ready().notes, {
      world: "quessaly",
      title: "Oskmark!",
      type: "city",
    });
    expect(again).toMatchObject({ id: "oskmark-2", path: "quessaly/places/oskmark-2.md" });
    const event = n.newNote(ready().set, ready().notes, {
      world: "skerrow",
      title: "???",
      type: "event",
    });
    expect(event.path).toBe("skerrow/events/note.md");
  });

  it("goes to the folder the world names for its type, as Sync does (R-130)", () => {
    const { set, notes } = ready();
    const world = set.worlds.get("quessaly")!;
    const folders = { location: "spots" };
    const named = {
      ...set,
      worlds: new Map([["quessaly", { ...world, import: { folders, defaultFolder: "imports" } }]]),
    };
    const pathOf = (type: string) =>
      n.newNote(named, notes, { world: "quessaly", title: "Mira", type }).path;
    expect(pathOf("location")).toBe("quessaly/spots/mira.md");
    // It names none for a city: with the others of its kind.
    expect(pathOf("city")).toBe("quessaly/places/mira.md");
  });

  it.each(["places/", "archive", "../x"])(
    "goes with the others of its kind when no note may be in the folder named, %s (R-130)",
    async (folder) => {
      server.put(
        "quessaly/_atlas/world.yaml",
        `${server.read("quessaly/_atlas/world.yaml")}\nimport:\n  folders:\n    npc: ${folder}\n  defaultFolder: imports\n`,
      );
      await store.refresh();
      expect(ready().set.worlds.get("quessaly")!.import!.folders.npc).toBe(folder);
      const fields = { world: "quessaly", title: "Mira", type: "npc" };
      const made = n.newNote(ready().set, ready().notes, fields, ready().reads);
      expect(made.path).toBe("quessaly/npcs/mira.md");
      store.run("Write note", (set) => set, new Map([[made.path, made.text]]));
      await store.flush();
      expect(ready().save.kind).toBe("saved");
      expect(server.read(made.path)).toBe(made.text);
    },
  );
});

describe("a note changed on disk", () => {
  const outside = () => server.put(HASKEL, withNoteBody(server.read(HASKEL), "From outside."));

  it("is read again when nothing was edited here", async () => {
    await store.openNote(HASKEL);
    outside();
    await store.refresh();
    expect(noteBody(text(HASKEL)!)).toBe("From outside.");
    expect(ready().save.kind).toBe("saved");
    fs.rmSync(server.at(HASKEL));
    await store.refresh();
    expect(ready().texts.has(HASKEL)).toBe(false);
    expect(note("haskel-thimbleby")).toBeUndefined();
  });

  it("stops saving when it was edited here, and Keep mine writes ours", async () => {
    await store.openNote(HASKEL);
    type(HASKEL, "Mine.");
    await store.flush();
    outside();
    await store.refresh();
    expect(ready().save).toEqual({ kind: "conflict", paths: [HASKEL] });
    type(HASKEL, "Mine, and more.");
    expect(noteBody(server.read(HASKEL))).toBe("From outside.");
    expect(await store.keepMine()).toBeNull();
    expect(noteBody(server.read(HASKEL))).toBe("Mine, and more.");
    expect(ready().save.kind).toBe("saved");
  });

  it("is never written over unseen, and Reload takes the disk's", async () => {
    await store.openNote(HASKEL);
    outside();
    type(HASKEL, "Mine.");
    await store.flush();
    expect(ready().save).toEqual({ kind: "conflict", paths: [HASKEL] });
    await store.reload();
    await store.openNote(HASKEL);
    expect(noteBody(text(HASKEL)!)).toBe("From outside.");
  });
});

describe("who sees a note", () => {
  const ID = "gilda-moth";
  it("shows it to one campaign that hides every note, and says so on disk", async () => {
    const gilda = () => note(ID);
    const before = seenBy(ID);
    const other = new Set(before);
    for (const seen of [!before.has("sandbox"), before.has("sandbox")]) {
      expect(store.run("Who sees it", n.setNoteSeen(gilda(), "sandbox", seen))).toBeNull(); // prettier-ignore
      expect(seenBy(ID).has("sandbox")).toBe(seen && !gilda().secret);
      expect(seenBy(ID).has("main")).toBe(other.has("main"));
    }
  });

  /** `noteChoice` says what the build does, but for a world the campaign hasn't found. */
  const agrees = () => {
    const { set, notes } = ready();
    for (const x of set.atlas.campaigns) {
      const v = campaignVerdicts(set, notes, x);
      for (const y of notes) {
        const shows = n.noteChoice(set, y, x) !== "dm";
        const found = y.world !== "skerrow" || v.map("skerrow-isles") === null;
        expect(v.note(y.id) === null, `${y.id} in ${x}`).toBe(shows && found);
      }
    }
  };

  it("every note, every campaign: showing and hiding does just that", () => {
    agrees();
    for (const { id } of ready().notes) {
      for (const x of ready().set.atlas.campaigns) {
        for (const seen of [true, false]) {
          const was = seenBy(id);
          expect(store.run("Who sees it", n.setNoteSeen(note(id), x, seen))).toBeNull();
          const now = seenBy(id);
          const worldShows = campaignVerdicts(ready().set, ready().notes, x).map("skerrow-isles");
          const can = !note(id).secret && !(note(id).world === "skerrow" && worldShows);
          expect(now.has(x), `${id} ${x} ${seen}`).toBe(seen && can);
          for (const y of ready().set.atlas.campaigns) {
            if (y !== x) expect(now.has(y), `${id} ${y}`).toBe(was.has(y));
          }
          agrees();
        }
      }
    }
  });

  it("an entry for another value hides the note until it is renewed", () => {
    const run = (cmd: c.Command) => expect(store.run("x", cmd)).toBeNull();
    run(n.setNoteSeen(note(ID), "sandbox", true));
    expect([...seenBy(ID)]).toEqual(["main", "sandbox"]);
    run((s) =>
      c.withWorld(s, "quessaly", (w) => ({
        ...w,
        notes: { ...w.notes, [ID]: { ...w.notes![ID], basedOn: "rumor" } },
      })),
    );
    expect(n.isStale(n.noteOverride(ready().set, note(ID)), note(ID).visibility)).toBe(true);
    expect(seenBy(ID).size).toBe(0);
    agrees();
    // Holding something else in the entry must not bring it back to life.
    run(n.setBelongsTo(note(ID), ["oskmark"]));
    expect(seenBy(ID).size).toBe(0);
    run(n.renewNoteEntry(note(ID)));
    expect([...seenBy(ID)]).toEqual(["main", "sandbox"]);
  });

  it("follows the note's own setting when it is changed here", async () => {
    const path = note(ID).path;
    await store.openNote(path);
    store.run("x", n.setNoteSeen(note(ID), "sandbox", false));
    const own = (v: "dm" | "player") =>
      store.run(
        "x",
        n.followNote(note(ID), v),
        new Map([[path, patchNote(text(path)!, { visibility: v })]]),
      );
    expect(own("dm")).toBeNull();
    expect(seenBy(ID).size).toBe(0);
    expect(own("player")).toBeNull();
    expect([...seenBy(ID)]).toEqual(["main"]);
  });

  it("a picture or a map it belongs to changes nobody's view", () => {
    for (const id of ready().notes.map((x) => x.id)) {
      const was = [...seenBy(id)];
      store.run("x", n.setBelongsTo(note(id), [note(id).world === "skerrow" ? "hookhaven" : "oskmark"])); // prettier-ignore
      store.run("x", n.setNotePicture(note(id), "images/x.png"));
      expect([...seenBy(id)], id).toEqual(was);
      expect(n.notePictures(ready().set, note(id))[0]).toBe("images/x.png");
      store.run("x", n.setNotePicture(note(id), null));
      store.run("x", n.setBelongsTo(note(id), []));
      expect(n.noteOverride(ready().set, note(id))).not.toHaveProperty("picture");
      expect([...seenBy(id)], id).toEqual(was);
    }
  });
});

describe("deleting a note", () => {
  it("takes its pins, links and entry along, shows no more than before, and comes back", async () => {
    const { set, notes } = ready();
    for (const { id, path } of notes) {
      const shown = (x: string) => {
        const v = campaignVerdicts(ready().set, ready().notes, x);
        return c
          .allMaps(ready().set)
          .flatMap(({ map }) => [
            ...(map.regions ?? []).filter((r) => !v.region(map.id, r.id)).map((r) => r.id),
            ...(map.routes ?? []).filter((r) => !v.route(map.id, r.id)).map((r) => r.id),
            ...(map.pins ?? []).flatMap((p, i) => (v.pin(map.id, i) ? [] : [`pin ${p.note}`])),
          ]);
      };
      const before = new Map(set.atlas.campaigns.map((x) => [x, shown(x)]));
      await store.openNote(path);
      const gone = new Map([[path, null]]);
      expect(store.run("Delete note", n.forgetNote(note(id)), gone)).toBeNull();
      expect(n.placesOf(ready().set, id)).toEqual([]);
      for (const [x, was] of before) {
        for (const s of shown(x)) expect(was, `${id}: ${s} in ${x}`).toContain(s);
      }
      store.undo();
      expect(ready().set).toBe(set);
    }
  });

  it("moves the file to the archive and back", async () => {
    await store.openNote(HASKEL);
    const was = server.read(HASKEL);
    store.run("Delete note", n.forgetNote(note("haskel-thimbleby")), new Map([[HASKEL, null]])); // prettier-ignore
    await store.flush();
    expect(server.has(HASKEL)).toBe(false);
    expect(server.read("quessaly/archive/haskel-thimbleby.md")).toBe(was);
    store.undo();
    await store.flush();
    expect(server.read(HASKEL)).toBe(was);
    expect(server.has("quessaly/archive")).toBe(false);
  });

  it("leaves a picture a note shows when its map is deleted", async () => {
    const { map } = c.findMap(ready().set, "hookhaven")!;
    expect(map.layers[0].src).toBe("images/hookhaven.png");
    const path = note("the-tide-warden").path;
    await store.openNote(path);
    const withPicture = patchNote(text(path)!, { images: ["images/hookhaven.png"] });
    store.run("Picture", same, new Map([[path, withPicture]]));
    store.run("Delete map", c.deleteMap("hookhaven"));
    await store.flush();
    expect(ready().save.kind).toBe("saved");
    expect(server.has("skerrow/_atlas/images/hookhaven.png")).toBe(true);
  });
});
