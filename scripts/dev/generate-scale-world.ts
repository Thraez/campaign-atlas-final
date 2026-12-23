/**
 * Writes a big invented v2 atlas, to measure how the build, the editor and the
 * player pages behave as a world grows (R-68). Every name is made up from
 * syllables; the same options always write the same files.
 *
 *   npx tsx scripts/dev/generate-scale-world.ts --out <new folder outside the repo>
 *     [--worlds 10] [--maps 200] [--notes 5000] [--pins 5000] [--crowded 600]
 *     [--routes 800] [--areas 1000] [--campaigns 6]
 *
 * `--maps` counts the nested maps (each world also has its world map) and
 * `--crowded` the pins on the first world's map. The folder gets
 * `atlas.next.config.json`, `content-next/` and, once built, the campaign
 * stores; build it with
 * `npx tsx scripts/build-atlas.ts --player --strict --config <out>/atlas.next.config.json`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import yaml from "js-yaml";
import sharp from "sharp";
import type { Point } from "../../src/atlas/content/schema";
import type { CampaignFileV2, MapV2, WorldFileV2 } from "../../src/atlas/content/schemaV2";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const { values } = parseArgs({
  options: {
    out: { type: "string" },
    worlds: { type: "string", default: "10" },
    maps: { type: "string", default: "200" },
    notes: { type: "string", default: "5000" },
    pins: { type: "string", default: "5000" },
    crowded: { type: "string", default: "600" },
    routes: { type: "string", default: "800" },
    areas: { type: "string", default: "1000" },
    campaigns: { type: "string", default: "6" },
  },
});
const N = {
  worlds: Number(values.worlds),
  maps: Number(values.maps),
  notes: Number(values.notes),
  pins: Number(values.pins),
  crowded: Number(values.crowded),
  routes: Number(values.routes),
  areas: Number(values.areas),
  campaigns: Number(values.campaigns),
};
if (!values.out) throw new Error("--out <folder> is needed");
const out = path.resolve(values.out);
if (!path.relative(REPO, out).startsWith("..") && !path.isAbsolute(path.relative(REPO, out))) {
  throw new Error("--out must be outside the repo: this content is never committed");
}
if (fs.existsSync(out) && fs.readdirSync(out).length > 0) throw new Error(`${out} is not empty`);

// ── Numbers and words ──────────────────────────────────────────────────────

/** A small seeded random (mulberry32), so a run can be repeated. */
let seed = 68;
function random(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (a: number, b: number) => Math.round(a + random() * (b - a));
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];

const SYLLABLES = [..."bdfgklmnprstvz"].flatMap((c) => [..."aeiou"].map((v) => c + v));
let words = 0;
/** A new word each time, all as long as each other, so no name is inside another. */
function newName(): string {
  let n = (words++ * 7919 + 1234) % SYLLABLES.length ** 3;
  let word = "";
  for (let i = 0; i < 3; i++, n = Math.floor(n / SYLLABLES.length)) {
    word += SYLLABLES[n % SYLLABLES.length];
  }
  return word[0].toUpperCase() + word.slice(1) + "sk";
}
const PLAIN =
  "the old road runs past a quiet mill where traders rest and count their coin before rain comes over the hills and every lamp is lit by the river gate while bells ring for bread and salt and wool".split(
    " ",
  );
const sentence = () => {
  const s = Array.from({ length: between(8, 18) }, () => pick(PLAIN)).join(" ");
  return s[0].toUpperCase() + s.slice(1) + ".";
};

const campaigns = Array.from({ length: N.campaigns }, (_, i) => `group-${i + 1}`);
/** Mostly players; some DM only; some for a few campaigns. */
const visibility = () => {
  const r = random();
  if (r < 0.7) return "player" as const;
  if (r < 0.85) return "dm" as const;
  return Object.fromEntries(
    campaigns.filter(() => random() < 0.5).map((c) => [c, "player" as const]),
  );
};

/** A blob of 8 to 12 corners. */
const blob = (x: number, y: number, r: number): Point[] => {
  const n = between(8, 12);
  return Array.from({ length: n }, (_, i): Point => {
    const a = (i / n) * 2 * Math.PI;
    const d = r * (0.7 + random() * 0.3);
    return [Math.round(x + d * Math.cos(a)), Math.round(y + d * Math.sin(a))];
  });
};

// ── The worlds ─────────────────────────────────────────────────────────────

interface Note {
  id: string;
  title: string;
  dm: boolean;
}
const root = path.join(out, "content-next");
const write = (rel: string, text: string) => {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const share = (total: number, of: number, i: number) =>
  Math.floor((total * (i + 1)) / of) - Math.floor((total * i) / of);

const TYPES = ["npc", "location", "settlement", "faction", "item", "event"];
const TAGS = Array.from({ length: 30 }, () => newName().toLowerCase());
const worldIds: string[] = [];
const allMaps: MapV2[] = [];
const images: { file: string; width: number; height: number; hue: number }[] = [];
const mapTotal = N.worlds + N.maps;

for (let w = 0; w < N.worlds; w++) {
  const worldName = newName();
  const world = worldName.toLowerCase();
  worldIds.push(world);

  const notes = Array.from({ length: share(N.notes, N.worlds, w) }, (): Note => {
    const title = newName();
    return { id: title.toLowerCase(), title, dm: random() < 0.15 };
  });
  const open = notes.filter((n) => !n.dm);
  // Known to every campaign. The strict build refuses a link from a note a
  // campaign sees to one it doesn't, so these are what the others link to.
  const known = new Set(open.filter((_, i) => i % 10 === 0));
  for (const n of notes) {
    const linkable = n.dm ? notes : [...known];
    const paragraphs = Array.from({ length: between(2, 5) }, () => {
      const text = Array.from({ length: between(2, 5) }, sentence).join(" ");
      return linkable.length > 0 ? `${text} See [[${pick(linkable).title}]].` : text;
    });
    const front = {
      title: n.title,
      atlas: {
        type: pick(TYPES),
        visibility: n.dm ? "dm" : "player",
        summary: sentence(),
        tags: [pick(TAGS), pick(TAGS)].filter((t, i, all) => all.indexOf(t) === i),
      },
    };
    write(
      `${world}/notes/${n.id}.md`,
      `---\n${yaml.dump(front)}---\n\n${paragraphs.join("\n\n")}\n`,
    );
  }

  const maps: MapV2[] = [];
  const nested = share(N.maps, N.worlds, w);
  for (let m = 0; m <= nested; m++) {
    const [width, height] = m === 0 ? [2048, 1536] : [1024, 768];
    const name = newName();
    const id = name.toLowerCase();
    const at = allMaps.length;
    // Four maps inside each map, side by side along its top.
    const slot = (m - 1) % 4;
    const parent = m === 0 ? undefined : maps[Math.floor((m - 1) / 4)];
    const cell = parent ? parent.width / 4 : 0;
    const frame = parent && {
      x: slot * cell + cell * 0.1,
      y: parent.height * 0.05,
      width: cell * 0.8,
      height: cell * 0.6,
      rotation: 0,
    };
    const crowded = at === 0 ? N.crowded : share(N.pins - N.crowded, mapTotal - 1, at - 1);
    const spot = (): Point => [
      between(width * 0.02, width * 0.98),
      between(height * 0.35, height * 0.98),
    ];
    const pins =
      notes.length === 0
        ? []
        : Array.from({ length: crowded }, (_, i) => {
            const [x, y] = spot();
            // Every pin on the crowded map is shown to players, to see it at its fullest.
            const crowd = at === 0;
            const from = crowd ? [...known] : notes;
            return {
              note: from[(at * 31 + i) % from.length].id,
              x,
              y,
              visibility: crowd ? ("player" as const) : visibility(),
            };
          });
    maps.push({
      id,
      name,
      width,
      height,
      visibility: "player",
      ...(parent && { parent: parent.id, frame, enterZoom: 1 }),
      layers: [{ id: "base", src: `images/${id}.png`, x: 0, y: 0, width, height }],
      scale: { unitsPerPixel: 1, unitLabel: "mi" },
      zoom: { min: -2, max: 3 },
      pins,
      regions: Array.from({ length: share(N.areas, mapTotal, at) }, () => {
        const area = newName();
        const [x, y] = [between(width * 0.1, width * 0.9), between(height * 0.5, height * 0.9)];
        return {
          id: area.toLowerCase(),
          name: area,
          points: blob(x, y, height * 0.09),
          // A hidden area would hide the crowd.
          visibility: at === 0 ? ("player" as const) : visibility(),
        };
      }),
      routes: Array.from({ length: share(N.routes, mapTotal, at) }, () => {
        const route = newName();
        const waypoints = Array.from({ length: between(4, 10) }, spot);
        // The strict build refuses a player route through a hidden pin.
        const seen = visibility();
        const fromPin = seen === "dm" && pins.length > 0;
        return {
          id: route.toLowerCase(),
          name: route,
          waypoints: fromPin ? [{ entityId: pick(pins).note }, ...waypoints] : waypoints,
          visibility: seen,
        };
      }),
    } as MapV2);
    allMaps.push(maps[m]);
    images.push({
      file: path.join(root, world, "_atlas", "images", `${id}.png`),
      width,
      height,
      hue: (at * 37) % 360,
    });
  }

  const file: WorldFileV2 = {
    schemaVersion: 2,
    world: { id: world, name: worldName },
    maps,
    // Half the notes players may read have been set per campaign in the editor.
    notes: Object.fromEntries(
      open
        .filter((_, i) => i % 2 === 0)
        .map((n) => [
          n.id,
          {
            visibility: Object.fromEntries(
              campaigns.map((c) => [
                c,
                known.has(n) || random() < 0.7 ? ("player" as const) : ("dm" as const),
              ]),
            ),
            basedOn: "player" as const,
          },
        ]),
    ),
  };
  write(`${world}/_atlas/world.yaml`, yaml.dump(file, { flowLevel: 5, lineWidth: 100 }));
}

// ── The ocean and the campaigns ────────────────────────────────────────────

const roots = allMaps.filter((m) => m.parent === undefined);
const across = Math.ceil(Math.sqrt(roots.length));
write(
  "_atlas/atlas.yaml",
  yaml.dump({
    schemaVersion: 2,
    ocean: { width: across * 2400, height: across * 1900, sea: "default" },
    worlds: worldIds,
    campaigns,
    onOcean: roots.map((m, i) => ({
      map: m.id,
      x: (i % across) * 2400 + 176,
      y: Math.floor(i / across) * 1900 + 182,
      scale: 1,
      rotation: 0,
    })),
  }),
);
campaigns.forEach((id, i) => {
  // By turns: everything open; some fog; many maps not found and notes hidden.
  const kind = i % 3;
  const maps: CampaignFileV2["maps"] = {};
  for (const m of allMaps) {
    if (kind === 2 && m.parent !== undefined && random() < 0.4) continue;
    if (kind === 1 && random() < 0.2) {
      const lit = (): Point[] => blob(between(0, m.width), between(m.height * 0.4, m.height), 120);
      const top: Point[] = [
        [0, 0],
        [m.width, 0],
        [m.width, m.height * 0.45],
        [0, m.height * 0.45],
      ];
      maps[m.id] = { state: "fogged", reveals: [top, ...Array.from({ length: 12 }, lit)] };
    } else maps[m.id] = { state: "open" };
  }
  const file: CampaignFileV2 = {
    id,
    name: newName(),
    notes: kind === 2 ? "hidden" : "vault",
    maps,
  };
  write(`_atlas/campaigns/${id}.yaml`, yaml.dump(file, { flowLevel: 4 }));
});

for (const { file, width, height, hue } of images) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="hsl(${hue},25%,60%)"/>
    <ellipse cx="50%" cy="60%" rx="40%" ry="30%" fill="hsl(${hue},30%,45%)"/></svg>`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await sharp(Buffer.from(svg)).png().toFile(file);
}
fs.writeFileSync(
  path.join(out, "atlas.next.config.json"),
  JSON.stringify(
    // The repo's own v2 config, with stores of its own.
    {
      ...JSON.parse(fs.readFileSync("atlas.next.config.json", "utf8")),
      outputDir: path.join(out, "stores"),
    },
    null,
    2,
  ) + "\n",
);
console.log(`${out}: ${mapTotal} maps, ${N.notes} notes, ${campaigns.length} campaigns`);
