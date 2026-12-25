// @vitest-environment node
/** R-67: once the live content is schema v2, the new editor owns it and the old one can't write. */
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDevRouter,
  DEV_ROUTES,
  handleSaveRequest,
} from "../../../scripts/vite-plugin-atlas-save";
import { DEV_API_PATHS } from "../../../scripts/atlas/devRoutes";
import { readEditorConfig } from "../../../scripts/atlas/editor-routes/contentRoot";
import { EDITOR_V2_ROUTES } from "../../../scripts/atlas/editor-routes";
import { childEnv } from "../../../scripts/atlas/editor-publish/child";
import {
  editorConfigFile,
  liveContentIsV2,
  TEST_WORLD_ENV,
} from "../../../scripts/atlas/liveContent";
import { runBuild } from "../../../scripts/build-atlas";
import { parseAtlasProject } from "@/atlas/content/atlasGuard";
import { normalizeAtlasAssetUrl } from "@/atlas/url";
import { loadCampaignStores } from "../../../scripts/vite-plugin-campaign-stores";

const REPO = process.cwd();
let root: string;

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "live-content-")));
  fs.cpSync(path.join(REPO, "content-next"), path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync(
    path.join(REPO, "atlas.next.config.json"),
    path.join(root, "atlas.next.config.json"),
  );
  fs.mkdirSync(path.join(root, "content", "vale", "_atlas"), { recursive: true });
  fs.writeFileSync(path.join(root, "content", "vale", "_atlas", "world.yaml"), "world: {}\n");
  const cfg = JSON.parse(fs.readFileSync(path.join(REPO, "atlas.next.config.json"), "utf8"));
  fs.writeFileSync(
    path.join(root, "atlas.config.json"),
    JSON.stringify({ ...cfg, contentRoot: "content", outputDir: ".live-stores" }),
  );
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** `content/` becomes v2: the test world's files under the live name. */
function switchToV2() {
  fs.rmSync(path.join(root, "content"), { recursive: true });
  fs.cpSync(path.join(root, "content-next"), path.join(root, "content"), { recursive: true });
}
const save = {
  files: [
    { path: "content/vale/a.md", content: "---\ntitle: A\n---\n", kind: "entity-md", baseHash: "" },
  ],
};

describe("before the switch (v1 content)", () => {
  it("the new editor and its canvas read the test world", () => {
    expect(liveContentIsV2(root)).toBe(false);
    expect(readEditorConfig(root).contentRoot).toBe(path.join(root, "content-next"));
    expect([...loadCampaignStores(root).values()][0]).toContain(".atlas-campaigns");
  });

  it("the old editor's save is not refused for it", async () => {
    const r = await handleSaveRequest(save, root);
    expect(r.payload).not.toMatchObject({ error: "ContentIsV2" });
  });

  it("a missing or broken live config leaves the test world in place", () => {
    fs.writeFileSync(path.join(root, "atlas.config.json"), "{");
    expect(editorConfigFile(root)).toBe("atlas.next.config.json");
  });
});

describe("after the switch (v2 content)", () => {
  beforeEach(switchToV2);

  it("the new editor and its canvas read the live content", () => {
    expect(liveContentIsV2(root)).toBe(true);
    expect(readEditorConfig(root).contentRoot).toBe(path.join(root, "content"));
    expect([...loadCampaignStores(root).values()][0]).toContain(".live-stores");
  });

  it("npm run dev:test-world opens the test world, and the old editor stays refused", async () => {
    vi.stubEnv(TEST_WORLD_ENV, "1");
    try {
      expect(readEditorConfig(root).contentRoot).toBe(path.join(root, "content-next"));
      expect(await handleSaveRequest(save, root)).toMatchObject({ status: 403 });
      // What it starts for a publish or a preview is told its config, and not this.
      expect(childEnv()).not.toHaveProperty(TEST_WORLD_ENV);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(readEditorConfig(root).contentRoot).toBe(path.join(root, "content"));
  });

  it("every write of the old editor is refused, and nothing is written", async () => {
    expect(await handleSaveRequest(save, root)).toMatchObject({
      status: 403,
      payload: { error: "ContentIsV2" },
    });
    const router = createDevRouter(DEV_ROUTES, root);
    const server = http.createServer((q, s) => router(q, s, () => s.end("next")));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      for (const [method, p] of [
        ["POST", DEV_API_PATHS.save],
        ["POST", DEV_API_PATHS.vaultImageCopy],
        ["DELETE", DEV_API_PATHS.assetsImages],
        ["POST", DEV_API_PATHS.publishCheck],
        ["POST", DEV_API_PATHS.publishPush],
      ] as const) {
        const body = method === "POST" ? JSON.stringify(save) : undefined;
        const res = await fetch(origin + p, { method, headers: { Origin: origin }, body });
        expect(res.status, p).toBe(403);
        expect(await res.json(), p).toMatchObject({ error: "ContentIsV2" });
      }
    } finally {
      await new Promise((r) => server.close(r));
    }
    expect(fs.existsSync(path.join(root, "content", "vale"))).toBe(false);
  });

  it("the DM's /atlas shows the map images of the live content, and plays its sounds", async () => {
    const built = await runBuild({ player: false, strict: false }, root);
    expect(built, built.error).toMatchObject({ ok: true });
    const router = createDevRouter([...DEV_ROUTES, ...EDITOR_V2_ROUTES], root);
    const server = http.createServer((q, s) => router(q, s, () => s.end("next")));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const atlas = parseAtlasProject(await (await fetch(`${origin}/atlas/atlas.json`)).json());
      const srcs = atlas.maps.flatMap((m) => m.layers.map((l) => l.src));
      expect(srcs.length).toBeGreaterThan(2);
      for (const src of srcs) {
        const res = await fetch(normalizeAtlasAssetUrl(src, `${origin}/`));
        expect(res.status, src).toBe(200);
        expect(res.headers.get("content-type"), src).toMatch(/^image\//);
      }
      const beds = atlas.maps.flatMap((m) => (m.soundscape?.areas ?? []).map((a) => a.bed));
      const sounds = beds.flatMap((b) =>
        b?.srcFallback ? [b.src, b.srcFallback] : (b?.src ?? []),
      );
      expect(sounds.length).toBeGreaterThan(0);
      for (const src of sounds) {
        const res = await fetch(normalizeAtlasAssetUrl(src, `${origin}/`));
        expect(res.status, src).toBe(200);
        expect(res.headers.get("content-type"), src).toMatch(/^audio\//);
      }
    } finally {
      await new Promise((r) => server.close(r));
    }
  }, 60_000);

  /** The dev server's routes, asked as if from `remote`. What they hand on to Vite answers "next". */
  async function ask(paths: string[], remote = "127.0.0.1", headers: Record<string, string> = {}) {
    const router = createDevRouter([...DEV_ROUTES, ...EDITOR_V2_ROUTES], root);
    const server = http.createServer((q, s) => {
      Object.defineProperty(q.socket, "remoteAddress", { value: remote, configurable: true });
      router(q, s, () => s.end("next"));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    try {
      return await Promise.all(
        paths.map(
          (p) =>
            new Promise<{ status?: number; text: string }>((resolve, reject) => {
              http
                .get({ host: "127.0.0.1", port, path: p, headers }, (res) => {
                  let text = "";
                  res.on("data", (d) => (text += d));
                  res.on("end", () => resolve({ status: res.statusCode, text }));
                })
                .on("error", reject);
            }),
        ),
      );
    } finally {
      await new Promise((r) => server.close(r));
    }
  }
  const DATA = ["/atlas/atlas.json", "/atlas/search-index.json"];

  it("another computer on the network gets nothing from the dev server, not the old atlas either", async () => {
    const paths = [
      ...DATA,
      "/",
      "/atlas",
      "/atlas/assets/maps/a.png",
      "/content/_atlas/atlas.yaml",
    ];
    for (const { status, text } of await ask(paths, "192.168.1.20")) {
      expect(status).toBe(403);
      expect(text).toContain("npm run preview -- --host");
    }
    // A page that reaches this computer under another name doesn't get the old atlas.
    for (const { status } of await ask(DATA, "127.0.0.1", { Host: "atlas.example" })) {
      expect(status).toBe(403);
    }
    // This computer still gets the app from Vite.
    expect(await ask(["/atlas"])).toEqual([{ status: 200, text: "next" }]);
  });

  it("the DM's /atlas follows a saved, a deleted and a broken note", async () => {
    const dir = path.join(root, "content", "late");
    const note = path.join(dir, "late-note.md");
    const world = parseAtlasProject(JSON.parse((await ask(DATA))[0].text)).maps[0].worldId;
    const text = (title: string) =>
      `---\nid: late-note\ntitle: ${title}\ntype: lore\nworld: ${world}\natlas:\n  visibility: dm\n---\nText.\n`;
    fs.mkdirSync(dir);
    fs.writeFileSync(note, text("Late Eel"));
    for (const r of await ask(DATA)) expect(r.text).toContain("Late Eel");
    // A build that fails leaves the last good atlas.
    const config = path.join(root, "content", "_atlas", "atlas.yaml");
    const good = fs.readFileSync(config);
    fs.writeFileSync(config, "worlds: [");
    expect((await ask(DATA))[0]).toMatchObject({ status: 200 });
    fs.writeFileSync(config, good);
    fs.rmSync(note);
    for (const r of await ask(DATA)) {
      expect(r.status).toBe(200);
      expect(r.text).not.toContain("Late Eel");
    }
  }, 60_000);
});
