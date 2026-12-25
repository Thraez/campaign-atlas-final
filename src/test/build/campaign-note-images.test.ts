/**
 * R-61: a v2 note's pictures ship in its campaign's store, under hashed names,
 * and never those of a hidden note or of a map the campaign doesn't get.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { runBuild } from "../../../scripts/build-atlas";
import { linkDir } from "@/test/helpers/links";
import { pngWithText } from "@/test/helpers/pngWithText";

const ROOT = path.resolve(__dirname, "../../..");
const temps: string[] = [];
afterAll(() => temps.forEach((t) => fs.rmSync(t, { recursive: true, force: true })));
afterEach(() => vi.restoreAllMocks());

function world(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-note-images-"));
  temps.push(root);
  fs.cpSync(path.join(ROOT, "content-next"), path.join(root, "content"), { recursive: true });
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "atlas.next.config.json"), "utf8"));
  fs.writeFileSync(
    path.join(root, "atlas.config.json"),
    JSON.stringify({ ...cfg, contentRoot: "content", outputDir: ".atlas-campaigns" }),
  );
  return root;
}
const at = (root: string, rel: string) => path.join(root, "content", "quessaly", rel);
const ARCH = "places/the-lantern-arch.md";
const PICTURE = "_atlas/images/the-lantern-arch.png";
/** The same picture with a wrong checksum on its pixels: a header sharp reads, pixels it refuses. */
function damage(file: string): void {
  const png = fs.readFileSync(file);
  const idat = png.indexOf("IDAT");
  png[idat + 4 + png.readUInt32BE(idat - 4)] ^= 0xff;
  fs.writeFileSync(file, png);
}
async function build(root: string, campaign: string) {
  for (const m of ["log", "warn", "error"] as const) {
    vi.spyOn(console, m).mockImplementation(() => {});
  }
  return runBuild({ player: true, strict: true, campaign }, root);
}
const store = (root: string, c: string) => path.join(root, ".atlas-campaigns", c, "atlas");
const images = (root: string, c: string) => {
  const dir = path.join(store(root, c), "assets", "images");
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
};

describe("note pictures per campaign (R-61)", () => {
  it("copies the picture under a hashed name, in the list, the body and the credits", async () => {
    const root = world();
    const r = await build(root, "main");
    expect(r, r.error).toMatchObject({ ok: true });
    const [name, ...rest] = images(root, "main");
    expect(rest).toEqual([]);
    expect(name).toMatch(/^[0-9a-f]{16}\.png$/);
    const text = fs.readFileSync(path.join(store(root, "main"), "atlas.json"), "utf8");
    expect(text).not.toContain("the-lantern-arch.png");
    const atlas = JSON.parse(text);
    const arch = atlas.entities.find((e: { id: string }) => e.id === "the-lantern-arch");
    const src = `atlas/assets/images/${name}`;
    expect(arch.images).toEqual([src]);
    expect(arch.bodyHtml).toContain(`${src}"`);
    expect(arch.bodyHtml).toContain('alt="The arch at dusk"');
    const quessaly = atlas.worlds.find((w: { id: string }) => w.id === "quessaly");
    expect(Object.keys(quessaly.assetCredits)).toEqual([src]);
  });

  it("a picture chosen in world.yaml comes first, and only where the note ships (R-63)", async () => {
    const root = world();
    const yaml = at(root, "_atlas/world.yaml");
    const text = fs.readFileSync(yaml, "utf8");
    const entry = "  the-lantern-arch:\n    visibility: { main: player, sandbox: player }";
    await sharp({ create: { width: 5, height: 4, channels: 3, background: "#a1b2c3" } })
      .png()
      .toFile(at(root, "_atlas/images/chosen.png"));
    fs.writeFileSync(
      yaml,
      text.replace(
        entry,
        "  the-lantern-arch:\n    picture: images/chosen.png\n    visibility: { main: player, sandbox: dm }",
      ),
    );
    expect(await build(root, "main")).toMatchObject({ ok: true });
    const atlas = JSON.parse(fs.readFileSync(path.join(store(root, "main"), "atlas.json"), "utf8"));
    const arch = atlas.entities.find((e: { id: string }) => e.id === "the-lantern-arch");
    expect(arch.images).toHaveLength(2);
    const first = path.join(root, ".atlas-campaigns", "main", arch.images[0]);
    expect(await sharp(first).metadata()).toMatchObject({ width: 5, height: 4 });
    vi.restoreAllMocks();
    // Its name may not be mentioned there either.
    fs.writeFileSync(
      at(root, "places/saltmeadow.md"),
      "---\ntitle: Saltmeadow\natlas:\n  type: region\n  visibility: player\n---\nSheep.\n",
    );
    expect(await build(root, "sandbox")).toMatchObject({ ok: true });
    expect(images(root, "sandbox")).toEqual([]);
  });

  it("a note hidden from the campaign brings no picture and no credit", async () => {
    const root = world();
    const yaml = at(root, "_atlas/world.yaml");
    const text = fs.readFileSync(yaml, "utf8");
    const from = "  the-lantern-arch:\n    visibility: { main: player, sandbox: player }";
    expect(text).toContain(from);
    fs.writeFileSync(
      yaml,
      text.replace(from, "  the-lantern-arch:\n    visibility: { main: player }"),
    );
    // Its name may not be mentioned there either.
    fs.writeFileSync(
      at(root, "places/saltmeadow.md"),
      "---\ntitle: Saltmeadow\natlas:\n  type: region\n  visibility: player\n---\nSheep.\n",
    );
    const r = await build(root, "sandbox");
    expect(r, r.error).toMatchObject({ ok: true });
    expect(images(root, "sandbox")).toEqual([]);
    const atlas = fs.readFileSync(path.join(store(root, "sandbox"), "atlas.json"), "utf8");
    expect(atlas).not.toMatch(/Drawn for the test world|lantern-arch/);
  });

  it("text hidden in a picture or map file stays home; the pixels are the same", async () => {
    const root = world();
    for (const rel of [PICTURE, "_atlas/images/quessaly-world.png"]) {
      const png = fs.readFileSync(at(root, rel));
      fs.writeFileSync(at(root, rel), pngWithText(png, "the duke did it"));
    }
    const r = await build(root, "main");
    expect(r, r.error).toMatchObject({ ok: true });
    const assets = path.join(store(root, "main"), "assets");
    const shipped = fs
      .readdirSync(assets, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && f.name.endsWith(".png"))
      .map((f) => fs.readFileSync(path.join(f.parentPath, f.name)));
    expect(shipped.length).toBeGreaterThan(3);
    expect(shipped.filter((b) => b.includes("the duke did it"))).toEqual([]);
    const original = fs.readFileSync(path.join(ROOT, "content-next/quessaly", PICTURE));
    expect(shipped.some((b) => b.equals(original))).toBe(true);
  });

  it("only a picture in the DM's own block stays home, and doesn't fail the build", async () => {
    const root = world();
    fs.appendFileSync(at(root, ARCH), "\n%%\n![[plan-of-the-heist.png]]\n%%\n");
    const r = await build(root, "main");
    expect(r, r.error).toMatchObject({ ok: true });
    expect(images(root, "main")).toHaveLength(1);
    expect(fs.readFileSync(path.join(store(root, "main"), "atlas.json"), "utf8")).not.toContain(
      "heist",
    );
  });

  const refused: [string, (root: string) => void | Promise<void>][] = [
    ["a missing file", (r) => fs.rmSync(at(r, PICTURE))],
    [
      "a path out of the folder",
      (r) =>
        fs.writeFileSync(
          at(r, ARCH),
          fs
            .readFileSync(at(r, ARCH), "utf8")
            .replace("[images/", "[images/../../../skerrow/_atlas/images/hookhaven.png, images/"),
        ),
    ],
    ["a text file named .png", (r) => fs.writeFileSync(at(r, PICTURE), "the duke did it")],
    [
      "the image of a hidden map",
      (r) => fs.copyFileSync(at(r, "_atlas/images/mirefold.png"), at(r, PICTURE)),
    ],
    [
      "the image of a hidden map, saved again as WebP pixels in a PNG",
      async (r) => {
        const again = await sharp(at(r, "_atlas/images/mirefold.png"))
          .png({ compressionLevel: 1 })
          .toBuffer();
        fs.writeFileSync(at(r, PICTURE), again);
      },
    ],
    ["a damaged picture", (r) => damage(at(r, PICTURE))],
    [
      "a damaged copy of a hidden map's image",
      (r) => {
        fs.copyFileSync(at(r, "_atlas/images/mirefold.png"), at(r, PICTURE));
        damage(at(r, PICTURE));
      },
    ],
    [
      "a linked folder that leads out",
      (r) => {
        const out = path.join(r, "private");
        fs.mkdirSync(out);
        fs.copyFileSync(at(r, PICTURE), path.join(out, "x.png"));
        linkDir(out, at(r, "_atlas/images/linked"));
        fs.appendFileSync(at(r, ARCH), "\n![[linked/x.png]]\n");
      },
    ],
  ];
  it.each(refused)("refuses %s, writing nothing", async (_label, change) => {
    const root = world();
    await change(root);
    const r = await build(root, "main");
    expect(r.ok).toBe(false);
    expect(fs.existsSync(path.join(root, ".atlas-campaigns"))).toBe(false);
  });

  it("refuses to go on when a hidden map's image is damaged, and doesn't name the map", async () => {
    const root = world();
    damage(at(root, "_atlas/images/mirefold.png"));
    const r = await build(root, "main");
    expect(r.ok).toBe(false);
    const said = JSON.stringify(
      [console.log, console.warn, console.error].map((f) => vi.mocked(f).mock.calls),
    );
    expect(said).toContain("a map hidden from this campaign has a damaged picture");
    expect(said).not.toMatch(/mirefold/i);
  });

  it("refuses the original of a map fogged in the campaign", async () => {
    const root = world();
    fs.copyFileSync(at(root, "_atlas/images/oskmark.png"), at(root, PICTURE));
    expect((await build(root, "sandbox")).ok).toBe(false);
  });
});

describe("what else could say too much (R-61)", () => {
  const atlasOf = (root: string, c: string) =>
    JSON.parse(fs.readFileSync(path.join(store(root, c), "atlas.json"), "utf8"));
  const edit = (file: string, from: string, to: string) => {
    const text = fs.readFileSync(file, "utf8");
    expect(text.split(from)).toHaveLength(2);
    fs.writeFileSync(
      file,
      text.replace(from, () => to),
    );
  };

  it("refuses the image of a map in a world hidden from the campaign", async () => {
    const root = world();
    fs.copyFileSync(
      path.join(root, "content/skerrow/_atlas/images/hookhaven.png"),
      at(root, PICTURE),
    );
    expect((await build(root, "main")).ok).toBe(true); // Skerrow ships there
    const r = await build(root, "sandbox");
    expect(r.ok).toBe(false);
  });

  it("a web picture's credit ships only when something that ships shows it", async () => {
    const root = world();
    const [used, body, hidden] = ["used", "body", "hidden"].map(
      (n) => `https://example.com/${n}.png?a=1&b=2`,
    );
    edit(at(root, ARCH), "[images/", `["${used}", images/`);
    fs.appendFileSync(at(root, ARCH), `\n![x](${body})\n`);
    edit(
      at(root, "_atlas/world.yaml"),
      "assetCredits:\n",
      `assetCredits:\n${[used, body, hidden].map((u) => `  "${u}": { credit: C, enabled: true }\n`).join("")}`,
    );
    const r = await build(root, "main");
    expect(r, r.error).toMatchObject({ ok: true });
    const credits = Object.keys(atlasOf(root, "main").worlds[0].assetCredits);
    expect(credits).toEqual(expect.arrayContaining([used, body]));
    expect(credits).not.toContain(hidden);
  });

  it("a file shown by a note and a map keeps its credit in both", async () => {
    const root = world();
    edit(at(root, ARCH), "[images/the-lantern-arch.png]", "[images/oskmark.png]");
    edit(
      at(root, "_atlas/world.yaml"),
      "assetCredits:\n",
      "assetCredits:\n  images/oskmark.png: { credit: C, enabled: true }\n",
    );
    const r = await build(root, "main");
    expect(r, r.error).toMatchObject({ ok: true });
    const atlas = atlasOf(root, "main");
    const { assetCredits } = atlas.worlds.find((w: { id: string }) => w.id === "quessaly");
    const map = atlas.maps.find((m: { id: string }) => m.id === "oskmark");
    const arch = atlas.entities.find((e: { id: string }) => e.id === "the-lantern-arch");
    expect(assetCredits[map.layers[0].src]?.credit).toBe("C");
    expect(assetCredits[arch.images[0]]?.credit).toBe("C");
  });

  it("a campaign with one of two worlds doesn't show that there is another", async () => {
    const root = world();
    for (const [c, own] of [
      ["main", true],
      ["sandbox", false],
    ] as const) {
      const r = await build(root, c);
      expect(r, r.error).toMatchObject({ ok: true });
      const atlas = atlasOf(root, c);
      expect(atlas.calendar?.name).toBe("Lamplight Reckoning");
      expect("calendar" in atlas.worlds[0], c).toBe(own);
    }
  });
});

describe("belongsTo (R-61)", () => {
  it("leaves out a map where the note's own pin is under fog", async () => {
    const root = world();
    const yaml = at(root, "_atlas/world.yaml");
    const text = fs.readFileSync(yaml, "utf8");
    const entry = "  haskel-thimbleby:\n    visibility";
    expect(text.split(entry)).toHaveLength(2);
    fs.writeFileSync(
      yaml,
      text.replace(entry, "  haskel-thimbleby:\n    belongsTo: [oskmark]\n    visibility"),
    );
    for (const [c, maps] of [
      ["main", ["oskmark"]],
      ["sandbox", undefined], // his pin there is under the fog
    ] as const) {
      const r = await build(root, c);
      expect(r, r.error).toMatchObject({ ok: true });
      const atlas = JSON.parse(fs.readFileSync(path.join(store(root, c), "atlas.json"), "utf8"));
      const haskel = atlas.entities.find((e: { id: string }) => e.id === "haskel-thimbleby");
      expect(haskel.inMapIds, c).toEqual(maps);
    }
  });

  it("names only the maps that ship to the campaign", async () => {
    const root = world();
    const yaml = at(root, "_atlas/world.yaml");
    const text = fs.readFileSync(yaml, "utf8");
    const entry = "  the-lantern-arch:\n";
    expect(text.split(entry)).toHaveLength(2);
    // sandbox gets oskmark but not brindlecross.
    fs.writeFileSync(yaml, text.replace(entry, `${entry}    belongsTo: [oskmark, brindlecross]\n`));
    const inMaps = async (c: string) => {
      const r = await build(root, c);
      expect(r, r.error).toMatchObject({ ok: true });
      const atlas = JSON.parse(
        fs.readFileSync(path.join(store(root, c), "atlas.json"), "utf8"),
      ) as { entities: { id: string; inMapIds?: string[] }[] };
      return atlas.entities.find((e) => e.id === "the-lantern-arch")?.inMapIds;
    };
    expect(await inMaps("main")).toEqual(["oskmark", "brindlecross"]);
    expect(await inMaps("sandbox")).toEqual(["oskmark"]);
  });
});
