/**
 * Asset auditor tests.
 *
 * Plants tiny fixture trees in a temp dir and asserts the auditor catches the
 * four failure modes:
 *   - small file → no findings
 *   - > 1 MB file → oversize warning
 *   - asset on disk with no content reference → orphan
 *   - content reference to a missing file → broken ref
 *
 * Also exercises the CLI to verify exit code shape (0 vs 13, --strict).
 */
import { MAP_SIZE_ERROR_BYTES, MAP_SIZE_WARN_BYTES } from "@/atlas/assets/assetSize";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  auditAssets,
  main,
  SIZE_WARN_BYTES,
  SIZE_ERROR_BYTES,
  TOTAL_BUDGET_WARN_BYTES,
  TOTAL_BUDGET_ERROR_BYTES,
  normalizeRefPath,
  extractMarkdownImageRefs,
  extractFrontmatterImageRefs,
  extractWorldYamlLayerSrcs,
  extractEmbedImageRefs,
} from "../../scripts/atlas/audit-assets";
import { inProcess } from "./helpers/inProcess";
import { runScript } from "./helpers/runScript";

const ROOT = path.resolve(__dirname, "../..");
const SCRIPT = path.resolve(ROOT, "scripts/atlas/audit-assets.ts");
const run = (args: string[]) => inProcess(() => main(args));

let tmp: string;
let publicDir: string;
let assetsDir: string;
let contentDir: string;

function writeAsset(rel: string, bytes = 16) {
  const abs = path.join(publicDir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, Buffer.alloc(bytes, 0));
  return abs;
}

function writeContent(rel: string, contents: string) {
  const abs = path.join(contentDir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, contents);
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "asset-audit-"));
  publicDir = path.join(tmp, "public");
  assetsDir = path.join(publicDir, "atlas/assets");
  contentDir = path.join(tmp, "content");
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.mkdirSync(contentDir, { recursive: true });
});
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("auditAssets — clean path", () => {
  it("a small file referenced by content produces no findings", () => {
    writeAsset("atlas/assets/images/main.jpg", 1024);
    writeContent(
      "world/note.md",
      "---\natlas:\n  images:\n    - atlas/assets/images/main.jpg\n---\nbody",
    );
    const report = auditAssets({ assetsDir, publicDir, contentDir });
    expect(report.totals.assetCount).toBe(1);
    expect(report.oversize).toEqual([]);
    expect(report.orphans).toEqual([]);
    expect(report.brokenRefs).toEqual([]);
  });
});

describe("auditAssets — size budget", () => {
  it("warns when a single asset exceeds the 1 MB soft threshold", () => {
    writeAsset("atlas/assets/images/big.jpg", SIZE_WARN_BYTES + 1024);
    writeContent(
      "world/note.md",
      "---\natlas:\n  images:\n    - atlas/assets/images/big.jpg\n---\n",
    );
    const report = auditAssets({ assetsDir, publicDir, contentDir });
    expect(report.oversize).toHaveLength(1);
    expect(report.oversize[0].severity).toBe("warning");
    expect(report.oversize[0].refPath).toBe("atlas/assets/images/big.jpg");
  });

  it("errors when a single asset exceeds the 4 MB hard threshold", () => {
    writeAsset("atlas/assets/images/huge.jpg", SIZE_ERROR_BYTES + 1024);
    writeContent(
      "world/note.md",
      "---\natlas:\n  images:\n    - atlas/assets/images/huge.jpg\n---\n",
    );
    const report = auditAssets({ assetsDir, publicDir, contentDir });
    expect(report.oversize).toHaveLength(1);
    expect(report.oversize[0].severity).toBe("error");
  });
});

describe("auditAssets — a map's own picture", () => {
  const audit = (extra = {}) => auditAssets({ assetsDir, publicDir, contentDir, ...extra });

  it("warns past 4 MB and fails only past what the host takes", () => {
    writeAsset("atlas/assets/maps/fine.png", SIZE_ERROR_BYTES);
    writeAsset("atlas/assets/maps/fogged.png", SIZE_ERROR_BYTES + 1);
    writeAsset("atlas/assets/maps/huge.png", MAP_SIZE_ERROR_BYTES + 1);
    expect(audit().oversize.map((f) => [path.basename(f.refPath), f.severity, f.limit])).toEqual([
      ["fogged.png", "warning", MAP_SIZE_WARN_BYTES],
      ["huge.png", "error", MAP_SIZE_ERROR_BYTES],
    ]);
  });

  it("has a budget apart from the other images", () => {
    writeAsset("atlas/assets/maps/a.png", 3000);
    writeAsset("atlas/assets/images/b.png", 1000);
    const r = audit({ totalWarnBytes: 1500, mapWarnBytes: 1500, mapErrorBytes: 2000 });
    expect([r.totalBudget.totalBytes, r.totalBudget.severity]).toEqual([1000, "ok"]);
    expect([r.mapBudget.totalBytes, r.mapBudget.severity]).toEqual([3000, "error"]);
    expect(r.totals.totalBytes).toBe(4000);
  });

  it("fails a sound the private host refuses, in a v2 store only", () => {
    writeAsset("atlas/assets/audio/0123.ogg", MAP_SIZE_ERROR_BYTES + 1);
    writeAsset("atlas/assets/audio/fine.ogg", MAP_SIZE_ERROR_BYTES);
    expect(audit().oversize).toEqual([]);
    expect(audit({ storeDir: path.dirname(assetsDir) }).oversize).toEqual([
      {
        severity: "error",
        refPath: "atlas/assets/audio/0123.ogg",
        size: MAP_SIZE_ERROR_BYTES + 1,
        limit: MAP_SIZE_ERROR_BYTES,
      },
    ]);
  });

  it("names the map of a v2 store's hash-named picture", () => {
    writeAsset("atlas/assets/maps/0123.fog.png", SIZE_ERROR_BYTES + 1);
    const storeDir = path.dirname(assetsDir);
    fs.writeFileSync(
      path.join(storeDir, "atlas.json"),
      JSON.stringify({
        maps: [{ id: "oskmark", layers: [{ src: "atlas/assets/maps/0123.fog.png" }] }],
      }),
    );
    expect(audit({ storeDir }).oversize[0].map).toBe("oskmark");
  });
});

describe("auditAssets — total payload budget", () => {
  it("defaults keep the hard cap above the soft cap", () => {
    expect(TOTAL_BUDGET_ERROR_BYTES).toBeGreaterThan(TOTAL_BUDGET_WARN_BYTES);
  });

  it("reports 'ok' when the combined payload is under the soft threshold", () => {
    writeAsset("atlas/assets/images/small.jpg", 1024);
    writeContent(
      "world/note.md",
      "---\natlas:\n  images:\n    - atlas/assets/images/small.jpg\n---\n",
    );
    const report = auditAssets({
      assetsDir,
      publicDir,
      contentDir,
      totalWarnBytes: 2048,
      totalErrorBytes: 4096,
    });
    expect(report.totalBudget.severity).toBe("ok");
    expect(report.totalBudget.totalBytes).toBe(1024);
  });

  it("reports 'warning' once combined asset size passes the soft threshold", () => {
    writeAsset("atlas/assets/images/a.jpg", 1500);
    writeAsset("atlas/assets/images/b.jpg", 1500);
    writeContent(
      "world/note.md",
      "---\natlas:\n  images:\n    - atlas/assets/images/a.jpg\n    - atlas/assets/images/b.jpg\n---\n",
    );
    const report = auditAssets({
      assetsDir,
      publicDir,
      contentDir,
      totalWarnBytes: 2048,
      totalErrorBytes: 8192,
    });
    expect(report.totalBudget.severity).toBe("warning");
  });

  it("reports 'error' once combined asset size passes the hard threshold", () => {
    writeAsset("atlas/assets/images/a.jpg", 5000);
    writeAsset("atlas/assets/images/b.jpg", 5000);
    writeContent(
      "world/note.md",
      "---\natlas:\n  images:\n    - atlas/assets/images/a.jpg\n    - atlas/assets/images/b.jpg\n---\n",
    );
    const report = auditAssets({
      assetsDir,
      publicDir,
      contentDir,
      totalWarnBytes: 2048,
      totalErrorBytes: 8192,
    });
    expect(report.totalBudget.severity).toBe("error");
  });

  it("uses the shared TOTAL_BUDGET defaults when no override is given", () => {
    writeAsset("atlas/assets/images/small.jpg", 1024);
    writeContent(
      "world/note.md",
      "---\natlas:\n  images:\n    - atlas/assets/images/small.jpg\n---\n",
    );
    const report = auditAssets({ assetsDir, publicDir, contentDir });
    expect(report.totalBudget.warnBytes).toBe(TOTAL_BUDGET_WARN_BYTES);
    expect(report.totalBudget.errorBytes).toBe(TOTAL_BUDGET_ERROR_BYTES);
  });
});

describe("auditAssets — orphans", () => {
  it("flags an asset on disk with no content reference", () => {
    writeAsset("atlas/assets/images/abandoned.jpg", 512);
    writeContent("world/note.md", "no images here");
    const report = auditAssets({ assetsDir, publicDir, contentDir });
    expect(report.orphans).toHaveLength(1);
    expect(report.orphans[0].refPath).toBe("atlas/assets/images/abandoned.jpg");
  });

  it("does not flag an asset that is referenced via a markdown image", () => {
    writeAsset("atlas/assets/portraits/elf.png", 512);
    writeContent("world/note.md", "Look at this elf: ![elf](atlas/assets/portraits/elf.png)");
    const report = auditAssets({ assetsDir, publicDir, contentDir });
    expect(report.orphans).toEqual([]);
  });

  it("does not flag an asset that is referenced from world.yaml layers", () => {
    writeAsset("atlas/assets/images/main.jpg", 512);
    fs.mkdirSync(path.join(contentDir, "world/_atlas"), { recursive: true });
    fs.writeFileSync(
      path.join(contentDir, "world/_atlas/world.yaml"),
      "maps:\n  - id: m\n    layers:\n      - id: base\n        src: atlas/assets/images/main.jpg\n",
    );
    const report = auditAssets({ assetsDir, publicDir, contentDir });
    expect(report.orphans).toEqual([]);
  });

  it("does not flag an asset referenced only via an Obsidian ![[embed]]", () => {
    writeAsset("atlas/assets/images/foo.png", 512);
    writeContent("world/note.md", "Here it is: ![[foo.png]]");
    const report = auditAssets({ assetsDir, publicDir, contentDir });
    expect(report.orphans).toEqual([]);
  });

  it("does not flag an asset referenced via a pipe-aliased ![[embed|alt]]", () => {
    writeAsset("atlas/assets/images/foo.png", 512);
    writeContent("world/note.md", "Here it is: ![[foo.png|The Foo]]");
    const report = auditAssets({ assetsDir, publicDir, contentDir });
    expect(report.orphans).toEqual([]);
  });

  it("does not flag a subfolder asset referenced via ![[sub/embed.png]]", () => {
    writeAsset("atlas/assets/images/sub/foo.png", 512);
    writeContent("world/note.md", "![[sub/foo.png]]");
    const report = auditAssets({ assetsDir, publicDir, contentDir });
    expect(report.orphans).toEqual([]);
  });

  it("does NOT treat a note transclusion ![[Some Note]] as an asset reference", () => {
    writeAsset("atlas/assets/images/foo.png", 512);
    writeContent("world/note.md", "See also ![[Some Note]] for background. Also ![[foo.png]]");
    const report = auditAssets({ assetsDir, publicDir, contentDir });
    // "Some Note" has no image extension, so it must not appear as a reference
    // or resolve to any asset — only foo.png should be matched.
    expect(report.references.map((r) => r.refPath)).toEqual(["atlas/assets/images/foo.png"]);
    expect(report.orphans).toEqual([]);
  });
});

describe("auditAssets — broken references", () => {
  it("reports a content reference that points at a missing file", () => {
    writeContent(
      "world/note.md",
      "---\natlas:\n  images:\n    - atlas/assets/portraits/missing.png\n---\n",
    );
    const report = auditAssets({ assetsDir, publicDir, contentDir });
    expect(report.brokenRefs).toHaveLength(1);
    expect(report.brokenRefs[0].refPath).toBe("atlas/assets/portraits/missing.png");
    expect(report.brokenRefs[0].source).toContain("note.md");
  });

  it("ignores external URLs entirely (not our problem)", () => {
    writeContent(
      "world/note.md",
      "![remote](https://example.com/image.png)\ndata: ![inline](data:image/png;base64,abc)",
    );
    const report = auditAssets({ assetsDir, publicDir, contentDir });
    expect(report.brokenRefs).toEqual([]);
    expect(report.references).toEqual([]);
  });
});

/**
 * R-43: a v2 world's layer `src` is relative to its `_atlas/` folder, and a
 * v2 campaign store ships hash-named copies (`atlas/assets/images/<hash>.png`)
 * that only the store's own atlas.json names.
 */
describe("auditAssets — v2 worlds and campaign stores (R-43)", () => {
  const V2_WORLD = [
    "schemaVersion: 2",
    "world: { id: w, name: W }",
    "maps:",
    "  - id: m1",
    "    layers:",
    "      - { id: base, src: images/present.png }",
    "      - { id: top, src: ./images/sub/also.webp }",
    "  - id: m2",
    "    layers:",
    "      - { id: base, src: images/missing.png }",
  ].join("\n");
  let storeDir: string;
  beforeEach(() => {
    writeContent("_atlas/atlas.yaml", "schemaVersion: 2\n");
    writeContent("w/_atlas/world.yaml", V2_WORLD);
    writeContent("w/_atlas/images/present.png", "png");
    writeContent("w/_atlas/images/sub/also.webp", "webp");
    // The store: publicDir/atlas, as the registry passes it.
    storeDir = path.join(publicDir, "atlas");
    writeAsset("atlas/assets/images/0123456789abcdef.png");
    writeAsset("atlas/assets/images/0123456789abcdef.fog.png");
    writeAsset("atlas/assets/images/fedcba9876543210.png");
    fs.writeFileSync(
      path.join(storeDir, "atlas.json"),
      JSON.stringify({
        maps: [
          {
            layers: [{ src: "atlas/assets/images/0123456789abcdef.png" }],
            fog: { mask: "atlas/assets/images/0123456789abcdef.fog.png" },
          },
        ],
      }),
    );
  });

  it("resolves a layer src against the world's _atlas/ folder: only a missing source is broken", () => {
    const report = auditAssets({ assetsDir, publicDir, contentDir, storeDir });
    expect(report.brokenRefs).toEqual([
      { refPath: "w/_atlas/images/missing.png", source: expect.stringContaining("world.yaml") },
    ]);
  });

  it("counts a store asset its atlas.json names as referenced, and only a stray as orphan", () => {
    const report = auditAssets({ assetsDir, publicDir, contentDir, storeDir });
    expect(report.orphans.map((o) => o.refPath)).toEqual([
      "atlas/assets/images/fedcba9876543210.png",
    ]);
  });

  it("refuses a layer src that leaves the world's _atlas/ folder (broken, never read)", () => {
    writeContent("w/secret.png", "x");
    writeContent(
      "w/_atlas/world.yaml",
      "schemaVersion: 2\nmaps:\n  - id: m\n    layers:\n      - { id: b, src: ../secret.png }\n",
    );
    const report = auditAssets({ assetsDir, publicDir, contentDir, storeDir });
    expect(report.brokenRefs.map((b) => b.refPath)).toEqual(["../secret.png"]);
  });

  it("refuses an absolute layer src, as the build does", () => {
    writeContent(
      "w/_atlas/world.yaml",
      "schemaVersion: 2\nmaps:\n  - id: m\n    layers:\n      - { id: b, src: /images/present.png }\n",
    );
    const report = auditAssets({ assetsDir, publicDir, contentDir, storeDir });
    expect(report.brokenRefs.map((b) => b.refPath)).toEqual(["images/present.png"]);
  });

  it("without storeDir (a v1 store) a hash-named map no content names is an orphan", () => {
    const report = auditAssets({ assetsDir, publicDir, contentDir });
    expect(report.orphans.map((o) => o.refPath)).toContain(
      "atlas/assets/images/0123456789abcdef.png",
    );
  });

  it("leaves a v1 world.yaml (no schemaVersion) compared against the store as before", () => {
    writeContent(
      "w/_atlas/world.yaml",
      "maps:\n  - id: m\n    layers:\n      - { id: b, src: images/present.png }\n",
    );
    const report = auditAssets({ assetsDir, publicDir, contentDir });
    expect(report.brokenRefs.map((b) => b.refPath)).toEqual(["images/present.png"]);
  });
});

describe("extractor helpers", () => {
  it("normalizeRefPath strips leading slash + skips external URLs", () => {
    expect(normalizeRefPath("/atlas/assets/x.png")).toBe("atlas/assets/x.png");
    expect(normalizeRefPath("atlas/assets/x.png")).toBe("atlas/assets/x.png");
    expect(normalizeRefPath("https://example.com/x.png")).toBeNull();
    expect(normalizeRefPath("data:image/png;base64,abc")).toBeNull();
    expect(normalizeRefPath("")).toBeNull();
  });

  it("extractMarkdownImageRefs pulls every ![alt](path) match", () => {
    const md = "a ![x](one.png) b ![y](sub/two.jpg) c";
    expect(extractMarkdownImageRefs(md)).toEqual(["one.png", "sub/two.jpg"]);
  });

  it("extractFrontmatterImageRefs reads atlas.images from frontmatter", () => {
    const md = "---\natlas:\n  images:\n    - a.png\n    - b.jpg\n---\nbody";
    expect(extractFrontmatterImageRefs(md)).toEqual(["a.png", "b.jpg"]);
  });

  it("extractEmbedImageRefs resolves a plain image embed to /atlas/assets/images/<file>", () => {
    expect(extractEmbedImageRefs("![[foo.png]]")).toEqual(["/atlas/assets/images/foo.png"]);
  });

  it("extractEmbedImageRefs strips a pipe-alias before resolving", () => {
    expect(extractEmbedImageRefs("![[foo.png|The Foo]]")).toEqual(["/atlas/assets/images/foo.png"]);
  });

  it("extractEmbedImageRefs preserves a subfolder path in the embed target", () => {
    expect(extractEmbedImageRefs("![[sub/foo.png]]")).toEqual(["/atlas/assets/images/sub/foo.png"]);
  });

  it("extractEmbedImageRefs is case-insensitive on the extension", () => {
    expect(extractEmbedImageRefs("![[FOO.PNG]]")).toEqual(["/atlas/assets/images/FOO.PNG"]);
  });

  it("extractEmbedImageRefs ignores non-image embeds (note transclusion, pdf)", () => {
    expect(extractEmbedImageRefs("![[Some Note]] and ![[doc.pdf]]")).toEqual([]);
  });

  it("extractEmbedImageRefs collects only the image embeds among multiple", () => {
    expect(extractEmbedImageRefs("![[Some Note]] ![[a.png]] ![[doc.pdf]] ![[b.jpg|B]]")).toEqual([
      "/atlas/assets/images/a.png",
      "/atlas/assets/images/b.jpg",
    ]);
  });

  it("extractWorldYamlLayerSrcs walks every map > layers > src", () => {
    const doc = {
      maps: [
        {
          id: "m1",
          layers: [
            { id: "a", src: "one.jpg" },
            { id: "b", src: "two.jpg" },
          ],
        },
        { id: "m2", layers: [{ id: "c", src: "three.jpg" }] },
      ],
    };
    expect(extractWorldYamlLayerSrcs(doc)).toEqual(["one.jpg", "two.jpg", "three.jpg"]);
  });
});

// The first two are real processes: the arguments get in, and the exit code comes out.
describe.sequential("audit-assets CLI", () => {
  it("exits 0 on a clean tree", async () => {
    writeAsset("atlas/assets/images/main.jpg", 1024);
    writeContent(
      "world/note.md",
      "---\natlas:\n  images:\n    - atlas/assets/images/main.jpg\n---\n",
    );
    const r = runScript(SCRIPT, ["--assets-dir", assetsDir, "--content-dir", contentDir]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain("atlas:audit-assets: clean");
  });

  it("exits 0 by default but 13 under --strict when only warnings exist", async () => {
    writeAsset("atlas/assets/images/big.jpg", SIZE_WARN_BYTES + 1024);
    writeContent(
      "world/note.md",
      "---\natlas:\n  images:\n    - atlas/assets/images/big.jpg\n---\n",
    );
    const lax = await run(["--assets-dir", assetsDir, "--content-dir", contentDir]);
    expect(lax.status, lax.stderr + lax.stdout).toBe(0);
    const args = ["--assets-dir", assetsDir, "--content-dir", contentDir, "--strict"];
    const strict = runScript(SCRIPT, args);
    expect(strict.status).toBe(13);
  });

  it("exits 13 when a >4 MB file is present", async () => {
    writeAsset("atlas/assets/images/huge.jpg", SIZE_ERROR_BYTES + 1024);
    writeContent(
      "world/note.md",
      "---\natlas:\n  images:\n    - atlas/assets/images/huge.jpg\n---\n",
    );
    const r = await run(["--assets-dir", assetsDir, "--content-dir", contentDir]);
    expect(r.status).toBe(13);
  });

  it("exits 13 when the total payload exceeds --total-error-bytes", async () => {
    writeAsset("atlas/assets/images/a.jpg", 5000);
    writeContent("world/note.md", "---\natlas:\n  images:\n    - atlas/assets/images/a.jpg\n---\n");
    const r = await run([
      "--assets-dir",
      assetsDir,
      "--content-dir",
      contentDir,
      "--total-warn-bytes",
      "1000",
      "--total-error-bytes",
      "2000",
    ]);
    expect(r.status).toBe(13);
    expect(r.stdout + r.stderr).toContain("BUDGET");
  });

  it("exits 0 by default but 13 under --strict when only a total-budget warning exists", async () => {
    writeAsset("atlas/assets/images/a.jpg", 1500);
    writeContent("world/note.md", "---\natlas:\n  images:\n    - atlas/assets/images/a.jpg\n---\n");
    const args = [
      "--assets-dir",
      assetsDir,
      "--content-dir",
      contentDir,
      "--total-warn-bytes",
      "1000",
      "--total-error-bytes",
      "8000",
    ];
    const lax = await run(args);
    expect(lax.status, lax.stderr + lax.stdout).toBe(0);
    const strict = await run([...args, "--strict"]);
    expect(strict.status).toBe(13);
  });

  it("bad invocation exits 1", async () => {
    const r = await run(["--nonsense"]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("unknown argument");
  });
});
