/**
 * Writes a big invented v2 atlas, to measure how the build, the editor and the
 * player pages behave as a world grows (R-68, R-84). Every name is made up from
 * syllables; the same options always write the same files. The command is
 * `generate-scale-world.ts`; `src/test/build/holds-at-size.test.ts` writes a
 * small one.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import sharp from "sharp";
import type { Point } from "../../src/atlas/content/schema";
import type { CampaignFileV2, MapV2, WorldFileV2 } from "../../src/atlas/content/schemaV2";
import {
  characterKeysPath,
  serializeCharacterKeys,
} from "../../src/atlas/secrets/characterKeysFile";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** What there is of each thing, over all worlds. */
export interface ScaleOptions {
  worlds: number;
  /** Nested maps: each world also has its world map. */
  maps: number;
  notes: number;
  pins: number;
  /** Of those, the pins on the first world's map, all shown to players. */
  crowded: number;
  routes: number;
  areas: number;
  campaigns: number;
  /** Notes with a secret for one character or behind a password. */
  secrets: number;
  /** Notes with a picture. */
  pictures: number;
  /** Maps with a really large picture, the world maps first. */
  bigMaps: number;
}

/** A long campaign as one DM keeps it (R-84). */
export const LIFELIKE: ScaleOptions = {
  worlds: 2,
  maps: 48,
  notes: 2000,
  pins: 1500,
  crowded: 200,
  routes: 120,
  areas: 250,
  campaigns: 5,
  secrets: 60,
  pictures: 200,
  bigMaps: 3,
};

/** Pixels of the really large pictures; the others are 1024 x 768, a world's 2048 x 1536. */
const BIG = [
  [8192, 6144],
  [6144, 4608],
  [4096, 3072],
] as const;

const SYLLABLES = [..."bdfgklmnprstvz"].flatMap((c) => [..."aeiou"].map((v) => c + v));
const PLAIN =
  "the old road runs past a quiet mill where traders rest and count their coin before rain comes over the hills and every lamp is lit by the river gate while bells ring for bread and salt and wool".split(
    " ",
  );
const TYPES = ["npc", "location", "settlement", "faction", "item", "event"];

interface Note {
  id: string;
  title: string;
  type: string;
  dm: boolean;
}
interface Picture {
  file: string;
  width: number;
  height: number;
  hue: number;
}

/** Writes the atlas into `outDir`, which must be empty and outside the repo. */
export async function writeScaleWorld(outDir: string, N: ScaleOptions): Promise<void> {
  const out = path.resolve(outDir);
  const fromRepo = path.relative(REPO, out);
  if (!fromRepo.startsWith("..") && !path.isAbsolute(fromRepo)) {
    throw new Error("the folder must be outside the repo: this content is never committed");
  }
  if (fs.existsSync(out) && fs.readdirSync(out).length > 0) throw new Error(`${out} is not empty`);

  // ── Numbers and words ────────────────────────────────────────────────────

  /** A small seeded random (mulberry32), so a run can be repeated. */
  let seed = 68;
  const random = (): number => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (a: number, b: number) => Math.round(a + random() * (b - a));
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  const shownIf = (yes: boolean) => (yes ? "player" : "dm");

  let words = 0;
  /** A new word each time, all as long as each other, so no name is inside another. */
  const newName = (): string => {
    let n = (words++ * 7919 + 1234) % SYLLABLES.length ** 3;
    let word = "";
    for (let i = 0; i < 3; i++, n = Math.floor(n / SYLLABLES.length)) {
      word += SYLLABLES[n % SYLLABLES.length];
    }
    return word[0].toUpperCase() + word.slice(1) + "sk";
  };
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

  // ── The worlds ───────────────────────────────────────────────────────────

  const root = path.join(out, "content-next");
  const write = (rel: string, text: string) => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const share = (total: number, of: number, i: number) =>
    Math.floor((total * (i + 1)) / of) - Math.floor((total * i) / of);

  const tags = Array.from({ length: 30 }, () => newName().toLowerCase());
  const worldIds: string[] = [];
  const allMaps: MapV2[] = [];
  const images: Picture[] = [];
  const mapTotal = N.worlds + N.maps;
  // The maps with the large pictures: the world maps, then the first maps in them.
  let big = 0;

  for (let w = 0; w < N.worlds; w++) {
    const worldName = newName();
    const world = worldName.toLowerCase();
    worldIds.push(world);

    const notes = Array.from({ length: share(N.notes, N.worlds, w) }, (): Note => {
      // Half the names are two words, as people's names are.
      const title = random() < 0.5 ? newName() : `${newName()} ${newName()}`;
      const id = title.toLowerCase().replace(" ", "-");
      return { id, title, type: pick(TYPES), dm: random() < 0.15 };
    });
    const open = notes.filter((n) => !n.dm);
    const hidden = notes.filter((n) => n.dm);
    // Known to every campaign: what the notes players read link to, mostly.
    const known = new Set(open.filter((_, i) => i % 10 === 0));
    const heroes = Array.from({ length: 5 }, newName);
    const [secrets, pictures] = [share(N.secrets, N.worlds, w), share(N.pictures, N.worlds, w)];
    if (secrets > 0) {
      const keys = heroes.map((name, i) => ({ name, key: `invented key ${w}-${i}` }));
      write(path.relative(root, characterKeysPath(root, world)), serializeCharacterKeys(keys));
    }

    notes.forEach((n, at) => {
      const linkable = n.dm ? notes : [...known];
      // One in thirty is a long page.
      const length = at % 30 === 7 ? between(30, 50) : between(2, 5);
      const paragraphs = Array.from({ length }, () => {
        const text = Array.from({ length: between(2, 5) }, sentence).join(" ");
        if (linkable.length === 0) return text;
        const to = pick(linkable).title;
        return `${text} See ${random() < 0.2 ? `[[${to}|the old story]]` : `[[${to}]]`}.`;
      });
      // A few links to what is hidden: the build takes the name out.
      if (at % 40 === 3 && hidden.length > 0) {
        paragraphs.push(`${sentence()} Ask [[${pick(hidden).title}]].`);
      }
      if (at % 5 === 1) paragraphs.push(`%% ${newName()} ${sentence()} %%`);
      if (at % 11 === 2) paragraphs.push(`:::dm\n${newName()} ${sentence()}\n:::`);
      const hasSecret = at % Math.ceil(notes.length / Math.max(1, secrets)) === 0 && secrets > 0;
      if (hasSecret) paragraphs.splice(1, 0, "{{secret:s1}}");
      const hasPicture = at % Math.ceil(notes.length / Math.max(1, pictures)) === 0 && pictures > 0;
      if (hasPicture) {
        const file = path.join(root, world, "_atlas", "images", `picture-${at}.png`);
        images.push({ file, width: 480, height: 320, hue: (at * 53) % 360 });
      }
      const reveal = `${newName()} ${sentence()}`;
      const front = {
        title: n.title,
        atlas: {
          type: n.type,
          visibility: shownIf(!n.dm),
          summary: sentence(),
          tags: [pick(tags), pick(tags)].filter((t, i, all) => all.indexOf(t) === i),
          ...(at % 8 === 0 && { aliases: [newName()] }),
          ...(n.type === "event" && {
            date: `${between(900, 1400)}-0${between(1, 9)}-${between(10, 28)}`,
          }),
          ...(hasPicture && { images: [`images/picture-${at}.png`] }),
          ...(at % 4 === 0 &&
            linkable.length > 0 && {
              relationships: [
                { entity: pick(linkable).id, type: "knows", visibility: shownIf(!n.dm) },
              ],
            }),
          ...(hasSecret && {
            secrets: [
              at % 2 === 0
                ? { id: "s1", for: pick(heroes), reveal }
                : { id: "s1", password: `invented word ${at}`, teaser: "A sealed letter", reveal },
            ],
          }),
        },
      };
      write(
        `${world}/${n.type}s/${n.id}.md`,
        `---\n${yaml.dump(front)}---\n\n${paragraphs.join("\n\n")}\n`,
      );
    });

    const maps: MapV2[] = [];
    const nested = share(N.maps, N.worlds, w);
    for (let m = 0; m <= nested; m++) {
      const isBig = big < N.bigMaps && (m === 0 || w === N.worlds - 1);
      const [width, height] = isBig
        ? BIG[big++ % BIG.length]
        : m === 0
          ? [2048, 1536]
          : [1024, 768];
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
        zoom: { min: isBig ? -4 : -2, max: 3 },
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
                campaigns.map((c) => [c, shownIf(known.has(n) || random() < 0.7)]),
              ),
              basedOn: "player" as const,
            },
          ]),
      ),
    };
    write(`${world}/_atlas/world.yaml`, yaml.dump(file, { flowLevel: 5, lineWidth: 100 }));
  }

  // ── The ocean and the campaigns ──────────────────────────────────────────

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
        // Every world is 2048 wide out there, whatever its picture.
        scale: 2048 / m.width,
        rotation: 0,
      })),
    }),
  );
  campaigns.forEach((id, i) => {
    // By turns: everything open; some fog; many maps not found and notes hidden.
    const kind = i % 3;
    const maps: CampaignFileV2["maps"] = {};
    allMaps.forEach((m, at) => {
      if (kind === 2 && m.parent !== undefined && random() < 0.4) return;
      // The biggest map is under fog in the campaigns with fog: the most work there is.
      if (kind === 1 && (at === 0 || random() < 0.2)) {
        const lit = (): Point[] =>
          blob(between(0, m.width), between(m.height * 0.4, m.height), m.height * 0.15);
        const top: Point[] = [
          [0, 0],
          [m.width, 0],
          [m.width, m.height * 0.45],
          [0, m.height * 0.45],
        ];
        maps[m.id] = { state: "fogged", reveals: [top, ...Array.from({ length: 12 }, lit)] };
      } else maps[m.id] = { state: "open" };
    });
    const file: CampaignFileV2 = {
      id,
      name: newName(),
      notes: kind === 2 ? "hidden" : "vault",
      maps,
    };
    write(`_atlas/campaigns/${id}.yaml`, yaml.dump(file, { flowLevel: 4 }));
  });

  for (const picture of images) await writePicture(picture);

  fs.writeFileSync(
    path.join(out, "atlas.next.config.json"),
    JSON.stringify(
      // The repo's own v2 config, with this content and stores of its own.
      {
        ...JSON.parse(fs.readFileSync(path.join(REPO, "atlas.next.config.json"), "utf8")),
        defaultWorld: worldIds[0],
        outputDir: "stores",
      },
      null,
      2,
    ) + "\n",
  );
}

/**
 * Flat colours, with paper grain on the large ones: a flat picture packs to
 * nothing, and a painted map of this size is some 10 to 20 MB.
 */
async function writePicture({ file, width, height, hue }: Picture): Promise<void> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="hsl(${hue},25%,60%)"/>
    <ellipse cx="50%" cy="60%" rx="40%" ry="30%" fill="hsl(${hue},30%,45%)"/></svg>`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const image = sharp(Buffer.from(svg), { limitInputPixels: false });
  if (width < BIG[2][0]) return void (await image.png().toFile(file));
  const grain = Buffer.alloc((width / 4) * (height / 4));
  let n = 84;
  for (let i = 0; i < grain.length; i++) {
    n = (Math.imul(n, 1103515245) + 12345) & 0x7fffffff;
    grain[i] = 123 + ((n >> 16) % 10);
  }
  const paper = await sharp(grain, {
    raw: { width: width / 4, height: height / 4, channels: 1 },
  })
    .resize(width, height, { kernel: "cubic" })
    .png({ compressionLevel: 1 })
    .toBuffer();
  await image
    .composite([{ input: paper, blend: "overlay" }])
    .png()
    .toFile(file);
}
