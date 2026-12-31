// @vitest-environment node
/** "Recently revealed" per campaign (R-73): the record in the content, and each store's `revealed.json`. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runBuild } from "../../../scripts/build-atlas";
import {
  parseRevealedRecord,
  REVEALED_RECORD,
  revealedRecordText,
} from "../../../scripts/atlas/build/revealedRecord";
import { scanTasks } from "../../../scripts/atlas/scanRegistry";

const ROOT = path.resolve(__dirname, "../../..");
let root: string;
const store = (c: string) => path.join(root, ".atlas-campaigns", c, "atlas");
const record = (text: string) =>
  fs.writeFileSync(path.join(root, "content-next", REVEALED_RECORD), text);
const shipped = (c: string): string[] =>
  JSON.parse(fs.readFileSync(path.join(store(c), "atlas.json"), "utf8")).entities.map(
    (e: { id: string }) => e.id,
  );
const revealed = (c: string) => {
  const file = path.join(store(c), "revealed.json");
  return JSON.parse(fs.readFileSync(file, "utf8"));
};
const build = async () => {
  const r = await runBuild({ player: true, strict: true }, root);
  expect(r, r.error).toMatchObject({ ok: true });
};
const isolation = () => scan("check-campaign-isolation");
const scan = (name: string) => {
  const ctx = {
    root,
    configPath: path.join(root, "atlas.config.json"),
    contentDir: path.join(root, "content-next"),
  };
  return Promise.all(
    scanTasks(ctx)
      .filter((t) => t.scan === name && t.dir === store(t.campaign!))
      .map(async (t) => [t.campaign, await t.run()]),
  );
};

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "atlas-revealed-")));
  fs.cpSync(path.join(ROOT, "content-next"), path.join(root, "content-next"), { recursive: true });
  fs.rmSync(path.join(root, "content-next", REVEALED_RECORD), { force: true });
  fs.copyFileSync(path.join(ROOT, "atlas.next.config.json"), path.join(root, "atlas.config.json"));
  for (const m of ["log", "warn", "error"] as const)
    vi.spyOn(console, m).mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("revealed.json of a campaign", () => {
  it("holds its own new notes only: nothing hidden, nothing of the other campaign", async () => {
    await build();
    // Nothing new yet: a file that says so, as the app asks for it.
    expect([revealed("main"), revealed("sandbox")]).toEqual([{ ids: [] }, { ids: [] }]);
    for (const name of ["check-no-secrets", "check-derived-secrets", "check-campaign-isolation"]) {
      expect(await scan(name), name).toEqual([
        ["main", 0],
        ["sandbox", 0],
      ]);
    }
    const [main, sandbox] = [shipped("main"), shipped("sandbox")];
    // The test world has a note only the sandbox gets.
    const theirs = sandbox.find((id) => !main.includes(id))!;
    expect(theirs).toBeTruthy();
    const both = main.find((id) => sandbox.includes(id))!;
    record(
      JSON.stringify({
        campaigns: { main: [both, theirs, "marra-quillon", "no-such-note"], sandbox: [theirs] },
      }),
    );
    await build();
    expect(main).not.toContain("marra-quillon");
    expect(revealed("main")).toEqual({ ids: [both] });
    expect(revealed("sandbox")).toEqual({ ids: [theirs] });
    expect(await isolation()).toEqual([
      ["main", 0],
      ["sandbox", 0],
    ]);
  }, 60_000);

  it("is caught by the isolation scan when it names a note the campaign doesn't get", async () => {
    await build();
    const theirs = shipped("sandbox").find((id) => !shipped("main").includes(id))!;
    for (const bad of [JSON.stringify({ ids: [theirs] }), '{"ids":[],"note":"x"}', "{"]) {
      fs.writeFileSync(path.join(store("main"), "revealed.json"), bad);
      expect(await isolation(), bad).toEqual([
        ["main", 23],
        ["sandbox", 0],
      ]);
    }
  }, 60_000);

  it("names nothing when the record can't be read", async () => {
    record("{ broken");
    await build();
    expect(revealed("main")).toEqual({ ids: [] });
  }, 60_000);
});

describe("the record", () => {
  it("keeps lists of ids and drops anything else", () => {
    expect(parseRevealedRecord('{"campaigns":{"a":["x"],"b":[1],"c":"y"}}')).toEqual({ a: ["x"] });
    for (const t of [null, "", "[]", "null", '{"campaigns":3}']) {
      expect(parseRevealedRecord(t)).toEqual({});
    }
  });
  it("is no file when nothing is new", () => {
    expect(revealedRecordText({ a: [], b: [] })).toBeNull();
    expect(parseRevealedRecord(revealedRecordText({ a: ["y", "x", "x"], b: [] }))).toEqual({
      a: ["x", "y"],
    });
  });
});
