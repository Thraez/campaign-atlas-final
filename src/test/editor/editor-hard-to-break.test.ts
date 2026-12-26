// @vitest-environment node
/**
 * R-97: saves cut off halfway, files another program or window changed, files
 * that can't be read, and an atlas folder that is gone. The real store on the
 * real dev-server routes, over a copy of the test world.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import type { VersionDetail, VersionSummary } from "../../../scripts/atlas/editor-history/versions";
import { loadAtlasModel } from "../../../scripts/atlas/loadAtlasModel";
import { ApiError } from "@/editor/api";
import * as c from "@/editor/model/commands";
import type { RescueReply } from "@/editor/start/rescueApi";
import { EditorStore } from "@/editor/store";
import { editorServer } from "../helpers/editorServer";

const WORLD = "skerrow/_atlas/world.yaml";
const MAIN = "_atlas/campaigns/main.yaml";
const GILDA = "quessaly/npcs/gilda-moth.md";
const CONFIG = JSON.parse(fs.readFileSync("atlas.next.config.json", "utf8"));

let server: ReturnType<typeof editorServer>;
let store: EditorStore;
beforeEach(async () => {
  server = editorServer();
  store = await opened();
});
afterEach(() => server.close());

/** Another window on the same atlas. */
async function opened() {
  const s = new EditorStore(server.api, async () => "h");
  await s.load();
  return s;
}
const ready = (s = store) => {
  const now = s.getState();
  if (now.status !== "ready") throw new Error(JSON.stringify(now));
  return now;
};
const rename = (name: string, s = store) =>
  expect(s.run("Rename", c.updateMap("hookhaven", { name }))).toBeNull();
const nameOf = (s = store) => c.findMap(ready(s).set, "hookhaven")!.map.name;
const versions = async () =>
  (await server.call<{ versions: VersionSummary[] }>("GET", P.history)).versions;
/** Every text of a file that "Earlier versions" can bring back. */
const kept = async (rel: string) => {
  const all = await Promise.all(
    (await versions()).map((v) =>
      server.call<VersionDetail>("GET", P.historyVersion, { id: v.id }),
    ),
  );
  return all.flatMap((v) => v.files.filter((f) => f.path === rel).map((f) => f.text ?? ""));
};
const look = () => server.call<RescueReply>("GET", P.rescue);
const putBack = (back: RescueReply["back"]) =>
  server.call<{ aside: string }>("POST", P.rescue, {}, { back });

describe("the same atlas in two windows", () => {
  it("a window where nothing was changed takes what the other one saved", async () => {
    const other = await opened();
    rename("Other", other);
    await other.flush();
    await store.refresh();
    expect(ready().save).toEqual({ kind: "saved" });
    expect(nameOf()).toBe("Other");
  });

  it("Keep mine and Reload both leave the version that lost under Earlier versions", async () => {
    const other = await opened();
    rename("Other", other);
    await other.flush();
    rename("Mine");
    await store.flush();
    expect(ready().save).toEqual({ kind: "conflict", paths: [WORLD] });
    expect(await store.keepMine()).toBeNull();
    expect(server.read(WORLD)).toContain("name: Mine");
    expect(await kept(WORLD)).toContainEqual(expect.stringContaining("name: Other"));

    rename("Unsaved", other);
    await other.openNote(GILDA);
    other.typeNote(GILDA, `${server.read(GILDA)}Typed there.\n`);
    await other.flush();
    expect(ready(other).save.kind).toBe("conflict");
    expect(await other.reload()).toEqual({ kept: true });
    expect(nameOf(other)).toBe("Mine");
    expect(await kept(WORLD)).toContainEqual(expect.stringContaining("name: Unsaved"));
    expect(await kept(GILDA)).toContainEqual(expect.stringContaining("Typed there."));
    // "Earlier versions" says of which things, for the one taken over and the one given up.
    const named = (await versions()).flatMap((v) => (v.conflict ? [v.conflict] : []));
    expect(named).toEqual([
      expect.arrayContaining(["The Skerrow Isles", "Gilda Moth"]),
      ["The Skerrow Isles"],
    ]);
  });

  it("Reload changes nothing when what isn't saved can't be kept", async () => {
    server.put(WORLD, server.read(WORLD) + "# git\n");
    rename("Mine");
    await store.flush();
    server.api.aside = () => Promise.reject(new ApiError(0, "offline"));
    expect(await store.reload()).toEqual({ problem: "offline", kept: false });
    expect(nameOf()).toBe("Mine");
  });
});

describe("the server stops under an open editor", () => {
  it("a save it didn't answer is tried again by itself", async () => {
    vi.useFakeTimers();
    try {
      const { write } = server.api;
      server.api.write = () => Promise.reject(new ApiError(0, "not answering"));
      const stop = store.subscribe(() => {});
      rename("Mine");
      await store.flush();
      expect(ready().save).toEqual({ kind: "failed", message: "not answering" });
      server.api.write = write;
      await vi.advanceTimersByTimeAsync(3000);
      vi.useRealTimers();
      await vi.waitFor(() => expect(ready().save.kind).toBe("saved"));
      expect(server.read(WORLD)).toContain("name: Mine");
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the atlas folder is moved away", () => {
  it("keeps what isn't saved until it is back, and never offers an empty start unasked", async () => {
    rename("First");
    await store.flush();
    fs.renameSync(server.at(""), path.join(server.root, "away"));
    rename("Mine");
    await store.flush();
    const { save } = ready();
    expect(save).toMatchObject({ kind: "failed", message: expect.stringMatching(/put it back/) });
    expect(server.has(WORLD)).toBe(false);
    expect((await fresh()).code).toBe("AtlasGone");

    fs.renameSync(path.join(server.root, "away"), server.at(""));
    await store.flush();
    expect(ready().save.kind).toBe("saved");
    expect(server.read(WORLD)).toContain("name: Mine");
  });

  it("Keep mine doesn't write over another atlas the server opens meanwhile", async () => {
    const { source } = server.api;
    server.put(WORLD, server.read(WORLD) + "# another\n");
    rename("Mine");
    await store.flush();
    const before = server.read(WORLD);
    server.api.source = async () => {
      const { testWorld: _was, ...reply } = await source();
      return ready().testWorld ? reply : { ...reply, testWorld: true };
    };
    expect(await store.keepMine()).toMatch(/another atlas/);
    expect(server.read(WORLD)).toBe(before);
    expect(nameOf()).toBe("Mine");
  });
});

/** What a newly opened editor says. */
async function fresh() {
  const s = (await opened()).getState();
  if (s.status !== "error") throw new Error("it opened");
  return s;
}

const conflict = (text: string) => `<<<<<<< HEAD\n${text}=======\n${text}>>>>>>> other\n`;

describe("source files that can't be read", () => {
  beforeEach(async () => {
    // So there is an earlier version.
    rename("Kept");
    await store.flush();
    await server.call("POST", P.history);
  });

  it.each<[string, (t: string) => string | Buffer, unknown, RegExp]>([
    ["empty", () => "", undefined, /empty/],
    ["zeros", (t) => Buffer.alloc(t.length), 1, /damaged/],
    [
      "half written",
      (t) => `${t.slice(0, t.indexOf("name:"))}name: "Skerr`,
      expect.any(Number),
      /YAML/,
    ],
    ["a git merge", (t) => `# mine\n${conflict(t)}`, 2, /git merge/],
  ])(
    "%s: names the file and line, writes nothing, and puts it back",
    async (_, breakIt, line, why) => {
      const good = server.read(WORLD);
      server.put(WORLD, breakIt(good));
      const broken = fs.readFileSync(server.at(WORLD));
      expect((await fresh()).code).toBe("BrokenFiles");
      const { broken: files, back } = await look();
      expect(files).toEqual([
        { file: WORLD, ...(line !== undefined && { line }), why: expect.stringMatching(why) },
      ]);
      expect(back!.files.map((f) => f.path)).toEqual([WORLD]);
      expect(fs.readFileSync(server.at(WORLD)).equals(broken)).toBe(true);

      const { aside } = await putBack(back);
      expect(server.read(WORLD)).toBe(good);
      expect(fs.readFileSync(path.join(server.root, aside, WORLD)).equals(broken)).toBe(true);
      expect(nameOf(await opened())).toBe("Kept");
    },
  );

  it("a save cut off between its files: brings the missing one back", async () => {
    fs.rmSync(server.at(MAIN));
    expect((await fresh()).code).toBe("BrokenFiles");
    const { back } = await look();
    expect(back!.files.map((f) => f.path)).toContain(MAIN);
    await putBack(back);
    expect(nameOf(await opened())).toBe("Kept");
  });

  it("a new world cut off before the atlas lists it: goes back to before that save", async () => {
    const extra = "farrow/_atlas/world.yaml";
    server.put(extra, "world:\n  id: farrow\n  name: Farrow\nmaps: []\n");
    expect((await fresh()).code).toBe("BrokenFiles");
    const { back } = await look();
    expect(back!.files).toEqual([expect.objectContaining({ path: extra, goes: true })]);
    const { aside } = await putBack(back);
    expect(server.has(extra)).toBe(false);
    expect(fs.existsSync(path.join(server.root, aside, extra))).toBe(true);
    expect(nameOf(await opened())).toBe("Kept");
  });

  it("never puts back what the DM gave up with Reload", async () => {
    const other = await opened();
    rename("Saved");
    await store.flush();
    rename("Given up", other);
    await other.flush();
    expect(await other.reload()).toEqual({ kept: true });
    rename("Saved later");
    await store.flush();
    expect(await kept(WORLD)).toContainEqual(expect.stringContaining("name: Given up"));
    server.put(WORLD, "");
    const { back } = await look();
    await putBack(back);
    expect(server.read(WORLD)).not.toContain("Given up");
    expect(nameOf(await opened())).toMatch(/^(Kept|Saved)/);
  });

  it("puts nothing back when a file changed after the DM looked", async () => {
    server.put(WORLD, "");
    const { back } = await look();
    server.put(WORLD, "maps: [");
    await expect(putBack(back)).rejects.toThrow(/changed meanwhile/);
    expect(server.read(WORLD)).toBe("maps: [");
  });

  it("an open editor isn't emptied by one: it asks, and Keep mine puts ours back", async () => {
    server.put(WORLD, conflict(server.read(WORLD)));
    const open = store;
    await open.refresh();
    expect(ready(open).save.kind).toBe("conflict");
    expect(await open.keepMine()).toBeNull();
    expect(ready(open).save.kind).toBe("saved");
    expect(nameOf(await opened())).toBe("Kept");
  });
});

it("says so when there is no earlier version to put back", async () => {
  server.put(WORLD, "");
  expect(await look()).toMatchObject({ broken: [{ file: WORLD }], back: null });
});

describe("notes that can't be read", () => {
  it.each<[string, (t: string) => string | Buffer, RegExp]>([
    ["empty", () => "", /empty/],
    ["zeros", (t) => Buffer.alloc(t.length), /Line 1: .*damaged/],
    ["half written", (t) => t.slice(0, 12), /no closing fence/],
    ["a git merge in its text", (t) => `${t}\n${conflict("Two.\n")}`, /Line \d+: .*git merge/],
  ])("%s: the editor opens, names it, and it is dm", async (_, breakIt, why) => {
    const was = server.read(GILDA);
    server.put(GILDA, breakIt(was));
    const s = await opened();
    const note = ready(s).notes.find((n) => n.path === GILDA)!;
    expect(note).toMatchObject({ visibility: "dm", secret: true });
    expect(note.unreadable).toMatch(why);
    await s.flush();
    expect(fs.readFileSync(server.at(GILDA)).equals(Buffer.from(breakIt(was)))).toBe(true);
  });

  it("the build stops on a git merge in a note's text: both versions would ship", () => {
    server.put(GILDA, `${server.read(GILDA)}\n${conflict("Two.\n")}`);
    expect(() => loadAtlasModel(server.at(""), CONFIG)).toThrow(/gilda-moth\.md.*git merge/s);
  });
});
