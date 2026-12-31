// @vitest-environment node
/** What the kept pictures of the sea are kept under: the code that paints them, and `sharp`. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { keptResults } from "../../../scripts/atlas/build/keptResults";
import { paintedBy, paintingFiles } from "../../../scripts/atlas/build/paintedBy";

const ROOT = process.cwd();
let tmp: string;
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "painted-by-")));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** The project's own files that `file` runs with, itself too. */
function runsWith(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  seen.add(file);
  const text = fs.readFileSync(path.join(ROOT, file), "utf8");
  for (const [, type, from] of text.matchAll(
    /^(?:import|export)\s+(type\s)?[^;]*?from\s+"([^"]+)"/gm,
  )) {
    if (type || !/^[.@]\/|^\.\.\//.test(from)) continue;
    const at = from.startsWith("@/") ? `src/${from.slice(2)}` : path.join(path.dirname(file), from);
    const found = [`${at}.ts`, `${at}.tsx`, `${at}/index.ts`, at.replace(/\.js$/, ".ts")].find(
      (f) => fs.existsSync(path.join(ROOT, f)),
    );
    if (found) runsWith(found, seen);
  }
  return seen;
}

it("counts every file the painting runs with", () => {
  const counted = new Set(paintingFiles(ROOT));
  const all = [...runsWith("scripts/atlas/build/blendMaps.ts")];
  expect(all.length).toBeGreaterThan(20);
  expect(all.filter((f) => !counted.has(f))).toEqual([]);
  expect([...counted].filter((f) => f.includes(".test."))).toEqual([]);
});

it("is another one when one of them changes, or `sharp` does", () => {
  for (const f of paintingFiles(ROOT)) {
    fs.mkdirSync(path.join(tmp, path.dirname(f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(tmp, f));
  }
  const was = paintedBy(ROOT);
  expect(paintedBy(tmp)).toBe(was);
  expect(paintedBy(tmp, { sharp: "0.0.1" })).not.toBe(was);
  const seen = new Set([was]);
  for (const f of paintingFiles(ROOT)) {
    fs.appendFileSync(path.join(tmp, f), "\n");
    seen.add(paintedBy(tmp));
  }
  expect(seen.size).toBe(paintingFiles(ROOT).length + 1);
});

it("makes what was kept anew when the painting is another", async () => {
  let made = 0;
  const make = () => Promise.resolve({ n: Buffer.from(String(++made)) });
  const get = async (painted?: string) =>
    (await keptResults(tmp, undefined, painted).get(["soft sea", "x"], make)).n.toString();
  expect(await get()).toBe("1");
  expect(await get(paintedBy())).toBe("1");
  expect(await get("another")).toBe("2");
});
