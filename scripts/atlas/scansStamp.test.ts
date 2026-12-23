/**
 * R-42: the scans-passed stamp `atlas:publish` writes beside each campaign
 * site, and the check `atlas:serve:next` runs before serving it.
 */
import { describe, it, expect, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  digestSite,
  stampGuard,
  stampPathFor,
  stampProblem,
  stampSites,
  writeScansStamp,
} from "./scansStamp";
import { CAN_LINK_FILES, linkDir } from "../../src/test/helpers/links";

const temps: string[] = [];
afterAll(() => {
  for (const d of temps) fs.rmSync(d, { recursive: true, force: true });
});

/** `<tmp>/dist-campaigns/a`: a small built site. */
function site(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "scans-stamp-"));
  temps.push(root);
  const dir = path.join(root, "dist-campaigns", "a");
  fs.mkdirSync(path.join(dir, "atlas"), { recursive: true });
  fs.mkdirSync(path.join(dir, "assets"), { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html>");
  fs.writeFileSync(path.join(dir, "atlas", "atlas.json"), '{"campaign":{"id":"a"}}');
  fs.writeFileSync(path.join(dir, "assets", "app.js"), "1");
  return dir;
}

const SCANS = ["check-player-secrets dist-campaigns/a", "check-campaign-isolation"];
const stamped = () => {
  const dir = site();
  writeScansStamp({ campaign: "a", siteDir: dir, scans: SCANS });
  return dir;
};
const readStamp = (dir: string) => JSON.parse(fs.readFileSync(stampPathFor(dir), "utf8"));
const rewrite = (dir: string, over: Record<string, unknown>) =>
  fs.writeFileSync(stampPathFor(dir), JSON.stringify({ ...readStamp(dir), ...over }));

describe("scans-passed stamp (R-42)", () => {
  it("lives beside the site dir, never inside it", () => {
    const dir = site();
    expect(stampPathFor(dir)).toBe(path.join(path.dirname(dir), "a.scans-passed.json"));
    const file = writeScansStamp({ campaign: "a", siteDir: dir, scans: SCANS });
    expect(file).toBe(stampPathFor(dir));
    expect(fs.readdirSync(dir).sort()).toEqual(["assets", "atlas", "index.html"]);
  });

  it("names the result, the scans and the atlas.json it covers; a fresh stamp passes", () => {
    const dir = stamped();
    const s = readStamp(dir);
    expect(s).toMatchObject({ version: 1, campaign: "a", result: "passed", scans: SCANS });
    expect(s.atlasJson).toMatch(/^[0-9a-f]{64}$/);
    expect(s.site).toMatch(/^[0-9a-f]{64}$/);
    expect(stampProblem("a", dir)).toBeNull();
  });

  it("refuses a site with no stamp", () => {
    expect(stampProblem("a", site())).toMatch(/missing/);
  });

  it("refuses a stamp that isn't JSON, or is a directory", () => {
    const dir = stamped();
    fs.writeFileSync(stampPathFor(dir), "{not json");
    expect(stampProblem("a", dir)).toMatch(/can't be read/);
    fs.rmSync(stampPathFor(dir));
    fs.mkdirSync(stampPathFor(dir));
    expect(stampProblem("a", dir)).toMatch(/not a file/);
  });

  it.runIf(CAN_LINK_FILES)("refuses a stamp that is a link, even to a valid stamp", () => {
    const dir = stamped();
    const real = path.join(path.dirname(dir), "real.json");
    fs.renameSync(stampPathFor(dir), real);
    fs.symlinkSync(real, stampPathFor(dir));
    expect(stampProblem("a", dir)).toMatch(/not a file/);
  });

  it("refuses a stamp of another version, result or campaign, or naming no scans", () => {
    for (const [over, why] of [
      [{ version: 2 }, /version/],
      [{ result: "failed" }, /passed/],
      [{ campaign: "b" }, /another campaign/],
      [{ scans: [] }, /no scans/],
      [{ scans: "all" }, /no scans/],
    ] as const) {
      const dir = stamped();
      rewrite(dir, over);
      expect(stampProblem("a", dir)).toMatch(why);
    }
  });

  it("refuses once atlas.json changes after the scans", () => {
    const dir = stamped();
    fs.writeFileSync(path.join(dir, "atlas", "atlas.json"), '{"campaign":{"id":"a"},"x":1}');
    expect(stampProblem("a", dir)).toMatch(/another atlas\.json/);
  });

  it("refuses once any other file in the site is added, changed or removed", () => {
    const added = stamped();
    fs.writeFileSync(path.join(added, "atlas", "secret.png"), "dm");
    expect(stampProblem("a", added)).toMatch(/changed after the scans/);

    const changed = stamped();
    fs.writeFileSync(path.join(changed, "assets", "app.js"), "2");
    expect(stampProblem("a", changed)).toMatch(/changed after the scans/);

    const removed = stamped();
    fs.rmSync(path.join(removed, "index.html"));
    expect(stampProblem("a", removed)).toMatch(/changed after the scans/);

    const renamed = stamped();
    fs.renameSync(path.join(renamed, "assets", "app.js"), path.join(renamed, "assets", "app2.js"));
    expect(stampProblem("a", renamed)).toMatch(/changed after the scans/);
  });

  it("refuses a site holding a link, and writes no stamp for one", () => {
    const dir = stamped();
    linkDir(os.tmpdir(), path.join(dir, "atlas", "elsewhere"));
    expect(stampProblem("a", dir)).toMatch(/can't be hashed/);

    const fresh = site();
    linkDir(os.tmpdir(), path.join(fresh, "elsewhere"));
    expect(() => writeScansStamp({ campaign: "a", siteDir: fresh, scans: SCANS })).toThrow();
    expect(fs.existsSync(stampPathFor(fresh))).toBe(false);
  });

  it("writes no stamp for a site without atlas.json", () => {
    const dir = site();
    fs.rmSync(path.join(dir, "atlas", "atlas.json"));
    expect(() => writeScansStamp({ campaign: "a", siteDir: dir, scans: SCANS })).toThrow();
    expect(fs.existsSync(stampPathFor(dir))).toBe(false);
  });

  it("writes no stamp naming no scans", () => {
    const dir = site();
    expect(() => writeScansStamp({ campaign: "a", siteDir: dir, scans: [] })).toThrow();
    expect(fs.existsSync(stampPathFor(dir))).toBe(false);
  });
});

describe("stampSites: what the publish's stamp step writes (R-42)", () => {
  /** Two sites, `a` and `b`, under one `dist-campaigns/`. */
  function two() {
    const a = site();
    const b = path.join(path.dirname(a), "b");
    fs.cpSync(a, b, { recursive: true });
    const entries = [
      { campaign: "a", siteDir: a, scans: SCANS },
      { campaign: "b", siteDir: b, scans: ["check-campaign-isolation"] },
    ];
    const before = new Map(entries.map((e) => [e.siteDir, digestSite(e.siteDir)]));
    const scansNow = (c: string) => entries.find((e) => e.campaign === c)!.scans;
    return { a, b, entries, before, scansNow };
  }

  it("stamps every site whose digests still match the ones taken before the scans", () => {
    const { a, b, entries, before, scansNow } = two();
    expect(stampSites({ entries, before, scansNow })).toEqual([stampPathFor(a), stampPathFor(b)]);
    expect(stampProblem("a", a)).toBeNull();
    expect(stampProblem("b", b)).toBeNull();
    expect(readStamp(a).site).toBe(before.get(a)!.site);
  });

  it("stamps nothing, and removes old stamps, when any site changed after its digest", () => {
    const { a, b, entries, before, scansNow } = two();
    writeScansStamp({ campaign: "a", siteDir: a, scans: SCANS });
    writeScansStamp({ campaign: "b", siteDir: b, scans: SCANS });
    fs.writeFileSync(path.join(b, "assets", "app.js"), "changed during the scans");
    expect(() => stampSites({ entries, before, scansNow })).toThrow(/b: .*changed while the scans/);
    expect(fs.existsSync(stampPathFor(a))).toBe(false);
    expect(fs.existsSync(stampPathFor(b))).toBe(false);
  });

  it("stamps nothing for a site not hashed before the scans", () => {
    const { a, b, entries, scansNow } = two();
    const before = new Map([[a, digestSite(a)]]);
    expect(() => stampSites({ entries, before, scansNow })).toThrow(/not hashed before/);
    expect(fs.existsSync(stampPathFor(a))).toBe(false);
    expect(fs.existsSync(stampPathFor(b))).toBe(false);
  });

  it("stamps nothing when the scans that ran differ from the planned ones", () => {
    const { a, b, entries, before } = two();
    const scansNow = (c: string) => (c === "b" ? ["something else"] : SCANS);
    expect(() => stampSites({ entries, before, scansNow })).toThrow(/b: the scans that ran/);
    expect(fs.existsSync(stampPathFor(a))).toBe(false);
    expect(fs.existsSync(stampPathFor(b))).toBe(false);
  });

  // Windows ignores a folder's read-only bit, so the write would succeed there.
  it.skipIf(process.platform === "win32")(
    "removes the stamps it wrote when a later write fails",
    () => {
      const { a, entries, before, scansNow } = two();
      // b's site in a dir no stamp can be written to: a's stamp is written first.
      const locked = path.join(path.dirname(path.dirname(a)), "locked");
      const b = path.join(locked, "b");
      fs.cpSync(entries[1].siteDir, b, { recursive: true });
      entries[1] = { ...entries[1], siteDir: b };
      before.set(b, digestSite(b));
      fs.chmodSync(locked, 0o555);
      try {
        expect(() => stampSites({ entries, before, scansNow })).toThrow();
        expect(fs.existsSync(stampPathFor(a))).toBe(false);
        expect(fs.existsSync(stampPathFor(b))).toBe(false);
      } finally {
        fs.chmodSync(locked, 0o755);
      }
    },
  );
});

describe("stampGuard: the server's per-request recheck (R-42)", () => {
  it("passes a stamped site and fails once it changes, without rehashing an unchanged one", () => {
    const dir = stamped();
    let calls = 0;
    const check = (c: string, d: string) => (calls++, stampProblem(c, d));
    const guard = stampGuard("a", dir, { check });
    expect(guard()).toBeNull();
    expect(guard()).toBeNull();
    expect(calls).toBe(1);
    fs.writeFileSync(path.join(dir, "atlas", "dm.png"), "dm");
    expect(guard()).toMatch(/changed after the scans/);
    expect(calls).toBe(2);
  });

  it("fails once the stamp is removed or rewritten", () => {
    const dir = stamped();
    const guard = stampGuard("a", dir);
    expect(guard()).toBeNull();
    rewrite(dir, { campaign: "b" });
    expect(guard()).toMatch(/another campaign/);
    fs.rmSync(stampPathFor(dir));
    expect(guard()).toMatch(/missing/);
  });

  it("rechecks in full once the cached verdict is older than maxAgeMs", () => {
    const dir = stamped();
    let calls = 0;
    let t = 0;
    const check = (c: string, d: string) => (calls++, stampProblem(c, d));
    const guard = stampGuard("a", dir, { check, maxAgeMs: 1000, now: () => t });
    guard();
    t = 999;
    guard();
    expect(calls).toBe(1);
    t = 1001;
    guard();
    expect(calls).toBe(2);
  });
});
