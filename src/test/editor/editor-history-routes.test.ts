// @vitest-environment node
/** Earlier versions on the real routes, over a temporary atlas. */
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import JSZip from "jszip";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import {
  HISTORY_DIR,
  keepVersion,
  keepVersionBefore,
  listVersions,
  openVersion,
} from "../../../scripts/atlas/editor-history/versions";
import { hashOf, readEditorConfig } from "../../../scripts/atlas/editor-routes/contentRoot";
import type { HistoryApi } from "@/editor/history/api";
import { editorServer } from "../helpers/editorServer";
import { ATLAS_FILES, FERRY, HARBOUR, historyApiOf, MILLER, noteText, WORLD } from "../helpers/historyAtlas"; // prettier-ignore

let server: ReturnType<typeof editorServer>;
let api: HistoryApi;
const dir = () => path.join(server.root, HISTORY_DIR);
const cfg = () => readEditorConfig(server.root);
const save = async (rel: string, text: string | null) =>
  server.api.write([
    { path: rel, text, baseHash: server.has(rel) ? hashOf(server.read(rel)) : null },
  ]);
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);

beforeEach(() => {
  server = editorServer(ATLAS_FILES);
  api = historyApiOf(server);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await server.close();
});

describe("keeping versions", () => {
  it("one is kept before a save, and the next only after 10 minutes", async () => {
    expect(await api.list()).toEqual([]);
    await save(MILLER, noteText("The Miller", "One."));
    await save(MILLER, noteText("The Miller", "Two."));
    const [first, ...more] = await api.list();
    expect(more).toEqual([]);
    expect(first.differs).toBe(1);
    const { files } = await api.open(first.id);
    expect(files).toEqual([
      { path: MILLER, text: String(ATLAS_FILES[MILLER]), there: true, synced: false },
    ]);
    await keepVersionBefore(server.root, cfg(), [], new Date(Date.now() + 11 * 60_000));
    expect((await api.list()).map((v) => v.differs)).toEqual([0, 1]);
  });

  it("a version that can't be kept doesn't stop the save, and the log says so", async () => {
    fs.writeFileSync(path.join(server.root, ".atlas-backups"), "in the way");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await save(MILLER, noteText("The Miller", "One."));
    expect(server.read(MILLER)).toContain("One.");
    expect(warn.mock.calls[0][0]).toContain("Couldn't keep an earlier version");
  });

  it("is outside the content, each content folder has its own, and a text is stored once", async () => {
    await keepVersion(server.root, cfg(), ago(90));
    await keepVersion(server.root, cfg(), ago(45));
    expect(fs.readdirSync(dir())).toEqual(["content-next"]);
    expect(fs.readdirSync(path.join(dir(), "content-next", "versions"))).toHaveLength(2);
    expect(fs.readdirSync(path.join(dir(), "content-next", "texts"))).toHaveLength(6);
    fs.renameSync(path.join(server.root, "content-next"), path.join(server.root, "other"));
    const other = { ...cfgAt("other") };
    expect(listVersions(server.root, other)).toEqual([]);
  });

  const cfgAt = (folder: string) => ({
    contentRoot: path.join(server.root, folder),
    hosting: "public" as const,
    include: ["**/*.md"],
    exclude: [],
  });

  it("thins the old ones, and drops texts no version has", async () => {
    const day = 24 * 60;
    // The newest texts of a note always stay, so there are enough of them after these.
    const times = [40 * day, 10 * day, 10 * day, ...Array.from({ length: 7 }, () => 5 * day)];
    for (const [i, minutes] of times.entries()) {
      server.put(MILLER, noteText("The Miller", `Text ${i}`));
      const t = new Date(ago(minutes));
      t.setHours(12 + i, 0, 0, 0);
      await keepVersion(server.root, cfg(), t);
    }
    await keepVersion(server.root, cfg());
    const texts = (await api.list()).flatMap((v) =>
      v.part ? [] : [openVersion(server.root, cfg(), v.id).files],
    );
    // Now, the last one of 5 and of 10 days ago, and the first ever.
    expect(texts.map((f) => f[0]?.text?.match(/Text \d/)?.[0])).toEqual([undefined, undefined, "Text 2", "Text 0"]); // prettier-ignore
    const kept = fs
      .readdirSync(path.join(dir(), "content-next", "texts"))
      .map((f) =>
        gunzipSync(fs.readFileSync(path.join(dir(), "content-next", "texts", f))).toString(),
      );
    expect(kept.some((t) => t.includes("Text 1"))).toBe(false);
    expect(kept).toHaveLength(5 + 9);
  });
});

describe("what differs", () => {
  beforeEach(() => keepVersion(server.root, cfg(), ago(60)));
  const open = async () => api.open((await api.list())[0].id);

  it("names what was changed, deleted and added", async () => {
    await save(MILLER, noteText("The Miller", "New."));
    fs.rmSync(server.at(FERRY));
    server.put("vale/npcs/new.md", noteText("New", "Hello."));
    const files = (await open()).files.map((f) => [f.path, f.text !== null, f.there]);
    expect(files.sort()).toEqual([
      [MILLER, true, true],
      ["vale/npcs/new.md", false, true],
      [FERRY, true, false],
    ]);
  });

  it("a file that says the same in another layout doesn't differ", async () => {
    server.put(WORLD, `# Another layout\n${server.read(WORLD).replace("{ id: vale, name: The Vale }", '\n  name: "The Vale"\n  id: vale')}`); // prettier-ignore
    expect((await open()).files).toEqual([]);
  });

  it("marks a synced note, and leaves out one that isn't text", async () => {
    const vault = noteText("The Miller", "New.").replace("atlas:\n", "atlas:\n  source: vault\n");
    server.put(MILLER, vault);
    server.put(FERRY, Buffer.from([0x23, 0xff, 0xfe]));
    expect((await open()).files.map((f) => [f.path, f.synced])).toEqual([[MILLER, true]]);
  });

  it("knows which deleted picture can come back", async () => {
    const hash = hashOf(Buffer.from("harbour picture"));
    await server.api.trash({ path: HARBOUR, hash }, false);
    const { here, inTrash } = await open();
    expect(here).toEqual(["vale/_atlas/images/valley.png"]);
    expect(inTrash).toEqual([{ path: HARBOUR, hash }]);
    fs.rmSync(path.join(server.root, ".local-atlas"), { recursive: true });
    expect((await open()).inTrash).toEqual([]);
  });

  it("refuses an id that isn't one, and a version whose texts are damaged", async () => {
    await expect(api.open("../../../atlas.next.config")).rejects.toMatchObject({ status: 404 });
    await save(MILLER, noteText("The Miller", "New."));
    const texts = path.join(dir(), "content-next", "texts");
    for (const f of fs.readdirSync(texts)) fs.writeFileSync(path.join(texts, f), "x");
    await expect(open()).rejects.toThrow("damaged");
  });
});

it("a full copy is the backup's zip, with the atlas the editor works on", async () => {
  const file = await api.fullCopy();
  expect(path.dirname(file)).toBe(path.join(server.root, "backups"));
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  expect(await zip.file(`content-next/${HARBOUR}`)!.async("string")).toBe("harbour picture");
  expect(zip.file("atlas.next.config.json")).not.toBeNull();
  expect(P.fullCopy).toMatch(/^\/__atlas\//);
});
