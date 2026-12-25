// @vitest-environment node
/**
 * E11 end to end on the test world: the real build, the real app, the real
 * scans, then what the frame would load. One Vite build (about 12 s); the
 * second campaign reuses it.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { isBuildInFlight } from "../../../scripts/atlas/buildLock";
import { __resetJobsForTests, startJob, stopJob } from "../../../scripts/atlas/editor-publish/jobs";
import { buildPreview, closePreview } from "../../../scripts/atlas/editor-publish/preview";
import type { Job } from "@/editor/publish/types";

// The test world, also once the live content is v2 and the editor opens that.
vi.mock("../../../scripts/atlas/liveContent", async (original) => {
  const real = await original<typeof import("../../../scripts/atlas/liveContent")>();
  return { ...real, editorConfigFile: () => real.TEST_WORLD_CONFIG };
});

const ROOT = process.cwd();
let dir: string;

async function settled(job: Job): Promise<Job> {
  while (job.state === "running") await new Promise((r) => setTimeout(r, 50));
  return job;
}
const preview = (campaign: string) =>
  settled(startJob("preview", (c) => buildPreview(c, { root: ROOT, campaign, dir })));

const walk = (d: string): string[] =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "player-preview-"));
});
afterAll(async () => {
  await __resetJobsForTests();
  closePreview();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("the player preview", () => {
  let first: Job;
  beforeAll(async () => {
    first = await preview("sandbox");
  }, 180_000);

  it("serves the campaign's site once every scan passed", async () => {
    expect(first.findings).toEqual([]);
    expect(first.state).toBe("done");
    expect(first.preview!.scans).toBeGreaterThan(8);
    const { url } = first.preview!;
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/atlas$/);
    const page = await fetch(url);
    // So the app looks for no service worker, which isn't there (R-99).
    expect(page.headers.get("Server-Timing")).toBe("atlas-preview");
    const html = await page.text();
    expect(html).toContain("<title>Sandbox</title>");
    const atlas = await (await fetch(new URL("/atlas/atlas.json", url))).json();
    expect(atlas.campaign.name).toBe("Sandbox");
    // The app asks for it, whether anything is new or not.
    const news = await fetch(new URL("/atlas/revealed.json", url));
    expect(news.status).toBe(200);
    expect(await news.json()).toEqual({ ids: [] });
  });

  it("has no editor, no service worker and nothing of another campaign in it", () => {
    const files = walk(path.join(dir, "campaigns", "sandbox", "site"));
    expect(files.some((f) => /sw\.js$|workbox-/.test(f))).toBe(false);
    const text = files
      .filter((f) => /\.(js|css|html|json|webmanifest)$/.test(f))
      .map((f) => fs.readFileSync(f, "utf8"))
      .join("\n");
    expect(text).not.toContain("/__atlas/");
    expect(text).not.toContain("Lantern Road");
    expect(text).not.toContain("Skerrow");
  });

  it("answers only requests made to this computer by name", async () => {
    const { hostname, port } = new URL(first.preview!.url);
    const status = await new Promise<number | undefined>((resolve, reject) => {
      http
        .get(
          { host: hostname, port, path: "/atlas/atlas.json", headers: { Host: "evil.example" } },
          (r) => {
            r.resume();
            resolve(r.statusCode);
          },
        )
        .on("error", reject);
    });
    expect(status).toBe(403);
  });

  it("stops serving a site that changed after its scans", async () => {
    const { url } = first.preview!;
    const file = path.join(dir, "campaigns", "sandbox", "site", "atlas", "late.json");
    fs.writeFileSync(file, "{}");
    expect((await fetch(url)).status).toBe(503);
    fs.rmSync(file);
    expect((await fetch(url)).status).toBe(200);
  });

  it("gives the next campaign its own address, without building the app again", async () => {
    const app = fs.statSync(path.join(dir, "app.sha256")).mtimeMs;
    const second = await preview("main");
    expect(second.state).toBe("done");
    expect(fs.statSync(path.join(dir, "app.sha256")).mtimeMs).toBe(app);
    const html = await (await fetch(second.preview!.url)).text();
    expect(html).toContain("<title>Lantern Road</title>");
    expect(html).not.toContain("Sandbox");
    expect(second.preview!.url).not.toBe(first.preview!.url);
    await expect(fetch(first.preview!.url)).rejects.toThrow();
  }, 60_000);

  it("can be stopped, and lets go of the build lock", async () => {
    const job = startJob("preview", (c) => buildPreview(c, { root: ROOT, campaign: "main", dir }));
    expect(isBuildInFlight()).toBe(true);
    // The build's process is started in the same turn as its step.
    await vi.waitFor(() => expect(job.steps[0]?.state).toBe("running"));
    await stopJob("preview");
    expect(job.state).toBe("stopped");
    expect(job.preview).toBeUndefined();
    await Promise.resolve();
    expect(isBuildInFlight()).toBe(false);
  }, 60_000);
});
