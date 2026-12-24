// @vitest-environment node
/** Older saved copies and "since when is this published" (R-73): the routes, and bringing one back. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDevRouter } from "../../../scripts/vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import { EDITOR_V2_ROUTES } from "../../../scripts/atlas/editor-routes";
import { hashOf, readEditorConfig } from "../../../scripts/atlas/editor-routes/contentRoot";
import {
  COPIES_DIR,
  COPIES_KEPT,
  EVERY_MS,
  keepCopies,
  listCopies,
} from "../../../scripts/atlas/editor-routes/copies";
import { publishedCampaign } from "../../../scripts/atlas/editor-routes/published";
import {
  lineChanges,
  missingPictures,
  replaceFile,
  shownAgain,
  withNoteText,
} from "@/editor/model/copies";
import { runCommand, TEST_NOTES, testSet } from "../helpers/editorSet";

const REPO = process.cwd();
const WORLD = "skerrow/_atlas/world.yaml";
const MAIN = "_atlas/campaigns/main.yaml";
const NOTE = "quessaly/places/oskmark.md";
let root: string;
let server: http.Server;
let origin: string;

const disk = (rel: string) => path.join(root, "content-next", rel);
const read = (rel: string) => fs.readFileSync(disk(rel), "utf8");

beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "editor-copies-")));
  fs.cpSync(path.join(REPO, "content-next"), path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync(
    path.join(REPO, "atlas.next.config.json"),
    path.join(root, "atlas.next.config.json"),
  );
  const router = createDevRouter(EDITOR_V2_ROUTES, root);
  server = http.createServer((q, s) => router(q, s, () => s.writeHead(404).end()));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(root, { recursive: true, force: true });
});

const save = async (rel: string, text: string) => {
  const res = await fetch(origin + P.write, {
    method: "POST",
    headers: { Origin: origin },
    body: JSON.stringify({ files: [{ path: rel, text, baseHash: hashOf(read(rel)) }] }),
  });
  expect(res.status).toBe(200);
};
const list = async (): Promise<{ path: string; copies: { id: string }[] }[]> =>
  (await (await fetch(origin + P.copies)).json()).files;
const copy = (rel: string, id: string) =>
  fetch(`${origin}${P.copy}?path=${encodeURIComponent(rel)}&id=${encodeURIComponent(id)}`);

describe("saved copies", () => {
  it("keeps what a save replaces, not every save after it, and always another program's text", async () => {
    const first = read(WORLD);
    await save(WORLD, `${first}# one\n`);
    await save(WORLD, `${first}# two\n`);
    const [w] = await list();
    expect(w).toMatchObject({ path: WORLD, copies: [{ id: expect.any(String) }] });
    expect(await (await copy(WORLD, w.copies[0].id)).json()).toEqual({ text: first });

    // Obsidian or git wrote it meanwhile, and the DM chose "Keep mine".
    fs.writeFileSync(disk(WORLD), `${first}# from elsewhere\n`);
    await new Promise((r) => setTimeout(r, 5));
    await save(WORLD, `${first}# mine\n`);
    const [again] = await list();
    expect(again.copies).toHaveLength(2);
    expect(await (await copy(WORLD, again.copies[0].id)).json()).toEqual({
      text: `${first}# from elsewhere\n`,
    });
  });

  it("keeps the last few, some minutes apart, and none of the same text twice", () => {
    const cfg = readEditorConfig(root);
    let now = Date.parse("2026-12-24T08:00:00Z");
    const step = (old: string, text: string, ms: number) => {
      keepCopies(root, cfg, [{ path: MAIN, old, text }], new Date((now += ms)));
    };
    for (let i = 0; i < 10; i++) step(`v${i}`, `v${i + 1}`, EVERY_MS);
    const dir = path.join(root, COPIES_DIR, "content-next", MAIN);
    const texts = () =>
      fs
        .readdirSync(dir)
        .sort()
        .map((f) => fs.readFileSync(path.join(dir, f), "utf8"));
    expect(texts()).toEqual(["v4", "v5", "v6", "v7", "v8", "v9"]);
    expect(texts()).toHaveLength(COPIES_KEPT);
    step("v9", "v10", 1000);
    step("v10", "v11", 1000);
    expect(texts().at(-1)).toBe("v9");
    // Nothing of it is in the content folder, which is what gets published.
    expect(fs.readdirSync(disk("_atlas")).sort()).toEqual(["atlas.yaml", "campaigns"]);
  });

  it("gives copies of the atlas's own files only", async () => {
    await save(NOTE, `${read(NOTE)}\nMore.\n`);
    const [n] = await list();
    expect(n.path).toBe(NOTE);
    const { id } = n.copies[0];
    fs.writeFileSync(path.join(root, COPIES_DIR, "outside.txt"), "secret");
    for (const [rel, at] of [
      ["../../atlas.next.config.json", id],
      ["quessaly/_dm/character-keys.yaml", id],
      [NOTE, "../../../../outside"],
      [NOTE, "outside"],
      ["", id],
    ]) {
      expect((await copy(rel, at)).status, `${rel} ${at}`).toBe(403);
    }
    expect((await copy(NOTE, "2020-01-01T00-00-00-000Z")).status).toBe(404);
    // A file that is gone has nothing to bring its copy back to.
    fs.rmSync(disk(NOTE));
    expect(listCopies(root, readEditorConfig(root))).toEqual([]);
  });
});

describe("bringing a copy back", () => {
  const text = (rel: string) => fs.readFileSync(path.join("content-next", rel), "utf8");

  it("replaces that one file, by the editor's own rules", () => {
    const set = testSet();
    const next = runCommand(set, replaceFile(WORLD, text(WORLD).replace("Hookhaven", "Hookport")));
    expect(next.worlds.get("skerrow")!.maps[1].name).toBe("Hookport");
    expect(next.worlds.get("quessaly")).toBe(set.worlds.get("quessaly"));
    expect(next.campaigns).toBe(set.campaigns);
    expect(() => replaceFile(WORLD, "maps: 3")(set)).toThrow(/can't be used any more/);
    const other = text("_atlas/atlas.yaml").replace(
      /campaigns:[^\w]*main[\s\S]*?sandbox\]?/,
      "campaigns: [main]",
    );
    expect(() => replaceFile("_atlas/atlas.yaml", other)(set)).toThrow(/added or deleted since/);
  });

  it("says what players would see again, per campaign: things on maps, and notes", () => {
    const now = { set: testSet(), notes: TEST_NOTES };
    const open = replaceFile(
      "quessaly/_atlas/world.yaml",
      text("quessaly/_atlas/world.yaml").replace("visibility: dm", "visibility: player"),
    )(now.set);
    const shown = shownAgain(now, { set: open, notes: TEST_NOTES });
    expect(shown.find((s) => s.campaign === "Lantern Road")!.names).toContain(
      "The Murkwater (area)",
    );
    expect(shownAgain(now, now)).toEqual([]);

    const path_ = "quessaly/places/oskmark.md";
    const hidden = TEST_NOTES.map((n) =>
      n.path === path_ ? { ...n, visibility: "dm", secret: true } : n,
    ) as typeof TEST_NOTES;
    const back = withNoteText(hidden, path_, text(path_));
    expect(back.find((n) => n.path === path_)!.visibility).toBe("player");
    expect(
      shownAgain({ ...now, notes: hidden }, { ...now, notes: back }).map((s) => s.names),
    ).toEqual(expect.arrayContaining([expect.arrayContaining(["Oskmark"])]));
  });

  it("names pictures that are gone, and the lines that differ", () => {
    expect(missingPictures(testSet(), "skerrow", ["images/hookhaven.png"])).toEqual([
      "images/skerrow-isles.png",
    ]);
    expect(lineChanges("a\nb\nb\n\nc", "a\r\nb\r\nd")).toEqual({ copy: ["b", "c"], now: ["d"] });
  });
});

describe("since when a campaign is published", () => {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();

  it("reads main as this computer knows it, and refuses what isn't a campaign", async () => {
    expect(await publishedCampaign(root, "main")).toEqual({ known: false });
    git("init", "--quiet", "-b", "main");
    git("config", "user.email", "test@example.com");
    git("config", "user.name", "Test");
    git("config", "core.autocrlf", "false");
    git("add", "content-next/_atlas/campaigns/main.yaml");
    git("commit", "--quiet", "-m", "start");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    const published = read(MAIN);
    fs.writeFileSync(disk(MAIN), published.replace("Lantern Road", "Lamp Road"));
    const r = await publishedCampaign(root, "main");
    expect(r).toEqual({
      known: true,
      at: git("log", "-1", "--format=%cI"),
      text: published.trim(),
    });
    expect(await publishedCampaign(root, "sandbox")).toEqual({ known: true, at: null, text: null });
    for (const id of ["", "../main", "main:x"]) {
      const res = await fetch(`${origin}${P.published}?campaign=${encodeURIComponent(id)}`);
      expect(res.status, id).toBe(400);
    }
  });
});
