// @vitest-environment node
/**
 * A build the new editor started holds the build lock until its process has
 * really ended, however long that takes, and every write waits for it. The old
 * editor's builds had a time limit and could outlive it; these have none. The
 * route answers at once, and only the DM's stop ends a build early.
 *
 * One job at a time, and that a stopped child is gone, is in
 * editor-publish.test.ts; that a stopped preview frees the lock, in
 * editor-preview.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { createDevRouter } from "../../../scripts/vite-plugin-atlas-save";
import { __resetBuildLockForTests, isBuildInFlight } from "../../../scripts/atlas/buildLock";
import { DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import { __resetJobsForTests, startJob } from "../../../scripts/atlas/editor-publish/jobs";
import { EDITOR_V2_ROUTES } from "../../../scripts/atlas/editor-routes";
import { hashOf } from "../../../scripts/atlas/editor-routes/contentRoot";

const REPO = process.cwd();
const ATLAS = "_atlas/atlas.yaml";
const DAY = 24 * 60 * 60 * 1000;

/** Stands in for the build: says it runs, and ends with the code in `end` once that is there. */
const SLOW_BUILD = `
import fs from "node:fs";
fs.writeFileSync("pid.tmp", String(process.pid));
fs.renameSync("pid.tmp", "pid");
while (!fs.existsSync("end")) await new Promise((r) => setTimeout(r, 20));
process.exit(Number(fs.readFileSync("end", "utf8")));
`;

let root: string;
let server: http.Server;
let origin: string;

const at = (rel: string) => path.join(root, rel);
const atlas = () => fs.readFileSync(at(`content-next/${ATLAS}`), "utf8");

beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "editor-lock-")));
  fs.cpSync(path.join(REPO, "content-next"), at("content-next"), { recursive: true });
  fs.copyFileSync(path.join(REPO, "atlas.next.config.json"), at("atlas.next.config.json"));
  // The job runs `node --import tsx scripts/build-atlas.ts` in `root`: this tsx is the slow build.
  fs.mkdirSync(at("node_modules/tsx"), { recursive: true });
  fs.writeFileSync(at("node_modules/tsx/package.json"), '{"type":"module","exports":"./b.js"}');
  fs.writeFileSync(at("node_modules/tsx/b.js"), SLOW_BUILD);
  const router = createDevRouter(EDITOR_V2_ROUTES, root);
  server = http.createServer((req, res) => router(req, res, () => res.end()));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await __resetJobsForTests();
  __resetBuildLockForTests();
  await new Promise((r) => server.close(r));
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

const post = async (p: string, body: unknown) => {
  const init = { method: "POST", headers: { Origin: origin }, body: JSON.stringify(body) };
  const r = await fetch(origin + p, init);
  return { status: r.status, body: await r.json() };
};
const save = () => {
  const text = atlas().replace("width: 3000", "width: 3200");
  return post(P.write, { files: [{ path: ATLAS, text, baseHash: hashOf(atlas()) }] });
};
const jobState = async (kind: string) =>
  (await (await fetch(`${origin}${P.job}?kind=${kind}`)).json()).job.state;

/** Start a preview and wait until its build runs; the build's process id. */
async function startBuild(): Promise<number> {
  const started = await post(P.preview, { campaign: "main" });
  expect(started).toMatchObject({ status: 200, body: { job: { state: "running" } } });
  await vi.waitFor(() => expect(fs.existsSync(at("pid"))).toBe(true), 20_000);
  return Number(fs.readFileSync(at("pid"), "utf8"));
}
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

const writes = EDITOR_V2_ROUTES.filter((r) => r.method !== "GET");

it("every route that writes takes the lock; the others are known", () => {
  // The preview of a blended map and a check of an import read only, a full copy writes only its zip in backups/, and what is kept
  // aside goes only under Earlier versions. What was unticked in Sync goes under .local-atlas. The table window builds in a
  // folder of its own and never waits for a save. The rest starts or stops a job, which takes the lock itself.
  const free = [
    P.blendPicture,
    P.blendSea,
    P.importCheck,
    P.importTicks,
    P.fullCopy,
    P.historyAside,
    P.preview,
    P.publishCheck,
    P.publishPush,
    P.jobStop,
    P.tableOpen,
    P.tableView,
    P.tableMode,
    P.tableShow,
    P.tableClose,
  ];
  const paths = (locked: boolean) =>
    writes.filter((r) => r.takesBuildLock === locked).map((r) => r.path);
  expect(paths(false).sort()).toEqual(free.sort());
  expect(paths(true)).toContain(P.write);
});

describe("a build that takes very long", () => {
  it.each([
    ["fails", 9],
    ["is killed from outside", null],
  ])("keeps every write out until it %s", async (_, code) => {
    // Any time limit set from here on would run out below.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const pid = await startBuild();
    const before = atlas();
    await vi.advanceTimersByTimeAsync(DAY);

    expect(alive(pid)).toBe(true);
    expect(isBuildInFlight()).toBe(true);
    expect(await jobState("preview")).toBe("running");
    for (const { path: p } of writes.filter((r) => r.takesBuildLock)) {
      expect(await post(p, {}), p).toEqual({
        status: 423,
        body: { error: "Locked", detail: "a previous build is still running" },
      });
    }
    expect((await save()).status).toBe(423);
    expect((await post(P.publishCheck, {})).status).toBe(409);
    expect(atlas()).toBe(before);

    if (code === null) process.kill(pid);
    else fs.writeFileSync(at("end"), String(code));
    await vi.waitFor(() => expect(isBuildInFlight()).toBe(false), 10_000);
    expect(alive(pid)).toBe(false);
    expect(await jobState("preview")).toBe("failed");
    expect((await save()).status).toBe(200);
    expect(atlas()).not.toBe(before);
  });
});

describe("a stop", () => {
  it("ends the build's process before it frees the lock", async () => {
    const pid = await startBuild();
    const r = await post(P.jobStop, { kind: "preview" });
    expect(r.body.job.state).toBe("stopped");
    expect(alive(pid)).toBe(false);
    expect((await save()).status).toBe(200);
  });

  it("isn't answered, and frees nothing, while the work still winds down", async () => {
    let end = () => {};
    let told = false;
    startJob("check", ({ signal }) => {
      signal.addEventListener("abort", () => (told = true));
      return new Promise((r) => (end = r));
    });
    let answered = false;
    const stop = post(P.jobStop, { kind: "check" }).then((r) => ((answered = true), r));
    await vi.waitFor(() => expect(told).toBe(true), 5000);
    expect((await save()).status).toBe(423);
    expect(answered).toBe(false);
    end();
    expect((await stop).body.job.state).toBe("stopped");
    expect((await save()).status).toBe(200);
  });
});
