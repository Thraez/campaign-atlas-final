// @vitest-environment node
/** A save keeps the comments of `world.yaml`, and writes the same data as without them. */
import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import { describe, expect, it } from "vitest";
import {
  checkSourceTexts,
  parseSourceText,
  sourceText,
  worldFile,
} from "@/atlas/content/v2SourceSet";
import type { MapV2, WorldFileV2 } from "@/atlas/content/schemaV2";
import { matchItems, sourceTextWithComments } from "@/editor/keepComments";
import * as c from "@/editor/model/commands";
import { bringBack } from "@/editor/history/bringBack";
import { lineChanges } from "@/editor/history/lines";
import { outcomeOf, readVersion } from "@/editor/history/restore";
import { renameWorld } from "@/editor/model/world";
import { EditorStore } from "@/editor/store";
import { editorServer } from "@/test/helpers/editorServer";
import { ATLAS_FILES, historyApiOf, WORLD } from "@/test/helpers/historyAtlas";
import { hashOf } from "../../../scripts/atlas/editor-routes/contentRoot";

const REAL = worldFile("astrath-deeprealm");
const SEEDS = Number(process.env.SEEDS ?? 300);
const SKERROW = worldFile("skerrow");
const real = fs.readFileSync(path.join("content", REAL), "utf8");
const world = () => parseSourceText(REAL, real) as WorldFileV2;
const comments = (text: string) => text.split("\n").filter((l) => /^\s*#/.test(l));

/** Save `next` over `text`: the data is checked against today's plain text on every call. */
function save(next: unknown, text = real, file = REAL): string {
  const value = next as WorldFileV2;
  const out = sourceTextWithComments(file, value, text);
  const plain = sourceText(file, value, text);
  expect(yaml.load(out)).toEqual(yaml.load(plain));
  expect(JSON.stringify(parseSourceText(file, out))).toBe(
    JSON.stringify(parseSourceText(file, plain)),
  );
  // Saved again with nothing changed, it stays as it is.
  expect(sourceTextWithComments(file, value, out)).toBe(out);
  return out;
}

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

describe("the real world.yaml", () => {
  it("is the same file after a save that changes nothing", () => {
    expect(comments(real).length).toBeGreaterThan(80);
    expect(save(world())).toBe(real);
  });

  it("changes one line when a map is renamed", () => {
    const w = world();
    w.maps[0].name = "Eloria, the green land";
    expect(lineChanges(real, save(w))).toEqual({
      then: ["    name: Eloria"],
      now: ["    name: Eloria, the green land"],
    });
  });

  it("takes a side for a city's name as one line, and gives the file back without it", () => {
    const w = world();
    const city = w.maps.find((m) => m.parent)!;
    delete city.nameSide;
    const without = save(w);
    city.nameSide = "right";
    const text = save(w, without);
    expect(lineChanges(without, text)).toEqual({ then: [], now: ["    nameSide: right"] });
    delete city.nameSide;
    expect(save(w, text)).toBe(without);
  });

  it("adds, moves and deletes a pin without touching another line", () => {
    const w = world();
    w.maps[0].pins = [...(w.maps[0].pins ?? []), { note: "new-pin", x: 10, y: 20 }];
    const added = save(w);
    expect(comments(added)).toEqual(comments(real));
    expect(lineChanges(real, added).then).toEqual([]);
    expect(lineChanges(real, added).now.length).toBeLessThan(6);
    w.maps[0].pins!.at(-1)!.x = 11;
    const moved = save(w, added);
    expect(lineChanges(added, moved).now).toHaveLength(1);
    expect(save(world(), moved)).toBe(real);
  });

  it("takes a deleted map's comments along, and only those", () => {
    const w = world();
    const gone = w.maps.findIndex((m) => m.id === "dustbank");
    w.maps.splice(gone, 1);
    const out = save(w);
    expect(out).not.toContain("The village and its farms");
    expect(out).not.toContain("the painted sea, but for a rim");
    expect(out).not.toContain('"Ousbaink" is painted over the middle');
    expect(comments(out)).toHaveLength(comments(real).length - 3);
    expect(lineChanges(real, out).now).toEqual([]);
  });

  it("lets comments follow their map when the maps change places", () => {
    const w = world();
    w.maps.reverse();
    const out = save(w);
    expect(comments(out).toSorted()).toEqual(comments(real).toSorted());
    const lines = out.split("\n");
    const at = lines.findIndex((l) => l.includes("The village and its farms"));
    expect(lines[at + 1]).toBe("  - id: dustbank");
    expect(save(world(), out)).toBe(real);
  });

  it("keeps the label of each shape left out, also of one that is changed", () => {
    const w = world();
    const shapes = w.maps[0].layers[0].blend!.leaveOut!;
    const labels = real.split("\n").filter((l) => l === "            # compass").length;
    shapes[2] = shapes[2].slice(1);
    expect(comments(save(w))).toEqual(comments(real));
    shapes.splice(2, 1);
    const out = save(w);
    expect(out.split("\n").filter((l) => l === "            # compass")).toHaveLength(labels - 1);
  });

  it("writes the same data after any edits, and never falls back to the plain text", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const d = dice(seed);
      let text = real;
      const w = world();
      for (let step = 0; step < 12; step++) {
        const m: MapV2 = d.pick(w.maps);
        const pins = (m.pins ??= []);
        [
          () => (m.name = `Name: #${step} "x"`),
          () => pins.push({ note: `note-${d.int(4)}`, x: d.int(99), y: d.int(99) / 7 }),
          () => pins.length && (d.pick(pins).x += 0.5),
          () => pins.length && pins.splice(d.int(pins.length), 1),
          () => pins.reverse(),
          () => w.maps.push(...w.maps.splice(d.int(w.maps.length), 1)),
          () => w.maps.length > 3 && w.maps.splice(d.int(w.maps.length), 1),
          () => w.maps.splice(d.int(w.maps.length), 0, { ...structuredClone(m), id: `m-${step}` }),
          () => m.layers[0].blend && delete m.layers[0].blend,
          () => m.layers[0].blend?.leaveOut?.splice(0, 1),
          () => (m.visibility = d.pick(["dm", { main: "player" }, "player"] as const)),
          () => (w.notes = { ...w.notes, [`n-${d.int(5)}`]: { visibility: "dm" } }),
          () => delete w.notes?.[`n-${d.int(5)}`],
        ][d.int(13)]();
        text = save(w, text);
        expect(text).toContain("# Each land is a map of its own on the ocean");
      }
    }
  });
});

describe("where comments go", () => {
  const FILE = "w/_atlas/world.yaml";
  const list = (text: string) => yaml.load(text) as Record<string, any>;

  it("keeps head, foot, ends of lines, and what stands inside", () => {
    const text = `# head

schemaVersion: 2 # the second
# the world
world:
  id: w # its folder
  name: "Old # name"   # shown to players
  # end of the world
maps: [] # none yet
# foot
`;
    const v = list(text);
    v.world.name = "New # name";
    v.maps = [{ id: "a", name: "A" }];
    expect(save(v, text, FILE)).toBe(`# head

schemaVersion: 2 # the second
# the world
world:
  id: w # its folder
  name: 'New # name'   # shown to players
  # end of the world
maps: # none yet
  - id: a
    name: A
# foot
`);
  });

  it("follows ids, drops a deleted one's, and leaves a heading of its own", () => {
    const text = `maps:
  # first
  - id: a
    name: A # a's name
    # last of a

  # --- towns ---

  # second
  - id: b
    name: B
  # third
  - id: c
    name: C
`;
    const { maps } = list(text);
    const [a, , third] = maps;
    expect(save({ maps: [third, { id: "new", name: "New" }, a] }, text, FILE)).toBe(`maps:

  # --- towns ---

  # third
  - id: c
    name: C
  - id: new
    name: New
  # first
  - id: a
    name: A # a's name
    # last of a
`);
  });

  it("keeps the first key's comments when a list item starts with another key", () => {
    const text = "list:\n  - a: 1 # one\n    # two\n    b: 2\n    # three\n    c: 3\n";
    expect(save({ list: [{ b: 2, c: 3 }] }, text, FILE)).toBe(
      "list:\n  # two\n  - b: 2\n    # three\n    c: 3\n",
    );
  });

  it("keeps comments in a value that is written anew on one line", () => {
    const text =
      "a: [1, # one\n  2] # two\nb: >- # folded\n  long\n  text\nc:\n  # own line\n  5\n";
    const out = save({ a: [1, 3], b: "x", c: 6 }, text, FILE);
    expect(out).toBe("# one\na: # two\n  - 1\n  - 3\nb: x # folded\n# own line\nc: 6\n");
  });

  it("does not take a # in a text for a comment", () => {
    const text = "a: |\n  # not a comment\n  text\nb: 'x # y'\nc: 1\n";
    expect(save({ a: "# not a comment\ntext\n", b: "z", c: 2 }, text, FILE)).toBe(
      "a: |\n  # not a comment\n  text\nb: z\nc: 2\n",
    );
  });

  it("keeps Windows line endings, and a file without a last line break", () => {
    const text = "# head\r\na: 1 # one\r\nb: 2 # two";
    expect(save({ a: 3, b: 2 }, text, FILE)).toBe("# head\r\na: 3 # one\r\nb: 2 # two\r\n");
  });

  it("writes the plain text for what it can't follow, never other data", () => {
    const merged = "# head\n\nbase: &b { x: 1 }\nuse:\n  <<: *b\n  y: 2 # why\n";
    expect(save({ base: { x: 1 }, use: { x: 1, y: 3 } }, merged, FILE)).toMatch(/^# head\n/);
    for (const broken of ["a: [1\n", "- 1\n", "", "a: 1\n---\nb: 2\n", "{ a: 1 } # x\n"]) {
      const out = sourceTextWithComments(FILE, { a: 2 } as never, broken);
      expect(yaml.load(out)).toEqual({ a: 2 });
    }
  });

  it("writes only the part it can't follow anew", () => {
    const deeper = "# head\n\ntext: one\n  # deeper\n# other\nb: 2 # two\n";
    expect(save({ text: "one\ntwo\n", b: 2 }, deeper, FILE)).toBe(
      "# head\n\n# deeper\ntext: |\n  one\n  two\n# other\nb: 2 # two\n",
    );
    const anchor = "# head\n\na: &x 1\n# b\nb:\n  # c\n  c: *x # one\n  d: 2 # two\n# e\ne: 3\n";
    expect(save({ b: { c: 1, d: 2 }, e: 3 }, anchor, FILE)).toBe(
      "# head\n\n# b\nb:\n  # c\n  c: 1 # one\n  d: 2 # two\n# e\ne: 3\n",
    );
    // An alias that still has its anchor stays as it is written.
    expect(save({ a: 1, b: { c: 1, d: 4 }, e: 3 }, anchor, FILE)).toBe(
      anchor.replace("d: 2", "d: 4"),
    );
    const merged =
      "base: &b\n  x: 1\nmaps:\n  # one\n  - id: one\n    <<: *b\n  # two\n  - id: two # 2\n";
    const { base, maps } = list(merged);
    maps[0].x = 5;
    expect(save({ base, maps }, merged, FILE)).toBe(merged.replace("    <<: *b\n", "    x: 5\n"));
  });

  it("takes a comment inside a list on one line along with its item", () => {
    const text =
      "pins: [ { note: a }, # about a\n  # about b\n  { note: b },\n  { note: c } ] # pins\n";
    const pins = (...ids: string[]) => ({ pins: ids.map((note) => ({ note })) });
    const left = (...ids: string[]) => save(pins(...ids), text, FILE).match(/#.*/g);
    expect(left("b", "c")).toEqual(["# about b", "# pins"]);
    expect(left("a", "c")).toEqual(["# about a", "# pins"]);
    expect(left("a", "b")).toEqual(["# about a", "# about b", "# pins"]);
  });

  it("gives a renamed map the comments of its old id, and a new one none", () => {
    const [a, b] = [{ id: "a", w: 1, h: 1, z: 1 }, { id: "b", w: 1, h: 1, z: 1 }]; // prettier-ignore
    expect(matchItems([a], [b])).toEqual([-1]);
    const renamed = { ...b, formerIds: ["a"] };
    expect(matchItems([a], [renamed])).toEqual([0]);
    // Also when there is a new map with the old id, and when that is saved again.
    expect(matchItems([a], [{ ...a, w: 5 }, renamed])).toEqual([-1, 0]);
    expect(matchItems([{ ...a, w: 5 }, renamed], [a, { ...renamed, w: 6 }])).toEqual([0, 1]);
  });
});

it("writes the same data over any commented file, and each comment stays with its item", () => {
  type Item = { id: string; x: number; label?: string; parts?: (Item | number[])[] };
  const words = [
    "plain",
    "a # b",
    "- dash",
    "yes",
    "12",
    "two\nlines\n",
    "",
    "é: ü",
    "x".repeat(130),
  ];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const d = dice(seed);
    let n = 0;
    const item = (depth: number): Item => {
      const it: Item = { id: `i${n++}`, x: d.int(100) / 4 };
      if (d.int(2)) it.label = d.pick(words);
      if (depth < 3 && d.int(2)) {
        it.parts = Array.from({ length: d.int(4) }, () => (d.int(4) ? item(depth + 1) : [d.int(9), d.int(9)])); // prettier-ignore
      }
      return it;
    };
    const maps = Array.from({ length: 1 + d.int(5) }, () => item(0));
    // A comment above each item, or behind its id, with the id in it.
    const plain = yaml.dump(
      { schemaVersion: 2, maps },
      { flowLevel: d.pick([-1, 5]), lineWidth: 80 },
    );
    const marked = plain.replace(/^( *)- id: (i\d+)$/gm, (l, pad: string, id: string) =>
      d.int(2) ? `${pad}# <${id}>\n${l}` : `${l} # <${id}>`,
    );
    const next = structuredClone(maps);
    const lists = () => {
      const out: (Item | number[])[][] = [];
      const walk = (l: (Item | number[])[]) => {
        out.push(l);
        for (const x of l) if (!Array.isArray(x) && x.parts) walk(x.parts);
      };
      walk(next);
      return out;
    };
    for (let k = d.int(6); k >= 0; k--) {
      const l = d.pick(lists());
      const at = d.int(l.length + 1);
      const x = l[at];
      [
        () => l.splice(at, 1),
        () => l.splice(at, 0, item(2)),
        () => l.reverse(),
        () => x && !Array.isArray(x) && (x.x += 1),
        () => x && !Array.isArray(x) && (x.label = d.pick(words)),
        () => x && !Array.isArray(x) && delete x.label,
        () => x && Array.isArray(x) && x.push(1),
      ][d.int(7)]();
    }
    const out = save({ schemaVersion: 2, maps: next }, marked, "w/_atlas/world.yaml");
    if (next.length === 0) continue;
    const left = new Set(lists().flat().flatMap((x) => (Array.isArray(x) ? [] : [`<${x.id}>`]))); // prettier-ignore
    const had = marked.match(/<i\d+>/g) ?? [];
    expect(out.match(/<i\d+>/g)?.toSorted() ?? [], `seed ${seed}`).toEqual(
      had.filter((id) => left.has(id)).toSorted(),
    );
    for (const m of out.matchAll(/# <(i\d+)>\n( *)- id: (i\d+)/g)) {
      if (!/- id: i\d+ $/.test(out.slice(0, m.index).split("\n").at(-1)!)) expect(m[3]).toBe(m[1]);
    }
    for (const m of out.matchAll(/- id: (i\d+) # <(i\d+)>/g)) expect(m[2]).toBe(m[1]);
  }
});

describe("the editor", () => {
  const ISLES = "# <the isles>";
  const readyOf = (store: EditorStore) => {
    const s = store.getState();
    if (s.status !== "ready") throw new Error(JSON.stringify(s));
    return s;
  };

  it("brings a deleted map's comments back with undo, and leaves the file as it was", async () => {
    const server = editorServer();
    try {
      const before = server.read(SKERROW).replace(/^( *)- id: skerrow-isles$/m, `$1${ISLES}\n$&`);
      expect(before).toContain(ISLES);
      server.put(SKERROW, before);
      const store = new EditorStore(server.api, async () => "");
      await store.load();
      expect(store.run("Rename world", renameWorld("skerrow", "Other isles"))).toBeNull();
      await store.flush();
      expect(server.read(SKERROW)).toContain("Other isles");
      expect(server.read(SKERROW)).toContain(ISLES);
      expect(store.run("Delete map", c.deleteMap("skerrow-isles"))).toBeNull();
      // Not saved in between: the next change starts from the text of the one before.
      expect(store.run("Rename world", renameWorld("skerrow", "No isles"))).toBeNull();
      await store.flush();
      expect(readyOf(store).save.kind).toBe("saved");
      expect(server.read(SKERROW)).not.toContain(ISLES);
      for (let i = 0; i < 3; i++) {
        await store.undo();
        await store.flush();
      }
      expect(server.read(SKERROW)).toBe(before);
    } finally {
      await server.close();
    }
  });

  it("still has them after the vault's notes are taken out", async () => {
    const server = editorServer();
    try {
      server.put(SKERROW, server.read(SKERROW).replace(/^( *)- id: skerrow-isles$/m, `$1${ISLES}\n$&`)); // prettier-ignore
      const removeVault = async () => {};
      const store = new EditorStore(server.api, async () => "", { removeVault } as never);
      await store.load();
      const skerrow = readyOf(store).set.worlds.get("skerrow")!;
      const pinned = skerrow.maps.flatMap((m) => m.pins ?? [])[0].note;
      const { path: note } = readyOf(store).notes.find((n) => n.id === pinned)!;
      expect(store.run("Delete map", c.deleteMap("skerrow-isles"))).toBeNull();
      await store.flush();
      expect(server.read(SKERROW)).not.toContain(ISLES);
      expect(await store.removeVaultNotes(new Set([note]))).toBeNull();
      await store.undo();
      await store.flush();
      expect(server.read(SKERROW)).toContain(ISLES);
      expect(server.read(SKERROW)).not.toContain(`note: ${pinned}`);
    } finally {
      await server.close();
    }
  });

  it("brings the comments of an earlier version back with it", async () => {
    const text = String(ATLAS_FILES[WORLD]).replace(
      /^( *)(- \{? ?id: harbour)/m,
      "$1# <harbour>\n$1$2",
    );
    expect(text).toContain("# <harbour>");
    const server = editorServer({ ...ATLAS_FILES, [WORLD]: text });
    try {
      const api = historyApiOf(server);
      const store = new EditorStore(server.api, async (p) => hashOf(fs.readFileSync(server.at(p))));
      await store.load();
      await api.keep();
      expect(store.run("Delete map", c.deleteMap("harbour"))).toBeNull();
      await store.flush();
      expect(server.read(WORLD)).not.toContain("# <harbour>");
      const now = { set: readyOf(store).set, notes: readyOf(store).notes };
      const version = readVersion(await api.open((await api.list()).at(-1)!.id), now);
      const all = new Set(version.lines.map((l) => l.path));
      const out = outcomeOf(now, version, all);
      expect(await bringBack(store, api, now, out, "Bring back")).toBeNull();
      expect(server.read(WORLD)).toBe(text);
    } finally {
      await server.close();
    }
  });

  it("still reads the real files as a whole after a save", () => {
    const files = new Map(
      ["_atlas/atlas.yaml", "_atlas/campaigns/main.yaml"].map((p) => [
        p,
        fs.readFileSync(path.join("content", p), "utf8"),
      ]),
    );
    const w = world();
    w.maps[1].name = "Other";
    expect(checkSourceTexts(new Map([...files, [REAL, save(w)]])).ok).toBe(true);
    for (const [p, text] of files) {
      expect(sourceTextWithComments(p, parseSourceText(p, text)!, text)).toBe(text);
    }
  });
});
