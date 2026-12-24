// @vitest-environment node
/**
 * R-84: the work grows in step with the atlas. The big invented world
 * (`scripts/dev/scaleWorld.ts`) is written twice, small, the second four times
 * the first. The build, the scan, the publish check and the editor run on both
 * while V8 counts how often each piece of this repo's code runs. The clock is
 * not asked, so a busy computer changes nothing.
 *
 * Four times the atlas should be about four times the work. A search through
 * every note, done for every note, is sixteen times.
 *
 * Counted: functions, loops and branches in `src/` and `scripts/`. Not counted:
 * what runs inside one call (`includes`, a regular expression, a library).
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import { Session } from "node:inspector/promises";
import os from "node:os";
import path from "node:path";
import v8 from "node:v8";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Content } from "../../../scripts/atlas/editor-publish/content";
import { writeScaleWorld, type ScaleOptions } from "../../../scripts/dev/scaleWorld";

const REPO = path.resolve(__dirname, "../../..").replace(/\\/g, "/").toLowerCase();

const SMALL: ScaleOptions = {
  worlds: 2,
  maps: 8,
  notes: 60,
  pins: 64,
  crowded: 16,
  routes: 24,
  areas: 30,
  campaigns: 3,
  secrets: 0,
  pictures: 6,
  bigMaps: 0,
};
const TIMES = 4;
/** The same atlas, four times over. As many worlds and campaigns. */
const LARGE: ScaleOptions = { ...SMALL };
for (const k of ["maps", "notes", "pins", "crowded", "routes", "areas", "pictures"] as const) {
  LARGE[k] *= TIMES;
}

/** Fog is painted out pixel by pixel: that grows with the pictures, not with the atlas. */
const PER_PIXEL = "scripts/atlas/redactfogmap.ts";

/** How often each function of the repo ran its busiest part, and how it begins. */
type Work = Map<string, { n: number; file: string; code: string }>;

/**
 * Places that do grow faster, known and small at the size of R-84's world. The
 * ticket says what would fix each. Anything not here fails the test.
 */
const KNOWN: [file: string, code: RegExp | null][] = [
  // How many shapes meet is chance, so a small world says little about these.
  ["src/atlas/geometry/polygon.ts", null],
  // The campaign scan looks for each hidden pin among the published ones.
  ["scripts/check-campaign-isolation.ts", /p\.mapId === l\.map/],
  // The publish check reads down a file to find the line of each thing it names.
  ["scripts/atlas/editor-publish/content.ts", /i >= from && re\.test/],
];
const STEPS = ["build", "scan", "publish check", "editor"] as const;
type Step = (typeof STEPS)[number];

const session = new Session();
const tmps: string[] = [];
const small = {} as Record<Step, Work>;
const large = {} as Record<Step, Work>;

async function codeOf(scriptId: string): Promise<string> {
  const { scriptSource } = await session.post("Debugger.getScriptSource", { scriptId });
  return scriptSource;
}

async function counted(run: () => unknown): Promise<Work> {
  await session.post("Profiler.takePreciseCoverage"); // back to zero
  await run();
  const { result } = await session.post("Profiler.takePreciseCoverage");
  const work: Work = new Map();
  for (const script of result) {
    const url = script.url.replace(/\\/g, "/").toLowerCase();
    const file = url.slice(url.indexOf(REPO) + REPO.length + 1);
    if (
      !url.includes(REPO) ||
      !/^(src|scripts)\//.test(file) ||
      file.startsWith("src/test/") ||
      file === PER_PIXEL
    ) {
      continue;
    }
    const source = await codeOf(script.scriptId);
    for (const f of script.functions) {
      const n = Math.max(...f.ranges.map((r) => r.count));
      const at = f.ranges[0].startOffset;
      const code = source.slice(at, at + 200);
      if (n > 0) work.set(`${file} ${f.functionName}@${at}`, { n, file, code });
    }
  }
  return work;
}

async function measure(size: ScaleOptions, into: Record<Step, Work>): Promise<void> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-r84-"));
  tmps.push(root);
  await writeScaleWorld(root, size);
  fs.renameSync(path.join(root, "atlas.next.config.json"), path.join(root, "atlas.config.json"));

  // Imported here, after counting began: V8 counts loops only in code read since.
  const { runBuild } = await import("../../../scripts/build-atlas");
  const { run: scan } = await import("../../../scripts/check-campaign-isolation");
  const { readContent } = await import("../../../scripts/atlas/editor-publish/content");
  const { publishWarnings } = await import("../../../scripts/atlas/editor-publish/warnings");
  const { publishTips } = await import("../../../scripts/atlas/editor-publish/tips");

  into.build = await counted(async () => {
    const built = await runBuild({ player: true, strict: true }, root);
    expect(built.ok, built.error).toBe(true);
  });
  into.scan = await counted(() => {
    const store = path.join(root, "stores", "group-1");
    const code = scan({
      dir: path.join(store, "atlas"),
      mustNotShip: path.join(store, "must-not-ship.json"),
      config: path.join(root, "atlas.config.json"),
    });
    expect(code).toBe(0);
  });
  into["publish check"] = await counted(() => {
    const content = readContent(root);
    publishWarnings(content);
    publishTips(content);
  });
  expectPlainReaders(readContent(root));
  into.editor = await editorWork(root);
}

/** Who gets each note, map, area and route is looked up. A plain search must say the same. */
function expectPlainReaders(c: Content): void {
  const plain = c.known.map(({ target: t, file }) =>
    c.resolved
      .filter((r) => {
        if (t.kind === "note") {
          const world = c.loaded.notes.find((n) => n.file.replace(/\\/g, "/") === file)?.world;
          return r.notes.find((v) => v.id === t.note && v.world === world)?.ships;
        }
        if (t.kind === "map") return r.maps.find((v) => v.id === t.mapId)?.ships;
        if (t.kind === "region") {
          return r.regions.find((v) => v.map === t.mapId && v.id === t.regionId)?.ships;
        }
        return r.routes.find((v) => v.map === t.mapId && v.id === t.routeId)?.ships;
      })
      .map((r) => r.campaign),
  );
  expect(c.known.map((k) => [...k.shipsTo])).toEqual(plain);
  // Some for all, some for a few, some for nobody: else this proves nothing.
  expect(new Set(plain.map((p) => p.length)).size).toBeGreaterThan(2);
}

/** Open the editor on the world, type in a note, move a pin, undo and save. */
async function editorWork(root: string): Promise<Work> {
  const { EditorStore } = await import("../../../src/editor/store");
  const { linkIndex, linkProblems } = await import("../../../src/editor/model/noteLinks");
  const { campaignVerdicts } = await import("../../../src/editor/model/verdicts");
  const commands = await import("../../../src/editor/model/commands");
  const { noteEntry } = await import("../../../src/atlas/content/noteSource");
  const { readNote } = await import("../../../src/atlas/content/readNote");

  const content = path.join(root, "content-next");
  const all = (fs.readdirSync(content, { recursive: true }) as string[])
    .map((f) => f.replace(/\\/g, "/"))
    .sort();
  const read = (f: string) => fs.readFileSync(path.join(content, f), "utf8");
  const hash = (t: string) => createHash("sha256").update(t).digest("hex");
  const files = all.filter((f) => f.endsWith(".yaml") && !f.endsWith("character-keys.yaml"));
  const texts = new Map(all.filter((f) => f.endsWith(".md")).map((f) => [f, read(f)]));

  return counted(async () => {
    const store = new EditorStore(
      {
        source: async () => ({
          hosting: "public" as const,
          folders: [],
          files: files.map((p) => ({ path: p, text: read(p), hash: hash(read(p)) })),
        }),
        notes: async () =>
          [...texts].map(([p, t]) => ({
            ...noteEntry(readNote(t, p), p, false),
            hash: hash(t),
          })),
        note: async (p: string) => ({ path: p, text: texts.get(p)!, hash: hash(texts.get(p)!) }),
        images: async () => [],
        write: async (changed: { path: string; text: string | null }[]) =>
          changed.map((f) => ({ path: f.path, hash: f.text === null ? null : hash(f.text) })),
      } as unknown as ConstructorParameters<typeof EditorStore>[0],
      async () => "",
    );
    await store.load();
    const ready = () => {
      const s = store.getState();
      if (s.status !== "ready") throw new Error(s.status);
      return s;
    };
    const note = ready().notes[0];
    expect(await store.openNote(note.path)).toBeNull();
    /** What the screen works out again after each change. */
    const show = () => {
      const { set, notes } = ready();
      const index = linkIndex(notes);
      index.into(note.id);
      for (const campaign of ["group-1", "group-2", "group-3"]) {
        const seen = campaignVerdicts(set, notes, campaign);
        linkProblems(note, notes, index, [campaign], () => seen !== undefined);
      }
    };
    show();
    let text = ready().texts.get(note.path)!;
    for (const letter of "lamps") {
      store.typeNote(note.path, (text += letter));
      show();
    }
    store.endTyping();
    const crowded = commands.allMaps(ready().set)[0].map;
    expect(store.run("Move pin", commands.movePin(crowded.id, 0, [10, 2000]))).toBeNull();
    show();
    await store.undo();
    show();
    await store.flush();
  });
}

beforeAll(async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  // V8 loses some counts of a function it has built into its caller.
  v8.setFlagsFromString("--no-turbo-inlining");
  session.connect();
  await session.post("Debugger.enable");
  await session.post("Profiler.enable");
  await session.post("Profiler.startPreciseCoverage", { callCount: true, detailed: true });
  await measure(SMALL, small);
  await measure(LARGE, large);
}, 120_000);

afterAll(async () => {
  await session.post("Profiler.stopPreciseCoverage");
  session.disconnect();
  vi.restoreAllMocks();
  for (const t of tmps.splice(0)) fs.rmSync(t, { recursive: true, force: true });
});

const total = (w: Work) => [...w.values()].reduce((a, b) => a + b.n, 0);
const known = (file: string, code: string) =>
  KNOWN.some(([f, c]) => f === file && (c === null || c.test(code)));

describe("four times the atlas is about four times the work", () => {
  it.each(STEPS)("%s", (step) => {
    const before = small[step];
    const after = large[step];
    // Something was counted, and more of it: else this test proves nothing.
    expect(total(before)).toBeGreaterThan(SMALL.notes);
    expect(total(after)).toBeGreaterThan(total(before) * 2);
    expect(total(after) / total(before)).toBeLessThan(TIMES * 1.4);
    // And no single place, however small a part of the whole, grows much faster.
    const faster = [...after]
      .filter(([key, { n }]) => n > 2000 && n > (before.get(key)?.n ?? 1) * TIMES * 2)
      .filter(([, { file, code }]) => !known(file, code))
      .map(([key, { n, code }]) => `${key}: ${before.get(key)?.n ?? 0} to ${n}: ${code}`);
    expect(faster).toEqual([]);
  });
});
