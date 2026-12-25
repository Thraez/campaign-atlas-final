/** `npm run atlas:new`, on temporary folders only. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runScript } from "../../src/test/helpers/runScript";
import { main } from "./new-atlas";

let root: string;
let config: string;
const at = (rel: string) => path.join(root, rel);
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
  fs.writeFileSync(at(rel), text);
};
const READY = {
  contentRoot: "content",
  outputDir: ".atlas-campaigns",
  pagesCampaign: "main",
};

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "new-atlas-")));
  config = at("atlas.config.json");
  put("atlas.config.json", JSON.stringify(READY));
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

function run(...argv: string[]) {
  let text = "";
  const add = (s: string) => void (text += `${s}\n`);
  vi.spyOn(console, "log").mockImplementation(add);
  vi.spyOn(console, "error").mockImplementation(add);
  const code = main([...argv, "--config", config]);
  expect(text).not.toMatch(/undefined|\n\s+at |\u2014/);
  return { code, text };
}

it("starts an atlas and says what to do next", () => {
  const r = runScript("scripts/atlas/new-atlas.ts", ["--name", "Friday Table", "--config", config]);
  expect(r).toMatchObject({ status: 0, stderr: "" });
  expect(r.stdout).toContain('Its first campaign is "Friday Table".');
  expect(r.stdout).toContain("npm run dev");
  expect(r.stdout).toContain("/atlas/edit\n");
  expect(r.stdout).not.toContain("Before you publish");
  expect(fs.readFileSync(at("content/_atlas/campaigns/main.yaml"), "utf8")).toContain(
    "name: Friday Table",
  );
}, 30_000);

it("a folder with files is left alone until --replace, which moves it whole", () => {
  put("content/vale/_atlas/world.yaml", "old world");
  const refused = run("--name", "Friday");
  expect(refused.code).toBe(1);
  expect(refused.text).toContain("It holds vale. Nothing was changed.");
  expect(refused.text).toContain("--replace");
  expect(fs.readdirSync(at("content"))).toEqual(["vale"]);
  expect(fs.existsSync(at("backups"))).toBe(false);

  const done = run("--name=Friday", "--replace");
  expect(done.code, done.text).toBe(0);
  const [aside] = fs.readdirSync(at("backups"));
  expect(aside).toMatch(/^content-\d{4}-\d\d-\d\dT/);
  expect(done.text).toContain(`backups/${aside}`);
  expect(fs.readFileSync(at(`backups/${aside}/vale/_atlas/world.yaml`), "utf8")).toBe("old world");
  expect(fs.readdirSync(at("content"))).toEqual(["_atlas"]);
});

it("a folder in use: says to stop the dev server and changes nothing", () => {
  put("content/vale/_atlas/world.yaml", "old world");
  vi.spyOn(fs, "renameSync").mockImplementation(() => {
    throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
  });
  const r = run("--name", "Friday", "--replace");
  expect(r.code).toBe(1);
  expect(r.text).toContain("Stop the dev server first");
  expect(r.text).not.toContain("EPERM");
  expect(fs.readdirSync(at("content"))).toEqual(["vale"]);
});

it("puts the old folder back when the new atlas can't be written", () => {
  put("content/vale/_atlas/world.yaml", "old world");
  const real = fs.writeFileSync;
  vi.spyOn(fs, "writeFileSync").mockImplementation((f, ...rest) => {
    if (String(f).endsWith("atlas.yaml")) throw new Error("disk full");
    real(f, ...rest);
  });
  const r = run("--name", "Friday", "--replace");
  expect(r.code).toBe(1);
  expect(r.text).toContain("could not be started. disk full");
  expect(fs.readdirSync(at("content"))).toEqual(["vale"]);
  expect(fs.readdirSync(at("backups"))).toEqual([]);
});

it("names the settings a publish needs, and leaves the settings file alone", () => {
  const text = JSON.stringify({ contentRoot: "content", outputDir: "public/atlas" });
  put("atlas.config.json", text);
  const r = run("--name", "Friday");
  expect(r.code).toBe(0);
  expect(r.text).toContain('"outputDir": ".atlas-campaigns"');
  expect(r.text).toContain('"pagesCampaign": "main"');
  expect(fs.readFileSync(config, "utf8")).toBe(text);
});

it.each([
  [["--replace"], "Give your campaign a name."],
  [["--name", "--replace"], "Write something after --name."],
  [["--name", "A", "--force"], '"--force" is not something this command knows.'],
  [["--name", "%%secret%%", "--replace"], "This name can't be used."],
])("%j is refused before anything moves", (argv, message) => {
  put("content/a.md", "old");
  const r = run(...argv);
  expect(r.code).toBe(1);
  expect(r.text).toContain(message);
  expect(fs.readdirSync(root).sort()).toEqual(["atlas.config.json", "content"]);
});

it.each(["..", ".", "", "../elsewhere"])("won't touch a content folder of %j", (contentRoot) => {
  put("atlas.config.json", JSON.stringify({ ...READY, contentRoot }));
  expect(run("--name", "A", "--replace").text).toContain("must name a folder beside that file");
  expect(fs.readdirSync(root)).toEqual(["atlas.config.json"]);
});

it("says so when the settings file is missing", () => {
  fs.rmSync(config);
  expect(run("--name", "A").text).toContain("is missing or can't be read");
});
