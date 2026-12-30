// @vitest-environment node
/**
 * E12 and the job routes on a copy of the test world in a repository of its
 * own, with a bare remote on disk. The child processes are played by `fakeRun`;
 * the preview's real build is in editor-preview.test.ts.
 */
import { dump, load } from "js-yaml";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { createDevRouter } from "../../../scripts/vite-plugin-atlas-save";
import {
  __resetBuildLockForTests,
  isBuildInFlight,
  releaseBuildLock,
  tryAcquireBuildLock,
} from "../../../scripts/atlas/buildLock";
import { DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import { forgetCheck, notChecked, runCheck } from "../../../scripts/atlas/editor-publish/check";
import { runChild, Stopped, type RunChild } from "../../../scripts/atlas/editor-publish/child";
import { lineOfPath, locate, readContent } from "../../../scripts/atlas/editor-publish/content";
import { explainBuild, explainScan } from "../../../scripts/atlas/editor-publish/explain";
import {
  __resetJobsForTests,
  startJob,
  stopJob,
  type JobControl,
} from "../../../scripts/atlas/editor-publish/jobs";
import { publishedStores, type Published } from "../../../scripts/atlas/editor-publish/published";
import { commitAndPush, compareUrl } from "../../../scripts/atlas/editor-publish/push";
import { readReport, saveReport } from "../../../scripts/atlas/editor-publish/report";
import { publishTips } from "../../../scripts/atlas/editor-publish/tips";
import { tooBigFindings } from "../../../scripts/atlas/editor-publish/tooBig";
import { publishWarnings } from "../../../scripts/atlas/editor-publish/warnings";
import { EDITOR_V2_ROUTES } from "../../../scripts/atlas/editor-routes";
import { playerResolution } from "../../../scripts/atlas/playerResolution";
import { startPublish } from "../../../scripts/atlas/publishStart";
import { stampPathFor } from "../../../scripts/atlas/scansStamp";
import { bareOf, publishedRepo } from "../helpers/publishedRepo";
import { hiddenParts } from "@/atlas/content/hiddenParts";
import type { Job, JobKind } from "@/editor/publish/types";

const REPO = process.cwd();
const WORLD = "skerrow/_atlas/world.yaml";
let root: string;
let bare: string;

const disk = (rel: string) => path.join(root, "content-next", rel);
const edit = (rel: string, change: (t: string) => string) =>
  fs.writeFileSync(disk(rel), change(fs.readFileSync(disk(rel), "utf8")));
const put = (rel: string, text: string | Buffer) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();
const onRemote = (...args: string[]) =>
  execFileSync("git", ["-C", bare, ...args], { encoding: "utf8", stdio: "pipe" }).trim();

/** The test world, and what its repository would have beside it. */
function fill(dir: string) {
  fs.cpSync(path.join(REPO, "content-next"), path.join(dir, "content-next"), { recursive: true });
  fs.copyFileSync(
    path.join(REPO, "atlas.next.config.json"),
    path.join(dir, "atlas.next.config.json"),
  );
  fs.writeFileSync(path.join(dir, "package.json"), "{}");
  fs.mkdirSync(path.join(dir, "node_modules/vite"), { recursive: true });
  fs.writeFileSync(path.join(dir, "node_modules/vite/package.json"), '{"name":"vite"}');
  fs.writeFileSync(
    path.join(dir, ".gitignore"),
    "node_modules\n.local-atlas\n.atlas-campaigns\ndist-campaigns\n",
  );
}

let template: ReturnType<typeof publishedRepo> | undefined;
afterAll(() => template?.remove());
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "editor-publish-")));
  bare = bareOf(root);
  fill(root);
});
afterEach(async () => {
  await __resetJobsForTests();
  __resetBuildLockForTests();
  forgetCheck();
  for (const d of [root, bare]) fs.rmSync(d, { recursive: true, force: true });
});

/** Make `root` a repository whose main is published. */
const initRepo = () => (template ??= publishedRepo(fill)).copyTo(root);

async function finish(kind: JobKind, work: (c: JobControl) => Promise<void>): Promise<Job> {
  const job = startJob(kind, work);
  while (job.state === "running") await new Promise((r) => setTimeout(r, 5));
  await new Promise((r) => setTimeout(r, 0));
  return job;
}

describe("notes from the vault in a public repository", () => {
  it("are one finding, with the ticks of other notes in another", () => {
    const c = readContent(root);
    const own = c.loaded.notes.slice(0, 3).map((n) => ({ ...n.note, file: n.file }));
    const [a, b, other] = own;
    const lines = [
      "check-vault-content: 2 choice(s) for hidden parts that a public repository may not hold",
      `  ✗ quessaly/_atlas/world.yaml: note "${a.id}": not in this folder, or from the vault`,
      `  ✗ quessaly/_atlas/world.yaml: note "${other.id}": the text of 1 changed or is gone`,
      'check-vault-content: 3 file(s) in content/ came from the vault while "hosting" is "public"',
      `  ✗ ${a.file}`,
      `  ✗ ${b.file}`,
      "  ✗ content-next/quessaly/archive/lore/oath.md",
      "  The repo is public.",
    ];
    const report = { scan: "check-vault-content", label: "x", code: 19, lines };
    const found = explainScan(c, report as never);
    expect(found).toHaveLength(2);
    expect(found[0].message).toMatch(/^3 notes came from your vault, and this atlas is public\./);
    expect(found[0].vaultNotes!.map((n) => n.title)).toEqual([a.title, b.title, "oath (in the archive)"]); // prettier-ignore
    expect(found[1].names).toEqual([other.title]);
    expect(JSON.stringify(found)).not.toMatch(/H-04|sync-map|world\.yaml/);
  });
});

const atlasOf = (name: string, extra: object = {}) =>
  JSON.stringify({ campaign: { name }, maps: [], entities: [], placements: [], ...extra });

/** Plays each child of the chain; `over` changes what one of them does. */
function fakeRun(over: Partial<Record<"build" | "site" | "scans", RunChild>> = {}) {
  const ran: string[] = [];
  const run: RunChild = async (argv, o) => {
    const line = argv.join(" ").replace(/\\/g, "/");
    if (line.includes("build-atlas.ts")) {
      ran.push("build");
      const out = argv.includes("--out")
        ? argv[argv.indexOf("--out") + 1]
        : path.join(root, ".atlas-campaigns");
      for (const id of ["main", "sandbox"]) {
        const store = path.join(out, id, "atlas");
        fs.mkdirSync(store, { recursive: true });
        fs.writeFileSync(path.join(store, "atlas.json"), atlasOf(id));
      }
      return over.build?.(argv, o) ?? { code: 0, lines: [] };
    }
    if (line.includes("publish-orchestrator.ts")) {
      ran.push("scans");
      if (over.scans) return over.scans(argv, o);
      o.onMessage!({ type: "dependency", path: "tsx's own" });
      o.onMessage!({ type: "scans", total: 1 });
      o.onMessage!({ type: "scan", report: { label: "x", scan: "x", code: 0, lines: [] } });
      return { code: 0, lines: [] };
    }
    const at = argv.indexOf("--outDir");
    const site = at < 0 ? "dist" : argv[at + 1];
    ran.push(site);
    put(`${site}/atlas/atlas.json`, "{}");
    return over.site?.(argv, o) ?? { code: 0, lines: [] };
  };
  return { ran, run };
}
const check = (
  run: RunChild,
  published = async (): Promise<Published> => ({ ok: true, stores: null }),
) => finish("check", (c) => runCheck(c, root, { run, stage: () => {}, published }));

describe("the publish check", () => {
  it("stops before it builds when the hidden names were listed by other folder choices (R-118)", async () => {
    put(".local-atlas/vault-names.json", JSON.stringify({ version: 1, worlds: { quessaly: [] }, madeWith: { quessaly: '[["lore","players"]]' } })); // prettier-ignore
    const { ran, run } = fakeRun();
    const job = await check(run);
    expect(job.state).toBe("failed");
    expect(job.findings).toMatchObject([{ message: expect.stringMatching(/for Quessaly.*Open Sync and press Check/) }]); // prettier-ignore
    expect(ran).toEqual([]);
  });

  it("runs the whole chain in order, stamps the sites and is green", async () => {
    const { ran, run } = fakeRun();
    const job = await check(run);
    expect(job.findings).toEqual([]);
    expect(job.state).toBe("done");
    expect(ran).toEqual([
      "build",
      "dist",
      "dist-campaigns/main",
      "dist-campaigns/sandbox",
      "scans",
    ]);
    expect(job.steps.map((s) => s.label)).toEqual([
      "Read the atlas",
      "Look up what is published now",
      "Clear the last check",
      "Build what the players get",
      "Build the site that is online now",
      "Build the site of Lantern Road",
      "Build the site of Sandbox",
      "Safety checks on every campaign",
      "Mark the sites as checked",
    ]);
    expect(job.steps.every((s) => s.state === "done")).toBe(true);
    expect(fs.existsSync(stampPathFor(path.join(root, "dist-campaigns", "main")))).toBe(true);
    expect(job.check!.campaigns!.map((c) => [c.name, c.isNew])).toEqual([
      ["Lantern Road", true],
      ["Sandbox", true],
    ]);
  });

  it("is green only for the content it checked", async () => {
    const { run } = fakeRun();
    const contentRoot = path.join(root, "content-next");
    expect(notChecked(root, contentRoot)).toMatch(/Run the check first/);
    await check(run);
    expect(notChecked(root, contentRoot)).toBeNull();
    put("dist-campaigns/main/late.txt", "x");
    expect(notChecked(root, contentRoot)).toMatch(/Check again/);
    fs.rmSync(path.join(root, "dist-campaigns/main/late.txt"));
    edit(WORLD, (t) => t + "\n# later\n");
    expect(notChecked(root, contentRoot)).toMatch(/changed after it was checked/);
  });

  it("warns about each link the build took out, once, with the campaigns it is hidden from", async () => {
    const line = (note: string, to: string) =>
      `  ! entity "${note}": wikilink "${to}" resolves to dm entity "x" — spoiler leak, redacted from player output`;
    const { run } = fakeRun({
      build: async () => ({
        code: 0,
        lines: [
          "--- campaign main ---",
          line("saltmeadow", "The Ninth Lantern"),
          line("saltmeadow", "The Ninth Lantern"),
          "--- campaign sandbox ---",
          line("saltmeadow", "The Ninth Lantern"),
          '  ! map text: wikilink "The Weir Wife" resolves to dm entity "x" — spoiler leak, redacted from player output',
        ],
      }),
    });
    const job = await check(run);
    expect(job.state).toBe("done");
    expect(job.check!.warnings.filter((w) => /Ninth Lantern/.test(w.message))).toEqual([
      expect.objectContaining({
        message: expect.stringMatching(
          /hidden from the players of Lantern Road and Sandbox\. They see "…"/,
        ),
        target: { kind: "note", note: "saltmeadow" },
      }),
    ]);
    expect(job.check!.warnings.map((w) => w.message)).toContain(
      'A name or label on a map links to "The Weir Wife", which is hidden from the players of Sandbox. They see "…" in place of the link.',
    );
  });

  it("stops at the first red step, names the place, and isn't green", async () => {
    const { ran, run } = fakeRun({
      build: async () => ({
        code: 8,
        lines: [
          '  ! entity "saltmeadow": wikilink "The Ninth Lantern" resolves to dm entity "the-ninth-lantern" — spoiler leak, redacted from player output',
          "campaign main: Strict player mode: 1 cross-reference leak(s): wikilinks. Failing build.",
          "Nothing written.",
        ],
      }),
    });
    const job = await check(run);
    expect(job.state).toBe("failed");
    expect(ran).toEqual(["build"]);
    expect(job.findings).toEqual([
      expect.objectContaining({
        message: "A note players read links to something hidden from them.",
        campaign: "Lantern Road",
        file: "content-next/quessaly/places/saltmeadow.md",
        target: { kind: "note", note: "saltmeadow" },
      }),
    ]);
    expect(job.steps.find((s) => s.state === "failed")!.label).toBe("Build what the players get");
    expect(notChecked(root, path.join(root, "content-next"))).toMatch(/Run the check first/);
  });

  it("is red when the scans end early, and when one fails", async () => {
    const early = await check(
      fakeRun({
        scans: async (_, o) => {
          o.onMessage!({ type: "scans", total: 2 });
          o.onMessage!({ type: "scan", report: { label: "x", scan: "x", code: 0, lines: [] } });
          return { code: 0, lines: ["bye"] };
        },
      }).run,
    );
    expect(early.state).toBe("failed");
    expect(early.findings[0].message).toMatch(/didn't finish/);
    const one = await check(
      fakeRun({
        scans: async (_, o) => {
          o.onMessage!({ type: "scans", total: 1 });
          const report = {
            label: "check-fog-safety x",
            scan: "check-fog-safety",
            campaign: "main",
            code: 13,
            lines: [
              '  [13] map "oskmark" layer "base" src "a.png" is not a redacted (.fog.png) file',
            ],
          };
          o.onMessage!({ type: "scan", report });
          return { code: 1, lines: [] };
        },
      }).run,
    );
    expect(one.findings).toEqual([
      expect.objectContaining({
        campaign: "Lantern Road",
        file: "content-next/quessaly/_atlas/world.yaml",
        line: expect.any(Number),
        target: { kind: "map", mapId: "oskmark" },
      }),
    ]);
    expect(fs.existsSync(stampPathFor(path.join(root, "dist-campaigns", "main")))).toBe(false);
  });

  it("is red when the atlas changes while it runs", async () => {
    const { run } = fakeRun({
      site: async () => {
        edit(WORLD, (t) => t + "\n# meanwhile\n");
        return { code: 0, lines: [] };
      },
    });
    const job = await check(run);
    expect(job.findings[0].message).toMatch(/changed while it was checked/);
  });

  it("is red when a change is made and taken back while it runs, as the sites may hold it", async () => {
    const was = fs.readFileSync(disk(WORLD), "utf8");
    const { run } = fakeRun({
      build: async () => {
        edit(WORLD, (t) => t + "\n# meanwhile\n");
        return { code: 0, lines: [] };
      },
      site: async () => {
        fs.writeFileSync(disk(WORLD), was);
        return { code: 0, lines: [] };
      },
    });
    const job = await check(run);
    expect(job.findings[0].message).toMatch(/changed while it was checked/);
    expect(notChecked(root, path.join(root, "content-next"))).toMatch(/Run the check first/);
  });

  it("names the file and line of a file that doesn't read, before building", async () => {
    edit(WORLD, (t) => t.replace("name: Hookhaven", "name: 12"));
    const { ran, run } = fakeRun();
    const job = await check(run);
    expect(ran).toEqual([]);
    const line = fs.readFileSync(disk(WORLD), "utf8").split("\n").indexOf("    name: 12") + 1;
    expect(job.findings[0]).toMatchObject({ file: `content-next/${WORLD}`, line });
  });

  it("says a deleted campaign's site stays online", async () => {
    const stores = path.join(root, "was");
    for (const id of ["main", "sandbox", "old-table"]) {
      put(`was/${id}/atlas/atlas.json`, atlasOf(id === "old-table" ? "The Old Table" : id));
    }
    const { run } = fakeRun();
    const job = await check(run, async () => ({ ok: true, stores }));
    expect(job.state).toBe("done");
    const gone = job.check!.warnings.filter((w) => /is deleted/.test(w.message));
    expect(gone.map((w) => w.message)).toEqual([
      expect.stringMatching(/^The campaign The Old Table is deleted\. .* stays online/),
    ]);
  });

  it("stops in plain words when the campaign whose site is online is gone", async () => {
    const cfg = path.join(root, "atlas.next.config.json");
    const raw = JSON.parse(fs.readFileSync(cfg, "utf8"));
    fs.writeFileSync(cfg, JSON.stringify({ ...raw, pagesCampaign: "gone" }));
    const { ran, run } = fakeRun();
    const job = await check(run);
    expect(job.state).toBe("failed");
    expect(ran).toEqual([]);
    expect(job.findings[0]).toMatchObject({
      message: expect.stringMatching(/^The campaign "gone", whose site is the one online/),
      file: "atlas.next.config.json",
    });
  });

  it("stopped, starts no further step", async () => {
    const { ran, run } = fakeRun({
      site: async (_, o) => {
        void stopJob("check");
        expect(o.signal.aborted).toBe(true);
        throw new Stopped();
      },
    });
    const job = await check(run);
    expect(job.state).toBe("stopped");
    expect(ran).toEqual(["build", "dist"]);
    expect(isBuildInFlight()).toBe(false);
  });

  it("compares with what main on the remote holds", async () => {
    initRepo();
    const { ran, run } = fakeRun();
    edit(WORLD, (t) => t.replace("Hookhaven", "Hookport"));
    const content = readContent(root);
    const signal = new AbortController().signal;
    const dir = path.join(root, ".local-atlas", "p");
    const first = await publishedStores(content, dir, signal, run);
    expect(first).toEqual({ ok: true, stores: expect.any(String) });
    // The published files, not the edited ones, and the DM's index untouched.
    const stores = (first as { stores: string }).stores;
    const held = fs.readFileSync(path.join(stores, "..", "content", WORLD), "utf8");
    expect(held).toContain("Hookhaven");
    expect(git("status", "--porcelain")).toBe(`M content-next/${WORLD}`);
    await publishedStores(content, dir, signal, run);
    expect(ran).toEqual(["build"]);
  });

  it("doesn't call what only main has 'gone', but says this copy is behind", async () => {
    initRepo();
    // Merged on GitHub from another computer: a renamed map, and a new list of what is new.
    const mine = fs.readFileSync(disk(WORLD), "utf8");
    edit(WORLD, (t) => t.replace("Hookhaven", "Hookport"));
    put("content-next/_atlas/revealed.json", '{"campaigns":{"main":["oskmark"]}}');
    git("add", ".");
    git("commit", "--quiet", "-m", "elsewhere");
    git("push", "--quiet", "origin", "main");
    git("reset", "--quiet", "--hard", "HEAD~1");
    expect(fs.readFileSync(disk(WORLD), "utf8")).toBe(mine);
    edit(WORLD, (t) => t + "# mine\n");

    const { run } = fakeRun();
    const dir = path.join(root, ".local-atlas", "p");
    const r = await publishedStores(readContent(root), dir, new AbortController().signal, run);
    expect(r).toMatchObject({ ok: true, behind: true });
    const { stores } = r as { stores: string };
    const held = fs.readFileSync(path.join(stores, "..", "content", WORLD), "utf8");
    expect(held).toContain("Hookhaven");

    const job = await finish("check", (c) =>
      runCheck(c, root, {
        run,
        stage: () => {},
        published: (content, d, signal) => publishedStores(content, d, signal, run),
      }),
    );
    expect(job.findings).toEqual([]);
    expect(job.check!.behind).toBe(true);
    // Two lists would not merge.
    expect(git("status", "--porcelain", "--", "content-next")).toBe(`M content-next/${WORLD}`);
  });
});

describe("recently revealed", () => {
  const RECORD = "_atlas/revealed.json";
  const NOTE = "quessaly/places/plain-stone.md";
  const record = () =>
    fs.existsSync(disk(RECORD)) ? JSON.parse(fs.readFileSync(disk(RECORD), "utf8")) : null;
  /** A published version whose players got every note players get now, but `less`. */
  const publishedWithout = (...less: string[]) => {
    const { known } = readContent(root);
    const stores = path.join(root, ".local-atlas", "stores");
    const store = path.join(stores, "main", "atlas");
    fs.mkdirSync(store, { recursive: true });
    const entities = known.flatMap((k) =>
      k.target.kind === "note" && k.shipsTo.has("main") && !less.includes(k.target.note)
        ? [{ id: k.target.note }]
        : [],
    );
    fs.writeFileSync(path.join(store, "atlas.json"), JSON.stringify({ entities }));
    return async () => ({ ok: true as const, stores });
  };
  const add = (visibility: string) =>
    fs.writeFileSync(
      disk(NOTE),
      `---\ntitle: Plain Stone\natlas:\n  id: plain-stone\n  type: place\n  visibility: ${visibility}\n---\nGrey.\n`,
    );

  it("records what a campaign's players newly get, and the check stays green for it", async () => {
    add("player");
    // Sandbox was never published, so nothing is new to it.
    const job = await check(fakeRun().run, publishedWithout("plain-stone"));
    expect(job.findings).toEqual([]);
    expect(record()).toEqual({ campaigns: { main: ["plain-stone"] } });
    expect(notChecked(root, path.join(root, "content-next"))).toBeNull();
  });

  it("names no hidden note, nothing on a first publish, and leaves the list when the old one can't be read", async () => {
    add("dm");
    await check(fakeRun().run, publishedWithout("plain-stone"));
    expect(record()).toBeNull();
    add("player");
    await check(fakeRun().run);
    expect(record()).toBeNull();
    const lost = async () => ({ ok: false as const, why: "No connection." });
    put(`content-next/${RECORD}`, '{"campaigns":{"main":["plain-stone"]}}');
    await finish("check", (c) =>
      runCheck(c, root, { run: fakeRun().run, stage: () => {}, published: lost }),
    );
    expect(record()).toEqual({ campaigns: { main: ["plain-stone"] } });
  });

  it("keeps the published list until something new is shown, without what is hidden since", async () => {
    add("player");
    const published = publishedWithout();
    const listed = path.join(root, ".local-atlas/stores/main/atlas/revealed.json");
    fs.writeFileSync(listed, '{"ids":["oskmark","plain-stone"]}');
    edit(WORLD, (t) => t + "# a small correction\n");
    await check(fakeRun().run, published);
    expect(record()).toEqual({ campaigns: { main: ["oskmark", "plain-stone"] } });
    add("dm");
    await check(fakeRun().run, published);
    expect(record()).toEqual({ campaigns: { main: ["oskmark"] } });
    add("player");
    await check(fakeRun().run, publishedWithout("plain-stone"));
    expect(record()).toEqual({ campaigns: { main: ["plain-stone"] } });
  });

  it("puts the list back when the check isn't green", async () => {
    add("player");
    const old = '{"campaigns":{"main":["old"]}}';
    put(`content-next/${RECORD}`, old);
    const { run } = fakeRun({ build: async () => ({ code: 8, lines: ["x"] }) });
    await check(run, publishedWithout("plain-stone"));
    expect(fs.readFileSync(disk(RECORD), "utf8")).toBe(old);
  });
});

describe("what atlas:publish does before it builds", () => {
  const RECORD = "_atlas/revealed.json";
  const NOTE = "quessaly/places/plain-stone.md";
  const config = () => path.join(root, "atlas.next.config.json");
  /** Main gave its players nothing but one note; the list it has is `listed`. */
  const run: RunChild = async (argv) => {
    const out = argv[argv.indexOf("--out") + 1];
    fs.mkdirSync(path.join(out, "main", "atlas"), { recursive: true });
    const entities = readContent(root).known.flatMap((k) =>
      k.target.kind === "note" && k.target.note !== "plain-stone" ? [{ id: k.target.note }] : [],
    );
    fs.writeFileSync(path.join(out, "main", "atlas", "atlas.json"), JSON.stringify({ entities }));
    return { code: 0, lines: [] };
  };
  const start = async (over: RunChild = run) => {
    const said: string[] = [];
    const s = await startPublish(root, config(), { run: over, log: (l) => said.push(l) });
    return { ...s, said: said.join("\n") };
  };
  const add = () =>
    fs.writeFileSync(
      disk(NOTE),
      "---\ntitle: Plain Stone\natlas:\n  id: plain-stone\n  visibility: player\n---\nGrey.\n",
    );

  it("writes the same list as the editor's check, and can put it back", async () => {
    initRepo();
    add();
    const s = await start();
    expect(s.said).toContain(`Commit content-next/${RECORD}`);
    const mine = fs.readFileSync(disk(RECORD), "utf8");
    expect(JSON.parse(mine)).toEqual({ campaigns: { main: ["plain-stone"] } });
    s.putBack();
    expect(fs.existsSync(disk(RECORD))).toBe(false);
    await finish("check", (c) =>
      runCheck(c, root, {
        run: fakeRun().run,
        stage: () => {},
        published: (content, d, signal) => publishedStores(content, d, signal, run),
      }),
    );
    expect(fs.readFileSync(disk(RECORD), "utf8")).toBe(mine);
  });

  it("leaves the list alone without git, with nothing new, behind main, or when the old one doesn't build", async () => {
    const old = '{"campaigns":{"main":["oskmark"]}}';
    put(`content-next/${RECORD}`, old);
    const none = async (): Promise<never> => {
      throw new Error("nothing should be built");
    };
    expect((await start(none)).said).toContain("isn't set up with git");
    initRepo();
    expect((await start(none)).said).toContain("is what is published");
    add();
    expect((await start(async () => ({ code: 1, lines: [] }))).said).toContain("doesn't build");
    git("add", ".");
    git("commit", "--quiet", "-m", "elsewhere");
    git("push", "--quiet", "origin", "main");
    git("reset", "--hard", "--quiet", "HEAD~1");
    expect((await start(run)).said).toContain("lacks changes");
    expect(fs.readFileSync(disk(RECORD), "utf8")).toBe(old);
  });

  it("stops at a file too big to send", async () => {
    put("content-next/quessaly/_atlas/images/huge.png", Buffer.alloc(4 * 1024 * 1024 + 1));
    fs.writeFileSync(
      disk(NOTE),
      "---\ntitle: Plain Stone\natlas:\n  id: plain-stone\n  visibility: player\n  images: [images/huge.png]\n---\nGrey.\n",
    );
    expect((await start()).stop).toEqual([
      "A picture of the note Plain Stone is too big to publish: 4.1 MB, and it may be 4 MB. Save it smaller and use that one in the note. (images/huge.png)",
    ]);
  });
});

describe("tips, what passed, and the report", () => {
  it("gives tips for notes players get, and none for the DM's", () => {
    const note = (id: string, visibility: string) =>
      fs.writeFileSync(
        disk(`quessaly/places/${id}.md`),
        `---\ntitle: ${id}\natlas:\n  id: ${id}\n  visibility: ${visibility}\n  relationships:\n    - { entity: nobody, type: knows }\n---\nGrey.\n`,
      );
    note("bare-stone", "player");
    note("dark-stone", "dm");
    const said = publishTips(readContent(root)).map((f) => f.message);
    expect(said).toContain("bare-stone has no summary.");
    expect(said).toContain("bare-stone has no type.");
    expect(said.join()).toMatch(/bare-stone names a relationship with "nobody"/);
    expect(said.join()).not.toContain("dark-stone");
  });

  it("lists what passed per kind of check, with its campaigns", async () => {
    const report = (scan: string, campaign: string, code = 0) => ({
      type: "scan",
      report: { label: scan, scan, campaign, code, lines: [] },
    });
    const job = await check(
      fakeRun({
        scans: async (_, o) => {
          o.onMessage!({ type: "scans", total: 3 });
          o.onMessage!(report("check-fog-safety", "main"));
          o.onMessage!(report("check-fog-safety", "sandbox"));
          o.onMessage!(report("check-image-privacy", "main", 1));
          return { code: 1, lines: [] };
        },
      }).run,
    );
    expect(job.state).toBe("failed");
    expect(job.check!.passed).toEqual([
      { what: "No map picture shows what is under fog", campaigns: ["Lantern Road", "Sandbox"] },
    ]);
  });

  it("keeps the last check that ended, not one that was stopped", async () => {
    expect(readReport(root)).toBeNull();
    const work = (c: JobControl) => runCheck(c, root, { run: fakeRun().run, stage: () => {} });
    const keep = (j: Job) => saveReport(root, j);
    const first = startJob("check", work, keep);
    await vi.waitFor(() => expect(readReport(root)?.endedAt).toBe(first.endedAt ?? "?"), 10_000);
    expect(readReport(root)).toMatchObject({ kind: "check", state: "done" });
    saveReport(root, { ...first, state: "stopped" });
    expect(readReport(root)!.state).toBe("done");
    put(".local-atlas/last-publish-check.json", "{");
    expect(readReport(root)).toBeNull();
  });
});

describe("warnings", () => {
  it("names monuments without a picture, maps without a scale, dead links and notes no campaign gets", () => {
    fs.writeFileSync(
      disk("quessaly/places/plain-stone.md"),
      "---\natlas:\n  id: plain-stone\n  type: monument\n  visibility: player\ntitle: Plain Stone\n---\nSee [[Nobody Wrote This]] in [[The Murkwater]] by [[Smugglers Cellar]]. ![[a.png]]\n%% [[Nor This]] %%\n",
    );
    edit("quessaly/_atlas/world.yaml", (t) =>
      t
        .replace(/unitLabel: \w+/, "unitLabel: px")
        .replace(/( +)(- \{ note: the-lantern-arch, x: 150.*\n)/, (all, pad) => {
          return `${all}${pad}- { note: the-lantern-arch, x: 5, y: 5, visibility: dm, label: Smugglers Cellar }\n`;
        }),
    );
    const found = publishWarnings(readContent(root));
    const said = found.map((f) => f.message);
    // Hidden, so the build takes the link out and says so itself.
    expect(said.filter((m) => /links to .*(Murkwater|Smugglers)/.test(m))).toEqual([]);
    expect(said).toContain("Plain Stone is a monument without a picture.");
    expect(said).toContain(
      'Plain Stone links to "Nobody Wrote This", but there is no such note. Players will read the name "Nobody Wrote This".',
    );
    expect(said.join()).not.toMatch(/Nor This|a\.png/);
    expect(said.some((m) => m.endsWith("has no scale."))).toBe(true);
    expect(found.find((f) => /no campaign gets it/.test(f.message))!.target).toEqual({
      kind: "note",
      note: "wexley-tarn",
    });
    expect(found.find((f) => /Nobody/.test(f.message))!.line).toBe(8);
  });
});

describe("what a hidden place does to the things in it", () => {
  const said = (campaign: string) =>
    publishWarnings(readContent(root))
      .filter((f) => f.campaign === campaign)
      .map((f) => f.message);

  it("names what is left out because of an area or the map around it, for the right campaign", () => {
    const main = said("Lantern Road").join("\n");
    expect(main).toContain("Left out of Oskmark, because an area hidden from them covers it:");
    expect(main).toMatch(/Mossbeck Well \(pin\)/);
    expect(main).not.toContain("the map it sits in");
    const sandbox = said("Sandbox");
    expect(sandbox).toContain(
      "Hookhaven is left out, because the map it sits in, Skerrow Isles, is hidden from them.",
    );
    // Meant for nobody there, so nothing is missing.
    edit(WORLD, (t) =>
      t.replace(/(name: Hookhaven[\s\S]*?visibility: )player/, "$1{ main: player }"),
    );
    expect(said("Sandbox").join()).not.toContain("Hookhaven");
  });

  it("says why a map stays out that lies on what a map further out hides", () => {
    expect(said("Lantern Road").join()).not.toContain("Brindlecross is left out");
    edit("quessaly/_atlas/world.yaml", (t) =>
      t
        .replace(/(?<a>id: brindlecross\n[\s\S]*?layers:\n.*height: )300/, "$<a>1000")
        .replace("parent: mirefold\n", "parent: brindlecross\n"),
    );
    expect(said("Lantern Road")).toContain(
      "Brindlecross is left out. Its picture goes past its edge, over The Murkwater on Oskmark, an area hidden from this campaign. Make the picture smaller, or move the map.",
    );
    // The map in it goes along, which is said once.
    expect(said("Lantern Road").join()).not.toContain("Mirefold Cellars");
  });

  it("says what is left out of a map for the ground it lies on, on a map further out", () => {
    expect(said("Lantern Road").join()).not.toContain("left out of Brindlecross");
    // Brindlecross is 80..180 of Oskmark; (400, 800) on it is (180, 260), in The Murkwater.
    edit("quessaly/_atlas/world.yaml", (t) =>
      t.replace(
        "      - { note: gilda-moth, x: 200, y: 150, visibility: player }\n",
        [
          "      - { note: gilda-moth, x: 400, y: 800, visibility: player }",
          "    routes:",
          "      - id: mud-lane",
          "        name: Mud Lane",
          "        waypoints: [[20, 20], [400, 800]]",
          "        visibility: player",
          "    sound:",
          "      - id: mud",
          "        points: [[390, 790], [410, 790], [410, 810]]",
          "        visibility: player",
          "        bed: { src: audio/frog-chorus.ogg }",
          "",
        ].join("\n"),
      ),
    );
    const main = publishWarnings(readContent(root)).filter((f) => f.campaign === "Lantern Road");
    expect(main.map((f) => f.message)).toContain(
      "What lies over The Murkwater on Oskmark, an area hidden from this campaign, is left out of Brindlecross: Gilda Moth (pin), Mud Lane (route) and a sound.",
    );
    expect(main.flatMap((f) => f.notes?.list ?? [])).toContainEqual({
      note: "gilda-moth",
      title: "Gilda Moth",
      where: "its pin is in a hidden area, The Murkwater",
    });
    expect(publishTips(readContent(root)).map((f) => f.message)).toContain(
      "Nobody hears a sound on Brindlecross. It lies over an area hidden from them, on a map above.",
    );
  });

  it("lists the notes players can still find, once their pins are in a hidden area or under fog", () => {
    const main = publishWarnings(readContent(root)).filter((f) => f.campaign === "Lantern Road");
    const found = main.filter((f) => f.notes);
    expect(found).toHaveLength(1);
    expect(found[0].message).toMatch(/^Players can still find .* by search or a link/);
    expect(found[0].notes!.campaign).toBe("main");
    expect(found[0].notes!.list).toContainEqual({
      note: "mossbeck-well",
      title: "Mossbeck Well",
      where: "its pin is in a hidden area, The Murkwater",
    });
    edit("_atlas/campaigns/main.yaml", (t) =>
      t.replace(/oskmark:\s+state: open/, "oskmark:\n    state: fogged"),
    );
    const list = () =>
      publishWarnings(readContent(root))
        .filter((f) => f.campaign === "Lantern Road")
        .flatMap((f) => f.notes?.list ?? []);
    expect(list().map((n) => n.where)).toContain("its pin is under fog");
    expect(list().map((n) => n.note)).toContain("mossbeck-well");
    // A hidden note is nobody's to read.
    edit("quessaly/places/mossbeck-well.md", (t) => t.replace(/visibility: \w+/, "visibility: dm"));
    expect(list().map((n) => n.note)).not.toContain("mossbeck-well");
  });
});

it("says so when players get a note with a [!dm] callout, which hides nothing", () => {
  const stone = (visibility: string) =>
    fs.writeFileSync(
      disk("quessaly/places/plain-stone.md"),
      `---\natlas:\n  id: plain-stone\n  type: place\n  visibility: ${visibility}\ntitle: Plain Stone\n---\nA stone.\n\n> [!dm] Only for the DM\n> It is hollow.\n\n%%\n#dm-only\n%%\n`,
    );
  const found = () => publishWarnings(readContent(root)).filter((f) => /hides nothing/.test(f.message)); // prettier-ignore
  stone("player");
  expect(found()).toEqual([
    expect.objectContaining({
      message: expect.stringMatching(/^Plain Stone says "\[!dm\]", but that hides nothing: .*%%/),
      target: { kind: "note", note: "plain-stone" },
      line: 10,
    }),
  ]);
  stone("dm");
  expect(found()).toEqual([]);
});

describe("a secret for one character", () => {
  it("is warned about: GitHub needs the key too, and the editor can't see if it has it", () => {
    fs.writeFileSync(
      disk("quessaly/places/plain-stone.md"),
      "---\natlas:\n  id: plain-stone\n  type: place\n  visibility: player\n  secrets:\n    - { id: s, for: Gilda, reveal: Under the stone. }\ntitle: Plain Stone\n---\nA stone.\n",
    );
    fs.mkdirSync(disk("quessaly/_dm"), { recursive: true });
    fs.writeFileSync(disk("quessaly/_dm/character-keys.yaml"), "Gilda: a-key-of-her-own\n");
    const [open, found] = publishWarnings(readContent(root)).filter((f) =>
      /secret/.test(f.message),
    );
    expect(open.message).toMatch(
      /^This atlas is public: anyone can read the secret in Plain Stone on GitHub\.$/,
    );
    expect(found.message).toMatch(/^Plain Stone has a secret for Gilda\./);
    expect(found.message).toMatch(/can't see whether/);
    expect(found.detail).toMatch(/Copy for GitHub/);
    expect(JSON.stringify(found)).not.toMatch(/Under the stone|a-key-of-her-own/);
  });
});

describe("what a failure is about", () => {
  it("finds the note players read that says a hidden name", () => {
    edit(
      "quessaly/places/oskmark.md",
      (t) => t + "%%\nThe Ninth Lantern\n%%\nThe ninth lantern burns.\n",
    );
    const c = readContent(root);
    const lines = fs.readFileSync(disk("quessaly/places/oskmark.md"), "utf8").split("\n");
    const found = explainBuild(c, 12, [
      'campaign main: Player build: campaign "main" would ship 1 name(s) or path(s) it hides. Failing build.',
      '  atlas.json: title "The Ninth Lantern"',
      "Nothing written.",
    ]);
    expect(found).toEqual([
      {
        message:
          'The note Oskmark says "The Ninth Lantern". Players don\'t get that note. Change the sentence, or show them that note.',
        detail: 'atlas.json: title "The Ninth Lantern"',
        campaign: "Lantern Road",
        file: "content-next/quessaly/places/oskmark.md",
        line: lines.indexOf("The ninth lantern burns.") + 1,
        target: { kind: "note", note: "oskmark" },
      },
    ]);
  });

  it("says where to change it: in Obsidian for a synced note, or a tick in Hidden parts (R-118)", () => {
    const lines = (campaign: string) => [
      `campaign ${campaign}: Player build: campaign "${campaign}" would ship 1 name(s) or path(s) it hides. Failing build.`,
      '  atlas.json: title "The Ninth Lantern"',
      "Nothing written.",
    ];
    const say = () => explainBuild(readContent(root), 12, lines("main"))[0].message;
    const part = "It hangs in The Ninth Lantern.";
    const oskmark = "quessaly/places/oskmark.md";
    edit(oskmark, (t) => `${t}\n%%${part}%%\n`);
    const { notes } = readContent(root).loaded;
    const note = notes.find((n) => n.note.id === "oskmark")!.note;
    const { print } = hiddenParts(note).at(-1)!;
    edit("quessaly/_atlas/world.yaml", (t) =>
      t.replace(/^maps:/m, `hiddenParts: { oskmark: { ${print}: everyone } }\nmaps:`),
    );
    expect(say()).toMatch(
      /^A hidden part you ticked in Oskmark says "The Ninth Lantern"\. Players don't get that note\. Take the tick off in Hidden parts, or change/,
    );
    edit(oskmark, (t) => `${t.replace(`%%${part}%%`, part)}`);
    expect(say()).toMatch(/^The note Oskmark says "The Ninth Lantern"\..*Change the sentence, or/);
    edit(oskmark, (t) => t.replace(/^atlas:\n/m, "atlas:\n  source: vault\n")); // prettier-ignore
    expect(say()).toMatch(/Change the sentence in Obsidian and sync again, or/);
    const [scan] = explainScan(readContent(root), {
      label: "l",
      scan: "check-derived-secrets",
      campaign: "main",
      code: 12,
      lines: ['  DERIVED LEAK dist/a.json  :: "The Ninth Lantern" (title of x.md)'],
    });
    expect(scan.message).toMatch(/^The note Oskmark says "The Ninth Lantern"\./);
  });

  it("doesn't blame a note that only links to the hidden one: players read … there (R-118)", () => {
    const said = [
      'campaign main: Player build: campaign "main" would ship 1 name(s) or path(s) it hides. Failing build.',
      '  atlas.json: title "The Ninth Lantern"',
      "Nothing written.",
    ];
    const find = () => explainBuild(readContent(root), 12, said)[0];
    edit("quessaly/places/mossbeck-well.md", (t) => `${t}\nSee [[The Ninth Lantern]].\n`);
    const nobody = find();
    expect(nobody.message).toBe("The name of something hidden would reach players.");
    expect(nobody.target).not.toEqual({ kind: "note", note: "mossbeck-well" });
    const oskmark = "quessaly/places/oskmark.md";
    edit(oskmark, (t) => `${t}\nBy [[The Ninth Lantern]].\nIt hangs in The Ninth Lantern.\n`);
    const found = find();
    expect(found.message).toMatch(/^The note Oskmark says "The Ninth Lantern"\./);
    expect(found.target).toEqual({ kind: "note", note: "oskmark" });
    const lines = fs.readFileSync(disk(oskmark), "utf8").split("\n");
    expect(found.line).toBe(lines.indexOf("It hangs in The Ninth Lantern.") + 1);
  });

  it("finds the note whose summary says a hidden name (R-118)", () => {
    const summary = "  summary: A friend of The Ninth Lantern.";
    edit("quessaly/npcs/haskel-thimbleby.md", (t) =>
      t.replace(/^( {2}summary:.*\n)?( {2}visibility:)/m, `${summary}\n$2`),
    );
    const lines = fs.readFileSync(disk("quessaly/npcs/haskel-thimbleby.md"), "utf8").split("\n");
    expect(locate(readContent(root), '  atlas.json: title "The Ninth Lantern"', "main")).toEqual({
      file: "content-next/quessaly/npcs/haskel-thimbleby.md",
      line: lines.indexOf(summary) + 1,
      target: { kind: "note", note: "haskel-thimbleby" },
    });
  });

  it("says why the hidden one of two things with one name is hidden (R-87)", () => {
    edit("quessaly/places/mossbeck-well.md", (t) =>
      t.replace("Mossbeck Well\natlas:\n", "Tallowford\natlas:\n  id: mossbeck-well\n"),
    );
    const c = readContent(root);
    const sandbox = c.resolved.find((r) => r.campaign === "sandbox")!;
    const [detail] = playerResolution(c.loaded.model, sandbox).collisionMessages;
    const lines = ["campaign sandbox: 1 name collision(s).", `  ${detail}`, "Nothing written."];
    const [found] = explainBuild(c, 10, lines);
    // Nobody marked it DM only: fog lies over its place.
    expect(found.message).toMatch(
      /^The map Tallowford is hidden from the players of .+, but the note Tallowford, which they see, has the name "tallowford" too\. [^.]*[Ff]og[^.]*\. Show both to them, or give one of the two another name\.$/,
    );
    expect(found.detail).toBe(detail);
  });

  it("points at a map, area or route by its line, and says nothing it doesn't know", () => {
    const c = readContent(root);
    const at = locate(c, 'region "gannet-rock" is wrong');
    expect(at.target).toEqual({ kind: "region", mapId: "skerrow-isles", regionId: "gannet-rock" });
    const text = fs.readFileSync(disk(WORLD), "utf8");
    expect(text.split("\n")[at.line! - 1]).toContain("gannet-rock");
    expect(locate(c, "something else entirely")).toEqual({});
  });

  it("uses the scan's plain words, and the missing-file words for a missing file", () => {
    const c = readContent(root);
    const report = { label: "l", scan: "check-no-secrets" as const, campaign: "main", code: 9 };
    expect(explainScan(c, { ...report, lines: ["  EDITOR LEAK a.js  :: x"] })[0].message).toMatch(
      /editor itself leaked/,
    );
    expect(explainScan(c, { ...report, code: 20, lines: [] })[0].message).toMatch(
      /missing a file this safety check needs/,
    );
  });

  it("names the map whose picture is too big, and leaves out the size check's notes", () => {
    const found = explainScan(readContent(root), {
      label: "l",
      scan: "audit-assets",
      campaign: "main",
      code: 13,
      lines: [
        "  ORPHAN             atlas/assets/images/x.png :: 3 B",
        '  OVERSIZE (error)   atlas/assets/maps/0123.fog.png :: 26.00 MB > 25.00 MB :: map "oskmark"',
        "  BUDGET             3.00 MB total (warn > 40.00 MB, fail > 80.00 MB) :: PASS",
      ],
    });
    expect(found).toHaveLength(1);
    expect(found[0].message).toBe(
      "The picture of Oskmark is too big to publish with its fog on it: 26 MB, and it may be 25 MB. Fog makes the file bigger. Use a picture with fewer pixels, or show the map without fog.",
    );
    expect(found[0].target).toEqual({ kind: "map", mapId: "oskmark" });
  });

  describe("files too big to send", () => {
    const LIMIT = 25 * 1024 * 1024;
    const layer = () =>
      readContent(root)
        .loaded.model.worlds.flatMap((w) => w.maps)
        .find((m) => m.id === "oskmark")!.layers[0].src;
    const grow = (rel: string, size: number) => fs.writeFileSync(disk(rel), Buffer.alloc(size));
    const names = (campaign?: string) =>
      tooBigFindings(readContent(root), campaign).map((f) => [f.message.split(":")[0], f.target]);

    it("names a map's picture before anything is built, for whoever gets it without fog", async () => {
      expect(names()).toEqual([]);
      // What comes after the picture's end isn't published, so it doesn't count.
      fs.truncateSync(disk(`quessaly/_atlas/${layer()}`), LIMIT + 1);
      expect(names()).toEqual([]);
      grow(`quessaly/_atlas/${layer()}`, LIMIT);
      expect(names()).toEqual([]);
      grow(`quessaly/_atlas/${layer()}`, LIMIT + 1);
      const { run, ran } = fakeRun();
      const job = await check(run);
      expect(job.state).toBe("failed");
      expect(ran).toEqual([]);
      expect(job.findings[0].message).toContain("The picture of Oskmark is too big to publish: 25.1 MB"); // prettier-ignore
      expect(job.findings[0].target).toEqual({ kind: "map", mapId: "oskmark" });
      // Under fog in one campaign, open in the other.
      const states = readContent(root).loaded.model.campaigns.map((x) => [
        x.id,
        x.maps.oskmark?.state,
        names(x.id).length,
      ]);
      expect(states).toEqual(states.map(([id, state]) => [id, state, state === "open" ? 1 : 0]));
      expect(states.some(([, , n]) => n === 1)).toBe(true);
      expect(states.some(([, , n]) => n === 0)).toBe(true);
    });

    it("says nothing of a hidden map", () => {
      grow(`quessaly/_atlas/${layer()}`, LIMIT + 1);
      edit("quessaly/_atlas/world.yaml", (t) =>
        t.replace(/(- id: oskmark\n[\s\S]*?visibility: )[^\n]+/, "$1dm"),
      );
      expect(names()).toEqual([]);
    });

    it("names the ocean's sound, for the campaigns that hear it (R-123)", () => {
      put("content-next/quessaly/_atlas/audio/sea.ogg", Buffer.alloc(LIMIT + 1));
      const ids = readContent(root).loaded.model.campaigns.map((x) => x.id);
      const hear = (visibility: string) =>
        edit("_atlas/atlas.yaml", (t) => {
          const y = load(t) as { ocean: Record<string, unknown> };
          y.ocean.sound = {
            world: "quessaly",
            visibility: { [ids[0]]: visibility },
            bed: { src: "audio/sea.ogg" },
          };
          return dump(y);
        });
      hear("player");
      expect(names(ids[0])).toEqual([["The sound of the ocean is too big to publish", undefined]]);
      expect(names(ids[1])).toEqual([]);
      hear("dm");
      expect(names()).toEqual([]);
    });

    it("names a note's picture over 4 MB, and none of a DM note", () => {
      put("content-next/quessaly/_atlas/images/huge.png", Buffer.alloc(4 * 1024 * 1024 + 1));
      const note = (visibility: string) =>
        fs.writeFileSync(
          disk("quessaly/places/plain-stone.md"),
          `---\ntitle: Plain Stone\natlas:\n  id: plain-stone\n  visibility: ${visibility}\n  images: [images/huge.png]\n---\nGrey.\n`,
        );
      note("player");
      expect(names()).toEqual([
        [
          "A picture of the note Plain Stone is too big to publish",
          { kind: "note", note: "plain-stone" },
        ],
      ]);
      note("dm");
      expect(names()).toEqual([]);
    });

    it("says nothing of a big picture that stands in a DM-only part of a note", () => {
      put("content-next/quessaly/_atlas/images/huge.png", Buffer.alloc(4 * 1024 * 1024 + 1));
      const note = (body: string) =>
        fs.writeFileSync(
          disk("quessaly/places/plain-stone.md"),
          `---\ntitle: Plain Stone\natlas:\n  id: plain-stone\n  visibility: player\n---\n${body}\n`,
        );
      note("Grey.\n\n![[huge.png]]");
      expect(names()).toHaveLength(1);
      note("Grey.\n\n:::dm\n![[huge.png]]\n:::");
      expect(names()).toEqual([]);
      note("Grey. %% ![[huge.png]] %%");
      expect(names()).toEqual([]);
    });
  });

  it("reads the line of a path into a YAML file", () => {
    const text = "maps:\n  - id: a\n    name: A\n  - id: b\n    pins:\n      - { note: x, x: 1 }\n";
    expect(lineOfPath(text, "maps[1]")).toBe(4);
    expect(lineOfPath(text, "maps[1].pins[0].x")).toBe(6);
    expect(lineOfPath("a: [", "(file)", "unexpected end (2:1)")).toBe(2);
  });
});

describe("commit and push", () => {
  const push = (problem: () => string | null = () => null) =>
    finish("push", (c) =>
      commitAndPush(c, root, { now: new Date("2026-12-23T10:11:12Z"), problem }),
    );
  const BRANCH = "publish/2026-12-23-101112";

  it("sends the content folder on a publish branch, and nothing else", async () => {
    initRepo();
    const main = onRemote("rev-parse", "main");
    edit(WORLD, (t) => t.replace("Hookhaven", "Hookport"));
    put("content-next/quessaly/new.md", "---\ntitle: New\n---\n");
    put("src/half-done.ts", "// not for sending");
    git("add", "src/half-done.ts");
    const job = await push();
    expect(job.findings).toEqual([]);
    expect(job.push).toEqual({ branch: BRANCH, sent: true, sendUrl: null, compareUrl: null });
    expect(onRemote("diff", "--name-only", "main", BRANCH).split("\n").sort()).toEqual([
      "content-next/quessaly/new.md",
      `content-next/${WORLD}`,
    ]);
    expect(onRemote("rev-parse", "main")).toBe(main);
    expect(git("status", "--porcelain")).toBe("A  src/half-done.ts");

    // More of the same goes on the same branch.
    edit(WORLD, (t) => t + "# more\n");
    expect((await push()).push!.branch).toBe(BRANCH);
    expect(onRemote("rev-list", "--count", `main..${BRANCH}`)).toBe("2");
  });

  it("starts a new branch once the last one is on main", async () => {
    initRepo();
    git("switch", "--quiet", "-c", "publish/old");
    edit(WORLD, (t) => t + "# more\n");
    expect((await push()).push!.branch).toBe(BRANCH);
  });

  it("says so when there is nothing to send", async () => {
    initRepo();
    expect((await push()).push).toEqual({
      branch: "",
      sent: false,
      sendUrl: null,
      compareUrl: null,
    });
    expect(git("branch", "--show-current")).toBe("main");
  });

  it("refuses without a green check, and does nothing", async () => {
    initRepo();
    edit(WORLD, (t) => t + "# more\n");
    const job = await finish("push", (c) => commitAndPush(c, root));
    expect(job.findings[0].message).toBe("Run the check first.");
    expect(git("branch", "--show-current")).toBe("main");
  });

  it("a commit that was made and not sent goes with the next publish (R-97)", async () => {
    initRepo();
    edit(WORLD, (t) => t + "# more\n");
    git("remote", "set-url", "--push", "origin", "http://127.0.0.1:1/o/r.git");
    const cut = await push();
    expect(cut.findings[0].message).toMatch(/can't be reached. Nothing is lost/);
    expect(git("status", "--porcelain")).toBe("");
    git("remote", "set-url", "--push", "origin", bare);
    expect((await push()).push).toMatchObject({ branch: BRANCH, sent: true });
    expect(onRemote("diff", "--name-only", "main", BRANCH)).toBe(`content-next/${WORLD}`);
  });

  it("names the lock file a cut-off git left, and works once it is gone (R-97)", async () => {
    initRepo();
    edit(WORLD, (t) => t + "# more\n");
    const lock = path.join(root, ".git/index.lock");
    fs.writeFileSync(lock, "");
    const [f] = (await push()).findings;
    expect(f.message).toMatch(/delete the lock file named below/);
    expect(f.detail).toContain("index.lock");
    fs.rmSync(lock);
    expect((await push()).push!.sent).toBe(true);
  });

  it("says that GitHub refused it, keeps the commit, and a retry can work (R-97)", async () => {
    initRepo();
    edit(WORLD, (t) => t + "# more\n");
    const hook = path.join(bare, "hooks/pre-receive");
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    fs.writeFileSync(hook, "#!/bin/sh\necho 'branch rule' >&2; exit 1\n", { mode: 0o755 });
    const [f] = (await push()).findings;
    expect(f.message).toMatch(/GitHub refused it/);
    expect(f.detail).toContain("branch rule");
    fs.rmSync(hook);
    expect((await push()).push).toMatchObject({ branch: BRANCH, sent: true });
  });

  it("never forces: a branch that moved on the remote is left alone, and a retry can work", async () => {
    initRepo();
    edit(WORLD, (t) => t + "# more\n");
    await push();
    const other = onRemote("commit-tree", "-m", "other", "-p", "main", "main^{tree}");
    onRemote("update-ref", `refs/heads/${BRANCH}`, other);
    edit(WORLD, (t) => t + "# and more\n");
    const job = await push();
    expect(job.findings[0].message).toMatch(/has changes that this computer doesn't have/);
    expect(onRemote("rev-parse", BRANCH)).toBe(other);
    onRemote("update-ref", "-d", `refs/heads/${BRANCH}`);
    expect((await push()).push!.sent).toBe(true);
  });

  it("links to GitHub's compare page, without a sign-in from the remote's address", () => {
    const want = "https://github.com/o/r.x/compare/main...publish/b?expand=1";
    for (const remote of [
      "https://github.com/o/r.x.git",
      "https://user:token@github.com/o/r.x",
      "git@github.com:o/r.x.git",
      "ssh://git@github.com/o/r.x.git",
    ]) {
      expect(compareUrl(remote, "publish/b")).toBe(want);
    }
    expect(compareUrl("https://github.com.evil.example/o/r", "b")).toBeNull();
    expect(compareUrl("/tmp/bare", "b")).toBeNull();
  });
});

describe("the routes", () => {
  let server: http.Server;
  let origin: string;
  beforeEach(async () => {
    const router = createDevRouter(EDITOR_V2_ROUTES, root);
    server = http.createServer((req, res) => router(req, res, () => res.end()));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(() => new Promise((r) => server.close(r)));
  const post = async (p: string, body: unknown) => {
    const r = await fetch(origin + p, {
      method: "POST",
      headers: { Origin: origin },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };

  it("refuse a campaign that isn't an id, and a job that isn't one", async () => {
    for (const campaign of [undefined, "../x", "a/b", 7, "--out"]) {
      expect((await post(P.preview, { campaign })).status).toBe(400);
    }
    expect((await post(P.jobStop, { kind: "all" })).status).toBe(400);
    expect((await fetch(`${origin}${P.job}?kind=`)).status).toBe(400);
    expect(await (await fetch(`${origin}${P.job}?kind=push`)).json()).toEqual({ job: null });
  });

  it("refuse content that isn't schema v2", async () => {
    fs.rmSync(disk("_atlas/atlas.yaml"));
    for (const p of [P.publishCheck, P.publishPush]) expect((await post(p, {})).status).toBe(409);
    expect((await post(P.preview, { campaign: "main" })).status).toBe(409);
  });

  it("start one job at a time, and none beside another build", async () => {
    expect(tryAcquireBuildLock()).toBe(true);
    expect((await post(P.publishCheck, {})).status).toBe(423);
    releaseBuildLock();
    let end = () => {};
    startJob("preview", () => new Promise((r) => (end = r)));
    expect(isBuildInFlight()).toBe(true);
    const busy = await post(P.publishCheck, {});
    expect(busy).toMatchObject({ status: 409, body: { error: "Busy" } });
    expect(busy.body.detail).toMatch(/player preview is being built/);
    await vi.waitFor(() => (end(), expect(isBuildInFlight()).toBe(false)));
  });

  it("push only what a green check passed", async () => {
    await post(P.publishPush, {});
    await vi.waitFor(async () => {
      const { job } = await (await fetch(`${origin}${P.job}?kind=push`)).json();
      expect(job).toMatchObject({
        state: "failed",
        findings: [{ message: "Run the check first." }],
      });
    });
  });
});

describe("a child process", () => {
  const node = (code: string, signal = new AbortController().signal, env = {}) =>
    runChild(["-e", code], { cwd: REPO, signal, env });

  it("gives its lines and exit code, and none of the dev server's own settings", async () => {
    vi.stubEnv("INCLUDE_EDITOR", "true");
    vi.stubEnv("NODE_ENV", "development");
    const r = await node(
      "console.log(process.env.INCLUDE_EDITOR, process.env.NODE_ENV, process.env.X); console.error('e'); process.exitCode = 3",
      undefined,
      { X: "1" },
    );
    vi.unstubAllEnvs();
    expect(r.code).toBe(3);
    expect(r.lines.sort()).toEqual(["e", "undefined undefined 1"]);
  });

  it("is gone once a stop has been answered", async () => {
    const stop = new AbortController();
    const file = path.join(root, "pid");
    const run = node(
      `require("fs").writeFileSync(${JSON.stringify(file)}, String(process.pid)); setInterval(() => {}, 1000)`,
      stop.signal,
    );
    const over = expect(run).rejects.toBeInstanceOf(Stopped);
    await vi.waitFor(() => expect(fs.readFileSync(file, "utf8")).not.toBe(""), 10_000);
    const pid = Number(fs.readFileSync(file, "utf8"));
    stop.abort();
    await over;
    expect(() => process.kill(pid, 0)).toThrow();
  });
});
