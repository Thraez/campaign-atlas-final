// @vitest-environment node
/**
 * What the older saved copies of R-73 could bring back, Earlier versions can
 * too: another program's text, the last few texts of a file however old, and
 * the copies that were on this computer already.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  HISTORY_DIR,
  keepVersion,
  OLD_COPIES_DIR,
  openVersion,
  TEXTS_KEPT,
} from "../../../scripts/atlas/editor-history/versions";
import { hashOf, readEditorConfig } from "../../../scripts/atlas/editor-routes/contentRoot";
import type { HistoryApi } from "@/editor/history/api";
import { isPlayerVisible } from "@/atlas/content/visibility";
import { changesIn, lineChanges } from "@/editor/history/lines";
import { outcomeOf, readVersion } from "@/editor/history/restore";
import { shownBy } from "@/editor/history/shown";
import * as c from "@/editor/model/commands";
import { noteChoice } from "@/editor/model/noteCommands";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { EditorStore } from "@/editor/store";
import { editorServer } from "../helpers/editorServer";
import { ATLAS_FILES, FERRY, HARBOUR, historyApiOf, MILLER, noteText, WORLD } from "../helpers/historyAtlas"; // prettier-ignore

const DAY = 24 * 60;
const RED = "_atlas/campaigns/red.yaml";
let server: ReturnType<typeof editorServer>;
let api: HistoryApi;
const cfg = () => readEditorConfig(server.root);
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const save = (rel: string, text: string) =>
  server.api.write([{ path: rel, text, baseHash: hashOf(server.read(rel)) }]);
/** The texts of `rel` that can come back, newest first. */
const textsOf = async (rel: string) =>
  (await api.list()).flatMap((v) => {
    const f = openVersion(server.root, cfg(), v.id).files.find((x) => x.path === rel);
    return f ? [f.text] : [];
  });

beforeEach(() => {
  server = editorServer(ATLAS_FILES);
  api = historyApiOf(server);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await server.close();
});

it("always keeps a text another program wrote before a save replaces it", async () => {
  const first = server.read(MILLER);
  await save(MILLER, noteText("The Miller", "One."));
  await save(MILLER, noteText("The Miller", "Two."));
  expect(await textsOf(MILLER)).toEqual([first]);
  const theirs = noteText("The Miller", "From Obsidian.");
  server.put(MILLER, theirs);
  await save(MILLER, noteText("The Miller", "Mine."));
  expect(await textsOf(MILLER)).toEqual([theirs, first]);
  await save(MILLER, noteText("The Miller", "Mine again."));
  expect(await textsOf(MILLER)).toHaveLength(2);
});

describe("the last few texts of a file", () => {
  /** One a time, ten minutes apart, on one day long ago. */
  const evening = async (count: number, daysAgo: number, file = MILLER) => {
    for (let i = 0; i < count; i++) {
      server.put(file, noteText(file === MILLER ? "The Miller" : "The Ferry", `Text ${i}.`));
      const t = ago(daysAgo * DAY);
      t.setHours(18, i * 10, 0, 0);
      await keepVersion(server.root, cfg(), t);
    }
  };

  it("stay however long ago, without the rest of the atlas, and older ones go", async () => {
    await evening(10, 20);
    server.put(MILLER, noteText("The Miller", "Now."));
    await keepVersion(server.root, cfg(), ago(10));
    await keepVersion(server.root, cfg());
    const list = await api.list();
    // The first ever and the last of that day are whole.
    expect(list.filter((v) => !v.part)).toHaveLength(4);
    const texts = (await textsOf(MILLER)).map((t) => /Text \d/.exec(t!)?.[0]);
    expect(texts).toEqual([9, 8, 7, 6, 5, 4, 0].map((i) => `Text ${i}`));
    expect(TEXTS_KEPT).toBe(7); // Those six, and the one it has now.
    const part = list.find((v) => v.part)!;
    expect(await api.open(part.id)).toMatchObject({
      campaigns: ["red", "blue"],
      files: [{ path: MILLER }],
    });
    // Newer texts take the place of older ones.
    await evening(8, 5);
    await keepVersion(server.root, cfg());
    expect((await api.list()).filter((v) => v.part && v.at < ago(15 * DAY).toISOString())).toEqual([]); // prettier-ignore
  });

  it("all stay when a version can't be deleted and the next time tries again", async () => {
    await evening(4, 20);
    const rm = fs.rmSync.bind(fs);
    let failed = false;
    const spy = vi.spyOn(fs, "rmSync").mockImplementation((file, options) => {
      if (
        !failed &&
        path.basename(path.dirname(String(file))) === "versions" &&
        String(file).endsWith(".json")
      ) {
        failed = true;
        throw Object.assign(new Error("busy"), { code: "EBUSY" });
      }
      rm(file, options);
    });
    server.put(MILLER, noteText("The Miller", "Now."));
    await expect(keepVersion(server.root, cfg())).rejects.toThrow("busy");
    spy.mockRestore();
    const texts = async () => (await textsOf(MILLER)).map((t) => /Text \d/.exec(t!)?.[0]);
    const all = [3, 2, 1, 0].map((i) => `Text ${i}`);
    expect([...new Set(await texts())]).toEqual(all);
    await keepVersion(server.root, cfg());
    expect(await texts()).toEqual(all);
    await keepVersion(server.root, cfg());
    expect(await texts()).toEqual(all);
  });

  it("nothing goes while a version can't be read", async () => {
    await evening(4, 20);
    const dir = path.join(server.root, HISTORY_DIR, "content-next", "versions");
    fs.writeFileSync(path.join(dir, fs.readdirSync(dir)[1]), "{");
    await keepVersion(server.root, cfg());
    expect(fs.readdirSync(dir)).toHaveLength(5);
  });
});

describe("the saved copies that were there before", () => {
  const oldCopy = (rel: string, minutes: number, text: string) => {
    const id = ago(minutes).toISOString().replace(/[:.]/g, "-");
    const file = path.join(server.root, OLD_COPIES_DIR, "content-next", rel, `${id}.txt`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return file;
  };
  const top = () => path.join(server.root, OLD_COPIES_DIR, "content-next");

  it("are in the list with their own times, byte for byte, and the old folder goes", async () => {
    const at = ago(3 * DAY);
    vi.useFakeTimers({ now: at, toFake: ["Date"] });
    oldCopy(MILLER, 0, "---\r\ntitle: The Miller\r\n---\r\nOld.\r\n");
    oldCopy(WORLD, 0, server.read(WORLD).replace("name: Valley", "name: Old Valley"));
    oldCopy(FERRY, 30, server.read(FERRY));
    vi.useRealTimers();
    const list = await api.list();
    // The ferry's is as it is now.
    expect(list).toEqual([{ id: expect.any(String), at: at.toISOString(), differs: 2, part: true }]); // prettier-ignore
    expect(await textsOf(MILLER)).toEqual(["---\r\ntitle: The Miller\r\n---\r\nOld.\r\n"]);
    expect(fs.existsSync(top())).toBe(false);
    expect(await api.list()).toEqual(list);
  });

  it("stay where they are when one can't be taken over", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const file = oldCopy(MILLER, 60, noteText("The Miller", "Old."));
    fs.writeFileSync(path.join(top(), "stray.txt"), "?");
    expect(await api.list()).toEqual([]);
    expect(fs.existsSync(file)).toBe(true);
    expect(warn.mock.calls[0][0]).toContain("couldn't be taken over yet");
    fs.rmSync(path.join(top(), "stray.txt"));
    expect(await api.list()).toHaveLength(1);
  });

  it("show nothing to a campaign made since, and take a picture out of the trash", async () => {
    oldCopy(WORLD, 60, server.read(WORLD));
    await keepVersion(server.root, cfg(), ago(120));
    const store = new EditorStore(server.api, async (p) => hashOf(fs.readFileSync(server.at(p))));
    await store.load();
    expect(store.run("Add", c.addCampaign("green", "Green Table", "red"))).toBeNull();
    expect(store.run("Delete", c.deleteMap("harbour"))).toBeNull();
    await store.flush();
    expect(server.has(HARBOUR)).toBe(false);
    const s = store.getState();
    if (s.status !== "ready") throw new Error("not ready");
    const part = (await api.list()).find((v) => v.part)!;
    const detail = await api.open(part.id);
    expect(detail.inTrash.map((p) => p.path)).toEqual([HARBOUR]);
    const now = { set: s.set, notes: s.notes };
    const version = readVersion(detail, now);
    expect(version.lines.map((l) => [l.path, l.blocked, l.bare])).toEqual([[WORLD, null, []]]);
    const out = outcomeOf(now, version, new Set([WORLD]));
    expect(out).toMatchObject({ problem: null, needs: [], pictures: [{ path: HARBOUR }] });
    const sees = (id: string) => campaignVerdicts(out.set, out.notes, id);
    expect(sees("red").pin("valley", 0)).toBeNull();
    expect(sees("green").map("valley")).not.toBeNull();
    expect(shownBy(now, out).map((x) => x.campaign)).not.toContain("green");
    expect(out.tell.join()).toContain("Green Table didn't exist then.");
  });

  /** A part with these files, then Red deleted and a note made for Blue, the only campaign left. */
  const redGone = async (...files: string[]) => {
    vi.useFakeTimers({ now: ago(60), toFake: ["Date"] });
    for (const f of files) oldCopy(f, 0, server.read(f));
    vi.useRealTimers();
    await keepVersion(server.root, cfg(), ago(120));
    const store = new EditorStore(server.api, async () => "");
    await store.load();
    expect(store.run("Delete", c.deleteCampaign("red"))).toBeNull();
    await store.flush();
    server.put(FERRY, noteText("The Ferry", "Crosses at dusk."));
    server.put("vale/npcs/spy.md", noteText("The Spy", "Watches the other table."));
    await store.load();
    const s = store.getState();
    if (s.status !== "ready") throw new Error("not ready");
    const part = (await api.list()).find((v) => v.part)!;
    const now = { set: s.set, notes: s.notes };
    const version = readVersion(await api.open(part.id), now);
    expect(version.lines.map((l) => l.path).sort()).toEqual([...files].sort());
    return (...ticked: string[]) => {
      const out = outcomeOf(now, version, new Set(ticked));
      expect(out).toMatchObject({ problem: null, needs: [] });
      const fresh = shownBy(now, out).find((x) => x.campaign === "red")?.fresh ?? [];
      const gets = (id: string) =>
        out.notes
          .filter((n) => isPlayerVisible(noteChoice(out.set, n, id)))
          .map((n) => n.id)
          .sort();
      const map = (id: string) => campaignVerdicts(out.set, out.notes, id).map("valley");
      expect([gets("blue"), map("blue")]).toEqual([["ferry", "miller", "spy"], null]);
      return { fresh, red: gets("red"), map: map("red"), tell: out.tell.join() };
    };
  };

  it("bring back a deleted campaign without what is there now", async () => {
    const what = await redGone(RED, FERRY);
    for (const ticked of [[RED], [RED, FERRY]]) {
      const out = what(...ticked);
      expect(out.red).toEqual([]);
      expect(out.map).not.toBeNull();
      expect(out.fresh).not.toContain("The Spy");
      expect(out.tell).toContain("Red Table see nothing on the maps of The Vale: this version");
      expect(out.tell).toContain("3 notes are hidden from the players of Red Table");
    }
  });

  it("bring back a deleted campaign with what they say it saw", async () => {
    const what = await redGone(RED, FERRY, WORLD);
    const out = what(RED, FERRY, WORLD);
    expect(out).toMatchObject({ red: ["ferry"], map: null });
    expect(out.tell).toMatch(/^2 notes are hidden from the players of Red Table/);
    expect(out.fresh).not.toContain("The Spy");
  });

  it("a damaged atlas file then opens nothing", async () => {
    oldCopy("_atlas/atlas.yaml", 60, "worlds: [");
    oldCopy(WORLD, 60, server.read(WORLD).replace("name: Valley", "name: Old Valley"));
    oldCopy(RED, 60, server.read(RED).replace("Red", "Crimson"));
    const [part] = await api.list();
    expect((await api.open(part.id)).campaigns).toEqual([]);
  });
});

it("says which lines differ, whatever way a file is written", async () => {
  expect(lineChanges("a\nb\nb\n\nc", "a\r\nb\r\nd")).toEqual({ then: ["b", "c"], now: ["d"] });
  await keepVersion(server.root, cfg(), ago(60));
  server.put(WORLD, `# Other layout\n${server.read(WORLD).replace("name: Valley", "name: Dale")}`);
  const store = new EditorStore(server.api, async () => "");
  await store.load();
  const s = store.getState();
  if (s.status !== "ready") throw new Error("not ready");
  const [file] = (await api.open((await api.list())[0].id)).files;
  const lines = changesIn(file, s.set, "");
  expect([lines.then.join("|"), lines.now.join("|")]).toEqual([
    expect.stringContaining("Valley"),
    expect.stringContaining("Dale"),
  ]);
  expect(lines.then).toHaveLength(1);
  const broken = { ...file, text: "maps: [" };
  expect(changesIn(broken, s.set, "").then).toEqual(["maps: ["]);
});
