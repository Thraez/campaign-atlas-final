/**
 * H-01, H-02: only a campaign's scanned site can go to its private address,
 * and only while a stranger is sent to the sign-in page. Cloudflare and the
 * upload are fakes here; nothing leaves the computer.
 */
import { describe, it, expect, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runScript } from "../../../src/test/helpers/runScript";
import { scanLabelsFor } from "../publishPlan";
import { scanTasks } from "../scanRegistry";
import { contentDigest, stampPathFor, writeScansStamp } from "../scansStamp";
import { accountFrom, openProblem, wranglerArgv, WRANGLER, type Fetch } from "./cloudflare";
import { deploy, parseDeployArgs, probePaths, type Action } from "./deploy";
import { DeployRefusal, readProjects, SITES_FILE } from "./sites";
import { HEADERS_FILE, listFiles, MAX_FILE_BYTES } from "./upload";

const V2_CONTENT = path.resolve(__dirname, "../../../src/test/fixtures/scan-registry/v2/content");
const CONFIG = "atlas.next.config.json";
const temps: string[] = [];
afterAll(() => {
  for (const t of temps) fs.rmSync(t, { recursive: true, force: true });
});

const put = (file: string, text: string | Buffer) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

/** The names in the fixture. */
const NAMES: Record<string, string> = { a: "Campaign A", b: "Campaign B" };

const contentOf = (root: string, folder = "content") =>
  contentDigest(path.join(root, folder), path.join(root, CONFIG));

function stamp(root: string, id: string, content = contentOf(root)): void {
  const tasks = scanTasks({
    root,
    configPath: path.join(root, CONFIG),
    contentDir: path.join(root, "content"),
  });
  writeScansStamp({
    campaign: id,
    siteDir: siteOf(root, id),
    scans: scanLabelsFor(tasks, id),
    content,
  });
}
const siteOf = (root: string, id: string) => path.join(root, "dist-campaigns", id);

/** A v2 root with campaigns `a` and `b`, both built, stamped and given a project. */
function world(): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "deploy-")));
  temps.push(root);
  fs.cpSync(V2_CONTENT, path.join(root, "content"), { recursive: true });
  put(
    path.join(root, CONFIG),
    JSON.stringify({
      contentRoot: "content",
      outputDir: ".atlas-campaigns",
      include: ["**/*.md"],
      exclude: [],
    }),
  );
  put(
    path.join(root, SITES_FILE),
    JSON.stringify({ projects: { a: "blue-door", b: "red-door", gone: "old-door" } }),
  );
  for (const id of ["a", "b"]) {
    const site = siteOf(root, id);
    put(path.join(site, "index.html"), "<!doctype html>");
    put(path.join(site, "assets", "app-12345678.js"), `console.log(1)`);
    put(path.join(site, "atlas", "search-index.json"), "[]");
    put(path.join(site, "atlas", "assets", "maps", "m.png"), "png");
    put(path.join(site, "atlas", "assets", "audio", "22b6eaf0.ogg"), "ogg");
    put(
      path.join(site, "atlas", "atlas.json"),
      JSON.stringify({ campaign: { id, name: NAMES[id] } }),
    );
    const later = new Date(Date.now() + 60_000);
    fs.utimesSync(path.join(site, "atlas", "atlas.json"), later, later);
  }
  for (const id of ["a", "b"]) stamp(root, id);
  return root;
}

const LOGIN = "https://team.cloudflareaccess.com/cdn-cgi/access/login/blue-door.pages.dev?kid=1";
interface FakeProject {
  subdomain: string;
  domains?: string[];
  production_branch: string;
  source?: unknown;
  latest_deployment: { url: string } | null;
}

/** A pretend Cloudflare: projects, uploads, and which addresses are open to strangers. */
function cloud(over: {
  project?: Partial<FakeProject> | null;
  open?: (url: string) => boolean;
  /** Addresses that don't answer, as a new one may for a minute. Asked once per look. */
  silent?: (url: string) => boolean;
  /** Runs as wrangler does, after the files are up; its answer is the exit code. */
  after?: () => number;
}) {
  let uploads = 0;
  const sent: { project: string; files: string[]; cwd: string[]; headers: string }[] = [];
  const created: unknown[] = [];
  const asked: string[] = [];
  let project: FakeProject | null =
    over.project === null
      ? null
      : {
          subdomain: "blue-door.pages.dev",
          production_branch: "main",
          latest_deployment: { url: "https://0.blue-door.pages.dev" },
          ...over.project,
        };
  const fetch: Fetch = async (url, init) => {
    if (url.startsWith("https://api.cloudflare.com/")) {
      if (init?.method === "POST") {
        const body = JSON.parse(init.body as string) as { name: string; production_branch: string };
        created.push(body);
        project = {
          subdomain: `${body.name}.pages.dev`,
          production_branch: body.production_branch,
          latest_deployment: null,
        };
      }
      return project ? Response.json({ result: project }) : new Response("{}", { status: 404 });
    }
    asked.push(url);
    if (over.silent?.(url)) throw new Error("fetch failed");
    return over.open?.(url)
      ? new Response("the atlas")
      : new Response(null, { status: 302, headers: { location: LOGIN } });
  };
  const lines: string[] = [];
  const run = (root: string, action: Action, campaign = "a") =>
    deploy({ action, campaign, configPath: CONFIG }, root, {
      account: () => ({ id: "0".repeat(32), token: "t" }),
      upload: () => (name, dir, cwd) => {
        const files = listFiles(dir);
        const headers = fs.readFileSync(path.join(dir, "_headers"), "utf8");
        sent.push({ project: name, files, cwd: fs.readdirSync(cwd), headers });
        project!.latest_deployment = { url: `https://${++uploads}.blue-door.pages.dev` };
        return over.after?.() ?? 0;
      },
      fetch,
      log: (l) => lines.push(l),
      wait: async () => {},
    });
  return { run, sent, created, asked, lines };
}

/** `send` refuses for `why` and uploads nothing. */
async function refused(root: string, why: RegExp, campaign = "a", c = cloud({})): Promise<void> {
  const p = c.run(root, "send", campaign);
  await expect(p).rejects.toThrow(DeployRefusal);
  await expect(p).rejects.toThrow(why);
  expect(c.sent).toEqual([]);
}

describe("what may be sent", () => {
  it("sends a scanned site, whole, with the serving files, from an empty folder", async () => {
    const root = world();
    const c = cloud({});
    await c.run(root, "send");
    expect(c.sent).toEqual([
      {
        project: "blue-door",
        files: [
          "_headers",
          "assets/404.html",
          "assets/app-12345678.js",
          "atlas/assets/404.html",
          "atlas/assets/audio/22b6eaf0.ogg",
          "atlas/assets/maps/m.png",
          "atlas/atlas.json",
          "atlas/search-index.json",
          "index.html",
        ],
        cwd: [],
        headers: HEADERS_FILE,
      },
    ]);
    expect(listFiles(siteOf(root, "a"))).not.toContain("_headers");
  });

  it("refuses a site with no stamp", async () => {
    const root = world();
    fs.rmSync(stampPathFor(siteOf(root, "a")));
    await refused(root, /scans-passed\.json is missing/);
  });

  it("refuses when bytes changed, or a file was added, after the scans", async () => {
    const changed = world();
    put(path.join(siteOf(changed, "a"), "atlas", "assets", "maps", "m.png"), "other");
    await refused(changed, /changed after the scans/);
    const added = world();
    put(path.join(siteOf(added, "a"), "atlas", "world.yaml"), "x");
    await refused(added, /changed after the scans/);
  });

  it("refuses another campaign's site, also with that campaign's stamp beside it", async () => {
    const root = world();
    fs.rmSync(siteOf(root, "a"), { recursive: true });
    fs.cpSync(siteOf(root, "b"), siteOf(root, "a"), { recursive: true, preserveTimestamps: true });
    await refused(root, /another atlas\.json/);
    fs.copyFileSync(stampPathFor(siteOf(root, "b")), stampPathFor(siteOf(root, "a")));
    await refused(root, /for another campaign/);
    // A stamp made for it by hand still doesn't help.
    stamp(root, "a");
    await refused(root, /holds another campaign's atlas/);
  });

  it("refuses a campaign the content doesn't list, one with no project, and a folder", async () => {
    const root = world();
    await refused(root, /not a campaign of/, "gone");
    for (const id of ["c", "dist", "(legacy)", "../a"]) await refused(root, /no project/, id);
  });

  it("refuses a site that was built from another world with the same campaign id", async () => {
    const root = world();
    const cfg = JSON.parse(fs.readFileSync(path.join(root, CONFIG), "utf8")) as object;
    fs.cpSync(path.join(root, "content"), path.join(root, "content-2"), {
      recursive: true,
      preserveTimestamps: true,
    });
    const atlas = path.join(root, "content-2", "_atlas", "campaigns", "a.yaml");
    put(atlas, fs.readFileSync(atlas, "utf8").replace(NAMES.a, "Quite Another Table"));
    put(path.join(root, CONFIG), JSON.stringify({ ...cfg, contentRoot: "content-2" }));
    await refused(root, /stale: the content or the config changed/);
    // Also when the stamp says it is that world's.
    for (const id of ["a", "b"]) stamp(root, id, contentOf(root, "content-2"));
    await refused(root, /holds another campaign's atlas/);
  });

  it("refuses a DM site: the editor or DM text in it, stamped or not", async () => {
    for (const [text, why] of [
      ['fetch("/__atlas/save")', /DM site: the editor/],
      ["SENTINEL_DM_BODY_001", /DM site: DM text/],
    ] as const) {
      const root = world();
      put(path.join(siteOf(root, "a"), "assets", "app-12345678.js"), text);
      stamp(root, "a");
      await refused(root, why);
    }
  });

  it("refuses a stamp from another list of scans", async () => {
    const root = world();
    writeScansStamp({
      campaign: "a",
      siteDir: siteOf(root, "a"),
      scans: ["check-no-secrets x"],
      content: contentOf(root),
    });
    await refused(root, /another list of scans/);
  });

  it("refuses a site older than the content", async () => {
    const root = world();
    const later = new Date(Date.now() + 120_000);
    fs.utimesSync(path.join(root, "content", "_atlas", "atlas.yaml"), later, later);
    await refused(root, /stale.*atlas:publish -- --config atlas\.next\.config\.json/s);
  });

  it("refuses files Pages would obey, and files too big for it", async () => {
    for (const name of ["_redirects", "_worker.js", "404.html"]) {
      const root = world();
      put(path.join(siteOf(root, "a"), name), "x");
      stamp(root, "a");
      await refused(root, /Pages would obey/);
    }
    const root = world();
    put(
      path.join(siteOf(root, "a"), "atlas", "assets", "maps", "m.png"),
      Buffer.alloc(MAX_FILE_BYTES + 1),
    );
    stamp(root, "a");
    await refused(root, /takes 25 MB a file/);
  });

  it("check sends nothing and asks Cloudflare nothing", async () => {
    const c = cloud({});
    await c.run(world(), "check");
    expect([c.sent, c.asked]).toEqual([[], []]);
    expect(c.lines.join("\n")).toMatch(/Nothing was sent/);
  });
});

describe("the sign-in", () => {
  it("refuses to send while any address is open to strangers", async () => {
    const root = world();
    for (const host of ["https://blue-door.pages.dev/", "https://0.", "https://atlas.example/"]) {
      const c = cloud({
        project: { domains: ["blue-door.pages.dev", "atlas.example"] },
        open: (u) => u.startsWith(host),
      });
      await refused(root, /strangers could open/, "a", c);
    }
  });

  it("looks again after sending, at the real files on every address, and fails if one is open", async () => {
    const c = cloud({ open: (u) => u === "https://1.blue-door.pages.dev/atlas/assets/maps/m.png" });
    await expect(c.run(world(), "send")).rejects.toThrow(/STRANGERS MAY BE ABLE TO OPEN IT/);
    expect(c.asked).toContain("https://blue-door.pages.dev/atlas/assets/audio/22b6eaf0.ogg");
  });

  it("looks also when the upload said it failed, because the files may be up", async () => {
    const c = cloud({ after: () => 1, open: (u) => u.startsWith("https://1.") });
    await expect(c.run(world(), "send")).rejects.toThrow(/STRANGERS MAY BE ABLE TO OPEN IT/);
    await expect(cloud({ after: () => 1 }).run(world(), "send")).rejects.toThrow(/exit 1/);
  });

  it("waits for a new address that doesn't answer yet, and doesn't call that open", async () => {
    let looks = 0;
    const page = "https://1.blue-door.pages.dev/";
    const c = cloud({ silent: (u) => u === page && ++looks < 3 });
    await c.run(world(), "send");
    expect(looks).toBe(3);

    const never = cloud({ silent: (u) => u.startsWith("https://1.") }).run(world(), "send");
    await expect(never).rejects.toThrow(/could not be checked.*Run `closed`/s);
    await expect(never).rejects.not.toThrow(/STRANGERS/);

    const both = cloud({ silent: (u) => u === page, open: (u) => u.endsWith("/m.png") });
    await expect(both.run(world(), "send")).rejects.toThrow(/STRANGERS MAY BE ABLE TO OPEN IT/);
  });

  it("counts anything but the sign-in page as open", async () => {
    const answer =
      (status: number, location?: string): Fetch =>
      async () =>
        new Response(null, { status, headers: location ? { location } : {} });
    expect(await openProblem("https://x/", answer(302, LOGIN))).toBeNull();
    for (const f of [
      answer(200),
      answer(404),
      answer(403),
      answer(302),
      answer(302, "https://example.com/cdn-cgi/access/login"),
      answer(302, "https://cloudflareaccess.com.example.com/cdn-cgi/access/login"),
      async () => Promise.reject(new Error("no network")),
    ] satisfies Fetch[]) {
      expect(await openProblem("https://x/", f)).not.toBeNull();
    }
  });

  it("refuses a project that builds from Git, has another live branch, or doesn't exist", async () => {
    const root = world();
    await refused(root, /Git/, "a", cloud({ project: { source: { type: "github" } } }));
    await refused(root, /branch/, "a", cloud({ project: { production_branch: "x" } }));
    await refused(root, /`placeholder` first/, "a", cloud({ project: null }));
  });

  it("the placeholder makes the project, holds no atlas file, and never replaces a site", async () => {
    const root = world();
    const c = cloud({ project: null, open: () => true });
    await c.run(root, "placeholder");
    expect(c.created).toEqual([{ name: "blue-door", production_branch: "main" }]);
    expect(c.sent[0].files).toEqual(["_headers", "index.html"]);
    await expect(c.run(root, "placeholder")).rejects.toThrow(/already holds an upload/);
    await expect(c.run(root, "closed")).rejects.toThrow(/Strangers can open/);
    await cloud({}).run(root, "closed");
  });
});

describe("the settings", () => {
  it("refuses one project for two campaigns, a bad name and a broken file", () => {
    const root = world();
    const write = (v: unknown) => put(path.join(root, SITES_FILE), JSON.stringify(v));
    write({ projects: { a: "same", b: "same" } });
    expect(() => readProjects(root)).toThrow(/two campaigns share/);
    for (const bad of ["Blue", "-a", "a b", "x --branch=y", "", 3]) {
      write({ projects: { a: bad } });
      expect(() => readProjects(root)).toThrow(/project name/);
    }
    for (const bad of [null, [], {}, { projects: [] }]) {
      write(bad);
      expect(() => readProjects(root)).toThrow(DeployRefusal);
    }
  });

  it("the repo's own file can be read", () => {
    expect(() => readProjects(path.resolve(__dirname, "../../.."))).not.toThrow();
  });

  it("needs both secrets, and never prints them", () => {
    expect(() => accountFrom({})).toThrow(/not set/);
    const env = { CLOUDFLARE_ACCOUNT_ID: "wrong", CLOUDFLARE_API_TOKEN: "very-secret" };
    expect(() => accountFrom(env)).toThrow(/32 letters/);
    expect(() => accountFrom(env)).not.toThrow(/very-secret/);
    expect(wranglerArgv("npm-cli.js", "p", "dir")).not.toContain("very-secret");
    // Fetch quotes a header it can't send, so a key pasted with a line break would be printed.
    const pasted = { CLOUDFLARE_ACCOUNT_ID: "0".repeat(32), CLOUDFLARE_API_TOKEN: "very\nsecret" };
    expect(() => accountFrom(pasted)).toThrow(/CLOUDFLARE_API_TOKEN/);
    expect(() => accountFrom(pasted)).not.toThrow(/very/);
  });

  it("runs an exact wrangler version, to the live branch", () => {
    expect(WRANGLER).toMatch(/^wrangler@\d+\.\d+\.\d+$/);
    expect(wranglerArgv("npm", "p", "dir").slice(-3)).toEqual([
      "dir",
      "--project-name=p",
      "--branch=main",
    ]);
  });

  it("reads its arguments, and refuses what it doesn't know", () => {
    expect(parseDeployArgs(["--campaign", "a"])).toEqual({
      action: "check",
      campaign: "a",
      configPath: "atlas.config.json",
    });
    expect(parseDeployArgs(["send", "--campaign", "a", "--config", "c"]).action).toBe("send");
    for (const bad of [[], ["send"], ["dist"], ["--campaign"], ["--campaign", "a", "send"]]) {
      expect(() => parseDeployArgs(bad)).toThrow(DeployRefusal);
    }
  });

  it("asks for one file of each kind the site has", () => {
    expect(probePaths(["assets/a.js", "atlas/atlas.json"])).toEqual([
      "/",
      "/atlas/atlas.json",
      "/assets/a.js",
    ]);
  });

  it("the command itself exits 2 on a refusal", () => {
    const r = runScript("scripts/atlas/deploy.ts", ["send", "--campaign", "no-such-campaign"]);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/names no project/);
  });
});
