/**
 * A small invented v2 project for the tests of the build and the scans, in a temp folder:
 * one world, one map, two campaigns. Built once, each test plants its fault
 * in a copy of the output (`copyOf`).
 *
 * `main` ("Candle Walk") gets the map fogged: lit are two strips, x 0-60 and
 * x 140-200, below y 20, so the top corners and the middle are fog. A fog
 * shape (conceal) makes an island at (20-30, 100-110) inside the left strip.
 * `other` ("Salt Road") gets it open.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import type { ArtifactLayout } from "../../../scripts/atlas/playerArtifact";
import { runBuildCli } from "../helpers/buildInProcess";
import { tinyOgg } from "../helpers/tinyOgg";

export const KEY = "lintel-key-77";

export const WORLD = `schemaVersion: 2
world:
  id: vale
  name: Vale
maps:
  - id: vale-map
    name: Vale Map
    width: 200
    height: 200
    visibility: player
    layers:
      - { id: base, src: images/vale.png, x: 0, y: 0, width: 200, height: 200 }
    scale: { unitsPerPixel: 1, unitLabel: mi }
    zoom: { min: -1, max: 3 }
    pins:
      - { note: tollhouse, x: 40, y: 60, visibility: player }
    regions:
      - id: orchard
        name: Orchard
        points: [[5, 30], [50, 30], [50, 70], [5, 70]]
        visibility: player
    routes:
      - id: cart-track
        name: Cart Track
        waypoints: [[10, 40], [45, 45]]
        visibility: player
    sound:
      - id: mill-wheel
        name: Mill Wheel
        points: [[150, 120], [190, 120], [190, 160]]
        visibility: player
        bed: { src: audio/mill-wheel.ogg }
      - id: bees
        regionId: orchard
        bed: { src: audio/bees.ogg }
`;

const CAMPAIGN = (id: string, name: string, map: string) =>
  `id: ${id}\nname: ${name}\nnotes: vault\nmaps:\n  vale-map:\n${map}`;

/** Every text file of the project, relative to its root. */
const FILES: Record<string, string> = {
  "atlas.config.json": JSON.stringify({
    contentRoot: "content",
    outputDir: ".atlas-campaigns",
    defaultWorld: "vale",
    hosting: "public",
    include: ["**/*.md"],
    exclude: ["README.md", "**/_drafts/**", "**/_dm/**"],
  }),
  "content/README.md": "# About this folder\n",
  "content/_atlas/atlas.yaml":
    "schemaVersion: 2\nocean:\n  width: 400\n  height: 400\n  sea: default\nworlds:\n  - vale\n" +
    "campaigns:\n  - main\n  - other\nonOcean:\n  - { map: vale-map, x: 0, y: 0, scale: 1, rotation: 0 }\n",
  "content/_atlas/campaigns/main.yaml": CAMPAIGN(
    "main",
    "Candle Walk",
    `    state: fogged
    reveals:
      - [[0, 20], [60, 20], [60, 200], [0, 200]]
      - [[140, 20], [200, 20], [200, 200], [140, 200]]
    conceals:
      - [[20, 100], [30, 100], [30, 110], [20, 110]]
    featherPx: 2
`,
  ),
  "content/_atlas/campaigns/other.yaml": CAMPAIGN("other", "Salt Road", "    state: open\n"),
  "content/vale/_atlas/world.yaml": WORLD,
  "content/vale/_dm/character-keys.yaml": `Wren: ${KEY}\n`,
  "content/vale/tollhouse.md": `---
title: Tollhouse
atlas:
  type: settlement
  visibility: player
  summary: A stone house by the ford.
  secrets:
    - id: ledger
      password: three brass nails
      teaser: a locked ledger
      reveal: the keeper forged the toll rolls
    - id: ring
      for: Wren
      reveal: that ring was your sister's
---
Carts stop here. {{secret:ledger}} {{secret:ring}}
`,
  // What the scan must learn from the vault, one note per reason.
  "content/vale/umberfell.md":
    "---\ntitle: Umberfell Pact\naliases: [The Quiet Oath]\natlas:\n  id: oath-of-nine\n  visibility: dm\n---\nx\n",
  "content/vale/brae.md": "---\ntitle: Brae-Holm Rift\natlas:\n  visibility: hidden\n---\nx\n",
  "content/vale/no-visibility.md": "---\ntitle: Corbel Marsh\n---\nx\n",
  "content/vale/unpublished.md": "---\ntitle: Thessaly Vane\natlas:\n  publish: false\n---\nx\n",
  "content/vale/_dm/tagged-player.md":
    "---\ntitle: Sorrel Undercroft\natlas:\n  visibility: player\n---\nx\n",
  "content/vale/_drafts/ninth-stair.md": "---\natlas:\n  visibility: player\n---\nx\n",
};

export interface ScanProject {
  root: string;
  config: string;
  /** What the build printed. */
  log: string;
  store(campaign: string): string;
  remove(): void;
}

/**
 * The project in a fresh temp folder, `files` added to it or put in place of
 * its own; built for the players unless `build` is false.
 */
export async function scanProject({
  build = true,
  files = {},
}: { build?: boolean; files?: Record<string, string> } = {}): Promise<ScanProject> {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "scan-project-")));
  const put = (rel: string, body: string | Buffer) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  };
  for (const [rel, text] of Object.entries({ ...FILES, ...files })) put(rel, text);
  put("content/vale/_atlas/images/vale.png", await png({ r: 70, g: 120, b: 60, alpha: 1 }));
  for (const bed of ["mill-wheel", "bees"])
    put(`content/vale/_atlas/audio/${bed}.ogg`, tinyOgg(bed));
  const p: ScanProject = {
    root,
    config: path.join(root, "atlas.config.json"),
    log: "",
    store: (c) => path.join(root, ".atlas-campaigns", c, "atlas"),
    remove: () => fs.rmSync(root, { recursive: true, force: true }),
  };
  if (build) {
    const r = await runBuildCli(["--player", "--strict", "--config", p.config], root);
    p.log = `${r.stdout}\n${r.stderr}`;
    if (r.status !== 0) throw new Error(`the test project doesn't build:\n${p.log}`);
  }
  return p;
}

/** A 200x200 picture of one colour, the size of the map. */
export const png = (background: { r: number; g: number; b: number; alpha: number }) =>
  sharp({ create: { width: 200, height: 200, channels: 4, background } })
    .png()
    .toBuffer();

export interface Copy {
  /** The dir the scan registry would hand the scan. */
  dir: string;
  layout: ArtifactLayout;
  /** Its atlas dir, holding atlas.json. */
  atlasDir: string;
}

let copies = 0;

/** A copy of `campaign`'s output, as its store or as the built site around it. */
export function copyOf(p: ScanProject, layout: ArtifactLayout, campaign = "main"): Copy {
  const dir = path.join(p.root, "copies", String(copies++));
  const atlasDir = layout === "store" ? dir : path.join(dir, "atlas");
  fs.cpSync(p.store(campaign), atlasDir, { recursive: true });
  return { dir, layout, atlasDir };
}
