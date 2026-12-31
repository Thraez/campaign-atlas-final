// @vitest-environment node
/** R-123, part 5: which changes take something from the players, on a copy of the invented world. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import yaml from "js-yaml";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CampaignFileV2, WorldFileV2 } from "@/atlas/content/schemaV2";
import type { Point } from "@/atlas/content/schema";
import { paint, strokeShape } from "@/editor/model/fog";
import { hiddenParts } from "@/atlas/content/hiddenParts";
import { readContent } from "../../../scripts/atlas/editor-publish/content";
import { getsNow } from "../../../scripts/atlas/table/generations";
import {
  addsNothing,
  changedNotes,
  hidSomething,
  withdrew,
  type Gets,
} from "../../../scripts/atlas/table/hidSomething";

vi.mock("../../../scripts/atlas/liveContent", async (original) => {
  const real = await original<typeof import("../../../scripts/atlas/liveContent")>();
  return { ...real, editorConfigFile: () => real.TEST_WORLD_CONFIG };
});

let root: string;
let before: Gets;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "table-hid-")));
  fs.cpSync("content-next", path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync("atlas.next.config.json", path.join(root, "atlas.next.config.json"));
  before = getsNow(root, "sandbox");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const at = (rel: string) => path.join(root, "content-next", rel);
function edit<T>(rel: string, change: (v: T) => void): Gets {
  const v = yaml.load(fs.readFileSync(at(rel), "utf8")) as T;
  change(v);
  fs.writeFileSync(at(rel), yaml.dump(v));
  return getsNow(root, "sandbox");
}
const campaign = (change: (c: CampaignFileV2) => void) =>
  edit("_atlas/campaigns/sandbox.yaml", change);
const world = (change: (w: WorldFileV2) => void) => edit("quessaly/_atlas/world.yaml", change);
const map = (w: WorldFileV2, id = "oskmark") => w.maps.find((m) => m.id === id)!;
const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const SIZE = { width: 600, height: 400 };
const paintOn = (c: CampaignFileV2, shape: Point[], how: "reveal" | "cover") =>
  Object.assign(c.maps.oskmark, paint(c.maps.oskmark, [shape], how, SIZE));

it("nothing, when nothing changed", () => {
  expect(before.has.size).toBeGreaterThan(8);
  expect(hidSomething(before, getsNow(root, "sandbox"))).toBe(false);
});

it("not a reveal, painted over what was lit already, nor fog taken off", () => {
  const more = campaign((c) => void paintOn(c, box(280, 20, 420, 210), "reveal"));
  expect(hidSomething(before, more)).toBe(false);
  expect(addsNothing(before, more)).toBe(false);
  // And covered again it is.
  expect(hidSomething(more, before)).toBe(true);
  const open = campaign((c) => void (c.maps.oskmark = { state: "open" }));
  expect(hidSomething(more, open)).toBe(false);
});

it("not any brush stroke that reveals, but each one that covers", () => {
  const strokes = Array.from({ length: 30 }, (_, i): Point[] => {
    const x = 60 + ((i * 97) % 480);
    const y = 50 + ((i * 61) % 300);
    return Array.from({ length: 9 }, (_, k): Point => [x + k * (7 - (i % 11)), y + k * (i % 5)]);
  });
  const go = (how: "reveal" | "cover") => {
    let was = getsNow(root, "sandbox");
    return strokes.map((points) => {
      const now = campaign((c) => {
        const shape = strokeShape(points, 12);
        Object.assign(c.maps.oskmark, paint(c.maps.oskmark, shape, how, SIZE));
      });
      const same = JSON.stringify([...was.maps]) === JSON.stringify([...now.maps]);
      const hid = hidSomething(was, now);
      was = now;
      return same ? null : hid;
    });
  };
  const reveals = go("reveal").filter((x) => x !== null);
  expect(reveals.length).toBeGreaterThan(15);
  expect(new Set(reveals)).toEqual(new Set([false]));
  const covers = go("cover").filter((x) => x !== null);
  expect(covers.length).toBeGreaterThan(15);
  expect(new Set(covers)).toEqual(new Set([true]));
});

it("not a map, area, or pin they get as well", () => {
  const after = world((w) => {
    map(w, "brindlecross").visibility = "player";
    map(w).regions!.find((r) => r.id === "reedmere")!.visibility = "player";
  });
  expect(after.has.size).toBeGreaterThan(before.has.size);
  expect(hidSomething(before, after)).toBe(false);
});

it("a map", () => {
  const after = campaign((c) => void (c.maps.oskmark = { state: "unknown" }));
  expect(hidSomething(before, after)).toBe(true);
  expect(addsNothing(before, after)).toBe(true);
});

it("a note, though its pin was the only thing on screen", () => {
  const [key] = [...before.has].filter((k) => k.startsWith("note "));
  const after = world((w) => void (w.notes![key.slice(5)].visibility = { sandbox: "dm" }));
  expect(hidSomething(before, after)).toBe(true);
});

it("a pin, hidden or gone, but not one that moved", () => {
  const [mapId, note] = [...before.pins.keys()][0].slice(4).split(" ");
  const pin = (w: WorldFileV2) => map(w, mapId).pins!.find((p) => p.note === note)!;
  const moved = world((w) => void (pin(w).x += 3));
  expect(hidSomething(before, moved)).toBe(false);
  const hidden = world((w) => void (pin(w).visibility = "dm"));
  expect(hidSomething(moved, hidden)).toBe(true);
  // Another pin of the same note doesn't make up for it.
  const swapped = world(
    (w) => void map(w, mapId).pins!.push({ note, x: 5, y: 5, visibility: "player" }),
  );
  expect(hidSomething(moved, swapped)).toBe(true);
});

it("an area and a route", () => {
  const without = (kind: "regions" | "routes", word: string) => {
    const key = [...before.has].find((k) => k.startsWith(word))!;
    const [, mapId, id] = key.split(" ");
    return world((w) => {
      const all: { id: string; visibility?: unknown }[] = map(w, mapId)[kind]!;
      all.find((x) => x.id === id)!.visibility = "dm";
    });
  };
  expect(hidSomething(before, without("regions", "area "))).toBe(true);
  fs.cpSync("content-next", path.join(root, "content-next"), { recursive: true });
  expect(hidSomething(before, without("routes", "route "))).toBe(true);
});

it("ground: fog painted back, a small spot too, a softer edge, fog on an open map", () => {
  const changes: ((c: CampaignFileV2) => void)[] = [
    (c) => paintOn(c, box(100, 100, 104, 104), "cover"),
    (c) => void (c.maps.oskmark.featherPx = 40),
    (c) => void (c.maps["quessaly-world"] = { state: "fogged", reveals: [box(0, 0, 600, 400)] }),
  ];
  for (const change of changes) {
    fs.cpSync("content-next", path.join(root, "content-next"), { recursive: true });
    expect(hidSomething(before, campaign(change))).toBe(true);
  }
});

it("a map's picture: another file, other bytes in the same one, a shape left out", () => {
  const file = at("quessaly/_atlas/images/oskmark.png");
  const bytes = fs.readFileSync(file);
  fs.writeFileSync(file, Buffer.concat([bytes, Buffer.from("x")]));
  expect(hidSomething(before, getsNow(root, "sandbox"))).toBe(true);
  fs.writeFileSync(file, bytes);
  const blended = world((w) => {
    map(w).layers[0].blend = { into: "land", leaveOut: [box(0, 0, 1, 1)] };
  });
  expect(hidSomething(before, blended)).toBe(true);
});

it("anything, when it can't be compared", () => {
  const broken = { ...before, has: null } as unknown as Gets;
  expect(hidSomething(before, broken)).toBe(true);
});

it("a note's text alone hides no place, and is told apart", () => {
  const [key] = [...before.has].filter((k) => k.startsWith("note "));
  const id = key.slice(5);
  const files = fs.readdirSync(at("quessaly"), { recursive: true, encoding: "utf8" });
  const rel = files.find(
    (f) =>
      (f.endsWith(".md") && fs.readFileSync(at(`quessaly/${f}`), "utf8").includes(id)) ||
      path.basename(f, ".md") === id,
  )!;
  fs.appendFileSync(at(`quessaly/${rel}`), "\nOne more line.\n");
  const after = getsNow(root, "sandbox");
  expect(hidSomething(before, after)).toBe(false);
  expect(changedNotes(before, after).size).toBe(1);
  expect(addsNothing(before, after)).toBe(false);
  expect(withdrew(before, after)).toBe(true);
});

it("another name of the campaign: the page itself says it", () => {
  expect(
    hidSomething(
      before,
      campaign((c) => void (c.name = "The Drowned Crown")),
    ),
  ).toBe(true);
});

it("a reveal withdraws no text, and another colour of the sea does", () => {
  expect(
    withdrew(
      before,
      campaign((c) => void (c.maps.oskmark = { state: "open" })),
    ),
  ).toBe(false);
  const sea = edit<{ ocean: Record<string, unknown> }>("_atlas/atlas.yaml", (a) => {
    a.ocean.color = "#123456";
  });
  expect(hidSomething(before, sea)).toBe(false);
  expect(withdrew(before, sea)).toBe(true);
});

const route = (w: WorldFileV2) =>
  map(w, "quessaly-world").routes!.find((r) => r.id === "gull-road")!;
const area = (w: WorldFileV2) =>
  map(w, "quessaly-world").regions!.find((r) => r.id === "saltmeadow")!;
const pinOf = (w: WorldFileV2) =>
  map(w, "quessaly-world").pins!.find((p) => p.note === "the-lantern-arch")!;

it.each<[string, (w: WorldFileV2) => void]>([
  ["a route's last leg", (w) => void route(w).waypoints.pop()],
  ["a route's name", (w) => void (route(w).name = "The Road")],
  ["an area's name", (w) => void (area(w).name = "The Meadow")],
  ["an area's shape", (w) => void area(w).points.pop()],
  ["a map's name", (w) => void (map(w).name = "The Mark")],
  ["the map a pin opens", (w) => void delete pinOf(w).opensMap],
])("what stands on a map and says something else now: %s", (_, change) => {
  expect(hidSomething(before, world(change))).toBe(true);
});

it("a pin's name, also when it moves at once", () => {
  const named = world((w) => void (pinOf(w).label = "Grave of the king"));
  const plain = world((w) => {
    delete pinOf(w).label;
    pinOf(w).x += 3;
  });
  expect(hidSomething(named, plain)).toBe(true);
});

it("not who else gets an area", () => {
  const after = world((w) => void (area(w).visibility = { main: "dm", sandbox: "player" }));
  expect(hidSomething(before, after)).toBe(false);
});

it("a note's title, and not its text", () => {
  const file = at("quessaly/places/the-lantern-arch.md");
  const text = fs.readFileSync(file, "utf8");
  const title = /^title: .*$/m;
  expect(text).toMatch(title);
  // With an id of its own, or another title makes it another note.
  const own = text.replace("atlas:\n", "atlas:\n  id: the-lantern-arch\n");
  fs.writeFileSync(file, own);
  const was = getsNow(root, "sandbox");
  expect(hidSomething(before, was)).toBe(false);
  fs.writeFileSync(file, own.replace(title, "title: The Arch"));
  const now = getsNow(root, "sandbox");
  expect(now.has).toEqual(was.has);
  expect(hidSomething(was, now)).toBe(true);
});

it("a sound that is gone", () => {
  const sound = {
    id: "gulls",
    points: box(10, 10, 60, 60),
    visibility: "player" as const,
    bed: { src: "audio/frog-chorus.ogg" },
  };
  const loud = world((w) => void (map(w, "quessaly-world").sound = [sound]));
  expect(hidSomething(before, loud)).toBe(false);
  expect(addsNothing(before, loud)).toBe(false);
  const still = world((w) => void delete map(w, "quessaly-world").sound);
  expect(hidSomething(loud, still)).toBe(true);
});

it("a note's picture: another one, other bytes, gone; not one that comes with them", () => {
  const arch = (w: WorldFileV2) => w.notes!["the-lantern-arch"];
  const other = world((w) => void (arch(w).picture = "images/oskmark.png"));
  expect(hidSomething(before, other)).toBe(true);
  expect(hidSomething(other, before)).toBe(true);
  fs.cpSync("content-next", path.join(root, "content-next"), { recursive: true });
  fs.appendFileSync(at("quessaly/_atlas/images/the-lantern-arch.png"), "x");
  expect(hidSomething(before, getsNow(root, "sandbox"))).toBe(true);
  fs.cpSync("content-next", path.join(root, "content-next"), { recursive: true });
  const file = at("quessaly/places/the-lantern-arch.md");
  fs.appendFileSync(file, "\n![[oskmark.png]]\n");
  const more = getsNow(root, "sandbox");
  expect(hidSomething(before, more)).toBe(false);
  expect(hidSomething(more, before)).toBe(true);
  // Now only for the DM.
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/!\[\[oskmark.png\]\]/, "%%$&%%"));
  expect(hidSomething(more, getsNow(root, "sandbox"))).toBe(true);
});

it("a hidden part that was shown, and not one that is shown now", () => {
  const file = at("quessaly/places/the-lantern-arch.md");
  fs.appendFileSync(file, "\n%%The king sleeps below.%%\n");
  const { body, data } = readContent(root).loaded.notes.find(
    (n) => n.note.id === "the-lantern-arch",
  )!.note;
  const { print } = hiddenParts({ id: "the-lantern-arch", body, data }).at(-1)!;
  const kept = getsNow(root, "sandbox");
  const choose = (to: unknown) =>
    world((w) => void (w.hiddenParts = { "the-lantern-arch": { [print]: to } }));
  const shown = choose("everyone");
  expect(hidSomething(kept, shown)).toBe(false);
  expect([...changedNotes(kept, shown)]).toEqual(["the-lantern-arch"]);
  expect(addsNothing(kept, shown)).toBe(false);
  expect(hidSomething(shown, kept)).toBe(true);
  expect(hidSomething(shown, choose({ for: "Ada Quill" }))).toBe(true);
});

it("the sound of the sea", () => {
  const sea = (visibility: "player" | "dm") =>
    edit<{ ocean: Record<string, unknown> }>("_atlas/atlas.yaml", (a) => {
      a.ocean.sound = { world: "quessaly", visibility, bed: { src: "audio/frog-chorus.ogg" } };
    });
  const loud = sea("player");
  expect(hidSomething(before, loud)).toBe(before.has.has("sound of the sea"));
  expect(hidSomething(loud, sea("dm"))).toBe(true);
});
