// @vitest-environment node
/**
 * A pin that opens a map (R-83, ADR-0003 addendum "Pins that open a map"). In the test world the
 * pin of `the-lantern-arch` on `quessaly-world` opens `brindlecross`, which only `main` gets.
 *
 * The strongest check is the last: what a campaign without the map gets is, byte for byte, what it
 * would get had the pin never opened anything.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { runBuild } from "../../../scripts/build-atlas";
import type { AtlasProject } from "@/atlas/content/schema";

const ROOT = path.resolve(__dirname, "../../..");
const WORLD = "quessaly/_atlas/world.yaml";
const LINK = ", opensMap: brindlecross";
const roots: string[] = [];
afterAll(() => roots.forEach((r) => fs.rmSync(r, { recursive: true, force: true })));
afterEach(() => void vi.restoreAllMocks());

function world(...edits: [file: string, from: string, to: string][]): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-r83-"));
  roots.push(root);
  fs.cpSync(path.join(ROOT, "content-next"), path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "atlas.next.config.json"), path.join(root, "atlas.config.json"));
  for (const [rel, from, to] of edits) {
    const file = path.join(root, "content-next", rel);
    const text = fs.readFileSync(file, "utf8");
    expect(text, rel).toContain(from);
    fs.writeFileSync(file, text.replace(from, to));
  }
  return root;
}

async function build(root: string, campaign?: string) {
  const said: string[] = [];
  for (const m of ["log", "warn", "error"] as const) {
    vi.spyOn(console, m).mockImplementation((...a) => void said.push(a.join(" ")));
  }
  const r = await runBuild({ player: true, strict: true, ...(campaign ? { campaign } : {}) }, root);
  vi.restoreAllMocks();
  return { r, said: said.join("\n") };
}

const store = (root: string, c: string) => path.join(root, ".atlas-campaigns", c, "atlas");
const atlasOf = (root: string, c: string): AtlasProject =>
  JSON.parse(fs.readFileSync(path.join(store(root, c), "atlas.json"), "utf8"));
const arch = (a: AtlasProject) => a.placements.find((p) => p.entityId === "the-lantern-arch")!;

/** Every file of a store by name, without the moment it was built. */
function filesOf(dir: string): Record<string, string> {
  return Object.fromEntries(
    fs
      .readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => {
        const file = path.join(e.parentPath, e.name);
        const text = fs.readFileSync(file, "latin1");
        return [
          path.relative(dir, file),
          text.replace(/"(\w+)":"\d{4}-\d\d-\d\dT[^"]*"/g, '"$1":"now"'),
        ];
      }),
  );
}

describe("a pin that opens a map", () => {
  it("ships its target only to a campaign that gets that map, and leaves no trace elsewhere", async () => {
    const root = world();
    const { r, said } = await build(root);
    expect(r, r.error).toMatchObject({ ok: true });
    expect(arch(atlasOf(root, "main"))).toMatchObject({ opensMapId: "brindlecross" });

    const plain = atlasOf(root, "sandbox");
    expect(arch(plain)).toMatchObject({ mapId: "quessaly-world" });
    const files = filesOf(store(root, "sandbox"));
    for (const [name, text] of Object.entries(files)) {
      expect(text, name).not.toMatch(/opensMap|brindlecross/i);
    }
    expect(said).not.toMatch(/opensMap/i);

    const never = world([WORLD, LINK, ""]);
    expect((await build(never, "sandbox")).r).toMatchObject({ ok: true });
    expect(files).toEqual(filesOf(store(never, "sandbox")));
  }, 60_000);

  it.each<[why: string, edits: [string, string, string][]]>([
    [
      "marked DM only",
      [
        [
          WORLD,
          "visibility: { main: player }\n    parent: oskmark",
          "visibility: dm\n    parent: oskmark",
        ],
      ],
    ],
    ["not found yet", [["_atlas/campaigns/main.yaml", "  brindlecross:\n    state: open\n", ""]]],
    ["inside a hidden map", [[WORLD, LINK, ", opensMap: mirefold-cellars"]]],
    [
      "under the fog of the map it sits in",
      [
        [
          "_atlas/campaigns/main.yaml",
          "  oskmark:\n    state: open\n",
          "  oskmark:\n    state: fogged\n    reveals: [[[300, 0], [600, 0], [600, 400], [300, 400]]]\n",
        ],
      ],
    ],
  ])("is a plain pin when the map is %s", async (_why, edits) => {
    // A note names Brindlecross; the build refuses that once the map is hidden.
    const root = world(["quessaly/npcs/gilda-moth.md", " at Brindlecross", ""], ...edits);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await runBuild({ player: true, strict: true, campaign: "main" }, root);
    expect(r, r.error).toMatchObject({ ok: true });
    const pin = arch(atlasOf(root, "main"));
    expect(pin).toBeDefined();
    expect(pin).not.toHaveProperty("opensMapId");
  });

  it("may open a map of another world", async () => {
    const root = world([WORLD, LINK, ", opensMap: hookhaven"]);
    const { r } = await build(root);
    expect(r, r.error).toMatchObject({ ok: true });
    expect(arch(atlasOf(root, "main"))).toMatchObject({ opensMapId: "hookhaven" });
    expect(arch(atlasOf(root, "sandbox"))).not.toHaveProperty("opensMapId");
  });

  it.each([
    ["nowhere", /unknown map "nowhere"/],
    ["quessaly-world", /the map it is on/],
  ])("the content is refused when the pin opens %s", async (target, message) => {
    const { r, said } = await build(world([WORLD, LINK, `, opensMap: ${target}`]), "main");
    expect(r.ok).toBe(false);
    expect(`${r.error}\n${said}`).toMatch(message);
  });
});
