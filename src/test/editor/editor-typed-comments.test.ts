// @vitest-environment node
/** R-129: comments typed by hand outlive Keep mine over a broken file, and stay with their own pin. */
import fs from "node:fs";
import yaml from "js-yaml";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { worldFile } from "@/atlas/content/v2SourceSet";
import * as c from "@/editor/model/commands";
import { matchItems, statesToWrite } from "@/editor/keepComments";
import { EditorStore } from "@/editor/store";
import { withTypedComments } from "@/editor/typedComments";
import { editorServer } from "../helpers/editorServer";

const FILE = worldFile("skerrow");
const real = fs.readFileSync("content/astrath-deeprealm/_atlas/world.yaml", "utf8");

describe("the comments of a broken file", () => {
  const OURS = `# head
maps:
  # the isles
  - id: isles
    name: The Isles
    pins:
      - { note: gull, x: 1, y: 2 }
      - { note: gull, x: 5, y: 6 }
  - id: haven
    name: Haven
`;
  /** What the DM made of it, and what we make of that. */
  const typed = (...edits: [string, string][]) => {
    const broken = edits.reduce((t, [a, b]) => {
      expect(t).toContain(a);
      return t.replace(a, b);
    }, OURS);
    const out = withTypedComments(OURS, broken);
    expect(yaml.load(out)).toEqual(yaml.load(OURS));
    expect(withTypedComments(out, broken)).toBe(out);
    return out;
  };

  it("go above and behind the same lines, also the broken one", () => {
    expect(
      typed(
        ["    name: The Isles", '    # its old name\n    name: "The Isles # say it aloud'],
        ["      - { note: gull, x: 5", "      # the second gull\n      - { note: gull, x: 5"],
        ["  - id: haven", "\n  # --- towns ---\n\n  - id: haven # small"],
        ["name: Haven\n", "name: Haven\n# foot\n"],
      ),
    ).toBe(`# head
maps:
  # the isles
  - id: isles
    # its old name
    name: The Isles # say it aloud
    pins:
      - { note: gull, x: 1, y: 2 }
      # the second gull
      - { note: gull, x: 5, y: 6 }

  # --- towns ---

  - id: haven # small
    name: Haven
# foot
`);
  });

  it("takes a changed comment for the old one, and gives back none that was only taken out", () => {
    const out = typed(["  # the isles", "  # the outer isles"], ["maps:", "maps"]);
    expect(out).toBe(OURS.replace("# the isles", "# the outer isles"));
    expect(typed(["  # the isles\n", ""], ["maps:", "maps"])).toBe(OURS);
  });

  it("a comment that was moved is only where it was moved to, if that is sure", () => {
    const isles = "  # the isles\n";
    const moved = OURS.replace(isles, "").replace("  - id: haven", `${isles}  - id: haven`);
    const move: [string, string][] = [[isles, ""], ["  - id: haven", `${isles}  - id: haven`]]; // prettier-ignore
    expect(typed(...move, ["maps:", "maps"])).toBe(moved);
    // Onto the line that is broken, or away from one that is gone: at both.
    const both = OURS.replace("  - id: haven", `${isles}  - id: haven`);
    expect(typed(...move, ["- id: haven", '- id: "haven'])).toBe(both);
    expect(typed(...move, ["  - id: isles\n", ""], ["maps:", "maps"])).toBe(both);
    // With a new entry it isn't in ours, so it stays.
    expect(typed([isles, ""], ["  - id: haven", `${isles}  - id: new\n  - id: haven`], ["maps:", "maps"])).toBe(OURS); // prettier-ignore
  });

  it("a new entry keeps its own comment, and gives it to no other", () => {
    const added = '  # a new one\n  - id: new\n    name: "New\n';
    expect(typed(["  - id: haven", `${added}  # the town\n  - id: haven`])).toBe(
      OURS.replace("  - id: haven", "  # the town\n  - id: haven"),
    );
  });

  it("never takes a line of a text for a comment", () => {
    const ours = 'a: |\n  one\n  two\nb: "x # y"\nc: 1\n';
    const broken = 'a: |\n  one\n  # three\n  two\nb: "x # z"\n# about c\nc: [1\n';
    expect(withTypedComments(ours, broken)).toBe(ours.replace("c: 1", "# about c\nc: 1"));
  });

  it("finds each spot in the real world.yaml", () => {
    const lines = real.split("\n");
    const at = lines.flatMap((l, i) => (/^ *- id: /.test(l) ? [i] : []));
    expect(at.length).toBeGreaterThan(5);
    const want = lines.flatMap((l, i) =>
      at.includes(i) ? [`${/^ */.exec(l)![0]}# mark ${i}`, l] : [l],
    );
    const broken = [...want];
    broken[broken.findIndex((l) => l.includes("name: Eloria"))] += ' "';
    broken.splice(-40, 1, "\t: [");
    expect(withTypedComments(real, broken.join("\n"))).toBe(want.join("\n"));
  });
});

describe("in the editor", () => {
  let server: ReturnType<typeof editorServer>;
  let store: EditorStore;
  const set = () => {
    const s = store.getState();
    if (s.status !== "ready") throw new Error(JSON.stringify(s));
    return s.set;
  };
  const saved = async () => {
    await store.flush();
    expect(store.getState()).toMatchObject({ save: { kind: "saved" } });
    return server.read(FILE);
  };
  const open = async () => {
    store = new EditorStore(server.api, async () => "");
    await store.load();
  };
  beforeEach(async () => {
    server = editorServer();
    await open();
  });
  afterEach(() => server.close());

  it("Keep mine keeps the comments typed while the file was broken, and Undo does too", async () => {
    expect(store.run("Rename", c.updateMap("hookhaven", { name: "First" }))).toBeNull();
    const before = await saved();
    const broken = before
      .replace(/^( *)- id: hookhaven$/m, "$1# <typed>\n$&")
      .replace("name: First", 'name: "First');
    expect(broken).toContain("# <typed>");
    server.put(FILE, broken);
    expect(store.run("Rename", c.updateMap("hookhaven", { name: "Mine" }))).toBeNull();
    await store.flush();
    expect(store.getState()).toMatchObject({ save: { kind: "conflict" } });
    expect(await store.keepMine()).toBeNull();
    const text = await saved();
    expect(text).toMatch(/# <typed>\n *- id: hookhaven\n/);
    expect(text).toContain("name: Mine");
    await store.undo();
    await store.undo();
    expect(await saved()).toMatch(/# <typed>\n *- id: hookhaven\n/);
  });

  /** One note with three pins, each with a comment that says where it was. */
  const threePins = async () => {
    const map = set()
      .worlds.get("skerrow")!
      .maps.find((m) => m.id === "hookhaven")!;
    const note = set()
      .worlds.get("skerrow")!
      .maps.flatMap((m) => m.pins ?? [])[0].note;
    const first = map.pins?.length ?? 0;
    for (const x of [1, 2, 3]) store.run("Pin", c.addPin("hookhaven", note, [x, 7]));
    const text = await saved();
    let n = 0;
    const lines = text.split("\n").flatMap((l, i, all) => {
      const pin = l.trim() === `- note: ${note}` && all[i + 2].endsWith(": 7");
      return pin ? [`${/^ */.exec(l)![0]}# <pin ${++n}>`, l] : [l];
    });
    server.put(FILE, lines.join("\n"));
    expect(n).toBe(3);
    await open();
    return first;
  };
  /** The x of the pin below each comment. */
  const marks = (text: string) =>
    Object.fromEntries([...text.matchAll(/# <pin (\d)>\n[^#]*?\bx: (\d+)/g)].map((m) => [m[1], +m[2]])); // prettier-ignore

  it("two pins of one note changed in one save keep their own comments", async () => {
    const i = await threePins();
    expect(marks(server.read(FILE))).toEqual({ 1: 1, 2: 2, 3: 3 });
    // The first goes, the second moves.
    store.run("Delete", c.deletePin("hookhaven", i));
    store.run("Move", c.movePin("hookhaven", i, [20, 7]));
    expect(marks(await saved())).toEqual({ 2: 20, 3: 3 });
    // The second to where the third was, which moves on.
    store.run("Move", c.movePin("hookhaven", i + 1, [30, 7]));
    store.run("Move", c.movePin("hookhaven", i, [3, 7]));
    expect(marks(await saved())).toEqual({ 2: 3, 3: 30 });
  });

  it("a pin moved onto its note's other pin is still itself", () => {
    const pin = (x: number) => ({ note: "gull", x });
    expect(matchItems([pin(1), pin(2)], [pin(2), pin(2)])).toEqual([0, 1]);
  });

  it("writes the steps between only for twins that are mixed up, however many steps there are", () => {
    const at = (note: string, x: number) => ({ note, x });
    const file = (...pins: object[]) => ({ maps: [{ id: "m", pins }] });
    const [a, b, own] = [at("gull", 1), at("gull", 2), at("inn", 9)];
    // A hundred moves of one, and of one of two that have one name.
    const moves = (rest: object[], note: string) =>
      Array.from({ length: 100 }, (_, i) => file(at(note, 50 + i), ...rest));
    const plain = [file(at("mill", 1), own), ...moves([own], "mill")];
    expect(statesToWrite(plain)).toEqual([plain[100]]);
    const twins = [file(a, b), ...moves([b], "gull")];
    expect(statesToWrite(twins)).toEqual([twins[100]]);
    // The first goes, the second moves: the first step says who is left.
    const gone = [file(a, b), file(b), ...moves([], "gull")];
    expect(statesToWrite(gone)).toEqual([gone[1], gone[101]]);
    expect(statesToWrite([file(a)])).toEqual([]);
  });

  it("also when a file changed on disk came in between, and one lies on the other", async () => {
    const i = await threePins();
    server.put(FILE, `# by hand\n${server.read(FILE)}`);
    store.run("Delete", c.deletePin("hookhaven", i));
    await store.flush();
    expect(store.getState()).toMatchObject({ save: { kind: "conflict" } });
    store.run("Move", c.movePin("hookhaven", i, [20, 7]));
    expect(await store.keepMine()).toBeNull();
    const text = await saved();
    expect(text).toContain("# by hand");
    expect(marks(text)).toEqual({ 2: 20, 3: 3 });
    store.run("Move", c.movePin("hookhaven", i, [3, 7]));
    store.run("Move", c.movePin("hookhaven", i, [4, 7]));
    expect(marks(await saved())).toEqual({ 2: 4, 3: 3 });
  });
});
