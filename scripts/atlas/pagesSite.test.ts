/** R-67: only a site the scans passed on, unchanged since, becomes what Pages serves. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { writePagesSite } from "./pagesSite";
import { writeScansStamp } from "./scansStamp";

const temps: string[] = [];
afterAll(() => {
  for (const t of temps) fs.rmSync(t, { recursive: true, force: true });
});

function site() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pages-site-"));
  temps.push(root);
  const siteDir = path.join(root, "dist-campaigns", "main");
  fs.mkdirSync(path.join(siteDir, "atlas"), { recursive: true });
  fs.writeFileSync(path.join(siteDir, "index.html"), "the site");
  fs.writeFileSync(path.join(siteDir, "atlas", "atlas.json"), "{}");
  return { campaign: "main", siteDir, dest: path.join(root, "dist") };
}

describe("writePagesSite", () => {
  it("refuses a site with no stamp, another campaign's, or one changed since", () => {
    const s = site();
    expect(() => writePagesSite(s)).toThrow(/scans have not passed/);
    writeScansStamp({ campaign: "main", siteDir: s.siteDir, scans: ["x"] });
    expect(() => writePagesSite({ ...s, campaign: "other" })).toThrow(/another campaign/);
    fs.writeFileSync(path.join(s.siteDir, "atlas", "dm.png"), "dm");
    expect(() => writePagesSite(s)).toThrow(/changed after the scans passed/);
    expect(fs.existsSync(s.dest)).toBe(false);
  });

  it("replaces what was there", () => {
    const s = site();
    writeScansStamp({ campaign: "main", siteDir: s.siteDir, scans: ["x"] });
    fs.mkdirSync(s.dest);
    fs.writeFileSync(path.join(s.dest, "stale.png"), "old");
    writePagesSite(s);
    expect(fs.readdirSync(s.dest).sort()).toEqual(["404.html", "atlas", "index.html"]);
  });
});
