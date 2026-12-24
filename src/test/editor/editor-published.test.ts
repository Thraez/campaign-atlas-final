// @vitest-environment node
/** "Since when is this published" (R-73), on the real route. */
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
import { publishedCampaign } from "../../../scripts/atlas/editor-routes/published";

const REPO = process.cwd();
const MAIN = "_atlas/campaigns/main.yaml";
let root: string;
let server: http.Server;
let origin: string;

const disk = (rel: string) => path.join(root, "content-next", rel);
const read = (rel: string) => fs.readFileSync(disk(rel), "utf8");

beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "editor-published-")));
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
